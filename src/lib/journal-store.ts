import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  reportSaveFailure,
  saveFailed,
  saveOk,
  type SaveFailure,
  type SaveResult,
} from "@/lib/save-feedback";
import { getCurrentUserId, getSessionState, isNetworkError } from "@/lib/session";
import { emitJournalSaved } from "@/lib/companion/events";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";

export type JournalEntry = {
  id: string;
  createdAt: number;
  dateLabel: string;
  mood: string | null;
  text: string;
};

const STORAGE_KEY = "bloom.journal.entries.v1";
const EVENT = "bloom-journal-change";

function formatShortDate(ts: number) {
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function relativeDateLabel(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatShortDate(ts);
}

function readLocal(): JournalEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as JournalEntry[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(entries: JournalEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: entries }));
}

export function getEntries(): JournalEntry[] {
  return readLocal();
}

async function getUserId(): Promise<string | null> {
  return getCurrentUserId();
}

/** Failure to use when we can't identify the signed-in user. */
async function noUserFailure(): Promise<SaveFailure> {
  const state = await getSessionState();
  if (state.status === "offline") {
    return saveFailed("offline", "You're offline");
  }
  return saveFailed("auth", "Not signed in");
}

function fromRow(row: {
  id: string;
  mood: string | null;
  text: string;
  created_at: string;
}): JournalEntry {
  const ts = new Date(row.created_at).getTime();
  return {
    id: row.id,
    createdAt: ts,
    dateLabel: formatShortDate(ts),
    mood: row.mood,
    text: row.text,
  };
}

export async function hydrateJournalFromCloud(): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  const startTime = Date.now();
  try {
    const { data, error } = await supabase
      .from("journal_entries")
      .select("id, mood, text, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "journal",
        action: "read",
        status: isNetworkError(error) ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) return;

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await getUserId();
    if (currentId !== userId) return;

    const cloudEntries = data.map(fromRow);
    const cloudIds = new Set(cloudEntries.map((e) => e.id));
    // Preserve any local entries that have not been reconciled/synced to cloud yet
    const localOnly = readLocal().filter((e) => !cloudIds.has(e.id));
    const merged = [...localOnly, ...cloudEntries].sort((a, b) => b.createdAt - a.createdAt);
    writeLocal(merged);
  } catch (e) {
    const durationMs = Date.now() - startTime;
    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "read",
      status: isNetworkError(e) ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
  }
}

export async function addJournalEntry(input: {
  mood: string | null;
  text: string;
}): Promise<JournalEntry | null> {
  const text = input.text.trim();
  if (!text) return null;

  // 1. Construct client-side entry with immediate local ID
  const now = Date.now();
  const localId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `journal-${now}-${Math.random().toString(36).slice(2, 7)}`;

  const localEntry: JournalEntry = {
    id: localId,
    createdAt: now,
    dateLabel: formatShortDate(now),
    mood: input.mood,
    text,
  };

  // 2. Write to localStorage and notify UI immediately (local-first)
  writeLocal([localEntry, ...readLocal()]);
  emitJournalSaved(input.mood);

  // 3. Attempt cloud persistence asynchronously
  const userId = await getUserId();
  if (!userId) {
    reportSaveFailure("entry", await noUserFailure());
    return localEntry;
  }

  const startTime = Date.now();
  try {
    const { data, error } = await supabase
      .from("journal_entries")
      .insert({ user_id: userId, mood: input.mood, text })
      .select("id, mood, text, created_at")
      .single();

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error || !data) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "journal",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      reportSaveFailure(
        "entry",
        isOfflineStatus
          ? saveFailed("offline", "You're offline")
          : saveFailed("error", error?.message ?? "No row returned"),
      );
      // Retain the local entry — do NOT delete it, do NOT falsely report cloud success
      return localEntry;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: "success",
      latencyBucket,
    });

    // 4. Reconcile local entry with authoritative server record
    const serverEntry = fromRow(data);
    const currentId = await getUserId();
    if (currentId !== userId) return serverEntry;
    const current = readLocal();
    const reconciled = current.map((e) => (e.id === localEntry.id ? serverEntry : e));
    writeLocal(reconciled);
    return serverEntry;
  } catch (e) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    reportSaveFailure(
      "entry",
      isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", e instanceof Error ? e.message : "Unknown error"),
    );
    // Retain the local entry on error
    return localEntry;
  }
}

export async function deleteJournalEntry(id: string): Promise<SaveResult> {
  const before = readLocal();
  // optimistic local removal
  writeLocal(before.filter((e) => e.id !== id));
  const restore = () => writeLocal(before);
  const userId = await getUserId();
  if (!userId) {
    restore();
    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: "offline",
      latencyBucket: "<100ms",
      failureCategory: "auth_error",
    });
    const result = await noUserFailure();
    reportSaveFailure("entry", result);
    return result;
  }
  const startTime = Date.now();
  try {
    const { error } = await supabase
      .from("journal_entries")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);
    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      restore();
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "journal",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      const result = isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
      reportSaveFailure("entry", result);
      return result;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (e) {
    restore();
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    const result = isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", e instanceof Error ? e.message : "Unknown error");
    reportSaveFailure("entry", result);
    return result;
  }
}

export function clearLocalJournal() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: [] }));
}

export function countCurrentMonthJournalDays(entries: JournalEntry[]): number {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const days = new Set<string>();
  for (const entry of entries) {
    const d = new Date(entry.createdAt);
    if (d.getFullYear() === year && d.getMonth() === month) {
      days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    }
  }
  return days.size;
}

export function useJournalEntries() {
  const [entries, setEntries] = useState<JournalEntry[]>(() => readLocal());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setEntries(readLocal());
    void hydrateJournalFromCloud().finally(() => {
      setEntries(readLocal());
      setHydrated(true);
    });
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as JournalEntry[];
      setEntries(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setEntries(readLocal());
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const add = useCallback(async (input: { mood: string | null; text: string }) => {
    return addJournalEntry(input);
  }, []);

  const remove = useCallback(async (id: string) => {
    return deleteJournalEntry(id);
  }, []);

  return { entries, hydrated, add, remove };
}
