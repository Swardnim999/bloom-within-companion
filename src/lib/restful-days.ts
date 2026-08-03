import { useEffect, useState } from "react";

/**
 * Restful days.
 *
 * Derived entirely from data the app already stores (daily logs mirrored from
 * `daily_logs` plus journal entries). No placeholder days are ever produced.
 *
 * A day is restful when a check-in exists for that day AND at least two of:
 *  - mood is calm / tender / reflective
 *  - one or more gentle wellness activities were selected
 *  - a journal entry was written that day
 *  - water intake was 6+ glasses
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
];

export const RESTFUL_MOODS = ["calm", "tender", "reflective"];

export const GENTLE_WELLNESS = [
  "restful sleep",
  "warm bath",
  "mindful breath",
  "gentle movement",
  "time outdoors",
  "nourished",
];

export const RESTFUL_EXPLANATION =
  "A restful day is one where you intentionally cared for yourself through gentle habits, movement, nourishment, reflection, or rest.";

export type RestfulDay = {
  dayStart: number;
  date: string;
  note: string;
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

function relativeDayLabel(dayStart: number): string {
  const today = startOfDay(new Date());
  const diff = Math.round((today - dayStart) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return `${diff} days ago`;
  return new Date(dayStart).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function computeRestfulDays(windowDays = 30): RestfulDay[] {
  if (typeof window === "undefined") return [];

  const moods = read<Record<string, string>>(MOOD_KEY, {});
  const symptoms = read<Record<string, string[]>>(SYMPTOMS_KEY, {});
  const water = read<Record<string, number>>(WATER_KEY, {});
  const notes = read<Record<string, string>>(NOTES_KEY, {});
  const journal = read<{ createdAt: number }[]>(JOURNAL_KEY, []);

  const journalDays = new Set<string>();
  for (const entry of journal) {
    if (entry?.createdAt) journalDays.add(dayKeyOf(entry.createdAt));
  }

  const today = startOfDay(new Date());
  const out: RestfulDay[] = [];

  for (let i = 0; i < windowDays; i++) {
    const dayStart = today - i * 86400000;
    const key = dayKeyOf(dayStart);

    const mood = moods[key] ?? null;
    const daySymptoms = symptoms[key] ?? [];
    const glasses = water[key] ?? 0;
    const note = notes[key] ?? "";
    const journaled = journalDays.has(key);

    const hasCheckIn =
      Boolean(mood) || daySymptoms.length > 0 || glasses > 0 || note.trim().length > 0 || journaled;
    if (!hasCheckIn) continue;

    const restfulMood = mood ? RESTFUL_MOODS.includes(mood.toLowerCase()) : false;
    const gentle = daySymptoms.filter((s) => GENTLE_WELLNESS.includes(s.toLowerCase()));
    const hydrated = glasses >= 6;

    const score =
      (restfulMood ? 1 : 0) + (gentle.length ? 1 : 0) + (journaled ? 1 : 0) + (hydrated ? 1 : 0);
    if (score < 2) continue;

    const parts: string[] = [];
    if (restfulMood && mood) parts.push(titleCase(mood));
    if (hydrated) parts.push("Hydrated");
    parts.push(...gentle.map(titleCase));
    if (journaled) parts.push("Journaled");

    out.push({
      dayStart,
      date: relativeDayLabel(dayStart),
      note: parts.join(" • "),
    });
  }

  return out;
}

export function useRestfulDays(windowDays = 30): RestfulDay[] {
  const [days, setDays] = useState<RestfulDay[]>([]);
  useEffect(() => {
    const refresh = () => setDays(computeRestfulDays(windowDays));
    refresh();
    EVENTS.forEach((e) => window.addEventListener(e, refresh));
    window.addEventListener("storage", refresh);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, refresh));
      window.removeEventListener("storage", refresh);
    };
  }, [windowDays]);
  return days;
}
