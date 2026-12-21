import type { SupabaseClient } from "@supabase/supabase-js";
import type { VapidKeys } from "@block65/webcrypto-web-push";
import type { Database } from "@/integrations/supabase/types";
import { getServerConfig, parseNotificationCanaryAllowlist } from "@/lib/config.server";
import {
  resolveLocalTimeParts,
  type NotificationActivitySnapshot,
  type NotificationDeliveryRecord,
} from "./decision-engine";
import {
  evaluateAndDispatchForUser,
  type PreSendRecheckResult,
  type StoredPushSubscriptionRow,
} from "./delivery-coordinator.server";
import type { NotificationCategory } from "./types";
import { getServerVapidKeys, validateVapidKeys, type FetchLike } from "./web-push.server";

export const DEFAULT_SCHEDULER_BATCH_SIZE = 50;
export const MAX_SCHEDULER_BATCH_SIZE = 100;
export const DEFAULT_SCHEDULER_MAX_RUNTIME_MS = 20_000;

export interface ScheduledBatchOptions {
  supabase?: SupabaseClient<Database>;
  enableScheduledNotifications?: boolean;
  vapidKeys?: VapidKeys | null;
  now?: Date;
  batchSize?: number;
  afterUserId?: string;
  maxRuntimeMs?: number;
  fetchImpl?: FetchLike;
  sleepImpl?: (ms: number) => Promise<void>;
  maxRetries?: number;
  retryDelaysMs?: readonly number[];
  canaryMode?: boolean;
  canaryAllowlistRaw?: string | undefined;
}

export interface ScheduledBatchResult {
  enabled: boolean;
  skipped: boolean;
  reason?: string;
  processedUsers: number;
  sentUsers: number;
  suppressedUsers: number;
  failedUsers: number;
  ambiguousUsers: number;
  stoppedEarly: boolean;
  wrappedAround: boolean;
  lastUserId?: string;
  nextCursorUserId?: string | null;
}

async function readSchedulerCursor(
  supabase: SupabaseClient<Database>,
): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from("notification_scheduler_state")
      .select("last_user_id")
      .eq("id", "default")
      .maybeSingle();
    if (error || !data?.last_user_id) return null;
    return data.last_user_id;
  } catch {
    return null;
  }
}

async function writeSchedulerCursor(
  supabase: SupabaseClient<Database>,
  cursorUserId: string | null,
  now: Date,
  completedCycle: boolean,
): Promise<void> {
  try {
    const iso = now.toISOString();
    await supabase.from("notification_scheduler_state").upsert(
      {
        id: "default",
        last_user_id: cursorUserId,
        last_run_at: iso,
        ...(completedCycle ? { last_completed_at: iso } : {}),
        updated_at: iso,
      },
      { onConflict: "id" },
    );
  } catch {
    // Non-fatal: next scheduled run will retry safely with atomic dedup/spacing guards
  }
}

function clampBatchSize(value: number | undefined): number {
  if (!value || !Number.isFinite(value) || value < 1) {
    return DEFAULT_SCHEDULER_BATCH_SIZE;
  }
  return Math.min(Math.floor(value), MAX_SCHEDULER_BATCH_SIZE);
}

async function fetchUserActivityForLocalDate(params: {
  supabase: SupabaseClient<Database>;
  userId: string;
  localDate: string;
  timeZone: string;
  now: Date;
}): Promise<{
  profileRow: {
    name?: string | null;
    dob?: string | null;
    last_period?: string | null;
    cycle_length?: string | null;
    period_length?: string | null;
    goals?: string[] | null;
  } | null;
  activity: NotificationActivitySnapshot;
  deliveriesToday: NotificationDeliveryRecord[];
}> {
  const journalWindowStart = new Date(params.now.getTime() - 36 * 60 * 60 * 1000).toISOString();

  const [profileRes, dailyLogRes, moveRes, nourishRes, journalRes, deliveriesRes] =
    await Promise.all([
      params.supabase
        .from("profiles")
        .select("name, dob, last_period, cycle_length, period_length, goals")
        .eq("user_id", params.userId)
        .maybeSingle(),
      params.supabase
        .from("daily_logs")
        .select("mood, water_glasses, symptoms, period_status")
        .eq("user_id", params.userId)
        .eq("log_date", params.localDate)
        .maybeSingle(),
      params.supabase
        .from("movement_sessions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", params.userId)
        .eq("session_date", params.localDate),
      params.supabase
        .from("nourish_plans")
        .select("plan_date", { count: "exact", head: true })
        .eq("user_id", params.userId)
        .eq("plan_date", params.localDate),
      params.supabase
        .from("journal_entries")
        .select("created_at")
        .eq("user_id", params.userId)
        .gte("created_at", journalWindowStart)
        .limit(20),
      params.supabase
        .from("notification_deliveries")
        .select("local_date, category, status, sent_at, created_at")
        .eq("user_id", params.userId)
        .eq("local_date", params.localDate),
    ]);

  const dailyLog = dailyLogRes.data;
  const symptoms = Array.isArray(dailyLog?.symptoms) ? dailyLog.symptoms : [];
  const hasLoggedJournalToday = (journalRes.data ?? []).some((row) => {
    if (!row.created_at) return false;
    return (
      resolveLocalTimeParts(new Date(row.created_at), params.timeZone).localDate ===
      params.localDate
    );
  });

  const activity: NotificationActivitySnapshot = {
    todayWaterGlasses: Number(dailyLog?.water_glasses ?? 0),
    hasLoggedMoodToday: Boolean(dailyLog?.mood),
    hasLoggedJournalToday,
    hasLoggedCycleOrSymptomsToday:
      dailyLog?.period_status !== null && dailyLog?.period_status !== undefined
        ? true
        : symptoms.length > 0,
    hasCompletedMoveToday: (moveRes.count ?? 0) > 0,
    hasPlannedNourishToday: (nourishRes.count ?? 0) > 0,
  };

  const deliveriesToday: NotificationDeliveryRecord[] = (deliveriesRes.data ?? []).map((row) => ({
    localDate: row.local_date,
    category: row.category as NotificationCategory,
    sentAt: new Date(row.sent_at ?? row.created_at),
    status: row.status as NotificationDeliveryRecord["status"],
  }));

  return {
    profileRow: profileRes.data ?? null,
    activity,
    deliveriesToday,
  };
}

/**
 * Cloudflare Workers-compatible scheduled notification dispatcher.
 *
 * Designed for `scheduled(controller, env, ctx)` running approximately every 15 minutes.
 * - Disabled by default (`enableScheduledNotifications === false`).
 * - Purely deterministic (never calls Gemini).
 * - Processes bounded user batches within a strict runtime budget.
 * - Rechecks consent and active subscription ownership immediately before delivery.
 */
export async function runScheduledNotificationBatch(
  options: ScheduledBatchOptions = {},
): Promise<ScheduledBatchResult> {
  const cfg = getServerConfig();
  const isEnabled = options.enableScheduledNotifications ?? cfg.enableScheduledNotifications;
  if (!isEnabled) {
    return {
      enabled: false,
      skipped: true,
      reason: "scheduled_notifications_disabled",
      processedUsers: 0,
      sentUsers: 0,
      suppressedUsers: 0,
      failedUsers: 0,
      ambiguousUsers: 0,
      stoppedEarly: false,
      wrappedAround: false,
    };
  }

  const vapidKeys =
    options.vapidKeys !== undefined ? options.vapidKeys : getServerVapidKeys();
  const vapidCheck = validateVapidKeys(vapidKeys);
  if (!vapidKeys || !vapidCheck.valid) {
    return {
      enabled: true,
      skipped: true,
      reason: "invalid_vapid_config",
      processedUsers: 0,
      sentUsers: 0,
      suppressedUsers: 0,
      failedUsers: 0,
      ambiguousUsers: 0,
      stoppedEarly: false,
      wrappedAround: false,
    };
  }

  const isCanaryMode = options.canaryMode ?? cfg.notificationCanaryMode;
  let canaryUserIds: string[] | null = null;
  if (isCanaryMode) {
    if (options.canaryMode === undefined && cfg.notificationCanaryModeInvalid) {
      return {
        enabled: true,
        skipped: true,
        reason: "canary_allowlist_invalid",
        processedUsers: 0,
        sentUsers: 0,
        suppressedUsers: 0,
        failedUsers: 0,
        ambiguousUsers: 0,
        stoppedEarly: false,
        wrappedAround: false,
      };
    }
    const parsedAllowlist = parseNotificationCanaryAllowlist(
      options.canaryAllowlistRaw !== undefined
        ? options.canaryAllowlistRaw
        : cfg.notificationCanaryUserIdsRaw,
    );
    if (!parsedAllowlist.valid) {
      return {
        enabled: true,
        skipped: true,
        reason: "canary_allowlist_invalid",
        processedUsers: 0,
        sentUsers: 0,
        suppressedUsers: 0,
        failedUsers: 0,
        ambiguousUsers: 0,
        stoppedEarly: false,
        wrappedAround: false,
      };
    }
    canaryUserIds = parsedAllowlist.userIds;
  }

  const supabase =
    options.supabase ??
    (await import("@/integrations/supabase/client.server")).supabaseAdmin;

  const now = options.now ?? new Date();
  const batchSize = clampBatchSize(options.batchSize);
  const maxRuntimeMs = options.maxRuntimeMs ?? DEFAULT_SCHEDULER_MAX_RUNTIME_MS;
  const startedAtMs = Date.now();
  const usePersistedCursor = options.afterUserId === undefined && !isCanaryMode;
  const initialCursor = usePersistedCursor
    ? await readSchedulerCursor(supabase)
    : options.afterUserId ?? null;

  const fetchPage = async (afterId: string | null) => {
    let q = supabase
      .from("notification_preferences")
      .select("user_id, gentle_reminders_enabled, timezone")
      .eq("gentle_reminders_enabled", true)
      .order("user_id", { ascending: true });
    if (canaryUserIds && typeof (q as { in?: unknown }).in === "function") {
      q = q.in("user_id", canaryUserIds);
    }
    if (afterId) {
      q = q.gt("user_id", afterId);
    }
    return q.limit(batchSize);
  };

  let wrappedAround = false;
  let { data: optedInUsers, error: usersErr } = await fetchPage(initialCursor);

  if (!usersErr && (!optedInUsers || optedInUsers.length === 0) && initialCursor) {
    // Reached the end of eligible users on the previous run; wrap around cleanly to the start.
    wrappedAround = true;
    if (usePersistedCursor) {
      await writeSchedulerCursor(supabase, null, now, true);
    }
    const retryPage = await fetchPage(null);
    optedInUsers = retryPage.data;
    usersErr = retryPage.error;
  }

  if (usersErr || !optedInUsers || optedInUsers.length === 0) {
    return {
      enabled: true,
      skipped: Boolean(usersErr),
      reason: usersErr ? "preferences_query_failed" : undefined,
      processedUsers: 0,
      sentUsers: 0,
      suppressedUsers: 0,
      failedUsers: 0,
      ambiguousUsers: 0,
      stoppedEarly: false,
      wrappedAround,
      nextCursorUserId: null,
    };
  }

  let processedUsers = 0;
  let sentUsers = 0;
  let suppressedUsers = 0;
  let failedUsers = 0;
  let ambiguousUsers = 0;
  let stoppedEarly = false;
  let lastUserId: string | undefined;

  for (const pref of optedInUsers) {
    if (Date.now() - startedAtMs >= maxRuntimeMs) {
      stoppedEarly = true;
      break;
    }

    lastUserId = pref.user_id;
    processedUsers += 1;

    // Defense-in-depth canary filter (in addition to SQL .in(...) filter and coordinator guard)
    if (canaryUserIds && !canaryUserIds.includes(pref.user_id.toLowerCase())) {
      suppressedUsers += 1;
      continue;
    }

    const { data: subs } = await supabase
      .from("push_subscriptions")
      .select("id, user_id, endpoint, p256dh, auth, status")
      .eq("user_id", pref.user_id)
      .eq("status", "active");

    const activeSubs = (subs ?? []) as StoredPushSubscriptionRow[];
    if (activeSubs.length === 0) {
      suppressedUsers += 1;
      continue;
    }

    const timeZone = pref.timezone || "UTC";
    const localClock = resolveLocalTimeParts(now, timeZone);

    const { profileRow, activity, deliveriesToday } = await fetchUserActivityForLocalDate({
      supabase,
      userId: pref.user_id,
      localDate: localClock.localDate,
      timeZone,
      now,
    });

    const recheckBeforeSend = async (): Promise<PreSendRecheckResult> => {
      const [{ data: freshPref }, { data: freshSubs }] = await Promise.all([
        supabase
          .from("notification_preferences")
          .select("gentle_reminders_enabled")
          .eq("user_id", pref.user_id)
          .maybeSingle(),
        supabase
          .from("push_subscriptions")
          .select("id")
          .eq("user_id", pref.user_id)
          .eq("status", "active"),
      ]);
      return {
        enabled: Boolean(freshPref?.gentle_reminders_enabled),
        activeSubscriptionIds: new Set((freshSubs ?? []).map((s) => s.id)),
      };
    };

    const { decision, dispatch } = await evaluateAndDispatchForUser({
      supabase,
      userId: pref.user_id,
      now,
      timeZone,
      gentleRemindersEnabled: Boolean(pref.gentle_reminders_enabled),
      subscriptions: activeSubs,
      profileRow,
      activity,
      deliveriesToday,
      vapidKeys,
      fetchImpl: options.fetchImpl,
      nowImpl: () => now,
      sleepImpl: options.sleepImpl,
      maxRetries: options.maxRetries,
      retryDelaysMs: options.retryDelaysMs,
      recheckBeforeSend,
      canaryMode: isCanaryMode,
      canaryUserIds,
    });

    if (decision.action !== "send" || !dispatch || !dispatch.claimed) {
      suppressedUsers += 1;
    } else if (dispatch.sentCount > 0) {
      sentUsers += 1;
    } else if (dispatch.ambiguousCount > 0) {
      ambiguousUsers += 1;
    } else {
      failedUsers += 1;
    }

    // Checkpoint progress after each user so interrupted batches / Worker restarts resume cleanly
    if (usePersistedCursor && lastUserId) {
      await writeSchedulerCursor(supabase, lastUserId, now, false);
    }
  }

  const reachedEndOfUsers = !stoppedEarly && optedInUsers.length < batchSize;
  const nextCursorUserId = reachedEndOfUsers ? null : lastUserId ?? initialCursor ?? null;
  if (usePersistedCursor) {
    await writeSchedulerCursor(supabase, nextCursorUserId, now, reachedEndOfUsers);
  }

  return {
    enabled: true,
    skipped: false,
    processedUsers,
    sentUsers,
    suppressedUsers,
    failedUsers,
    ambiguousUsers,
    stoppedEarly,
    wrappedAround,
    lastUserId,
    nextCursorUserId,
  };
}
