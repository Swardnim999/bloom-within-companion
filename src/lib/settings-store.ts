import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getSessionState, isNetworkError } from "@/lib/session";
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

function writeLocal(settings: BloomSettings) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent(EVENT, { detail: settings }));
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

export async function saveSettings(next: BloomSettings): Promise<SaveResult> {
  const normalized = normalizeSettings(next);
  writeLocal(normalized);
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
  const startTime = Date.now();
  try {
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

export function clearLocalSettings() {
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
