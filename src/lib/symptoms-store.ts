import { useEffect, useState, useCallback } from "react";
import { syncDailyLog } from "@/lib/daily-log-store";

const STORAGE_KEY = "bloom.symptoms.byDay.v1";
const LEGACY_KEY = "bloom-symptoms-today";
const EVENT = "bloom-symptoms-change";

export function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function readAll(): Record<string, string[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: Record<string, string[]> = raw ? JSON.parse(raw) : {};
    // one-time migration from the legacy single-day key
    const legacy = window.localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      try {
        const { date, symptoms } = JSON.parse(legacy) as {
          date: string;
          symptoms: string[];
        };
        if (date && Array.isArray(symptoms) && !parsed[date]) {
          parsed[date] = symptoms;
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        }
      } catch {
        /* ignore */
      }
      window.localStorage.removeItem(LEGACY_KEY);
    }
    return parsed;
  } catch {
    return {};
  }
}

export function getSymptomsFor(dateKey: string): string[] {
  return readAll()[dateKey] ?? [];
}

/** Local-only reset (e.g. on logout). Does not touch cloud data. */
export function clearLocalSymptoms() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
  window.localStorage.removeItem(LEGACY_KEY);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { dateKey: null, symptoms: [] } }));
}

export function setSymptomsFor(dateKey: string, symptoms: string[], sync = true) {
  if (typeof window === "undefined") return;
  const all = readAll();
  all[dateKey] = symptoms;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  window.dispatchEvent(
    new CustomEvent(EVENT, { detail: { dateKey, symptoms } }),
  );
  if (sync) void syncDailyLog(dateKey, { symptoms }, "symptoms");
}

export function useSymptomsFor(
  dateKey: string,
): [string[], (s: string[]) => void] {
  const [symptoms, setState] = useState<string[]>([]);

  useEffect(() => {
    setState(getSymptomsFor(dateKey));
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        dateKey: string;
        symptoms: string[];
      };
      if (detail?.dateKey === dateKey) setState(detail.symptoms);
      else if (detail?.dateKey === "*") setState(getSymptomsFor(dateKey));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setState(getSymptomsFor(dateKey));
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [dateKey]);

  const set = useCallback(
    (next: string[]) => {
      setSymptomsFor(dateKey, next);
    },
    [dateKey],
  );

  return [symptoms, set];
}

export function useTodaySymptoms() {
  return useSymptomsFor(todayKey());
}

// Back-compat helper for any module still importing the old function.
export function loadTodaysSymptoms(): string[] {
  return getSymptomsFor(todayKey());
}
