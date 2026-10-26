import { useEffect, useState, useCallback } from "react";
import { syncDailyLog } from "@/lib/daily-log-store";
import { emitMoodLogged } from "@/lib/companion/events";

const STORAGE_KEY = "bloom.mood.byDay.v1";
const EVENT = "bloom-mood-change";

export const MOOD_KEYS = [
  "blooming",
  "radiant",
  "calm",
  "tender",
  "reflective",
  "heavy",
  "low",
] as const;

export type MoodKey = (typeof MOOD_KEYS)[number];

export function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function moodToLabel(key: string | null): string {
  if (!key) return "";
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function labelToMood(label: string | null): MoodKey | null {
  if (!label) return null;
  const k = label.toLowerCase();
  return (MOOD_KEYS as readonly string[]).includes(k) ? (k as MoodKey) : null;
}

function readAll(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getAllMoods(): Record<string, string> {
  return readAll();
}

export function getMoodFor(dateKey: string): string | null {
  const all = readAll();
  return all[dateKey] ?? null;
}

/** Local-only reset (e.g. on logout). Does not touch cloud data. */
export function clearLocalMoods() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { dateKey: "*", mood: null } }));
}

export function setMoodFor(dateKey: string, mood: string | null, sync = true) {
  if (typeof window === "undefined") return;
  const all = readAll();
  if (mood) {
    all[dateKey] = mood;
    emitMoodLogged(mood, dateKey);
  } else {
    delete all[dateKey];
  }
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { dateKey, mood } }));
  try {
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
  } catch {
    /* ignore */
  }
  if (sync) void syncDailyLog(dateKey, { mood }, "mood");
}

export function useMoodFor(dateKey: string): [string | null, (m: string | null) => void] {
  const [mood, setMoodState] = useState<string | null>(() =>
    typeof window !== "undefined" ? getMoodFor(dateKey) : null,
  );

  useEffect(() => {
    setMoodState(getMoodFor(dateKey));
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { dateKey: string; mood: string | null };
      if (detail?.dateKey === dateKey) setMoodState(detail.mood);
      else if (detail?.dateKey === "*") setMoodState(getMoodFor(dateKey));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setMoodState(getMoodFor(dateKey));
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [dateKey]);

  const set = useCallback(
    (m: string | null) => {
      setMoodFor(dateKey, m);
    },
    [dateKey],
  );

  return [mood, set];
}

export function useTodayMood() {
  return useMoodFor(todayKey());
}
