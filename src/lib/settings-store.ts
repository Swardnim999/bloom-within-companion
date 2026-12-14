import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getCachedUserId, getSessionState, isNetworkError } from "@/lib/session";
import { reportSaveFailure, saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";

const STORAGE_KEY = "bloom.settings.v1";
const EVENT = "bloom-settings-change";

export type ReminderTime = "morning" | "midday" | "evening";
export type AffirmationFrequency = "daily" | "gentle" | "quiet";

export type BloomSettings = {
  comfortMode: boolean;
  reducedMotion: boolean;
  reminders: boolean;
  calmingNotifications: boolean;
  quietHours: boolean;
  reminderTime: ReminderTime;
  affirmationFrequency: AffirmationFrequency;
  privateMode: boolean;
};

export const DEFAULT_SETTINGS: BloomSettings = {
  comfortMode: true,
  reducedMotion: false,
  reminders: false,
  calmingNotifications: false,
  quietHours: false,
  reminderTime: "morning",
  affirmationFrequency: "daily",
  privateMode: true,
};

function isReminderTime(value: unknown): value is ReminderTime {
  return value === "morning" || value === "midday" || value === "evening";
}

function isAffirmationFrequency(value: unknown): value is AffirmationFrequency {
  return value === "daily" || value === "gentle" || value === "quiet";
}

function normalizeSettings(value: unknown): BloomSettings {
  const input = value && typeof value === "object" ? (value as Partial<BloomSettings>) : {};
  return {
    comfortMode:
      typeof input.comfortMode === "boolean" ? input.comfortMode : DEFAULT_SETTINGS.comfortMode,
    reducedMotion:
      typeof input.reducedMotion === "boolean"
        ? input.reducedMotion
        : DEFAULT_SETTINGS.reducedMotion,
    reminders: false,
    calmingNotifications: false,
    quietHours: false,
    reminderTime: isReminderTime(input.reminderTime)
      ? input.reminderTime
      : DEFAULT_SETTINGS.reminderTime,
    affirmationFrequency: isAffirmationFrequency(input.affirmationFrequency)
      ? input.affirmationFrequency
      : DEFAULT_SETTINGS.affirmationFrequency,
    privateMode:
      typeof input.privateMode === "boolean" ? input.privateMode : DEFAULT_SETTINGS.privateMode,
  };
}

function readLocal(): BloomSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    return normalizeSettings(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null"));
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function writeLocal(settings: BloomSettings): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent(EVENT, { detail: settings }));
    return true;
  } catch (err) {
    console.error("Failed to write settings to localStorage:", err);
    return false;
  }
}

export function getSettings(): BloomSettings {
  return readLocal();
}

export function applySettingsToDocument(settings: BloomSettings) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("bloom-comfort", settings.comfortMode);
  document.documentElement.classList.toggle("bloom-reduced-motion", settings.reducedMotion);
  document.documentElement.classList.toggle("bloom-private", settings.privateMode);
}

async function currentUserId(): Promise<string | null> {
  const state = await getSessionState();
  return state.status === "authenticated" ? state.userId : null;
}

async function noUserFailure(): Promise<SaveResult> {
  const state = await getSessionState();
  return state.status === "offline"
    ? saveFailed("offline", "You're offline")
    : saveFailed("auth", "Not signed in");
}

export const PENDING_SETTINGS_KEY = (userId: string) => `bloom.settings.pending_sync.${userId}.v1`;

type PendingSettingsRecord = {
  settings: BloomSettings;
  updatedAt: number;
};

export function getPendingSettings(userId: string): BloomSettings | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = window.localStorage.getItem(PENDING_SETTINGS_KEY(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSettingsRecord;
    return parsed?.settings ? normalizeSettings(parsed.settings) : null;
  } catch {
    return null;
  }
}

export function setPendingSettings(
  userId: string,
  settings: BloomSettings,
  timestamp = Date.now(),
): boolean {
  if (typeof window === "undefined" || !userId) return false;
  try {
    const record: PendingSettingsRecord = {
      settings: normalizeSettings(settings),
      updatedAt: timestamp,
    };
    window.localStorage.setItem(PENDING_SETTINGS_KEY(userId), JSON.stringify(record));
    return true;
  } catch (err) {
    console.error("Failed to persist pending settings to localStorage:", err);
    return false;
  }
}

export function clearPendingSettings(userId: string, maxTimestamp?: number): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    if (maxTimestamp !== undefined) {
      const raw = window.localStorage.getItem(PENDING_SETTINGS_KEY(userId));
      if (raw) {
        const parsed = JSON.parse(raw) as PendingSettingsRecord;
        if (parsed && parsed.updatedAt > maxTimestamp) {
          // A newer edit occurred while save was in flight — keep it pending!
          return;
        }
      }
    }
    window.localStorage.removeItem(PENDING_SETTINGS_KEY(userId));
  } catch { }
}

export function hasPendingSettings(userId: string): boolean {
  return getPendingSettings(userId) !== null;
}

export async function saveSettings(next: BloomSettings): Promise<SaveResult> {
  const previous = readLocal();
  const normalized = normalizeSettings(next);
  const written = writeLocal(normalized);
  if (!written) {
    const failure = saveFailed("error", "Storage quota exceeded. Unable to save settings.");
    reportSaveFailure("settings", failure);
    return failure;
  }

  const userId = await currentUserId();
  if (!userId) {
    emitTelemetry({
      event: "supabase_sync",
      operation: "settings",
      action: "write",
      status: "offline",
      latencyBucket: "<100ms",
      failureCategory: "auth_error",
    });
    const result = await noUserFailure();
    if (!result.ok) reportSaveFailure("settings", result);
    return result;
  }

  // Persist pending settings durably so it survives offline/reload
  const timestamp = Date.now();
  const recorded = setPendingSettings(userId, normalized, timestamp);
  if (!recorded) {
    writeLocal(previous);
    const failure = saveFailed("error", "Storage quota exceeded. Unable to queue settings.");
    reportSaveFailure("settings", failure);
    return failure;
  }

  const startTime = Date.now();
  try {
    const activeUserId = await currentUserId();
    if (activeUserId !== userId) {
      return saveFailed("auth", "User session changed during sync");
    }

    const { error } = await supabase
      .from("profiles")
      .update({ settings: normalized })
      .eq("user_id", userId);
    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "settings",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      const result = isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
      reportSaveFailure("settings", result);
      return result;
    }

    // Success: clear pending settings if not overwritten by newer edit
    clearPendingSettings(userId, timestamp);

    emitTelemetry({
      event: "supabase_sync",
      operation: "settings",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(error);
    emitTelemetry({
      event: "supabase_sync",
      operation: "settings",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(error),
    });
    const result = isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", error instanceof Error ? error.message : "Unknown error");
    reportSaveFailure("settings", result);
    return result;
  }
}

let isSyncingSettings = false;

/**
 * Asynchronously synchronizes any pending local settings changes to Supabase.
 * Single-flight protected and race-safe.
 */
export async function syncPendingSettingsToCloud(targetUserId?: string): Promise<SaveResult> {
  if (isSyncingSettings) return saveOk;
  isSyncingSettings = true;
  try {
    const userId = targetUserId || (await currentUserId());
    if (!userId) return saveOk;

    // In-flight race guard
    const activeId = await currentUserId();
    if (activeId !== userId) return saveOk;

    const pending = getPendingSettings(userId);
    if (!pending) return saveOk;

    const raw = window.localStorage.getItem(PENDING_SETTINGS_KEY(userId));
    const timestamp = raw ? (JSON.parse(raw) as PendingSettingsRecord)?.updatedAt : undefined;

    const { error } = await supabase
      .from("profiles")
      .update({ settings: pending })
      .eq("user_id", userId);

    if (error) {
      return isNetworkError(error)
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    clearPendingSettings(userId, timestamp);
    return saveOk;
  } finally {
    isSyncingSettings = false;
  }
}

/**
 * Hydrates settings from Supabase into local storage.
 *
 * Conflict-Safe Guarantees:
 * - If local pending settings exist, cloud settings will NEVER overwrite them.
 * - Triggers an asynchronous push of pending settings instead of clobbering.
 */
export async function hydrateSettingsFromCloud(): Promise<void> {
  const userId = await currentUserId();
  if (!userId) return;
  const startTime = Date.now();
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("settings")
      .eq("user_id", userId)
      .maybeSingle();

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "settings",
        action: "read",
        status: isNetworkError(error) ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "settings",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) return;

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await currentUserId();
    if (currentId !== userId) return;

    // Conflict-safe reconciliation:
    // If pending local settings exist, do NOT overwrite with stale cloud settings.
    if (hasPendingSettings(userId)) {
      void syncPendingSettingsToCloud(userId);
      return;
    }

    writeLocal(normalizeSettings(data.settings));
  } catch (error) {
    const durationMs = Date.now() - startTime;
    emitTelemetry({
      event: "supabase_sync",
      operation: "settings",
      action: "read",
      status: isNetworkError(error) ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(error),
    });
  }
}

/**
 * Fetches authoritative settings from cloud for data export, merging any unsynced
 * local pending settings edits while failing visibly if cloud retrieval fails.
 */
export async function fetchSettingsForExport(userId: string): Promise<BloomSettings> {
  const currentCachedId = getCachedUserId();
  if (currentCachedId && currentCachedId !== userId) {
    throw new Error("Active user session changed during export settings retrieval.");
  }
  const activeId = await currentUserId();
  if (activeId && activeId !== userId) {
    throw new Error("Active user session changed during export settings retrieval.");
  }

  let query = supabase
    .from("profiles")
    .select("settings")
    .eq("user_id", userId);

  if (typeof (query as unknown as { order?: unknown }).order === "function") {
    query = (
      query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }
    ).order("user_id", { ascending: true });
  }

  const { data, error } = await query.limit(1);
  if (error) {
    throw new Error(`Failed to retrieve cloud settings for export: ${error.message}`);
  }

  const recheckId = await currentUserId();
  if (recheckId && recheckId !== userId) {
    throw new Error("Active user session changed during export settings retrieval.");
  }

  const pending = getPendingSettings(userId);
  if (pending) {
    return pending;
  }

  const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
  const row = rows.find((r) => r && "settings" in r && r.settings && typeof r.settings === "object");
  if (row) {
    return normalizeSettings(row.settings);
  }

  return readLocal();
}

export function clearLocalSettings(userId?: string | null) {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: DEFAULT_SETTINGS }));
}

export function useSettings() {
  const [settings, setSettings] = useState<BloomSettings>(() => readLocal());

  useEffect(() => {
    const refresh = () => setSettings(readLocal());
    refresh();
    applySettingsToDocument(readLocal());
    window.addEventListener(EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  useEffect(() => applySettingsToDocument(settings), [settings]);

  const update = async <K extends keyof BloomSettings>(key: K, value: BloomSettings[K]) => {
    const next = { ...settings, [key]: value };
    setSettings(next);
    return saveSettings(next);
  };

  return { settings, update };
}
