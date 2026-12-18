import { kindFor } from "@/lib/cycle";
import { derive, type Profile } from "@/lib/profile-store";
import { selectNotificationTemplate } from "./catalog";
import type { NotificationCategory, NotificationTemplate } from "./types";

export const MAX_DAILY_REMINDERS = 5;
export const MIN_SPACING_MINUTES = 90;
export const QUIET_HOURS_START_MINUTE = 21 * 60 + 30; // 9:30 PM
export const QUIET_HOURS_END_MINUTE = 8 * 60; // 8:00 AM

export interface LocalTimeParts {
  localDate: string; // YYYY-MM-DD
  hour: number; // 0..23
  minute: number; // 0..59
  minutesOfDay: number;
  referenceDate: Date; // Local calendar date (no time) for cycle helpers
}

/**
 * Extracts local calendar date and clock time in an IANA timezone cleanly across DST transitions.
 * Falls back safely to UTC when the timezone string is invalid.
 */
export function resolveLocalTimeParts(now: Date, timeZone: string): LocalTimeParts {
  let validZone = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(now);
    validZone = timeZone;
  } catch {
    validZone = "UTC";
  }

  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: validZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const parts = fmt.formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const year = Number(map.year || now.getUTCFullYear());
  const month = Number(map.month || now.getUTCMonth() + 1);
  const day = Number(map.day || now.getUTCDate());
  const hour = Number(map.hour ?? now.getUTCHours()) % 24;
  const minute = Number(map.minute ?? now.getUTCMinutes()) % 60;

  const localDate = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  return {
    localDate,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    referenceDate: new Date(year, month - 1, day),
  };
}

export function isWithinQuietHours(minutesOfDay: number): boolean {
  return minutesOfDay >= QUIET_HOURS_START_MINUTE || minutesOfDay < QUIET_HOURS_END_MINUTE;
}

export interface NotificationDeliveryRecord {
  localDate: string;
  category: NotificationCategory;
  sentAt: Date;
  status: "claimed" | "sent" | "failed" | "suppressed";
  messageId?: string;
}

export interface NotificationActivitySnapshot {
  todayWaterGlasses: number;
  hasLoggedMoodToday: boolean;
  hasLoggedJournalToday: boolean;
  hasLoggedCycleOrSymptomsToday: boolean;
  hasCompletedMoveToday: boolean;
  hasPlannedNourishToday: boolean;
}

export interface NotificationDecisionInput {
  now: Date;
  timeZone: string;
  gentleRemindersEnabled: boolean;
  hasActiveSubscription: boolean;
  profile: Profile | null;
  activity: NotificationActivitySnapshot;
  deliveriesToday: readonly NotificationDeliveryRecord[];
  recentMessageIds?: readonly string[];
}

export type NotificationDecisionResult =
  | {
      action: "send";
      localDate: string;
      category: NotificationCategory;
      dedupKey: string;
      template: NotificationTemplate;
    }
  | {
      action: "suppress";
      localDate: string;
      reason:
        | "disabled"
        | "no_subscription"
        | "quiet_hours"
        | "daily_cap_reached"
        | "min_spacing"
        | "nothing_relevant";
    };

/**
 * Deterministic, zero-AI scheduling policy for context-aware wellness reminders.
 */
export function evaluateNotificationDecision(
  input: NotificationDecisionInput,
): NotificationDecisionResult {
  const local = resolveLocalTimeParts(input.now, input.timeZone);

  if (!input.gentleRemindersEnabled) {
    return { action: "suppress", localDate: local.localDate, reason: "disabled" };
  }

  if (!input.hasActiveSubscription) {
    return { action: "suppress", localDate: local.localDate, reason: "no_subscription" };
  }

  if (isWithinQuietHours(local.minutesOfDay)) {
    return { action: "suppress", localDate: local.localDate, reason: "quiet_hours" };
  }

  const activeDeliveriesToday = input.deliveriesToday.filter(
    (d) =>
      d.localDate === local.localDate &&
      (d.status === "claimed" || d.status === "sent"),
  );

  if (activeDeliveriesToday.length >= MAX_DAILY_REMINDERS) {
    return { action: "suppress", localDate: local.localDate, reason: "daily_cap_reached" };
  }

  const latestSentMs = activeDeliveriesToday.reduce(
    (max, d) => Math.max(max, d.sentAt.getTime()),
    0,
  );
  if (
    latestSentMs > 0 &&
    input.now.getTime() - latestSentMs < MIN_SPACING_MINUTES * 60_000
  ) {
    return { action: "suppress", localDate: local.localDate, reason: "min_spacing" };
  }

  const sentCategoriesToday = new Set(activeDeliveriesToday.map((d) => d.category));

  // Evaluate cycle awareness via authoritative cycle helpers
  const derivedProfile = derive(input.profile, local.referenceDate);
  const cycleKind = derivedProfile.lastPeriod
    ? kindFor(local.referenceDate, derivedProfile, local.referenceDate)
    : "none";
  const isTimelyCycleWindow =
    cycleKind === "period" ||
    cycleKind === "predicted" ||
    cycleKind === "fertile" ||
    cycleKind === "ovulation";

  // Build time-of-day candidate priorities (discreet, non-guilt, activity-suppressed)
  const candidates: NotificationCategory[] = [];

  // Prioritize timely cycle awareness first within daily budget
  if (
    isTimelyCycleWindow &&
    !input.activity.hasLoggedCycleOrSymptomsToday &&
    !sentCategoriesToday.has("cycle_awareness")
  ) {
    candidates.push("cycle_awareness");
  }

  // Morning window (08:00 - 11:29)
  if (local.minutesOfDay >= 8 * 60 && local.minutesOfDay < 11 * 60 + 30) {
    const alreadyCheckedInMorning =
      input.activity.hasLoggedMoodToday ||
      input.activity.hasLoggedJournalToday ||
      input.activity.todayWaterGlasses > 0;
    if (!alreadyCheckedInMorning) {
      candidates.push("morning_checkin");
    }
    if (input.activity.todayWaterGlasses < 2) {
      candidates.push("hydration");
    }
    if (!input.activity.hasPlannedNourishToday) {
      candidates.push("nourish");
    }
  }
  // Midday window (11:30 - 15:59)
  else if (local.minutesOfDay >= 11 * 60 + 30 && local.minutesOfDay < 16 * 60) {
    if (input.activity.todayWaterGlasses < 4) {
      candidates.push("hydration");
    }
    if (!input.activity.hasLoggedMoodToday) {
      candidates.push("mood_checkin");
    }
    if (!input.activity.hasCompletedMoveToday) {
      candidates.push("gentle_movement");
    }
  }
  // Late afternoon window (16:00 - 18:59)
  else if (local.minutesOfDay >= 16 * 60 && local.minutesOfDay < 19 * 60) {
    if (!input.activity.hasCompletedMoveToday) {
      candidates.push("gentle_movement");
    }
    if (input.activity.todayWaterGlasses < 4) {
      candidates.push("hydration");
    }
    if (!input.activity.hasPlannedNourishToday) {
      candidates.push("nourish");
    }
    if (!input.activity.hasLoggedMoodToday) {
      candidates.push("mood_checkin");
    }
  }
  // Evening window (19:00 - 21:29)
  else {
    if (!input.activity.hasLoggedJournalToday) {
      candidates.push("journal_reflection");
    }
    if (!input.activity.hasLoggedMoodToday) {
      candidates.push("mood_checkin");
    }
    candidates.push("companion_invitation");
  }

  const chosen = candidates.find((c) => !sentCategoriesToday.has(c));
  if (!chosen) {
    return { action: "suppress", localDate: local.localDate, reason: "nothing_relevant" };
  }

  const template = selectNotificationTemplate(
    chosen,
    local.localDate,
    input.recentMessageIds,
  );

  return {
    action: "send",
    localDate: local.localDate,
    category: chosen,
    dedupKey: `${local.localDate}:${chosen}`,
    template,
  };
}
