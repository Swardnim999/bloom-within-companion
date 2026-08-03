import { useEffect, useState } from "react";
import { categorizeSymptom } from "@/lib/symptom-catalog";

/**
 * Self-care timeline.
 *
 * Derives real wellness events from data the app already stores:
 * journal entries (bloom.journal.entries.v1) and daily logs
 * (mood / symptoms / water / period caches, mirrored from `daily_logs`).
 * No placeholder or fictional entries are ever produced.
 */

const JOURNAL_KEY = "bloom.journal.entries.v1";
const MOOD_KEY = "bloom.mood.byDay.v1";
const SYMPTOMS_KEY = "bloom.symptoms.byDay.v1";
const WATER_KEY = "bloom.water.byDay.v1";
const PERIOD_KEY = "bloom.onPeriod.byDay.v1";

const EVENTS = [
  "bloom-journal-change",
  "bloom-mood-change",
  "bloom-symptoms-change",
  "bloom-water-change",
  "bloom-period-change",
  "bloom-notes-change",
];

export type TimelineIcon =
  | "journal"
  | "wellness"
  | "water"
  | "mood"
  | "symptoms"
  | "period";

export type TimelineEvent = {
  id: string;
  icon: TimelineIcon;
  text: string;
  time: string;
  ts: number;
};

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    return JSON.parse(window.localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function parseDateKey(key: string): Date | null {
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function relativeDayLabel(dayStart: number): string {
  const today = startOfDay(new Date());
  const diff = Math.round((today - dayStart) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return `${diff} days ago`;
  if (diff < 14) return "Last week";
  return new Date(dayStart).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function listToSentence(items: string[]): string {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

export function buildSelfCareTimeline(limit = 24): TimelineEvent[] {
  if (typeof window === "undefined") return [];

  const journal = read<{ id: string; createdAt: number; mood: string | null }[]>(
    JOURNAL_KEY,
    [],
  );
  const moods = read<Record<string, string>>(MOOD_KEY, {});
  const symptoms = read<Record<string, string[]>>(SYMPTOMS_KEY, {});
  const water = read<Record<string, number>>(WATER_KEY, {});
  const periods = read<Record<string, boolean>>(PERIOD_KEY, {});

  // day start -> events (kept in chronological order within the day)
  const byDay = new Map<number, TimelineEvent[]>();
  const push = (dayStart: number, order: number, ev: Omit<TimelineEvent, "time" | "ts">) => {
    const list = byDay.get(dayStart) ?? [];
    list.push({ ...ev, time: relativeDayLabel(dayStart), ts: dayStart + order });
    byDay.set(dayStart, list);
  };

  for (const [key, mood] of Object.entries(moods)) {
    const d = parseDateKey(key);
    if (!d || !mood) continue;
    push(startOfDay(d), 1, {
      id: `mood-${key}`,
      icon: "mood",
      text: `Checked in feeling ${mood.toLowerCase()}`,
    });
  }

  for (const [key, list] of Object.entries(symptoms)) {
    const d = parseDateKey(key);
    if (!d || !list?.length) continue;
    const dayStart = startOfDay(d);
    const wellness = list.filter((s) => categorizeSymptom(s) === "wellness");
    const others = list.filter((s) => categorizeSymptom(s) !== "wellness");
    if (wellness.length) {
      push(dayStart, 2, {
        id: `wellness-${key}`,
        icon: "wellness",
        text: titleCase(listToSentence(wellness)),
      });
    }
    if (others.length) {
      push(dayStart, 3, {
        id: `symptoms-${key}`,
        icon: "symptoms",
        text: `Noticed ${listToSentence(others)}`,
      });
    }
  }

  for (const [key, glasses] of Object.entries(water)) {
    const d = parseDateKey(key);
    if (!d || !glasses || glasses <= 0) continue;
    push(startOfDay(d), 4, {
      id: `water-${key}`,
      icon: "water",
      text: `Drank ${glasses} ${glasses === 1 ? "glass" : "glasses"} of water`,
    });
  }

  for (const [key, on] of Object.entries(periods)) {
    const d = parseDateKey(key);
    if (!d || !on) continue;
    const dayStart = startOfDay(d);
    const prev = new Date(dayStart - 86400000);
    const prevKey = `${prev.getFullYear()}-${prev.getMonth() + 1}-${prev.getDate()}`;
    if (periods[prevKey]) continue; // only the first day of a run
    push(dayStart, 0, {
      id: `period-${key}`,
      icon: "period",
      text: "Your period began",
    });
  }

  for (const entry of journal) {
    if (!entry?.createdAt) continue;
    const d = new Date(entry.createdAt);
    const dayStart = startOfDay(d);
    const list = byDay.get(dayStart) ?? [];
    list.push({
      id: `journal-${entry.id}`,
      icon: "journal",
      text: entry.mood ? `Journaled — feeling ${entry.mood.toLowerCase()}` : "Wrote a journal entry",
      time: relativeDayLabel(dayStart),
      ts: entry.createdAt,
    });
    byDay.set(dayStart, list);
  }

  const days = [...byDay.keys()].sort((a, b) => b - a);
  const out: TimelineEvent[] = [];
  for (const day of days) {
    const list = (byDay.get(day) ?? []).sort((a, b) => a.ts - b.ts);
    out.push(...list);
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

export function useSelfCareTimeline(limit = 24): TimelineEvent[] {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  useEffect(() => {
    const refresh = () => setEvents(buildSelfCareTimeline(limit));
    refresh();
    const onStorage = () => refresh();
    EVENTS.forEach((e) => window.addEventListener(e, refresh));
    window.addEventListener("storage", onStorage);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, refresh));
      window.removeEventListener("storage", onStorage);
    };
  }, [limit]);
  return events;
}

export function countTodaySelfCareCheckIns(): number {
  if (typeof window === "undefined") return 0;
  const today = startOfDay(new Date());
  return buildSelfCareTimeline(1000).filter((ev) => startOfDay(new Date(ev.ts)) === today).length;
}

export function useTodaySelfCareCheckIns(): number {
  const [count, setCount] = useState<number>(0);
  useEffect(() => {
    const refresh = () => setCount(countTodaySelfCareCheckIns());
    refresh();
    const onStorage = () => refresh();
    EVENTS.forEach((e) => window.addEventListener(e, refresh));
    window.addEventListener("storage", onStorage);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, refresh));
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return count;
}

