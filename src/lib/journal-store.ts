import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  reportSaveFailure,
  saveFailed,
  saveOk,
  type SaveFailure,
  type SaveResult,
} from "@/lib/save-feedback";
import {
  getCurrentUserId,
  getCachedUserId,
  getSessionState,
  isNetworkError,
} from "@/lib/session";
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

export const JOURNAL_INITIAL_PAGE_SIZE = 50;
export const JOURNAL_PAGE_SIZE = 50;
export const MAX_JOURNAL_PAGE_SIZE = 100;

export type JournalCursor = {
  createdAt: string; // Server ISO timestamp
  id: string; // Server UUID for compound tie-breaking
};

let oldestJournalCursor: JournalCursor | null = null;
let hasMoreCloudJournal = false;
let isLoadingOlderJournal = false;
let loadOlderJournalError: string | null = null;

export const JOURNAL_PAGINATION_EVENT = "bloom-journal-pagination-change";

function dispatchPaginationEvent(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(JOURNAL_PAGINATION_EVENT, {
        detail: {
          hasMore: hasMoreCloudJournal,
          loading: isLoadingOlderJournal,
          error: loadOlderJournalError,
        },
      }),
    );
  }
}

export function getHasMoreJournalEntries(): boolean {
  return hasMoreCloudJournal;
}

export function getIsLoadingOlderJournalEntries(): boolean {
  return isLoadingOlderJournal;
}

export function getLoadOlderJournalError(): string | null {
  return loadOlderJournalError;
}

export function getOldestJournalCursor(): JournalCursor | null {
  return oldestJournalCursor;
}

export function resetJournalPaginationState(): void {
  oldestJournalCursor = null;
  hasMoreCloudJournal = false;
  isLoadingOlderJournal = false;
  loadOlderJournalError = null;
  dispatchPaginationEvent();
}

export async function hydrateJournalFromCloud(): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  const startTime = Date.now();
  try {
    let query = supabase
      .from("journal_entries")
      .select("id, mood, text, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    // Compound secondary ordering if available on builder
    if (typeof (query as unknown as { order: unknown }).order === "function") {
      query = (query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }).order("id", { ascending: false });
    }

    const { data, error } = await query.limit(JOURNAL_INITIAL_PAGE_SIZE);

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
      // Do not clear hasMore on error so user or retry can re-attempt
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

    const cloudRows = data as Array<{
      id: string;
      mood: string | null;
      text: string;
      created_at: string;
    }>;

    hasMoreCloudJournal = cloudRows.length === JOURNAL_INITIAL_PAGE_SIZE;
    if (cloudRows.length > 0) {
      const oldestRow = cloudRows[cloudRows.length - 1];
      oldestJournalCursor = {
        createdAt: oldestRow.created_at,
        id: oldestRow.id,
      };
    } else {
      oldestJournalCursor = null;
    }
    dispatchPaginationEvent();

    const cloudEntries = cloudRows.map(fromRow);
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

/**
 * Keyset pagination helper: loads older journal entries beyond the current cursor.
 *
 * Uses compound keyset pagination on (created_at DESC, id DESC) to guarantee:
 * - Deterministic ordering without skipped or duplicated entries, even on timestamp collisions.
 * - Resilience to new entries being added at the top of the journal.
 * - Local-first merge preserving any unsynced local drafts.
 */
export async function fetchOlderJournalEntries(
  pageSize: number = JOURNAL_PAGE_SIZE,
): Promise<{ loaded: number; hasMore: boolean }> {
  if (isLoadingOlderJournal) {
    return { loaded: 0, hasMore: hasMoreCloudJournal };
  }

  if (!oldestJournalCursor || !hasMoreCloudJournal) {
    return { loaded: 0, hasMore: false };
  }

  // Capture cursor synchronously before any await to guard against concurrent mutations/clears
  const cursorCreatedAt = oldestJournalCursor.createdAt;
  const cursorId = oldestJournalCursor.id;

  // Set loading state synchronously to prevent concurrent invocations from both firing
  isLoadingOlderJournal = true;
  loadOlderJournalError = null;
  dispatchPaginationEvent();

  const boundedPageSize = Math.min(Math.max(1, pageSize), MAX_JOURNAL_PAGE_SIZE);
  const startTime = Date.now();

  try {
    const userId = await getUserId();
    if (!userId) {
      return { loaded: 0, hasMore: hasMoreCloudJournal };
    }
    let query = supabase
      .from("journal_entries")
      .select("id, mood, text, created_at")
      .eq("user_id", userId)
      .or(`created_at.lt.${cursorCreatedAt},and(created_at.eq.${cursorCreatedAt},id.lt.${cursorId})`)
      .order("created_at", { ascending: false });

    if (typeof (query as unknown as { order: unknown }).order === "function") {
      query = (query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }).order("id", { ascending: false });
    }

    const { data, error } = await query.limit(boundedPageSize);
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
      loadOlderJournalError = isNetworkError(error)
        ? "You're offline. Older moments will be here when you return."
        : "Unable to load older moments. Tap to try again.";
      // Do not advance cursor or reset hasMore on failure
      return { loaded: 0, hasMore: hasMoreCloudJournal };
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) {
      return { loaded: 0, hasMore: hasMoreCloudJournal };
    }

    // In-flight race guard: verify active user hasn't switched
    const currentId = await getUserId();
    if (currentId !== userId) {
      return { loaded: 0, hasMore: false };
    }

    const cloudRows = data as Array<{
      id: string;
      mood: string | null;
      text: string;
      created_at: string;
    }>;

    hasMoreCloudJournal = cloudRows.length === boundedPageSize;

    if (cloudRows.length > 0) {
      const lastRow = cloudRows[cloudRows.length - 1];
      oldestJournalCursor = {
        createdAt: lastRow.created_at,
        id: lastRow.id,
      };
    }

    const currentLocal = readLocal();
    const existingIds = new Set(currentLocal.map((e) => e.id));
    const newEntries = cloudRows.map(fromRow).filter((e) => !existingIds.has(e.id));
    const merged = [...currentLocal, ...newEntries].sort((a, b) => b.createdAt - a.createdAt);
    writeLocal(merged);

    return { loaded: newEntries.length, hasMore: hasMoreCloudJournal };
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
    loadOlderJournalError = isNetworkError(e)
      ? "You're offline. Older moments will be here when you return."
      : "Unable to load older moments. Tap to try again.";
    return { loaded: 0, hasMore: hasMoreCloudJournal };
  } finally {
    isLoadingOlderJournal = false;
    dispatchPaginationEvent();
  }
}

/**
 * Explicit, bounded-page retrieval of all cloud journal entries for export.
 *
 * Downloads all cloud entries in pages of 100 using keyset pagination,
 * merges with any unsynced local entries, and deduplicates by entry ID.
 *
 * Guarantees:
 * - Does NOT alter normal UI local storage hydration.
 * - Does NOT present a partial archive if cloud retrieval fails.
 * - Re-checks user identity during retrieval to prevent multi-user mixups.
 */
export async function fetchAllJournalEntriesForExport(userId: string): Promise<JournalEntry[]> {
  const PAGE_SIZE = 100;
  let cursor: JournalCursor | null = null;
  const cloudEntries: JournalEntry[] = [];
  let hasMore = true;
  const initialSessionUser = await getUserId();

  while (hasMore) {
    // Race guard: verify active user hasn't switched accounts during paging
    const currentCachedId = getCachedUserId();
    if (currentCachedId && currentCachedId !== userId) {
      throw new Error("Active user session changed during export journal retrieval.");
    }
    const currentSessionId = await getUserId();
    if (currentSessionId && currentSessionId !== userId) {
      throw new Error("Active user session changed during export journal retrieval.");
    }

    let query = supabase
      .from("journal_entries")
      .select("id, mood, text, created_at")
      .eq("user_id", userId);

    if (cursor) {
      query = query.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
      );
    }

    query = query.order("created_at", { ascending: false });
    if (typeof (query as unknown as { order: unknown }).order === "function") {
      query = (query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }).order("id", { ascending: false });
    }

    const { data, error } = await query.limit(PAGE_SIZE);

    if (error) {
      throw new Error(`Failed to retrieve cloud journal entries for export: ${error.message}`);
    }

    if (!data || data.length === 0) {
      hasMore = false;
      break;
    }

    const rows = data as Array<{
      id: string;
      mood: string | null;
      text: string;
      created_at: string;
    }>;

    for (const row of rows) {
      cloudEntries.push(fromRow(row));
    }

    if (rows.length < PAGE_SIZE) {
      hasMore = false;
    } else {
      const last = rows[rows.length - 1];
      cursor = { createdAt: last.created_at, id: last.id };
    }
  }

  // Merge with local entries (e.g. unsynced offline entries) deduplicating by ID
  const localEntries = readLocal();
  const entryMap = new Map<string, JournalEntry>();

  // Add cloud entries first
  for (const entry of cloudEntries) {
    entryMap.set(entry.id, entry);
  }
  // Local entries overlay/add local-only entries
  for (const entry of localEntries) {
    if (!entryMap.has(entry.id)) {
      entryMap.set(entry.id, entry);
    }
  }

  return Array.from(entryMap.values()).sort((a, b) => b.createdAt - a.createdAt);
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
  resetJournalPaginationState();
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
  const [hasMore, setHasMore] = useState<boolean>(() => getHasMoreJournalEntries());
  const [loadingMore, setLoadingMore] = useState<boolean>(() => getIsLoadingOlderJournalEntries());
  const [loadMoreError, setLoadMoreError] = useState<string | null>(() => getLoadOlderJournalError());

  useEffect(() => {
    setEntries(readLocal());
    setHasMore(getHasMoreJournalEntries());
    setLoadingMore(getIsLoadingOlderJournalEntries());
    setLoadMoreError(getLoadOlderJournalError());

    void hydrateJournalFromCloud().finally(() => {
      setEntries(readLocal());
      setHydrated(true);
      setHasMore(getHasMoreJournalEntries());
      setLoadingMore(getIsLoadingOlderJournalEntries());
      setLoadMoreError(getLoadOlderJournalError());
    });

    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as JournalEntry[];
      setEntries(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setEntries(readLocal());
    };
    const onPaginationChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        hasMore: boolean;
        loading: boolean;
        error: string | null;
      };
      if (detail) {
        setHasMore(detail.hasMore);
        setLoadingMore(detail.loading);
        setLoadMoreError(detail.error);
      }
    };

    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    window.addEventListener(JOURNAL_PAGINATION_EVENT, onPaginationChange);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(JOURNAL_PAGINATION_EVENT, onPaginationChange);
    };
  }, []);

  const add = useCallback(async (input: { mood: string | null; text: string }) => {
    return addJournalEntry(input);
  }, []);

  const remove = useCallback(async (id: string) => {
    return deleteJournalEntry(id);
  }, []);

  const loadOlder = useCallback(async (pageSize?: number) => {
    return fetchOlderJournalEntries(pageSize);
  }, []);

  return {
    entries,
    hydrated,
    add,
    remove,
    hasMore,
    loadingMore,
    loadMoreError,
    loadOlder,
  };
}
