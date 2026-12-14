import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { reportSaveFailure, saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { getCachedUserId, getCurrentUserId, getSessionState, isNetworkError } from "@/lib/session";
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

export function setNotesFor(dateKey: string, note: string, sync = true): boolean {
  if (typeof window === "undefined") return false;
  const all = readNotesAll();
  const nextAll = { ...all };
  if (note) nextAll[dateKey] = note;
  else delete nextAll[dateKey];

  try {
    window.localStorage.setItem(NOTES_KEY, JSON.stringify(nextAll));
  } catch (err) {
    console.error("Failed to write daily note to localStorage:", err);
    reportSaveFailure("note", saveFailed("error", "Storage quota exceeded. Unable to save note."));
    return false;
  }

  window.dispatchEvent(new CustomEvent(NOTES_EVENT, { detail: { dateKey, note } }));
  if (sync) void syncDailyLog(dateKey, { notes: note }, "note");
  return true;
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

/**
 * Returns the explicitly recorded period status for `dateKey` (`true` or `false`),
 * or `null` when the user has not explicitly recorded period status for that date.
 */
export function getRecordedOnPeriodFor(dateKey: string): boolean | null {
  const all = readPeriodAll();
  if (!Object.prototype.hasOwnProperty.call(all, dateKey)) return null;
  const val = all[dateKey];
  return typeof val === "boolean" ? val : null;
}

export function getOnPeriodFor(dateKey: string): boolean {
  return Boolean(readPeriodAll()[dateKey]);
}

export function setOnPeriodFor(
  dateKey: string,
  on: boolean,
  sync = true,
  options?: { emitAmbient?: boolean },
): boolean {
  if (typeof window === "undefined") return false;
  const all = readPeriodAll();
  const prevRecorded = Object.prototype.hasOwnProperty.call(all, dateKey)
    ? (typeof all[dateKey] === "boolean" ? all[dateKey] : null)
    : null;
  const nextVal = Boolean(on);
  const nextAll = { ...all };
  nextAll[dateKey] = nextVal;

  try {
    window.localStorage.setItem(PERIOD_KEY, JSON.stringify(nextAll));
  } catch (err) {
    console.error("Failed to write daily period flag to localStorage:", err);
    reportSaveFailure(
      "check-in",
      saveFailed("error", "Storage quota exceeded. Unable to save period status."),
    );
    return false;
  }

  const shouldEmit = options?.emitAmbient !== false;
  if (shouldEmit) {
    if (nextVal && prevRecorded !== true) {
      emitPeriodStarted(dateKey);
    } else if (!nextVal && prevRecorded === true) {
      emitPeriodEnded(dateKey);
    }
  }
  window.dispatchEvent(new CustomEvent(PERIOD_EVENT, { detail: { dateKey, on: nextVal } }));
  if (sync) void syncDailyLog(dateKey, { on_period: nextVal, period_status: nextVal }, "check-in");
  return true;
}

/**
 * Restores an explicit recorded period value (`true` / `false`) or clears an
 * explicit override (`null`) so predicted cycle status can apply again.
 */
export function setRecordedOnPeriodFor(
  dateKey: string,
  recorded: boolean | null,
  sync = true,
  options?: { emitAmbient?: boolean },
): boolean {
  if (recorded !== null) {
    return setOnPeriodFor(dateKey, recorded, sync, options);
  }
  if (typeof window === "undefined") return false;
  const all = readPeriodAll();
  const nextAll = { ...all };
  delete nextAll[dateKey];

  try {
    window.localStorage.setItem(PERIOD_KEY, JSON.stringify(nextAll));
  } catch (err) {
    console.error("Failed to clear daily period override in localStorage:", err);
    reportSaveFailure(
      "check-in",
      saveFailed("error", "Storage quota exceeded. Unable to update period status."),
    );
    return false;
  }

  window.dispatchEvent(new CustomEvent(PERIOD_EVENT, { detail: { dateKey, on: false } }));
  if (sync) void syncDailyLog(dateKey, { on_period: false, period_status: null }, "check-in");
  return true;
}

/**
 * Updates local tri-state period status (`true` | `false` | `null`) and awaits cloud persistence
 * so multi-step cycle operations and Undo can inspect, retry, or report sync failures accurately.
 */
export async function persistRecordedOnPeriodFor(
  dateKey: string,
  recorded: boolean | null,
  options?: { emitAmbient?: boolean },
): Promise<{ localOk: boolean; syncResult: SaveResult }> {
  const localOk = setRecordedOnPeriodFor(dateKey, recorded, false, options);
  if (!localOk) {
    return {
      localOk: false,
      syncResult: saveFailed("error", "Unable to update local period status."),
    };
  }
  const partial: LogPartial =
    recorded === null
      ? { on_period: false, period_status: null }
      : { on_period: recorded, period_status: recorded };
  const syncResult = await syncDailyLog(dateKey, partial, "check-in");
  return { localOk: true, syncResult };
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

export function setWaterFor(dateKey: string, glasses: number, sync = true): boolean {
  if (typeof window === "undefined") return false;
  const all = readWaterAll();
  const n = Math.max(0, Math.floor(glasses));
  const nextAll = { ...all };
  if (n > 0) {
    nextAll[dateKey] = n;
  } else {
    delete nextAll[dateKey];
  }

  try {
    window.localStorage.setItem(WATER_KEY, JSON.stringify(nextAll));
  } catch (err) {
    console.error("Failed to write daily hydration to localStorage:", err);
    reportSaveFailure(
      "hydration",
      saveFailed("error", "Storage quota exceeded. Unable to save hydration."),
    );
    return false;
  }

  if (n > 0) {
    emitHydrationLogged(n, dateKey);
  }
  window.dispatchEvent(new CustomEvent(WATER_EVENT, { detail: { dateKey, glasses: n } }));
  try {
    window.dispatchEvent(new StorageEvent("storage", { key: WATER_KEY }));
  } catch {
    /* ignore */
  }
  if (sync) void syncDailyLog(dateKey, { water_glasses: n }, "hydration");
  return true;
}

/* ─── cloud upsert ──────────────────────────────────────────────────── */

type LogPartial = {
  mood?: string | null;
  symptoms?: string[];
  notes?: string;
  on_period?: boolean;
  period_status?: boolean | null;
  water_glasses?: number;
};

function isMissingPeriodStatusColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const msg = String((error as { message?: string }).message ?? "").toLowerCase();
  const code = String((error as { code?: string }).code ?? "");
  return (code === "42703" || msg.includes("does not exist") || msg.includes("schema cache")) && msg.includes("period_status");
}

export async function upsertDailyLog(
  dateKey: string,
  partial: LogPartial,
  targetUserId?: string,
): Promise<SaveResult> {
  const activeUserId = await getUserId();
  if (!activeUserId) {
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
  if (targetUserId && targetUserId !== activeUserId) {
    return saveFailed("auth", "User session changed during sync");
  }
  const userId = targetUserId || activeUserId;
  const log_date = dateKeyToISO(dateKey);
  const row = {
    user_id: userId,
    log_date,
    ...(partial.mood !== undefined ? { mood: partial.mood } : {}),
    ...(partial.symptoms !== undefined ? { symptoms: partial.symptoms } : {}),
    ...(partial.notes !== undefined ? { notes: partial.notes } : {}),
    ...(partial.on_period !== undefined ? { on_period: partial.on_period } : {}),
    ...(partial.period_status !== undefined ? { period_status: partial.period_status } : {}),
    ...(partial.water_glasses !== undefined ? { water_glasses: partial.water_glasses } : {}),
  };
  const startTime = Date.now();
  try {
    let { error } = await supabase
      .from("daily_logs")
      .upsert(row, { onConflict: "user_id,log_date" });
    if (error && partial.period_status !== undefined && isMissingPeriodStatusColumnError(error)) {
      const { period_status: _ignored, ...legacyRow } = row;
      ({ error } = await supabase
        .from("daily_logs")
        .upsert(legacyRow, { onConflict: "user_id,log_date" }));
    }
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

export type PendingDailyLogRecord = {
  dateKey: string;
  partial: LogPartial;
  updatedAt: number;
};

export const PENDING_DAILY_LOGS_PREFIX = "bloom.daily_logs.pending_sync.";
export const PENDING_DAILY_LOGS_KEY = (userId: string) =>
  `${PENDING_DAILY_LOGS_PREFIX}${userId}.v1`;

export function getPendingDailyLogs(userId: string): Record<string, PendingDailyLogRecord> {
  if (typeof window === "undefined" || !userId) return {};
  try {
    const raw = window.localStorage.getItem(PENDING_DAILY_LOGS_KEY(userId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setPendingDailyLogs(
  userId: string,
  records: Record<string, PendingDailyLogRecord>,
): boolean {
  if (typeof window === "undefined" || !userId) return false;
  try {
    if (Object.keys(records).length === 0) {
      window.localStorage.removeItem(PENDING_DAILY_LOGS_KEY(userId));
    } else {
      window.localStorage.setItem(PENDING_DAILY_LOGS_KEY(userId), JSON.stringify(records));
    }
    return true;
  } catch (err) {
    console.error("Failed to persist pending daily logs to localStorage:", err);
    return false;
  }
}

export function recordPendingDailyLog(
  userId: string,
  dateKey: string,
  partial: LogPartial,
  timestamp = Date.now(),
): boolean {
  const records = getPendingDailyLogs(userId);
  const existing = records[dateKey];
  records[dateKey] = {
    dateKey,
    partial: {
      ...(existing?.partial || {}),
      ...partial,
    },
    updatedAt: timestamp,
  };
  return setPendingDailyLogs(userId, records);
}

export function removePendingDailyLog(
  userId: string,
  dateKey: string,
  maxTimestamp?: number,
): void {
  const records = getPendingDailyLogs(userId);
  const existing = records[dateKey];
  if (!existing) return;
  if (maxTimestamp !== undefined && existing.updatedAt > maxTimestamp) {
    // A newer partial edit occurred while this sync was in flight — keep it pending!
    return;
  }
  delete records[dateKey];
  setPendingDailyLogs(userId, records);
}

export function clearPendingDailyLogs(userId?: string | null): void {
  if (typeof window === "undefined") return;
  if (userId) {
    window.localStorage.removeItem(PENDING_DAILY_LOGS_KEY(userId));
  } else {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(PENDING_DAILY_LOGS_PREFIX)) {
        window.localStorage.removeItem(key);
      }
    }
  }
}

/**
 * Date keys with a cloud write currently in flight. Hydration must never
 * overwrite these local values, since the local edit is newer than whatever
 * the cloud currently holds for that day.
 */
const pendingSyncs = new Set<string>();

let isSyncingDailyLogs = false;

/**
 * Replays all durable pending daily logs for a user to Supabase.
 * Single-flight guard prevents overlapping loops.
 */
export async function syncPendingDailyLogsToCloud(targetUserId?: string): Promise<number> {
  if (isSyncingDailyLogs) return 0;
  const userId = targetUserId || (await getUserId());
  if (!userId) return 0;

  isSyncingDailyLogs = true;
  let syncedCount = 0;

  try {
    const pending = getPendingDailyLogs(userId);
    const dateKeys = Object.keys(pending);
    if (dateKeys.length === 0) return 0;

    for (const dateKey of dateKeys) {
      // Race guard: ensure current active user matches target userId
      const currentId = await getUserId();
      if (currentId !== userId) break;

      const record = pending[dateKey];
      if (!record) continue;

      pendingSyncs.add(dateKey);
      try {
        const result = await upsertDailyLog(dateKey, record.partial, userId);
        if (result.ok) {
          removePendingDailyLog(userId, dateKey, record.updatedAt);
          syncedCount++;
        } else if (result.reason === "offline") {
          // Network offline; stop early to avoid redundant failures
          break;
        }
      } finally {
        pendingSyncs.delete(dateKey);
      }
    }
  } finally {
    isSyncingDailyLogs = false;
  }

  return syncedCount;
}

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
  const userId = await getUserId();
  const timestamp = Date.now();
  if (userId) {
    const recorded = recordPendingDailyLog(userId, dateKey, partial, timestamp);
    if (!recorded) {
      pendingSyncs.delete(dateKey);
      const failure = saveFailed("error", "Storage quota exceeded. Unable to queue daily log.");
      reportSaveFailure(what, failure);
      return failure;
    }
  }
  try {
    const result = await upsertDailyLog(dateKey, partial, userId ?? undefined);
    if (result.ok) {
      if (userId) {
        removePendingDailyLog(userId, dateKey, timestamp);
      }
    } else {
      reportSaveFailure(what, result);
    }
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
  period_status?: boolean | null;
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

function mergeCloudDailyLogRows(data: DailyLogRow[], userId?: string): void {
  if (typeof window === "undefined") return;

  const pending = userId ? getPendingDailyLogs(userId) : {};

  // Start from the current local state and add cloud-only dates.
  const moods = readJsonRecord<string>(MOOD_KEY);
  const symptoms = readJsonRecord<string[]>(SYMPTOMS_KEY);
  const notes = readJsonRecord<string>(NOTES_KEY);
  const periods = readJsonRecord<boolean>(PERIOD_KEY);
  const waters = readJsonRecord<number>(WATER_KEY);

  for (const row of data) {
    const key = isoToDateKey(row.log_date);
    if (pendingSyncs.has(key)) continue; // never clobber an in-flight save
    const pendingEntry = pending[key];
    if (pendingEntry) {
      // Preserve unsynchronized local changes in the pending outbox for their pending fields,
      // while allowing non-pending fields on the same date to hydrate from cloud.
      if (moods[key] === undefined && pendingEntry.partial.mood === undefined && row.mood)
        moods[key] = row.mood;
      if (
        symptoms[key] === undefined &&
        pendingEntry.partial.symptoms === undefined &&
        row.symptoms &&
        row.symptoms.length
      )
        symptoms[key] = row.symptoms;
      if (notes[key] === undefined && pendingEntry.partial.notes === undefined && row.notes)
        notes[key] = row.notes;
      if (
        waters[key] === undefined &&
        pendingEntry.partial.water_glasses === undefined &&
        row.water_glasses &&
        row.water_glasses > 0
      )
        waters[key] = row.water_glasses;
      if (
        pendingEntry.partial.period_status === undefined &&
        pendingEntry.partial.on_period === undefined
      ) {
        if (row.period_status === true) {
          periods[key] = true;
        } else if (row.period_status === false) {
          periods[key] = false;
        } else if (row.period_status === null) {
          delete periods[key];
        } else if (
          row.period_status === undefined &&
          periods[key] === undefined &&
          row.on_period === true
        ) {
          periods[key] = true;
        }
      }
      continue;
    }

    if (moods[key] === undefined && row.mood) moods[key] = row.mood;
    if (symptoms[key] === undefined && row.symptoms && row.symptoms.length)
      symptoms[key] = row.symptoms;
    if (notes[key] === undefined && row.notes) notes[key] = row.notes;
    if (row.period_status === true) {
      periods[key] = true;
    } else if (row.period_status === false) {
      periods[key] = false;
    } else if (row.period_status === null) {
      // Authoritative cloud null (cleared / unrecorded): remove any stale cached true or false
      // when no pending local period mutation exists, preventing cross-device override resurrection.
      delete periods[key];
    } else if (
      row.period_status === undefined &&
      periods[key] === undefined &&
      row.on_period === true
    ) {
      // Legacy un-migrated backend rows lack `period_status`: only positive true is reliable.
      periods[key] = true;
    }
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
  window.dispatchEvent(new CustomEvent(SYMPTOMS_EVENT, { detail: { dateKey: "*", symptoms: [] } }));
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
    const initialRes = await supabase
      .from("daily_logs")
      .select("log_date, mood, symptoms, notes, on_period, period_status, water_glasses")
      .eq("user_id", userId)
      .gte("log_date", cutoffISO)
      .order("log_date", { ascending: false });

    let data: DailyLogRow[] | null = initialRes.data as DailyLogRow[] | null;
    let error = initialRes.error;

    if (error && isMissingPeriodStatusColumnError(error)) {
      const legacyRes = await supabase
        .from("daily_logs")
        .select("log_date, mood, symptoms, notes, on_period, water_glasses")
        .eq("user_id", userId)
        .gte("log_date", cutoffISO)
        .order("log_date", { ascending: false });
      data = legacyRes.data as DailyLogRow[] | null;
      error = legacyRes.error;
    }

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

    mergeCloudDailyLogRows(data as DailyLogRow[], userId);
    void syncPendingDailyLogsToCloud(userId);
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
    const initialRes = await supabase
      .from("daily_logs")
      .select("log_date, mood, symptoms, notes, on_period, period_status, water_glasses")
      .eq("user_id", userId)
      .gte("log_date", startISO)
      .lt("log_date", nextMonthStartISO)
      .order("log_date", { ascending: false });

    let data: DailyLogRow[] | null = initialRes.data as DailyLogRow[] | null;
    let error = initialRes.error;

    if (error && isMissingPeriodStatusColumnError(error)) {
      const legacyRes = await supabase
        .from("daily_logs")
        .select("log_date, mood, symptoms, notes, on_period, water_glasses")
        .eq("user_id", userId)
        .gte("log_date", startISO)
        .lt("log_date", nextMonthStartISO)
        .order("log_date", { ascending: false });
      data = legacyRes.data as DailyLogRow[] | null;
      error = legacyRes.error;
    }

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

    mergeCloudDailyLogRows(data as DailyLogRow[], userId);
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

export async function fetchAllDailyLogsForExport(userId: string): Promise<{
  mood: Record<string, string>;
  symptoms: Record<string, string[]>;
  notes: Record<string, string>;
  onPeriod: Record<string, boolean>;
  periodStatus: Record<string, boolean | null>;
  water: Record<string, number>;
}> {
  const PAGE_SIZE = 100;
  let cursorDate: string | null = null;
  const cloudRows: DailyLogRow[] = [];
  let hasMore = true;
  let useLegacySelect = false;

  while (hasMore) {
    const currentCachedId = getCachedUserId();
    if (currentCachedId && currentCachedId !== userId) {
      throw new Error("Active user session changed during export daily log retrieval.");
    }
    const currentSessionId = await getUserId();
    if (currentSessionId && currentSessionId !== userId) {
      throw new Error("Active user session changed during export daily log retrieval.");
    }

    const buildQuery = (columns: string) => {
      let query = supabase
        .from("daily_logs")
        .select(columns)
        .eq("user_id", userId);
      if (cursorDate) {
        query = query.lt("log_date", cursorDate);
      }
      return query.order("log_date", { ascending: false }).limit(PAGE_SIZE);
    };

    const colsWithTriState =
      "log_date, mood, symptoms, notes, on_period, period_status, water_glasses";
    const colsLegacy = "log_date, mood, symptoms, notes, on_period, water_glasses";

    let res = await buildQuery(useLegacySelect ? colsLegacy : colsWithTriState);
    if (res.error && !useLegacySelect && isMissingPeriodStatusColumnError(res.error)) {
      useLegacySelect = true;
      res = await buildQuery(colsLegacy);
    }

    if (res.error) {
      throw new Error(`Failed to retrieve cloud daily logs for export: ${res.error.message}`);
    }

    if (!res.data || res.data.length === 0) {
      hasMore = false;
      break;
    }

    const validRows = (res.data as unknown as Array<Record<string, unknown>>).filter(
      (r): r is DailyLogRow =>
        typeof r.log_date === "string" && /^\d{4}-\d{1,2}-\d{1,2}/.test(r.log_date),
    );

    if (validRows.length === 0) {
      // Ignore unrecognized non-daily-log shapes in table-agnostic test mocks
      hasMore = false;
      break;
    }

    for (const row of validRows) {
      cloudRows.push(row);
    }

    if (res.data.length < PAGE_SIZE) {
      hasMore = false;
    } else {
      const lastDate = validRows[validRows.length - 1]?.log_date;
      if (!lastDate || lastDate === cursorDate) {
        hasMore = false;
      } else {
        cursorDate = lastDate;
      }
    }
  }

  const mood: Record<string, string> = {};
  const symptoms: Record<string, string[]> = {};
  const notes: Record<string, string> = {};
  const onPeriod: Record<string, boolean> = {};
  const periodStatus: Record<string, boolean | null> = {};
  const water: Record<string, number> = {};
  const authoritativeNullISOs = new Set<string>();

  for (const row of cloudRows) {
    const key = isoToDateKey(row.log_date);
    const isoKey = dateKeyToISO(key);
    if (row.mood) mood[key] = row.mood;
    if (Array.isArray(row.symptoms) && row.symptoms.length > 0) {
      symptoms[key] = [...row.symptoms];
    }
    if (row.notes) notes[key] = row.notes;
    if (typeof row.water_glasses === "number" && row.water_glasses > 0) {
      water[key] = row.water_glasses;
    }

    if (row.period_status === true) {
      onPeriod[key] = true;
      periodStatus[key] = true;
    } else if (row.period_status === false) {
      onPeriod[key] = false;
      periodStatus[key] = false;
    } else if (row.period_status === null) {
      periodStatus[key] = null;
      authoritativeNullISOs.add(isoKey);
    } else if (row.on_period === true) {
      onPeriod[key] = true;
      periodStatus[key] = true;
    } else {
      periodStatus[key] = null;
    }
  }

  // Merge local cached values and unsynced pending mutations without mutating localStorage
  const pending = getPendingDailyLogs(userId);
  const localMood = readJsonRecord<string>(MOOD_KEY);
  const localSymptoms = readJsonRecord<string[]>(SYMPTOMS_KEY);
  const localNotes = readJsonRecord<string>(NOTES_KEY);
  const localPeriods = readJsonRecord<boolean>(PERIOD_KEY);
  const localWater = readJsonRecord<number>(WATER_KEY);

  for (const [k, v] of Object.entries(localMood)) {
    const unpadded = isoToDateKey(dateKeyToISO(k));
    if (mood[k] === undefined && mood[unpadded] === undefined && v) mood[k] = v;
  }
  for (const [k, v] of Object.entries(localSymptoms)) {
    const unpadded = isoToDateKey(dateKeyToISO(k));
    if (
      symptoms[k] === undefined &&
      symptoms[unpadded] === undefined &&
      Array.isArray(v) &&
      v.length > 0
    ) {
      symptoms[k] = [...v];
    }
  }
  for (const [k, v] of Object.entries(localNotes)) {
    const unpadded = isoToDateKey(dateKeyToISO(k));
    if (notes[k] === undefined && notes[unpadded] === undefined && v) notes[k] = v;
  }
  for (const [k, v] of Object.entries(localWater)) {
    const unpadded = isoToDateKey(dateKeyToISO(k));
    if (
      water[k] === undefined &&
      water[unpadded] === undefined &&
      typeof v === "number" &&
      v > 0
    ) {
      water[k] = v;
    }
  }
  for (const [k, v] of Object.entries(localPeriods)) {
    const isoKey = dateKeyToISO(k);
    const unpadded = isoToDateKey(isoKey);
    // Respect authoritative cloud period_status: null when no pending local period edit exists
    if (
      periodStatus[k] === undefined &&
      periodStatus[unpadded] === undefined &&
      !authoritativeNullISOs.has(isoKey) &&
      typeof v === "boolean"
    ) {
      onPeriod[k] = v;
      periodStatus[k] = v;
    }
  }

  // Pending local mutations always take precedence for their pending fields
  for (const [key, rec] of Object.entries(pending)) {
    const p = rec.partial;
    if (p.mood !== undefined) {
      if (p.mood) mood[key] = p.mood;
      else delete mood[key];
    }
    if (p.symptoms !== undefined) {
      if (p.symptoms.length > 0) symptoms[key] = [...p.symptoms];
      else delete symptoms[key];
    }
    if (p.notes !== undefined) {
      if (p.notes) notes[key] = p.notes;
      else delete notes[key];
    }
    if (p.water_glasses !== undefined) {
      if (p.water_glasses > 0) water[key] = p.water_glasses;
      else delete water[key];
    }
    if (p.period_status !== undefined || p.on_period !== undefined) {
      if (p.period_status === true || (p.period_status === undefined && p.on_period === true)) {
        onPeriod[key] = true;
        periodStatus[key] = true;
      } else if (p.period_status === false) {
        onPeriod[key] = false;
        periodStatus[key] = false;
      } else {
        delete onPeriod[key];
        periodStatus[key] = null;
      }
    }
  }

  return { mood, symptoms, notes, onPeriod, periodStatus, water };
}

export function clearLocalDailyLogs(userId?: string | null) {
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
