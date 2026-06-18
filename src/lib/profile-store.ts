import { useEffect, useState } from "react";

const KEY = "bloom-onboarding";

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

function parseCycleLength(s?: string): number {
  switch (s) {
    case "21–24 days": return 22;
    case "25–28 days": return 28;
    case "29–32 days": return 30;
    case "33+ days": return 34;
    default: return DEFAULT_CYCLE;
  }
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
  const daysToNextPeriod = Math.max(0, cycleLengthDays - cycleDay + 1) % (cycleLengthDays + 1);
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
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setProfile(derive(readRaw()));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return profile;
}

export function displayName(p: { name?: string }, fallback = "friend"): string {
  const n = (p.name ?? "").trim();
  return n.length > 0 ? n : fallback;
}
