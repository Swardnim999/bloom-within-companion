import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { reportSaveFailure, saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { getCurrentUserId, getSessionState, isNetworkError } from "@/lib/session";
import { emitHydrationLogged, emitPeriodStarted, emitPeriodEnded } from "@/lib/companion/events";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";

/**
 * Daily log persistence.
 *
 * One row per (user_id, log_date) in the `daily_logs` table holds the
 * day's mood, symptoms, notes, and period flag. Each individual store
 * (mood, symptoms, notes/on-period) keeps a localStorage cache for snappy
 * reads and offline edits, and writes-through to Supabase here.
 */

const NOTES_KEY = "bloom.notes.byDay.v1";
const PERIOD_KEY = "bloom.onPeriod.byDay.v1";
const WATER_KEY = "bloom.water.byDay.v1";
const NOTES_EVENT = "bloom-notes-change";
const PERIOD_EVENT = "bloom-period-change";
const WATER_EVENT = "bloom-water-change";
// Mirrors keys defined in mood-store / symptoms-store. Kept in sync here so
// hydration can write straight to those caches without circular imports.
const MOOD_KEY = "bloom.mood.byDay.v1";
const MOOD_EVENT = "bloom-mood-change";
const SYMPTOMS_KEY = "bloom.symptoms.byDay.v1";
const SYMPTOMS_EVENT = "bloom-symptoms-change";

export function dateKeyToISO(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function isoToDateKey(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${y}-${m}-${d}`;
}

async function getUserId(): Promise<string | null> {
  return getCurrentUserId();
}

async function noUserFailure() {
  const state = await getSessionState();
  return state.status === "offline"
    ? saveFailed("offline", "You're offline")
    : saveFailed("auth", "You need to be signed in to save your check-in.");
}

/* ─── notes ──────────────────────────────────────────────────────────── */

function readNotesAll(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(NOTES_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getAllDailyNotes(): Record<string, string> {
  return readNotesAll();
}

export function getNotesFor(dateKey: string): string {
  return readNotesAll()[dateKey] ?? "";
}

export function setNotesFor(dateKey: string, note: string, sync = true) {
  if (typeof window === "undefined") return;
  const all = readNotesAll();
  if (note) all[dateKey] = note;
  else delete all[dateKey];
  window.localStorage.setItem(NOTES_KEY, JSON.stringify(all));
  window.dispatchEvent(new CustomEvent(NOTES_EVENT, { detail: { dateKey, note } }));
  if (sync) void syncDailyLog(dateKey, { notes: note }, "note");
}

/* ─── period flag ────────────────────────────────────────────────────── */

function readPeriodAll(): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(PERIOD_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getAllDailyOnPeriod(): Record<string, boolean> {
  return readPeriodAll();
}

export function getOnPeriodFor(dateKey: string): boolean {
  return Boolean(readPeriodAll()[dateKey]);
}

export function setOnPeriodFor(dateKey: string, on: boolean, sync = true) {
  if (typeof window === "undefined") return;
  const all = readPeriodAll();
  if (on) {
    all[dateKey] = true;
    emitPeriodStarted(dateKey);
  } else {
    delete all[dateKey];
    emitPeriodEnded(dateKey);
  }
  window.localStorage.setItem(PERIOD_KEY, JSON.stringify(all));
  window.dispatchEvent(new CustomEvent(PERIOD_EVENT, { detail: { dateKey, on } }));
  if (sync) void syncDailyLog(dateKey, { on_period: on }, "check-in");
}

/* ─── water glasses ──────────────────────────────────────────────────── */

function readWaterAll(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(WATER_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getAllDailyWater(): Record<string, number> {
  return readWaterAll();
}

export function getWaterFor(dateKey: string): number {
  return Number(readWaterAll()[dateKey] ?? 0);
}

export function setWaterFor(dateKey: string, glasses: number, sync = true) {
  if (typeof window === "undefined") return;
  const all = readWaterAll();
  const n = Math.max(0, Math.floor(glasses));
  if (n > 0) {
    all[dateKey] = n;
    emitHydrationLogged(n, dateKey);
  } else {
    delete all[dateKey];
  }
  window.localStorage.setItem(WATER_KEY, JSON.stringify(all));
  window.dispatchEvent(new CustomEvent(WATER_EVENT, { detail: { dateKey, glasses: n } }));
  try {
    window.dispatchEvent(new StorageEvent("storage", { key: WATER_KEY }));
  } catch {
    /* ignore */
  }
  if (sync) void syncDailyLog(dateKey, { water_glasses: n }, "hydration");
}

/* ─── cloud upsert ──────────────────────────────────────────────────── */

type LogPartial = {
  mood?: string | null;
  symptoms?: string[];
  notes?: string;
  on_period?: boolean;
  water_glasses?: number;
};

export async function upsertDailyLog(dateKey: string, partial: LogPartial): Promise<SaveResult> {
  const userId = await getUserId();
  if (!userId) {
    emitTelemetry({
      event: "supabase_sync",
      operation: "daily_log",
      action: "write",
      status: "offline",
      latencyBucket: "<100ms",
      failureCategory: "auth_error",
    });
    return noUserFailure();
  }
  const log_date = dateKeyToISO(dateKey);
  const row = {
    user_id: userId,
    log_date,
    ...(partial.mood !== undefined ? { mood: partial.mood } : {}),
    ...(partial.symptoms !== undefined ? { symptoms: partial.symptoms } : {}),
    ...(partial.notes !== undefined ? { notes: partial.notes } : {}),
    ...(partial.on_period !== undefined ? { on_period: partial.on_period } : {}),
    ...(partial.water_glasses !== undefined ? { water_glasses: partial.water_glasses } : {}),
  };
  const startTime = Date.now();
  try {
    const { error } = await supabase
      .from("daily_logs")
      .upsert(row, { onConflict: "user_id,log_date" });
    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "daily_log",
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
      operation: "daily_log",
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
      operation: "daily_log",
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
 * Date keys with a cloud write currently in flight. Hydration must never
 * overwrite these local values, since the local edit is newer than whatever
 * the cloud currently holds for that day.
 */
const pendingSyncs = new Set<string>();

/**
 * Write-through helper used by the per-field stores: saves to the backend and
 * surfaces a toast if it fails. The local cache keeps the user's input intact.
 */
export async function syncDailyLog(
  dateKey: string,
  partial: LogPartial,
  what = "check-in",
): Promise<SaveResult> {
  pendingSyncs.add(dateKey);
  try {
    const result = await upsertDailyLog(dateKey, partial);
    if (!result.ok) reportSaveFailure(what, result);
    return result;
  } finally {
    pendingSyncs.delete(dateKey);
  }
}

/* ─── hydration ──────────────────────────────────────────────────────── */

function readJsonRecord<T>(key: string): Record<string, T> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
}

type DailyLogRow = {
  log_date: string;
  mood: string | null;
  symptoms: string[] | null;
  notes: string | null;
  on_period: boolean | null;
  water_glasses: number | null;
};

export const DAILY_LOG_HYDRATION_WINDOW_DAYS = 90;

export function getDailyLogHydrationCutoffISO(
  days: number = DAILY_LOG_HYDRATION_WINDOW_DAYS,
  referenceDate: Date = new Date(),
): string {
  const d = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - days,
    12,
    0,
    0,
  );
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function mergeCloudDailyLogRows(data: DailyLogRow[]): void {
  if (typeof window === "undefined") return;

  // Start from the current local state and add cloud-only dates.
  const moods = readJsonRecord<string>(MOOD_KEY);
  const symptoms = readJsonRecord<string[]>(SYMPTOMS_KEY);
  const notes = readJsonRecord<string>(NOTES_KEY);
  const periods = readJsonRecord<boolean>(PERIOD_KEY);
  const waters = readJsonRecord<number>(WATER_KEY);

  for (const row of data) {
    const key = isoToDateKey(row.log_date);
    if (pendingSyncs.has(key)) continue; // never clobber an in-flight save
    if (moods[key] === undefined && row.mood) moods[key] = row.mood;
    if (symptoms[key] === undefined && row.symptoms && row.symptoms.length)
      symptoms[key] = row.symptoms;
    if (notes[key] === undefined && row.notes) notes[key] = row.notes;
    if (periods[key] === undefined && row.on_period) periods[key] = true;
    if (waters[key] === undefined && row.water_glasses && row.water_glasses > 0)
      waters[key] = row.water_glasses;
  }
  window.localStorage.setItem(MOOD_KEY, JSON.stringify(moods));
  window.localStorage.setItem(SYMPTOMS_KEY, JSON.stringify(symptoms));
  window.localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  window.localStorage.setItem(PERIOD_KEY, JSON.stringify(periods));
  window.localStorage.setItem(WATER_KEY, JSON.stringify(waters));

  // Nudge listeners in the existing hooks.
  window.dispatchEvent(new CustomEvent(MOOD_EVENT, { detail: { dateKey: "*", mood: null } }));
  window.dispatchEvent(
    new CustomEvent(SYMPTOMS_EVENT, { detail: { dateKey: "*", symptoms: [] } }),
  );
  window.dispatchEvent(new CustomEvent(NOTES_EVENT, { detail: { dateKey: "*", note: "" } }));
  window.dispatchEvent(new CustomEvent(PERIOD_EVENT, { detail: { dateKey: "*", on: false } }));
  window.dispatchEvent(new CustomEvent(WATER_EVENT, { detail: { dateKey: "*", glasses: 0 } }));

  // Storage events so per-key listeners refresh from cache.
  try {
    window.dispatchEvent(new StorageEvent("storage", { key: MOOD_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: SYMPTOMS_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: NOTES_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: PERIOD_KEY }));
    window.dispatchEvent(new StorageEvent("storage", { key: WATER_KEY }));
  } catch {
    /* ignore */
  }
}

let inFlightDailyLogHydration: Promise<void> | null = null;

/**
 * Merge cloud rows into the local caches instead of replacing them.
 *
 * Bounded automatic hydration: retrieves the latest 90 days of daily logs.
 * Local storage holds no per-entry timestamps, so there is no reliable way to
 * compare a local value against the cloud's `updated_at`. The merge is
 * therefore local-first: an existing local value for a date always wins over
 * the cloud value for that same date, and dates with a save currently in
 * flight are left untouched. Cloud-only dates are added locally; local-only
 * dates are preserved. A failed fetch leaves local data completely intact.
 */
export async function hydrateDailyLogsFromCloud(): Promise<void> {
  if (inFlightDailyLogHydration) return inFlightDailyLogHydration;
  inFlightDailyLogHydration = doHydrateDailyLogsFromCloud().finally(() => {
    inFlightDailyLogHydration = null;
  });
  return inFlightDailyLogHydration;
}

async function doHydrateDailyLogsFromCloud(): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  const startTime = Date.now();
  const cutoffISO = getDailyLogHydrationCutoffISO();

  try {
    const { data, error } = await supabase
      .from("daily_logs")
      .select("log_date, mood, symptoms, notes, on_period, water_glasses")
      .eq("user_id", userId)
      .gte("log_date", cutoffISO)
      .order("log_date", { ascending: false });

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "daily_log",
        action: "read",
        status: isNetworkError(error) ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "daily_log",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) return;
    if (typeof window === "undefined") return;

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await getUserId();
    if (currentId !== userId) return;

    mergeCloudDailyLogRows(data as DailyLogRow[]);
  } catch (e) {
    const durationMs = Date.now() - startTime;
    emitTelemetry({
      event: "supabase_sync",
      operation: "daily_log",
      action: "read",
      status: isNetworkError(e) ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
  }
}

/**
 * In-memory set of hydrated month keys per user to prevent redundant network fetches.
 * Key format: `${userId}:${year}-${month}`
 */
const hydratedDailyLogMonths = new Set<string>();

export function resetHydratedDailyLogMonths(): void {
  hydratedDailyLogMonths.clear();
}

/**
 * On-demand historical month hydration.
 *
 * Follows standard 0-indexed month conventions (0 = January, 11 = December),
 * matching JavaScript Date constructor and cycle viewMonth.
 *
 * Query interval: half-open [monthStart, nextMonthStart).
 * Correctly handles variable month lengths, leap years, and year-end transitions.
 *
 * @param year - Full 4-digit calendar year (e.g. 2026)
 * @param month - 0-indexed calendar month (0 = January, 11 = December)
 */
export async function fetchDailyLogsForMonth(year: number, month: number): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;

  const cacheKey = `${userId}:${year}-${month}`;
  if (hydratedDailyLogMonths.has(cacheKey)) return;

  const startDate = new Date(year, month, 1, 12, 0, 0);
  const nextMonthStartDate = new Date(year, month + 1, 1, 12, 0, 0);

  const startISO = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}-01`;
  const nextMonthStartISO = `${nextMonthStartDate.getFullYear()}-${String(nextMonthStartDate.getMonth() + 1).padStart(2, "0")}-01`;

  const startTime = Date.now();
  try {
    const { data, error } = await supabase
      .from("daily_logs")
      .select("log_date, mood, symptoms, notes, on_period, water_glasses")
      .eq("user_id", userId)
      .gte("log_date", startISO)
      .lt("log_date", nextMonthStartISO)
      .order("log_date", { ascending: false });

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "daily_log",
        action: "read",
        status: isNetworkError(error) ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      // Do not mark as hydrated on error to allow user retry
      return;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "daily_log",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) return;
    if (typeof window === "undefined") return;

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await getUserId();
    if (currentId !== userId) return;

    mergeCloudDailyLogRows(data as DailyLogRow[]);
    hydratedDailyLogMonths.add(cacheKey);
  } catch (e) {
    const durationMs = Date.now() - startTime;
    emitTelemetry({
      event: "supabase_sync",
      operation: "daily_log",
      action: "read",
      status: isNetworkError(e) ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
  }
}

export function clearLocalDailyLogs() {
  resetHydratedDailyLogMonths();
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(MOOD_KEY);
  window.localStorage.removeItem(SYMPTOMS_KEY);
  window.localStorage.removeItem(NOTES_KEY);
  window.localStorage.removeItem(PERIOD_KEY);
  window.localStorage.removeItem(WATER_KEY);
  window.dispatchEvent(new CustomEvent(MOOD_EVENT, { detail: { dateKey: "*", mood: null } }));
  window.dispatchEvent(new CustomEvent(SYMPTOMS_EVENT, { detail: { dateKey: "*", symptoms: [] } }));
  window.dispatchEvent(new CustomEvent(NOTES_EVENT, { detail: { dateKey: "*", note: "" } }));
  window.dispatchEvent(new CustomEvent(PERIOD_EVENT, { detail: { dateKey: "*", on: false } }));
  window.dispatchEvent(new CustomEvent(WATER_EVENT, { detail: { dateKey: "*", glasses: 0 } }));
}

/* ─── hooks ──────────────────────────────────────────────────────────── */

export function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function useNotesFor(dateKey: string): [string, (n: string) => void] {
  const [note, setNote] = useState<string>(() =>
    typeof window !== "undefined" ? getNotesFor(dateKey) : "",
  );
  useEffect(() => {
    setNote(getNotesFor(dateKey));
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { dateKey: string; note: string };
      if (detail?.dateKey === dateKey || detail?.dateKey === "*") setNote(getNotesFor(dateKey));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === NOTES_KEY) setNote(getNotesFor(dateKey));
    };
    window.addEventListener(NOTES_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(NOTES_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [dateKey]);
  const set = useCallback((n: string) => setNotesFor(dateKey, n), [dateKey]);
  return [note, set];
}

export function useOnPeriodFor(dateKey: string): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState<boolean>(() =>
    typeof window !== "undefined" ? getOnPeriodFor(dateKey) : false,
  );
  useEffect(() => {
    setOn(getOnPeriodFor(dateKey));
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { dateKey: string; on: boolean };
      if (detail?.dateKey === dateKey || detail?.dateKey === "*") setOn(getOnPeriodFor(dateKey));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === PERIOD_KEY) setOn(getOnPeriodFor(dateKey));
    };
    window.addEventListener(PERIOD_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PERIOD_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [dateKey]);
  const set = useCallback((v: boolean) => setOnPeriodFor(dateKey, v), [dateKey]);
  return [on, set];
}

export function useWaterFor(dateKey: string): [number, (n: number) => void] {
  const [glasses, setGlasses] = useState<number>(() =>
    typeof window !== "undefined" ? getWaterFor(dateKey) : 0,
  );
  useEffect(() => {
    setGlasses(getWaterFor(dateKey));
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { dateKey: string; glasses: number };
      if (detail?.dateKey === dateKey || detail?.dateKey === "*") setGlasses(getWaterFor(dateKey));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === WATER_KEY) setGlasses(getWaterFor(dateKey));
    };
    window.addEventListener(WATER_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WATER_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [dateKey]);
  const set = useCallback((n: number) => setWaterFor(dateKey, n), [dateKey]);
  return [glasses, set];
}

export function useTodayWater(): [number, (n: number) => void] {
  return useWaterFor(todayKey());
}

/* ─── hydration analytics ────────────────────────────────────────────── */

export type HydrationStats = {
  today: number;
  weeklyAverage: number;
  streak: number;
  history: { day: string; glasses: number }[];
  hasData: boolean;
};

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function keyForDate(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function computeHydrationStats(all: Record<string, number>): HydrationStats {
  const now = new Date();
  const history: { day: string; glasses: number }[] = [];
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const glasses = Number(all[keyForDate(d)] ?? 0);
    sum += glasses;
    history.push({ day: DAY_LABELS[d.getDay()], glasses });
  }
  const today = Number(all[keyForDate(now)] ?? 0);

  // Streak: consecutive days with > 0, counting back from today (or yesterday
  // if today has no intake logged yet).
  let streak = 0;
  const start = today > 0 ? 0 : 1;
  for (let i = start; i < 365; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if (Number(all[keyForDate(d)] ?? 0) > 0) streak++;
    else break;
  }

  const hasData = Object.values(all).some((v) => Number(v) > 0);
  return {
    today,
    weeklyAverage: Math.round((sum / 7) * 10) / 10,
    streak,
    history,
    hasData,
  };
}

export function useHydrationStats(): HydrationStats {
  const [stats, setStats] = useState<HydrationStats>(() => computeHydrationStats(readWaterAll()));
  useEffect(() => {
    const refresh = () => setStats(computeHydrationStats(readWaterAll()));
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === WATER_KEY) refresh();
    };
    window.addEventListener(WATER_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WATER_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return stats;
}
