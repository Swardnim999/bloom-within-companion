import { useEffect, useState } from "react";
import { kindFor } from "@/lib/cycle";
import { categorizeSymptom } from "@/lib/symptom-catalog";
import type { DerivedProfile } from "@/lib/profile-store";
import {
  MOVE_SESSIONS_EVENT,
  readAllMoveSessions,
  type CompletedMoveSession,
} from "@/lib/move/move-session-store";
import { getCachedUserId } from "@/lib/session";

/**
 * Emotional patterns.
 *
 * Deterministic, template-based reflections derived only from data the app
 * already stores (daily logs mirrored from `daily_logs` + journal entries),
 * grouped by cycle phase using the shared cycle engine. No AI, no invented
 * insight: every sentence is gated on a pattern that actually exists.
 */

const JOURNAL_KEY = "bloom.journal.entries.v1";
const MOOD_KEY = "bloom.mood.byDay.v1";
const SYMPTOMS_KEY = "bloom.symptoms.byDay.v1";
const WATER_KEY = "bloom.water.byDay.v1";
const NOTES_KEY = "bloom.notes.byDay.v1";

const EVENTS = [
  "bloom-journal-change",
  "bloom-mood-change",
  "bloom-symptoms-change",
  "bloom-water-change",
  "bloom-notes-change",
  "bloom-period-change",
  "bloom-profile-change",
  MOVE_SESSIONS_EVENT,
];

const LOOKBACK_DAYS = 120;

export const PHASES = ["Follicular", "Ovulation", "Luteal", "Menstrual"] as const;
export type PhaseName = (typeof PHASES)[number];

export const NOT_ENOUGH_YET =
  "Keep checking in. As your journey grows, Bloom will gently learn your unique patterns.";

const CALM_MOODS = ["calm", "tender", "reflective"];
const BRIGHT_MOODS = ["blooming", "radiant", "joyful", "hopeful"];

export type Tally = { label: string; count: number };

export type PhaseInsight = {
  phase: PhaseName;
  daysLogged: number;
  hasData: boolean;
  cardNote: string;
  reflection: string;
  moods: Tally[];
  symptoms: Tally[];
  wellness: Tally[];
  journalSummary: string;
  movementSessionCount: number;
  movementTotalSeconds: number;
  movementActivities: Tally[];
  movementSummary: string;
  gentleInsight: string | null;
};

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    return JSON.parse(window.localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function parseDayKeyToStartOfDay(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateKey.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d.getTime();
}

function titleCase(s: string): string {
  return s
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function phaseOf(date: Date, profile: DerivedProfile): PhaseName | null {
  const kind = kindFor(date, profile);
  switch (kind) {
    case "period":
    case "predicted":
      return "Menstrual";
    case "ovulation":
    case "fertile":
      return "Ovulation";
    case "follicular":
      return "Follicular";
    case "luteal":
      return "Luteal";
    default:
      return null;
  }
}

function dayKeyOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function topOf(counts: Map<string, number>, limit = 3): Tally[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([label, count]) => ({ label: titleCase(label), count }));
}

function list(items: Tally[]): string {
  const names = items.map((i) => i.label.toLowerCase());
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function listCap(items: Tally[]): string {
  const names = items.map((i) => i.label);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

type Bucket = {
  days: number;
  moods: Map<string, number>;
  symptoms: Map<string, number>;
  wellness: Map<string, number>;
  journalDays: number;
  hydratedDays: number;
  calmMoodDays: number;
  brightMoodDays: number;
  recentDays: number[];
  movementSessions: number;
  movementTotalSeconds: number;
  movementActivities: Map<string, number>;
};

function emptyBucket(): Bucket {
  return {
    days: 0,
    moods: new Map(),
    symptoms: new Map(),
    wellness: new Map(),
    journalDays: 0,
    hydratedDays: 0,
    calmMoodDays: 0,
    brightMoodDays: 0,
    recentDays: [],
    movementSessions: 0,
    movementTotalSeconds: 0,
    movementActivities: new Map(),
  };
}

function bump(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export interface PhaseInsightSourceData {
  records?: Array<{
    date: string;
    mood?: string | null;
    symptoms?: string[];
    waterGlasses?: number | null;
    note?: string | null;
  }>;
  moods?: Record<string, string>;
  symptoms?: Record<string, string[]>;
  water?: Record<string, number>;
  notes?: Record<string, string>;
  journalDayKeys?: Set<string>;
  moveSessions?: readonly CompletedMoveSession[];
  userId?: string | null;
}

function collectValidUserMoveSessionsByDay(
  sessions: readonly CompletedMoveSession[],
  activeUserId: string | null,
  oldestAllowedDayStart: number,
  todayDayStart: number,
  nowMs: number,
): Map<string, CompletedMoveSession[]> {
  const byDay = new Map<string, CompletedMoveSession[]>();
  if (!activeUserId) return byDay;

  const seenSessionIds = new Set<string>();
  for (const session of sessions) {
    if (!session || typeof session !== "object") continue;
    if (typeof session.id !== "string" || !session.id.trim()) continue;
    if (typeof session.userId !== "string" || session.userId.trim() !== activeUserId) continue;
    if (typeof session.activityId !== "string" || !session.activityId.trim()) continue;
    if (typeof session.activityName !== "string" || !session.activityName.trim()) continue;
    if (
      typeof session.durationSeconds !== "number" ||
      !Number.isFinite(session.durationSeconds) ||
      session.durationSeconds <= 0
    ) {
      continue;
    }
    if (
      typeof session.completedAt !== "number" ||
      !Number.isFinite(session.completedAt) ||
      session.completedAt <= 0 ||
      session.completedAt > nowMs + 60_000
    ) {
      continue;
    }

    const cleanId = session.id.trim();
    if (seenSessionIds.has(cleanId)) continue;
    seenSessionIds.add(cleanId);

    const parsedDateKeyDay =
      typeof session.dateKey === "string" ? parseDayKeyToStartOfDay(session.dateKey) : null;
    const sessionDayStart = parsedDateKeyDay ?? startOfDay(new Date(session.completedAt));
    if (sessionDayStart < oldestAllowedDayStart || sessionDayStart > todayDayStart) continue;

    const key = dayKeyOf(sessionDayStart);
    const listForDay = byDay.get(key) ?? [];
    listForDay.push(session);
    byDay.set(key, listForDay);
  }
  return byDay;
}

export function computePhaseInsightsFromRecords(
  profile: DerivedProfile,
  sourceData?: PhaseInsightSourceData,
  userId?: string | null,
): Record<PhaseName, PhaseInsight> {
  const buckets: Record<PhaseName, Bucket> = {
    Follicular: emptyBucket(),
    Ovulation: emptyBucket(),
    Luteal: emptyBucket(),
    Menstrual: emptyBucket(),
  };

  if (profile.lastPeriod) {
    let moods: Record<string, string> = {};
    let symptoms: Record<string, string[]> = {};
    let water: Record<string, number> = {};
    let notes: Record<string, string> = {};
    let journalDayKeys = new Set<string>();
    let rawMoveSessions: readonly CompletedMoveSession[] = [];

    if (sourceData?.records) {
      for (const rec of sourceData.records) {
        if (!rec.date) continue;
        const [y, m, d] = rec.date.split("-").map(Number);
        if (!y || !m || !d) continue;
        const key = `${y}-${m}-${d}`;
        if (rec.mood) moods[key] = rec.mood;
        if (rec.symptoms && rec.symptoms.length > 0) symptoms[key] = rec.symptoms;
        if (typeof rec.waterGlasses === "number") water[key] = rec.waterGlasses;
        if (rec.note) notes[key] = rec.note;
      }
      if (sourceData.moveSessions) {
        rawMoveSessions = sourceData.moveSessions;
      } else if (typeof window !== "undefined") {
        rawMoveSessions = readAllMoveSessions();
      }
    } else if (
      sourceData?.moods ||
      sourceData?.symptoms ||
      sourceData?.water ||
      sourceData?.moveSessions
    ) {
      moods = sourceData.moods ?? {};
      symptoms = sourceData.symptoms ?? {};
      water = sourceData.water ?? {};
      notes = sourceData.notes ?? {};
      journalDayKeys = sourceData.journalDayKeys ?? new Set();
      rawMoveSessions = sourceData.moveSessions ?? [];
    } else if (typeof window !== "undefined") {
      moods = read<Record<string, string>>(MOOD_KEY, {});
      symptoms = read<Record<string, string[]>>(SYMPTOMS_KEY, {});
      water = read<Record<string, number>>(WATER_KEY, {});
      notes = read<Record<string, string>>(NOTES_KEY, {});
      const journal = read<{ createdAt: number }[]>(JOURNAL_KEY, []);
      for (const entry of journal) {
        if (entry?.createdAt) journalDayKeys.add(dayKeyOf(entry.createdAt));
      }
      rawMoveSessions = readAllMoveSessions();
    }

    const nowMs = Date.now();
    const today = startOfDay(new Date(nowMs));
    const oldestAllowedDayStart = today - (LOOKBACK_DAYS - 1) * 86400000;
    const activeUserId =
      (userId !== undefined
        ? userId
        : sourceData?.userId !== undefined
          ? sourceData.userId
          : getCachedUserId())?.trim() || null;

    const moveSessionsByDay = collectValidUserMoveSessionsByDay(
      rawMoveSessions,
      activeUserId,
      oldestAllowedDayStart,
      today,
      nowMs,
    );

    for (let i = 0; i < LOOKBACK_DAYS; i++) {
      const dayStart = today - i * 86400000;
      const key = dayKeyOf(dayStart);

      const mood = moods[key] ?? null;
      const daySymptoms = symptoms[key] ?? [];
      const glasses = water[key] ?? 0;
      const note = (notes[key] ?? "").trim();
      const journaled = journalDayKeys.has(key);
      const dayMoveSessions = moveSessionsByDay.get(key) ?? [];

      const hasCheckIn =
        Boolean(mood) ||
        daySymptoms.length > 0 ||
        glasses > 0 ||
        note.length > 0 ||
        journaled ||
        dayMoveSessions.length > 0;
      if (!hasCheckIn) continue;

      const phase = phaseOf(new Date(dayStart), profile);
      if (!phase) continue;
      const b = buckets[phase];

      b.days += 1;
      if (b.recentDays.length < 6) b.recentDays.push(dayStart);
      if (mood) {
        const m = mood.toLowerCase();
        bump(b.moods, m);
        if (CALM_MOODS.includes(m)) b.calmMoodDays += 1;
        if (BRIGHT_MOODS.includes(m)) b.brightMoodDays += 1;
      }
      for (const s of daySymptoms) {
        const normalized = s.toLowerCase();
        // Avoid double-counting auto-tagged "gentle movement" when a real Move session is present for that day.
        if (dayMoveSessions.length > 0 && normalized === "gentle movement") {
          continue;
        }
        if (categorizeSymptom(s) === "wellness") bump(b.wellness, normalized);
        else bump(b.symptoms, normalized);
      }
      for (const moveSession of dayMoveSessions) {
        b.movementSessions += 1;
        b.movementTotalSeconds += moveSession.durationSeconds;
        bump(b.movementActivities, moveSession.activityName.trim());
      }
      if (journaled) b.journalDays += 1;
      if (glasses >= 6) b.hydratedDays += 1;
    }
  }

  const out = {} as Record<PhaseName, PhaseInsight>;
  for (const phase of PHASES) out[phase] = buildInsight(phase, buckets[phase]);
  return out;
}

export function computePhaseInsights(
  profile: DerivedProfile,
  sourceData?: PhaseInsightSourceData,
  userId?: string | null,
): Record<PhaseName, PhaseInsight> {
  return computePhaseInsightsFromRecords(profile, sourceData, userId);
}

function topActivitiesOf(counts: Map<string, number>, limit = 3): Tally[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([label, count]) => ({ label, count }));
}

function buildInsight(phase: PhaseName, b: Bucket): PhaseInsight {
  const moods = topOf(b.moods);
  const symptoms = topOf(b.symptoms);
  const wellness = topOf(b.wellness);
  const movementActivities = topActivitiesOf(b.movementActivities);
  const hasData = b.days > 0;

  if (!hasData) {
    return {
      phase,
      daysLogged: 0,
      hasData: false,
      cardNote: NOT_ENOUGH_YET,
      reflection: NOT_ENOUGH_YET,
      moods: [],
      symptoms: [],
      wellness: [],
      journalSummary: "No journal entries have been recorded during this phase yet.",
      movementSessionCount: 0,
      movementTotalSeconds: 0,
      movementActivities: [],
      movementSummary: "No movement sessions have been recorded during this phase yet.",
      gentleInsight: null,
    };
  }

  /* Deterministic variety: pick a template using stable data, never randomness. */
  const variant = (options: string[]) => options[(PHASES.indexOf(phase) + b.days) % options.length];

  /* ── gentle reflection ── */
  const sentences: string[] = [];
  sentences.push(
    `You've checked in on ${b.days} ${b.days === 1 ? "day" : "days"} during your ${phase.toLowerCase()} phase.`,
  );
  if (moods.length) {
    sentences.push(
      moods.length === 1
        ? variant([
            `You've often checked in as ${moods[0].label} during this phase.`,
            `${moods[0].label} is the mood you've named most here.`,
          ])
        : variant([
            `Your check-ins during this phase most often reflect ${listCap(moods.slice(0, 2))} moods.`,
            `${listCap(moods.slice(0, 2))} are the moods that return most in this season.`,
          ]),
    );
  }
  if (b.calmMoodDays >= 2 && b.calmMoodDays >= b.brightMoodDays) {
    sentences.push("Your quieter, calmer days seem to gather in this stretch.");
  } else if (b.brightMoodDays >= 2 && b.brightMoodDays > b.calmMoodDays) {
    sentences.push("Your brighter, more outward days tend to gather here.");
  }
  if (wellness.length) {
    sentences.push(
      variant([
        `Gentle care like ${list(wellness)} appears again and again.`,
        `You often make room for ${list(wellness)} during these days.`,
      ]),
    );
  }
  if (symptoms.length) {
    sentences.push(
      variant([
        `Your body and heart often note ${list(symptoms.slice(0, 2))}.`,
        `${listCap(symptoms.slice(0, 2))} show up most often in what you log here.`,
      ]),
    );
  }
  if (b.journalDays >= 2) {
    sentences.push("You tend to reach for your journal during this phase.");
  }
  if (b.movementSessions > 0) {
    const totalMinutes = Math.max(1, Math.round(b.movementTotalSeconds / 60));
    sentences.push(
      `You moved through ${b.movementSessions} ${b.movementSessions === 1 ? "session" : "sessions"} (${totalMinutes} min total) during these days.`,
    );
  }

  /* ── journaling pattern ── */
  const recent = b.recentDays.length;
  const recentJournalDays = b.journalDays > recent ? recent : b.journalDays;
  const journalSummary =
    b.journalDays === 0
      ? "No journal entries have been recorded during this phase yet."
      : `You journaled on ${recentJournalDays} of your last ${recent} ${recent === 1 ? "day" : "days"} in this phase.`;

  /* ── movement pattern ── */
  const movementSummary =
    b.movementSessions === 0
      ? "No movement sessions have been recorded during this phase yet."
      : `You completed ${b.movementSessions} movement ${b.movementSessions === 1 ? "session" : "sessions"} (${Math.max(1, Math.round(b.movementTotalSeconds / 60))} min total) during this phase.`;

  /* ── gentle insight (only when the data supports it) ── */
  let gentleInsight: string | null = null;
  if (b.hydratedDays >= 2 && b.hydratedDays >= Math.ceil(b.days / 2)) {
    gentleInsight = "Hydration stays steady through most of your days in this phase.";
  } else if (wellness.length && b.calmMoodDays >= 2) {
    gentleInsight = `Your calmer days here often include ${wellness[0].label.toLowerCase()}.`;
  } else if (b.movementSessions >= 2 && movementActivities.length > 0) {
    gentleInsight = `${movementActivities[0].label} has been a familiar movement choice in this phase.`;
  } else if (wellness.length >= 1 && wellness[0].count >= 2) {
    gentleInsight = `${wellness[0].label} is the kindness you return to most in this phase.`;
  } else if (b.journalDays >= 2) {
    gentleInsight = "Writing seems to steady you during this stretch of your cycle.";
  } else if (moods.length && moods[0].count >= 2) {
    gentleInsight = `${moods[0].label} keeps returning here — a rhythm your body seems to know.`;
  }

  /* ── short card note ── */
  let cardNote: string;
  if (moods.length && wellness.length) {
    cardNote = variant([
      `${moods[0].label} days often pair with ${moods[0].label.toLowerCase() === wellness[0].label.toLowerCase() ? "gentle care" : wellness[0].label.toLowerCase()}.`,
      `Your ${moods[0].label.toLowerCase()} days often include ${wellness[0].label.toLowerCase()}.`,
      `${wellness[0].label} shows up often on your ${moods[0].label.toLowerCase()} days.`,
    ]);
  } else if (moods.length && movementActivities.length) {
    cardNote = `${moods[0].label} days here often include ${movementActivities[0].label}.`;
  } else if (moods.length) {
    cardNote = variant([
      `${moods[0].label} is the mood you return to most here.`,
      `You've often checked in as ${moods[0].label.toLowerCase()} during this phase.`,
    ]);
  } else if (movementActivities.length) {
    cardNote = `You moved through ${movementActivities[0].label} during this phase.`;
  } else if (wellness.length) {
    cardNote = variant([
      `${wellness[0].label} appears often during this phase.`,
      `You make room for ${wellness[0].label.toLowerCase()} in these days.`,
    ]);
  } else if (symptoms.length) {
    cardNote = variant([
      `${symptoms[0].label} shows up most often in what you log here.`,
      `Your body often notes ${symptoms[0].label.toLowerCase()} in this phase.`,
    ]);
  } else if (b.journalDays > 0) {
    cardNote = "You've kept words for yourself during this phase.";
  } else {
    cardNote = NOT_ENOUGH_YET;
  }

  return {
    phase,
    daysLogged: b.days,
    hasData: true,
    cardNote,
    reflection: sentences.join(" "),
    moods,
    symptoms,
    wellness,
    journalSummary,
    movementSessionCount: b.movementSessions,
    movementTotalSeconds: b.movementTotalSeconds,
    movementActivities,
    movementSummary,
    gentleInsight,
  };
}

export function usePhaseInsights(
  profile: DerivedProfile,
  userId?: string | null,
): Record<PhaseName, PhaseInsight> {
  // Start from the empty (no-data) shape so SSR and first client render match;
  // real data lands in the effect below.
  const [insights, setInsights] = useState<Record<PhaseName, PhaseInsight>>(() => {
    const out = {} as Record<PhaseName, PhaseInsight>;
    for (const phase of PHASES) out[phase] = buildInsight(phase, emptyBucket());
    return out;
  });
  useEffect(() => {
    const refresh = () => setInsights(computePhaseInsights(profile, undefined, userId));
    refresh();
    EVENTS.forEach((e) => window.addEventListener(e, refresh));
    window.addEventListener("storage", refresh);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, refresh));
      window.removeEventListener("storage", refresh);
    };
  }, [profile, userId]);
  return insights;
}
