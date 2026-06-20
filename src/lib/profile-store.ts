import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

const KEY = "bloom-onboarding";
const DONE_KEY = "bloom-onboarding-complete";
const EVENT = "bloom-profile-updated";

export function isOnboardingComplete(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markOnboardingComplete() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DONE_KEY, "1");
    window.dispatchEvent(new Event(EVENT));
  } catch {}
  void pushOnboardingCompleteToCloud(true);
}

export function clearOnboardingComplete() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DONE_KEY);
  } catch {}
}

export type Profile = {
  name: string;
  dob?: Date;
  lastPeriod?: Date;
  cycleLength?: string;
  periodLength?: string;
  goals: string[];
  reminders?: "yes" | "not-now";
};

export type DerivedProfile = Profile & {
  cycleLengthDays: number;
  periodLengthDays: number;
  cycleDay: number;
  daysToNextPeriod: number;
  nextPeriodDate: Date;
};

const DEFAULT_CYCLE = 28;
const DEFAULT_PERIOD = 5;

export const CYCLE_MIN = 21;
export const CYCLE_MAX = 45;
export const CYCLE_DEFAULT = DEFAULT_CYCLE;

export const PERIOD_OPTIONS = ["2–3 days", "4–5 days", "6–7 days", "8+ days"];
export const GOAL_OPTIONS = [
  "Track my cycle",
  "Understand my moods",
  "Build self-care habits",
  "Journal more often",
  "Learn body patterns",
];

function parseCycleLength(s?: string): number {
  if (!s) return DEFAULT_CYCLE;
  // New format: a numeric string of days, e.g. "28" or "28 days"
  const m = s.match(/\d+/);
  if (m) {
    const n = parseInt(m[0], 10);
    if (!isNaN(n) && n >= CYCLE_MIN && n <= CYCLE_MAX) return n;
  }
  // Legacy buckets
  switch (s) {
    case "21–24 days": return 22;
    case "25–28 days": return 28;
    case "29–32 days": return 30;
    case "33+ days": return 34;
    default: return DEFAULT_CYCLE;
  }
}

export function formatCycleLength(n: number): string {
  return `${n} days`;
}


function parsePeriodLength(s?: string): number {
  switch (s) {
    case "2–3 days": return 3;
    case "4–5 days": return 5;
    case "6–7 days": return 7;
    case "8+ days": return 8;
    default: return DEFAULT_PERIOD;
  }
}

function readRaw(): Profile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return {
      name: p.name ?? "",
      dob: p.dob ? new Date(p.dob) : undefined,
      lastPeriod: p.lastPeriod ? new Date(p.lastPeriod) : undefined,
      cycleLength: p.cycleLength,
      periodLength: p.periodLength,
      goals: p.goals ?? [],
      reminders: p.reminders,
    };
  } catch {
    return null;
  }
}

export function readProfile(): Profile {
  return readRaw() ?? { name: "", goals: [] };
}

export function saveProfile(p: Profile) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        ...p,
        dob: p.dob ? p.dob.toISOString() : undefined,
        lastPeriod: p.lastPeriod ? p.lastPeriod.toISOString() : undefined,
      }),
    );
    window.dispatchEvent(new Event(EVENT));
  } catch {}
}

export function clearProfile() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(DONE_KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch {}
}

export function derive(p: Profile | null): DerivedProfile {
  const base: Profile = p ?? { name: "", goals: [] };
  const cycleLengthDays = parseCycleLength(base.cycleLength);
  const periodLengthDays = parsePeriodLength(base.periodLength);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let cycleDay = 1;
  let nextPeriodDate = new Date(today);
  if (base.lastPeriod) {
    const lp = new Date(base.lastPeriod);
    lp.setHours(0, 0, 0, 0);
    const diff = Math.floor((today.getTime() - lp.getTime()) / 86400000);
    const positive = ((diff % cycleLengthDays) + cycleLengthDays) % cycleLengthDays;
    cycleDay = positive + 1;
    nextPeriodDate = new Date(lp);
    const cyclesPassed = Math.floor(diff / cycleLengthDays) + 1;
    nextPeriodDate.setDate(lp.getDate() + cyclesPassed * cycleLengthDays);
  }
  return {
    ...base,
    cycleLengthDays,
    periodLengthDays,
    cycleDay,
    daysToNextPeriod: base.lastPeriod ? cycleLengthDays - cycleDay : 0,
    nextPeriodDate,
  };
}

export function useProfile(): DerivedProfile {
  const [profile, setProfile] = useState<DerivedProfile>(() => derive(readRaw()));
  useEffect(() => {
    setProfile(derive(readRaw()));
    const refresh = () => setProfile(derive(readRaw()));
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(EVENT, refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(EVENT, refresh);
    };
  }, []);
  return profile;
}

export function displayName(p: { name?: string }, fallback = "friend"): string {
  const n = (p.name ?? "").trim();
  return n.length > 0 ? n : fallback;
}
