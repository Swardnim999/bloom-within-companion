import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { reportSaveFailure, saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { getSessionState, isNetworkError } from "@/lib/session";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";

async function noUserFailure() {
  const state = await getSessionState();
  return state.status === "offline"
    ? saveFailed("offline", "You're offline")
    : saveFailed("auth", "Not signed in");
}

async function currentUserId(): Promise<string | null> {
  const state = await getSessionState();
  return state.status === "authenticated" ? state.userId : null;
}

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

export async function markOnboardingComplete(): Promise<SaveResult> {
  if (typeof window === "undefined") return saveOk;
  try {
    window.localStorage.setItem(DONE_KEY, "1");
    window.dispatchEvent(new Event(EVENT));
  } catch {}
  return pushOnboardingCompleteToCloud(true);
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
    case "21–24 days":
      return 22;
    case "25–28 days":
      return 28;
    case "29–32 days":
      return 30;
    case "33+ days":
      return 34;
    default:
      return DEFAULT_CYCLE;
  }
}

export function formatCycleLength(n: number): string {
  return `${n} days`;
}

function parsePeriodLength(s?: string): number {
  switch (s) {
    case "2–3 days":
      return 3;
    case "4–5 days":
      return 5;
    case "6–7 days":
      return 7;
    case "8+ days":
      return 8;
    default:
      return DEFAULT_PERIOD;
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

function writeLocal(p: Profile) {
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

/**
 * Saves the profile locally (so nothing the user typed is ever lost) and
 * confirms the backend write. Callers should only show success / navigate
 * away when the returned result is ok.
 */
export async function saveProfile(p: Profile): Promise<SaveResult> {
  writeLocal(p);
  const result = await pushProfileToCloud(p);
  if (!result.ok) reportSaveFailure("profile", result);
  return result;
}

export function clearProfile() {
  // Local cache only — cloud profile persists across sessions.
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(DONE_KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch {}
}

function toDateOnly(d?: Date): string | null {
  if (!d) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fromDateOnly(s: string | null): Date | undefined {
  if (!s) return undefined;
  // Treat as local date, not UTC midnight
  const [y, m, d] = s.split("-").map((n) => parseInt(n, 10));
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

export async function pushProfileToCloud(p: Profile): Promise<SaveResult> {
  const startTime = Date.now();
  try {
    const userId = await currentUserId();
    if (!userId) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "profile",
        action: "write",
        status: "offline",
        latencyBucket: "<100ms",
        failureCategory: "auth_error",
      });
      return noUserFailure();
    }
    const { error } = await supabase.from("profiles").upsert(
      {
        user_id: userId,
        name: p.name ?? "",
        dob: toDateOnly(p.dob),
        last_period: toDateOnly(p.lastPeriod),
        cycle_length: p.cycleLength ?? null,
        period_length: p.periodLength ?? null,
        goals: p.goals ?? [],
        reminders: p.reminders ?? null,
      },
      { onConflict: "user_id" },
    );
    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "profile",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (e) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    return isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", e instanceof Error ? e.message : "Unknown error");
  }
}

export async function pushOnboardingCompleteToCloud(value: boolean): Promise<SaveResult> {
  const startTime = Date.now();
  try {
    const userId = await currentUserId();
    if (!userId) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "profile",
        action: "write",
        status: "offline",
        latencyBucket: "<100ms",
        failureCategory: "auth_error",
      });
      return noUserFailure();
    }
    const { error } = await supabase
      .from("profiles")
      .upsert({ user_id: userId, onboarding_complete: value }, { onConflict: "user_id" });
    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "profile",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (e) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    return isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", e instanceof Error ? e.message : "Unknown error");
  }
}

/**
 * Pull the signed-in user's profile from Supabase, hydrate localStorage,
 * and return whether onboarding has been completed in the cloud.
 */
export async function hydrateProfileFromCloud(): Promise<{
  found: boolean;
  onboardingComplete: boolean;
}> {
  if (typeof window === "undefined") return { found: false, onboardingComplete: false };
  const startTime = Date.now();
  try {
    const userId = await currentUserId();
    if (!userId) return { found: false, onboardingComplete: false };
    const { data, error } = await supabase
      .from("profiles")
      .select(
        "name, dob, last_period, cycle_length, period_length, goals, reminders, onboarding_complete",
      )
      .eq("user_id", userId)
      .maybeSingle();

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "profile",
        action: "read",
        status: isNetworkError(error) ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return { found: false, onboardingComplete: false };
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) return { found: false, onboardingComplete: false };

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await currentUserId();
    if (currentId !== userId) return { found: false, onboardingComplete: false };

    const profile: Profile = {
      name: data.name ?? "",
      dob: fromDateOnly(data.dob),
      lastPeriod: fromDateOnly(data.last_period),
      cycleLength: data.cycle_length ?? undefined,
      periodLength: data.period_length ?? undefined,
      goals: data.goals ?? [],
      reminders: (data.reminders as "yes" | "not-now" | null) ?? undefined,
    };
    writeLocal(profile);
    if (data.onboarding_complete) {
      window.localStorage.setItem(DONE_KEY, "1");
    } else {
      window.localStorage.removeItem(DONE_KEY);
    }
    window.dispatchEvent(new Event(EVENT));
    return { found: true, onboardingComplete: !!data.onboarding_complete };
  } catch (e) {
    const durationMs = Date.now() - startTime;
    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "read",
      status: isNetworkError(e) ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    return { found: false, onboardingComplete: false };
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
