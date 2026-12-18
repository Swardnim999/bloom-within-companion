import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { reportSaveFailure, saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { getCachedUserId, getSessionState, isNetworkError } from "@/lib/session";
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

export const PENDING_PROFILE_KEY = (userId: string) => `bloom.profile.pending_sync.${userId}.v1`;
export const PENDING_ONBOARDING_KEY = (userId: string) =>
  `bloom.profile.pending_onboarding.${userId}.v1`;

type SerializedProfile = {
  name: string;
  dob?: string;
  lastPeriod?: string;
  cycleLength?: string;
  periodLength?: string;
  goals: string[];
  reminders?: "yes" | "not-now";
};

type PendingProfileRecord = {
  profile: SerializedProfile;
  updatedAt: number;
};

export function getPendingProfile(userId: string): Profile | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = window.localStorage.getItem(PENDING_PROFILE_KEY(userId));
    if (!raw) return null;
    const rec = JSON.parse(raw) as PendingProfileRecord;
    if (!rec || !rec.profile) return null;
    const p = rec.profile;
    return {
      name: p.name ?? "",
      dob: p.dob ? fromDateOnly(p.dob) : undefined,
      lastPeriod: p.lastPeriod ? fromDateOnly(p.lastPeriod) : undefined,
      cycleLength: p.cycleLength,
      periodLength: p.periodLength,
      goals: p.goals ?? [],
      reminders: p.reminders,
    };
  } catch {
    return null;
  }
}

export function setPendingProfile(userId: string, p: Profile, timestamp = Date.now()): boolean {
  if (typeof window === "undefined" || !userId) return false;
  try {
    const serialized: SerializedProfile = {
      name: p.name ?? "",
      dob: p.dob ? p.dob.toISOString() : undefined,
      lastPeriod: p.lastPeriod ? p.lastPeriod.toISOString() : undefined,
      cycleLength: p.cycleLength,
      periodLength: p.periodLength,
      goals: p.goals ?? [],
      reminders: p.reminders,
    };
    const rec: PendingProfileRecord = {
      profile: serialized,
      updatedAt: timestamp,
    };
    window.localStorage.setItem(PENDING_PROFILE_KEY(userId), JSON.stringify(rec));
    return true;
  } catch (err) {
    console.error("Failed to persist pending profile to localStorage:", err);
    return false;
  }
}

export function clearPendingProfile(userId: string, maxTimestamp?: number): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    if (maxTimestamp !== undefined) {
      const raw = window.localStorage.getItem(PENDING_PROFILE_KEY(userId));
      if (raw) {
        const rec = JSON.parse(raw) as PendingProfileRecord;
        if (rec && rec.updatedAt > maxTimestamp) {
          // A newer edit occurred while this save was in flight — keep it pending!
          return;
        }
      }
    }
    window.localStorage.removeItem(PENDING_PROFILE_KEY(userId));
  } catch { }
}

export function hasPendingProfile(userId: string): boolean {
  return getPendingProfile(userId) !== null;
}

export function getPendingOnboarding(userId: string): boolean | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = window.localStorage.getItem(PENDING_ONBOARDING_KEY(userId));
    if (!raw) return null;
    const rec = JSON.parse(raw);
    return typeof rec.value === "boolean" ? rec.value : null;
  } catch {
    return null;
  }
}

export function setPendingOnboarding(
  userId: string,
  value: boolean,
  timestamp = Date.now(),
): boolean {
  if (typeof window === "undefined" || !userId) return false;
  try {
    window.localStorage.setItem(
      PENDING_ONBOARDING_KEY(userId),
      JSON.stringify({ value, updatedAt: timestamp }),
    );
    return true;
  } catch (err) {
    console.error("Failed to persist pending onboarding to localStorage:", err);
    return false;
  }
}

export function clearPendingOnboarding(userId: string, maxTimestamp?: number): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    if (maxTimestamp !== undefined) {
      const raw = window.localStorage.getItem(PENDING_ONBOARDING_KEY(userId));
      if (raw) {
        const rec = JSON.parse(raw);
        if (rec && rec.updatedAt > maxTimestamp) {
          return;
        }
      }
    }
    window.localStorage.removeItem(PENDING_ONBOARDING_KEY(userId));
  } catch { }
}

export function hasPendingOnboarding(userId: string): boolean {
  return getPendingOnboarding(userId) !== null;
}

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
  const userId = await currentUserId();
  const timestamp = Date.now();
  if (userId) {
    const pendingRecorded = setPendingOnboarding(userId, true, timestamp);
    if (!pendingRecorded) {
      const failure = saveFailed(
        "error",
        "Storage quota exceeded. Unable to save onboarding state.",
      );
      reportSaveFailure("onboarding", failure);
      return failure;
    }
  }
  try {
    window.localStorage.setItem(DONE_KEY, "1");
    window.dispatchEvent(new Event(EVENT));
  } catch (err) {
    console.error("Failed to persist onboarding complete to localStorage:", err);
    if (userId) clearPendingOnboarding(userId, timestamp);
    const failure = saveFailed("error", "Storage quota exceeded. Unable to save onboarding state.");
    reportSaveFailure("onboarding", failure);
    return failure;
  }
  const result = await pushOnboardingCompleteToCloud(true, userId ?? undefined);
  if (result.ok && userId) {
    clearPendingOnboarding(userId, timestamp);
  } else if (!result.ok) {
    reportSaveFailure("onboarding", result);
  }
  return result;
}

export function clearOnboardingComplete() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DONE_KEY);
  } catch { }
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
  "Move gently with my cycle",
  "Nourish my body",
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
      dob: p.dob ? fromDateOnly(p.dob) : undefined,
      lastPeriod: p.lastPeriod ? fromDateOnly(p.lastPeriod) : undefined,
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

function writeLocal(p: Profile): boolean {
  if (typeof window === "undefined") return false;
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
    return true;
  } catch (err) {
    console.error("Failed to write profile to localStorage:", err);
    return false;
  }
}

export type SaveProfileOptions = {
  /** Roll back optimistic local cache/pending writes if cloud persistence fails. */
  rollbackOnFailure?: boolean;
};

/**
 * Saves the profile locally (so nothing the user typed is ever lost) and
 * confirms the backend write. Callers should only show success / navigate
 * away when the returned result is ok.
 */
export async function saveProfile(
  p: Profile,
  options?: SaveProfileOptions,
): Promise<SaveResult> {
  const previous = readProfile();
  const hadRawBefore =
    typeof window !== "undefined" && window.localStorage.getItem(KEY) !== null;

  const written = writeLocal(p);
  if (!written) {
    const failure = saveFailed("error", "Storage quota exceeded. Unable to save profile.");
    reportSaveFailure("profile", failure);
    return failure;
  }

  const userId = await currentUserId();
  const previousPendingRaw =
    typeof window !== "undefined" && userId
      ? window.localStorage.getItem(PENDING_PROFILE_KEY(userId))
      : null;

  const restorePreviousState = () => {
    if (typeof window === "undefined") return;
    if (hadRawBefore) {
      writeLocal(previous);
    } else {
      try {
        window.localStorage.removeItem(KEY);
        window.dispatchEvent(new Event(EVENT));
      } catch {
        /* ignore */
      }
    }
    if (userId) {
      try {
        if (previousPendingRaw !== null) {
          window.localStorage.setItem(PENDING_PROFILE_KEY(userId), previousPendingRaw);
        } else {
          window.localStorage.removeItem(PENDING_PROFILE_KEY(userId));
        }
      } catch {
        /* ignore */
      }
    }
  };

  const timestamp = Date.now();
  if (userId) {
    const pendingRecorded = setPendingProfile(userId, p, timestamp);
    if (!pendingRecorded) {
      restorePreviousState();
      const failure = saveFailed("error", "Storage quota exceeded. Unable to queue profile.");
      reportSaveFailure("profile", failure);
      return failure;
    }
  }
  const result = await pushProfileToCloud(p, userId ?? undefined);
  if (result.ok) {
    if (userId) clearPendingProfile(userId, timestamp);
  } else {
    if (options?.rollbackOnFailure) {
      restorePreviousState();
    }
    reportSaveFailure("profile", result);
  }
  return result;
}

export function clearProfile(userId?: string | null) {
  // Local cache only — cloud profile and account-scoped pending outboxes persist across sessions.
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(DONE_KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch { }
}

const MS_PER_DAY = 86_400_000;

/**
 * Computes exact signed integer calendar-day difference (`date - anchor`)
 * using UTC calendar coordinates so daylight-saving transitions never cause 1-day drift.
 */
export function calendarDayDiff(date: Date, anchor: Date): number {
  const utcDate = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const utcAnchor = Date.UTC(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  const diff = Math.round((utcDate - utcAnchor) / MS_PER_DAY);
  return diff === 0 ? 0 : diff;
}

export function toDateOnly(d?: Date): string | null {
  if (!d) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function fromDateOnly(s: string | null | undefined): Date | undefined {
  if (!s) return undefined;
  const trimmed = s.trim();
  const dateOnlyMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const y = parseInt(dateOnlyMatch[1], 10);
    const m = parseInt(dateOnlyMatch[2], 10);
    const d = parseInt(dateOnlyMatch[3], 10);
    if (!y || m < 1 || m > 12 || d < 1 || d > 31) return undefined;
    // Construct local calendar date rather than UTC midnight.
    const parsed = new Date(y, m - 1, d);
    if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) {
      return undefined;
    }
    return parsed;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? undefined : dt;
}

export async function pushProfileToCloud(p: Profile, targetUserId?: string): Promise<SaveResult> {
  const startTime = Date.now();
  try {
    const activeUserId = await currentUserId();
    if (!activeUserId) {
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
    if (targetUserId && targetUserId !== activeUserId) {
      return saveFailed("auth", "User session changed during sync");
    }
    const userId = targetUserId || activeUserId;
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

export async function pushOnboardingCompleteToCloud(
  value: boolean,
  targetUserId?: string,
): Promise<SaveResult> {
  const startTime = Date.now();
  try {
    const activeUserId = await currentUserId();
    if (!activeUserId) {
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
    if (targetUserId && targetUserId !== activeUserId) {
      return saveFailed("auth", "User session changed during sync");
    }
    const userId = targetUserId || activeUserId;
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

let isSyncingProfile = false;

/**
 * Asynchronously synchronizes any pending local profile or onboarding changes to Supabase.
 * Single-flight protected and race-safe.
 */
export async function syncPendingProfileToCloud(targetUserId?: string): Promise<SaveResult> {
  if (isSyncingProfile) return saveOk;
  isSyncingProfile = true;
  try {
    const userId = targetUserId || (await currentUserId());
    if (!userId) return saveOk;

    // In-flight race guard
    const activeId = await currentUserId();
    if (activeId !== userId) return saveOk;

    const pending = getPendingProfile(userId);
    let profileResult: SaveResult = saveOk;
    if (pending) {
      const pendingRaw = window.localStorage.getItem(PENDING_PROFILE_KEY(userId));
      const recordTimestamp = pendingRaw
        ? (JSON.parse(pendingRaw) as PendingProfileRecord)?.updatedAt
        : undefined;
      profileResult = await pushProfileToCloud(pending, userId);
      if (profileResult.ok) {
        clearPendingProfile(userId, recordTimestamp);
      }
    }

    const pendingOnboarding = getPendingOnboarding(userId);
    if (pendingOnboarding !== null) {
      const pendingOnboardingRaw = window.localStorage.getItem(PENDING_ONBOARDING_KEY(userId));
      const onboardingTimestamp = pendingOnboardingRaw
        ? JSON.parse(pendingOnboardingRaw)?.updatedAt
        : undefined;
      const onboardingResult = await pushOnboardingCompleteToCloud(pendingOnboarding, userId);
      if (onboardingResult.ok) {
        clearPendingOnboarding(userId, onboardingTimestamp);
      }
    }

    return profileResult;
  } finally {
    isSyncingProfile = false;
  }
}

/**
 * Pull the signed-in user's profile from Supabase, hydrate localStorage,
 * and return whether onboarding has been completed in the cloud.
 *
 * Conflict-Safe Guarantees:
 * - If local pending changes exist for this user, cloud data will NEVER overwrite them.
 * - Triggers an asynchronous push of pending changes instead of clobbering.
 * - Failed reads never wipe or corrupt existing valid local state.
 */
export type HydrateProfileResult = {
  status:
  | "hydrated"
  | "not_found"
  | "offline"
  | "error"
  | "unauthenticated"
  | "session_changed";
  found: boolean;
  onboardingComplete: boolean;
  error?: string;
};

/**
 * Pull the signed-in user's profile from Supabase, hydrate localStorage,
 * and distinguish genuine new accounts ("not_found") from transient failures ("offline" | "error").
 *
 * Conflict-Safe Guarantees:
 * - If local pending changes exist for this user, cloud data will NEVER overwrite them.
 * - Triggers an asynchronous push of pending changes instead of clobbering.
 * - Failed reads never wipe or corrupt existing valid local state or fabricate profile records.
 */
export async function hydrateProfileFromCloud(): Promise<HydrateProfileResult> {
  if (typeof window === "undefined") {
    return { status: "unauthenticated", found: false, onboardingComplete: false };
  }
  const startTime = Date.now();
  try {
    const userId = await currentUserId();
    if (!userId) {
      return { status: "unauthenticated", found: false, onboardingComplete: false };
    }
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
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "profile",
        action: "read",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return {
        status: isOfflineStatus ? "offline" : "error",
        found: false,
        onboardingComplete: false,
        error: error.message || "Unable to load profile",
      };
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "read",
      status: "success",
      latencyBucket,
    });

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await currentUserId();
    if (currentId !== userId) {
      return { status: "session_changed", found: false, onboardingComplete: false };
    }

    if (!data) {
      const isOnboardingPending = hasPendingOnboarding(userId);
      if (isOnboardingPending || hasPendingProfile(userId)) {
        void syncPendingProfileToCloud(userId);
      }
      return {
        status: "not_found",
        found: false,
        onboardingComplete: isOnboardingPending ? isOnboardingComplete() : false,
      };
    }

    // Conflict-safe reconciliation:
    // If user has pending local edits, DO NOT replace them with stale cloud data.
    const isProfilePending = hasPendingProfile(userId);
    if (isProfilePending) {
      void syncPendingProfileToCloud(userId);
    } else {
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
    }

    const isOnboardingPending = hasPendingOnboarding(userId);
    if (isOnboardingPending) {
      void syncPendingProfileToCloud(userId);
    } else {
      if (data.onboarding_complete) {
        window.localStorage.setItem(DONE_KEY, "1");
      } else {
        window.localStorage.removeItem(DONE_KEY);
      }
    }
    window.dispatchEvent(new Event(EVENT));
    return {
      status: "hydrated",
      found: true,
      onboardingComplete: isOnboardingPending ? isOnboardingComplete() : !!data.onboarding_complete,
    };
  } catch (e) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "profile",
      action: "read",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    return {
      status: isOfflineStatus ? "offline" : "error",
      found: false,
      onboardingComplete: false,
      error: e instanceof Error ? e.message : "Unable to load profile",
    };
  }
}

/**
 * Fetches authoritative profile data from cloud for data export, merging any unsynced
 * local pending profile edits while aborting cleanly on user switch or network error.
 */
export async function fetchProfileForExport(userId: string): Promise<Profile> {
  const currentCachedId = getCachedUserId();
  if (currentCachedId && currentCachedId !== userId) {
    throw new Error("Active user session changed during export profile retrieval.");
  }
  const activeId = await currentUserId();
  if (activeId && activeId !== userId) {
    throw new Error("Active user session changed during export profile retrieval.");
  }

  let query = supabase
    .from("profiles")
    .select("name, dob, last_period, cycle_length, period_length, goals, reminders")
    .eq("user_id", userId);

  if (typeof (query as unknown as { order?: unknown }).order === "function") {
    query = (
      query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }
    ).order("user_id", { ascending: true });
  }

  const { data, error } = await query.limit(1);
  if (error) {
    throw new Error(`Failed to retrieve cloud profile for export: ${error.message}`);
  }

  const recheckId = await currentUserId();
  if (recheckId && recheckId !== userId) {
    throw new Error("Active user session changed during export profile retrieval.");
  }

  const pending = getPendingProfile(userId);
  if (pending) {
    return pending;
  }

  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  const row = rows.find(
    (r) =>
      r &&
      ("name" in r || "cycle_length" in r || "period_length" in r || "last_period" in r || "goals" in r),
  );

  if (row) {
    return {
      name: typeof row.name === "string" ? row.name : "",
      dob: fromDateOnly(typeof row.dob === "string" ? row.dob : null),
      lastPeriod: fromDateOnly(typeof row.last_period === "string" ? row.last_period : null),
      cycleLength: typeof row.cycle_length === "string" ? row.cycle_length : undefined,
      periodLength: typeof row.period_length === "string" ? row.period_length : undefined,
      goals: Array.isArray(row.goals)
        ? row.goals.filter((g): g is string => typeof g === "string")
        : [],
      reminders:
        row.reminders === "yes" || row.reminders === "not-now" ? row.reminders : undefined,
    };
  }

  return readProfile();
}

export function derive(p: Profile | null, referenceDate: Date = new Date()): DerivedProfile {
  const base: Profile = p ?? { name: "", goals: [] };
  const cycleLengthDays = parseCycleLength(base.cycleLength);
  const periodLengthDays = parsePeriodLength(base.periodLength);
  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
  );
  let cycleDay = 1;
  let nextPeriodDate = new Date(today);
  if (base.lastPeriod) {
    const lp = new Date(
      base.lastPeriod.getFullYear(),
      base.lastPeriod.getMonth(),
      base.lastPeriod.getDate(),
    );
    const diff = calendarDayDiff(today, lp);
    const positive = ((diff % cycleLengthDays) + cycleLengthDays) % cycleLengthDays;
    cycleDay = positive + 1;
    const cyclesPassed = Math.floor(diff / cycleLengthDays) + 1;
    nextPeriodDate = new Date(
      lp.getFullYear(),
      lp.getMonth(),
      lp.getDate() + cyclesPassed * cycleLengthDays,
    );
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
