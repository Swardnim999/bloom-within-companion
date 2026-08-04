import { useEffect, useState } from "react";
import { kindFor } from "@/lib/cycle";
import { categorizeSymptom } from "@/lib/symptom-catalog";
import type { DerivedProfile } from "@/lib/profile-store";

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

function dayKeyOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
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
  };
}

function bump(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export function computePhaseInsights(
  profile: DerivedProfile,
): Record<PhaseName, PhaseInsight> {
  const buckets: Record<PhaseName, Bucket> = {
    Follicular: emptyBucket(),
    Ovulation: emptyBucket(),
    Luteal: emptyBucket(),
    Menstrual: emptyBucket(),
  };

  if (typeof window !== "undefined" && profile.lastPeriod) {
    const moods = read<Record<string, string>>(MOOD_KEY, {});
    const symptoms = read<Record<string, string[]>>(SYMPTOMS_KEY, {});
    const water = read<Record<string, number>>(WATER_KEY, {});
    const notes = read<Record<string, string>>(NOTES_KEY, {});
    const journal = read<{ createdAt: number }[]>(JOURNAL_KEY, []);

    const journalDayKeys = new Set<string>();
    for (const entry of journal) {
      if (entry?.createdAt) journalDayKeys.add(dayKeyOf(entry.createdAt));
    }

    const today = startOfDay(new Date());
    for (let i = 0; i < LOOKBACK_DAYS; i++) {
      const dayStart = today - i * 86400000;
      const key = dayKeyOf(dayStart);

      const mood = moods[key] ?? null;
      const daySymptoms = symptoms[key] ?? [];
      const glasses = water[key] ?? 0;
      const note = (notes[key] ?? "").trim();
      const journaled = journalDayKeys.has(key);

      const hasCheckIn =
        Boolean(mood) || daySymptoms.length > 0 || glasses > 0 || note.length > 0 || journaled;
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
        if (categorizeSymptom(s) === "wellness") bump(b.wellness, s.toLowerCase());
        else bump(b.symptoms, s.toLowerCase());
      }
      if (journaled) b.journalDays += 1;
      if (glasses >= 6) b.hydratedDays += 1;
    }
  }

  const out = {} as Record<PhaseName, PhaseInsight>;
  for (const phase of PHASES) out[phase] = buildInsight(phase, buckets[phase]);
  return out;
}

function buildInsight(phase: PhaseName, b: Bucket): PhaseInsight {
  const moods = topOf(b.moods);
  const symptoms = topOf(b.symptoms);
  const wellness = topOf(b.wellness);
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
      gentleInsight: null,
    };
  }

  /* ── gentle reflection ── */
  const sentences: string[] = [];
  sentences.push(
    `You've checked in on ${b.days} ${b.days === 1 ? "day" : "days"} during your ${phase.toLowerCase()} phase.`,
  );
  if (moods.length) {
    sentences.push(
      moods.length === 1
        ? `${moods[0].label} is the feeling you've named most here.`
        : `You most often feel ${list(moods.slice(0, 2))} in this season.`,
    );
  }
  if (b.calmMoodDays >= 2 && b.calmMoodDays >= b.brightMoodDays) {
    sentences.push("You've often chosen calmer moments during this phase.");
  } else if (b.brightMoodDays >= 2 && b.brightMoodDays > b.calmMoodDays) {
    sentences.push("Your brighter, more outward moods tend to gather here.");
  }
  if (wellness.length) {
    sentences.push(`Gentle routines like ${list(wellness)} show up again and again.`);
  }
  if (symptoms.length) {
    sentences.push(`Your body often mentions ${list(symptoms.slice(0, 2))}.`);
  }
  if (b.journalDays >= 2) {
    sentences.push("You tend to reach for your journal in this phase.");
  }

  /* ── journaling pattern ── */
  const recent = b.recentDays.length;
  const recentJournalDays = b.journalDays > recent ? recent : b.journalDays;
  const journalSummary =
    b.journalDays === 0
      ? "No journal entries have been recorded during this phase yet."
      : `You journaled on ${recentJournalDays} of your last ${recent} ${recent === 1 ? "day" : "days"} in this phase.`;

  /* ── gentle insight (only when the data supports it) ── */
  let gentleInsight: string | null = null;
  if (b.hydratedDays >= 2 && b.hydratedDays >= Math.ceil(b.days / 2)) {
    gentleInsight = "Hydration appears consistently through your days in this phase.";
  } else if (wellness.length && b.calmMoodDays >= 2) {
    gentleInsight = `You often feel calmer after choosing ${wellness[0].label.toLowerCase()}.`;
  } else if (wellness.length >= 1 && wellness[0].count >= 2) {
    gentleInsight = `${wellness[0].label} is the kindness you return to most here.`;
  } else if (b.journalDays >= 2) {
    gentleInsight = "Writing seems to steady you during this stretch of your cycle.";
  } else if (moods.length && moods[0].count >= 2) {
    gentleInsight = `${moods[0].label} keeps returning — your body seems to know this rhythm.`;
  }

  /* ── short card note ── */
  let cardNote: string;
  if (moods.length && wellness.length) {
    cardNote = `Often ${moods[0].label.toLowerCase()} — you lean on ${wellness[0].label.toLowerCase()}.`;
  } else if (moods.length) {
    cardNote = `${moods[0].label} is your most-logged feeling here.`;
  } else if (wellness.length) {
    cardNote = `You reach for ${wellness[0].label.toLowerCase()} in this phase.`;
  } else if (symptoms.length) {
    cardNote = `Your body often mentions ${symptoms[0].label.toLowerCase()}.`;
  } else if (b.journalDays > 0) {
    cardNote = "You've kept words for yourself in this phase.";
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
    gentleInsight,
  };
}

export function usePhaseInsights(
  profile: DerivedProfile,
): Record<PhaseName, PhaseInsight> {
  // Start from the empty (no-data) shape so SSR and first client render match;
  // real data lands in the effect below.
  const [insights, setInsights] = useState<Record<PhaseName, PhaseInsight>>(() => {
    const out = {} as Record<PhaseName, PhaseInsight>;
    for (const phase of PHASES) out[phase] = buildInsight(phase, emptyBucket());
    return out;
  });
  useEffect(() => {
    const refresh = () => setInsights(computePhaseInsights(profile));
    refresh();
    EVENTS.forEach((e) => window.addEventListener(e, refresh));
    window.addEventListener("storage", refresh);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, refresh));
      window.removeEventListener("storage", refresh);
    };
  }, [profile]);
  return insights;
}
