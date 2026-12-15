import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  reportSaveFailure,
  saveFailed,
  saveOk,
  type SaveFailure,
  type SaveResult,
} from "@/lib/save-feedback";
import { getCurrentUserId, getCachedUserId, getSessionState, isNetworkError } from "@/lib/session";
import { emitJournalSaved } from "@/lib/companion/events";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";

export type JournalEntry = {
  id: string;
  clientEntryId?: string;
  createdAt: number;
  dateLabel: string;
  mood: string | null;
  text: string;
  syncedAt?: number;
};

const STORAGE_KEY = "bloom.journal.entries.v1";
const EVENT = "bloom-journal-change";

export const PENDING_JOURNAL_KEY = (userId: string) => `bloom.journal.pending_sync.${userId}.v1`;
export const JOURNAL_TOMBSTONES_KEY = (userId: string) => `bloom.journal.tombstones.${userId}.v1`;

export type PendingJournalEntry = {
  clientEntryId: string;
  localId: string;
  mood: string | null;
  text: string;
  createdAt: number;
};

export type JournalTombstone = {
  id: string;
  clientEntryId?: string;
  deletedAt: number;
};

export function getPendingJournalEntries(userId: string): PendingJournalEntry[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const raw = window.localStorage.getItem(PENDING_JOURNAL_KEY(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setPendingJournalEntries(userId: string, entries: PendingJournalEntry[]): boolean {
  if (typeof window === "undefined" || !userId) return false;
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(PENDING_JOURNAL_KEY(userId));
    } else {
      window.localStorage.setItem(PENDING_JOURNAL_KEY(userId), JSON.stringify(entries));
    }
    return true;
  } catch (err) {
    console.error("Failed to persist pending journal entries to localStorage:", err);
    return false;
  }
}

export function recordPendingJournalEntry(userId: string, entry: PendingJournalEntry): boolean {
  const existing = getPendingJournalEntries(userId);
  const filtered = existing.filter((e) => e.clientEntryId !== entry.clientEntryId);
  return setPendingJournalEntries(userId, [...filtered, entry]);
}

export function removePendingJournalEntry(userId: string, clientEntryId: string): void {
  const existing = getPendingJournalEntries(userId);
  const filtered = existing.filter(
    (e) => e.clientEntryId !== clientEntryId && e.localId !== clientEntryId,
  );
  setPendingJournalEntries(userId, filtered);
}

export function clearPendingJournal(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.removeItem(PENDING_JOURNAL_KEY(userId));
  } catch {}
}

export function getJournalTombstones(userId: string): JournalTombstone[] {
  if (typeof window === "undefined" || !userId) return [];
  try {
    const raw = window.localStorage.getItem(JOURNAL_TOMBSTONES_KEY(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function setJournalTombstones(userId: string, tombstones: JournalTombstone[]): boolean {
  if (typeof window === "undefined" || !userId) return false;
  try {
    if (tombstones.length === 0) {
      window.localStorage.removeItem(JOURNAL_TOMBSTONES_KEY(userId));
    } else {
      window.localStorage.setItem(JOURNAL_TOMBSTONES_KEY(userId), JSON.stringify(tombstones));
    }
    return true;
  } catch (err) {
    console.error("Failed to persist journal tombstones to localStorage:", err);
    return false;
  }
}

export function recordJournalTombstone(userId: string, tombstone: JournalTombstone): boolean {
  const existing = getJournalTombstones(userId);
  const filtered = existing.filter(
    (t) =>
      t.id !== tombstone.id &&
      (!tombstone.clientEntryId || t.clientEntryId !== tombstone.clientEntryId),
  );
  return setJournalTombstones(userId, [...filtered, tombstone]);
}

export function removeJournalTombstone(userId: string, id: string, clientEntryId?: string): void {
  const existing = getJournalTombstones(userId);
  const filtered = existing.filter(
    (t) => t.id !== id && (!clientEntryId || t.clientEntryId !== clientEntryId),
  );
  setJournalTombstones(userId, filtered);
}

export function clearJournalTombstones(userId: string): void {
  if (typeof window === "undefined" || !userId) return;
  try {
    window.localStorage.removeItem(JOURNAL_TOMBSTONES_KEY(userId));
  } catch {}
}

export function isJournalTombstoned(
  userId: string,
  id: string,
  clientEntryId?: string | null,
): boolean {
  const tombstones = getJournalTombstones(userId);
  return tombstones.some(
    (t) => t.id === id || (Boolean(clientEntryId) && t.clientEntryId === clientEntryId),
  );
}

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

function writeLocal(entries: JournalEntry[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    window.dispatchEvent(new CustomEvent(EVENT, { detail: entries }));
    return true;
  } catch (err) {
    console.error("Failed to write journal entries to localStorage:", err);
    return false;
  }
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
  client_entry_id?: string | null;
  mood: string | null;
  text: string;
  created_at: string;
}): JournalEntry {
  const ts = new Date(row.created_at).getTime();
  return {
    id: row.id,
    clientEntryId: row.client_entry_id ?? undefined,
    createdAt: ts,
    dateLabel: formatShortDate(ts),
    mood: row.mood,
    text: row.text,
    syncedAt: ts,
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
      .select("id, client_entry_id, mood, text, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    // Compound secondary ordering if available on builder
    if (typeof (query as unknown as { order: unknown }).order === "function") {
      query = (
        query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }
      ).order("id", { ascending: false });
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
      client_entry_id?: string | null;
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

    // Filter out tombstoned entries so stale cloud reads cannot resurrect deleted moments
    const validCloudRows = cloudRows.filter(
      (r) => !isJournalTombstoned(userId, r.id, r.client_entry_id),
    );
    const cloudEntries = validCloudRows.map(fromRow);
    const cloudIds = new Set(cloudEntries.map((e) => e.id));
    const cloudClientIds = new Set(
      cloudEntries.map((e) => e.clientEntryId).filter((id): id is string => Boolean(id)),
    );

    // Preserve any local entries that have not been reconciled/synced to cloud yet and not tombstoned
    const localOnly = readLocal().filter(
      (e) =>
        !cloudIds.has(e.id) &&
        (!e.clientEntryId || !cloudClientIds.has(e.clientEntryId)) &&
        !isJournalTombstoned(userId, e.id, e.clientEntryId),
    );
    const merged = [...localOnly, ...cloudEntries].sort((a, b) => b.createdAt - a.createdAt);
    writeLocal(merged);

    // Trigger asynchronous outbox sync for pending entries and tombstones
    void syncPendingJournalEntriesToCloud(userId);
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
      .select("id, client_entry_id, mood, text, created_at")
      .eq("user_id", userId)
      .or(
        `created_at.lt.${cursorCreatedAt},and(created_at.eq.${cursorCreatedAt},id.lt.${cursorId})`,
      )
      .order("created_at", { ascending: false });

    if (typeof (query as unknown as { order: unknown }).order === "function") {
      query = (
        query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }
      ).order("id", { ascending: false });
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
      client_entry_id?: string | null;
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

    // Filter out tombstoned entries
    const validRows = cloudRows.filter(
      (r) => !isJournalTombstoned(userId, r.id, r.client_entry_id),
    );
    const currentLocal = readLocal();
    const existingIds = new Set(currentLocal.map((e) => e.id));
    const existingClientIds = new Set(
      currentLocal.map((e) => e.clientEntryId).filter((id): id is string => Boolean(id)),
    );
    const newEntries = validRows
      .map(fromRow)
      .filter(
        (e) =>
          !existingIds.has(e.id) && (!e.clientEntryId || !existingClientIds.has(e.clientEntryId)),
      );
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
      .select("id, client_entry_id, mood, text, created_at")
      .eq("user_id", userId);

    if (cursor) {
      query = query.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
      );
    }

    query = query.order("created_at", { ascending: false });
    if (typeof (query as unknown as { order: unknown }).order === "function") {
      query = (
        query as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof query }
      ).order("id", { ascending: false });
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
      client_entry_id?: string | null;
      mood: string | null;
      text: string;
      created_at: string;
    }>;

    for (const row of rows) {
      if (!isJournalTombstoned(userId, row.id, row.client_entry_id)) {
        cloudEntries.push(fromRow(row));
      }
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
    if (entry.clientEntryId) {
      entryMap.set(entry.clientEntryId, entry);
    }
  }
  // Local entries overlay/add local-only entries, skipping tombstones
  for (const entry of localEntries) {
    if (!isJournalTombstoned(userId, entry.id, entry.clientEntryId)) {
      if (!entryMap.has(entry.id) && (!entry.clientEntryId || !entryMap.has(entry.clientEntryId))) {
        entryMap.set(entry.id, entry);
      }
    }
  }

  return Array.from(new Set(entryMap.values())).sort((a, b) => b.createdAt - a.createdAt);
}

export async function addJournalEntry(input: {
  mood: string | null;
  text: string;
}): Promise<JournalEntry | null> {
  const text = input.text.trim();
  if (!text) return null;

  // 1. Construct client-side entry with stable client identifier
  const now = Date.now();
  const clientEntryId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `journal-${now}-${Math.random().toString(36).slice(2, 7)}`;

  const localEntry: JournalEntry = {
    id: clientEntryId,
    clientEntryId,
    createdAt: now,
    dateLabel: formatShortDate(now),
    mood: input.mood,
    text,
  };

  // 2. Write to localStorage and notify UI immediately (local-first)
  const expectedUserId = getCachedUserId();
  const previous = readLocal();
  const writeSuccess = writeLocal([localEntry, ...previous]);
  if (!writeSuccess) {
    reportSaveFailure(
      "entry",
      saveFailed("error", "Storage quota exceeded. Unable to save journal entry."),
    );
    return null;
  }
  emitJournalSaved(input.mood);

  // 3. Attempt cloud persistence asynchronously
  const userId = await getUserId();
  if (expectedUserId && userId && userId !== expectedUserId) {
    return null;
  }
  if (!userId) {
    reportSaveFailure("entry", await noUserFailure());
    return localEntry;
  }

  // Record into durable pending outbox before attempting cloud network call
  const outboxSuccess = recordPendingJournalEntry(userId, {
    clientEntryId,
    localId: clientEntryId,
    mood: input.mood,
    text,
    createdAt: now,
  });

  if (!outboxSuccess) {
    // If pending mutation cannot be durably recorded, do not proceed as though safely queued.
    // Roll back local entry to preserve previous valid state.
    writeLocal(previous);
    reportSaveFailure(
      "entry",
      saveFailed("error", "Storage quota exceeded. Unable to queue journal entry."),
    );
    return null;
  }

  const startTime = Date.now();
  try {
    const builder = supabase.from("journal_entries");
    const query =
      typeof (builder as unknown as { upsert?: unknown }).upsert === "function"
        ? (
            builder as unknown as {
              upsert: (
                values: unknown,
                options?: unknown,
              ) => {
                select: (cols: string) => {
                  single: () => Promise<{ data: unknown; error: unknown }>;
                };
              };
            }
          ).upsert(
            {
              user_id: userId,
              client_entry_id: clientEntryId,
              mood: input.mood,
              text,
              created_at: new Date(now).toISOString(),
            },
            { onConflict: "user_id,client_entry_id" },
          )
        : builder.insert({ user_id: userId, mood: input.mood, text });

    const { data, error } = await (
      query as unknown as {
        select: (cols: string) => {
          single: () => Promise<{
            data: {
              id: string;
              client_entry_id?: string | null;
              mood: string | null;
              text: string;
              created_at: string;
            } | null;
            error: { message?: string } | null;
          }>;
        };
      }
    )
      .select("id, client_entry_id, mood, text, created_at")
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
      // Retain the local entry in storage and in pending outbox
      return localEntry;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: "success",
      latencyBucket,
    });

    // Cloud write succeeded: clear from durable outbox
    removePendingJournalEntry(userId, clientEntryId);

    // 4. Reconcile local entry with authoritative server record
    const serverEntry = fromRow(data);
    const currentId = await getUserId();
    if (currentId !== userId) return serverEntry;
    const current = readLocal();
    const reconciled = current.map((e) =>
      e.id === localEntry.id || (e.clientEntryId && e.clientEntryId === clientEntryId)
        ? serverEntry
        : e,
    );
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
    // Retain the local entry in storage and in pending outbox on error
    return localEntry;
  }
}

export async function deleteJournalEntry(id: string): Promise<SaveResult> {
  const before = readLocal();
  const entryToDelete = before.find((e) => e.id === id);
  const clientEntryId = entryToDelete?.clientEntryId;

  const userId = await getUserId();
  if (!userId) {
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

  // Ensure tombstone persistence cannot fail silently and cause resurrection.
  const tombstoneSuccess = recordJournalTombstone(userId, {
    id,
    clientEntryId,
    deletedAt: Date.now(),
  });

  if (!tombstoneSuccess) {
    const failure = saveFailed(
      "error",
      "Storage quota exceeded. Unable to record journal entry deletion.",
    );
    reportSaveFailure("entry", failure);
    return failure;
  }

  // 1. Optimistic local removal immediately
  const localRemoved = writeLocal(before.filter((e) => e.id !== id));
  if (!localRemoved) {
    // Roll back tombstone and preserve previous local state
    removeJournalTombstone(userId, id, clientEntryId);
    writeLocal(before);
    const failure = saveFailed(
      "error",
      "Storage quota exceeded. Unable to record journal entry deletion.",
    );
    reportSaveFailure("entry", failure);
    return failure;
  }

  // If entry was in pending creation outbox, remove it so we don't upload it later
  if (clientEntryId) {
    removePendingJournalEntry(userId, clientEntryId);
  }
  removePendingJournalEntry(userId, id);

  const startTime = Date.now();
  try {
    let deleteQuery = supabase.from("journal_entries").delete().eq("user_id", userId);

    if (clientEntryId) {
      deleteQuery = deleteQuery.or(`id.eq.${id},client_entry_id.eq.${clientEntryId}`);
    } else {
      deleteQuery = deleteQuery.eq("id", id);
    }

    const { error } = await deleteQuery;
    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      // KEEP THE TOMBSTONE on error/offline! Do NOT restore entry locally.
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

    // Success: remove tombstone
    removeJournalTombstone(userId, id, clientEntryId);

    emitTelemetry({
      event: "supabase_sync",
      operation: "journal",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (e) {
    // KEEP THE TOMBSTONE on exception/offline! Do NOT restore entry locally.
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

let isSyncingJournal = false;

/**
 * Asynchronously synchronizes any pending local journal entries and tombstones to Supabase.
 * Single-flight protected and race-safe.
 */
export async function syncPendingJournalEntriesToCloud(targetUserId?: string): Promise<number> {
  if (isSyncingJournal) return 0;
  isSyncingJournal = true;
  let syncedCount = 0;
  try {
    const userId = targetUserId || (await getUserId());
    if (!userId) return 0;

    // 1. Process pending tombstones (offline deletions)
    const tombstones = getJournalTombstones(userId);
    for (const tombstone of tombstones) {
      const activeId = await getUserId();
      if (activeId !== userId) return syncedCount;

      try {
        let deleteQuery = supabase.from("journal_entries").delete().eq("user_id", userId);

        if (tombstone.clientEntryId) {
          deleteQuery = deleteQuery.or(
            `id.eq.${tombstone.id},client_entry_id.eq.${tombstone.clientEntryId}`,
          );
        } else {
          deleteQuery = deleteQuery.eq("id", tombstone.id);
        }

        const { error } = await deleteQuery;
        if (!error) {
          removeJournalTombstone(userId, tombstone.id, tombstone.clientEntryId);
          syncedCount++;
        }
      } catch {
        /* will retry next time */
      }
    }

    // 2. Process pending creations/upserts
    const pending = getPendingJournalEntries(userId);
    for (const entry of pending) {
      const activeId = await getUserId();
      if (activeId !== userId) return syncedCount;

      // Skip if deleted/tombstoned in the meantime
      if (isJournalTombstoned(userId, entry.localId, entry.clientEntryId)) {
        removePendingJournalEntry(userId, entry.clientEntryId);
        continue;
      }

      try {
        const { data, error } = await supabase
          .from("journal_entries")
          .upsert(
            {
              user_id: userId,
              client_entry_id: entry.clientEntryId,
              mood: entry.mood,
              text: entry.text,
              created_at: new Date(entry.createdAt).toISOString(),
            },
            { onConflict: "user_id,client_entry_id" },
          )
          .select("id, client_entry_id, mood, text, created_at")
          .single();

        if (!error && data) {
          removePendingJournalEntry(userId, entry.clientEntryId);
          syncedCount++;

          // Reconcile local storage without duplicate rows
          const current = readLocal();
          const serverEntry = fromRow(data);
          const reconciled = current.map((e) =>
            e.id === entry.localId || (e.clientEntryId && e.clientEntryId === entry.clientEntryId)
              ? serverEntry
              : e,
          );
          writeLocal(reconciled);
        } else if (error && isNetworkError(error)) {
          // Break on network error to avoid hammering
          break;
        }
      } catch (err) {
        if (isNetworkError(err)) break;
      }
    }

    return syncedCount;
  } finally {
    isSyncingJournal = false;
  }
}

export function clearLocalJournal(userId?: string | null) {
  resetJournalPaginationState();
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    // Note: Account-scoped pending outbox and tombstones (bloom.journal.pending_sync.* and
    // bloom.journal.tombstones.*) persist across sessions so unsynced moments and deletions
    // are preserved and synchronized upon next sign-in.
  } catch {}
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
  const [loadMoreError, setLoadMoreError] = useState<string | null>(() =>
    getLoadOlderJournalError(),
  );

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
