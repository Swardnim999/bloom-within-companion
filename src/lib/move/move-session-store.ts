import { useEffect, useState } from "react";
import type { ActivityCategory } from "./activity-types";
import { todayKey, getSymptomsFor, setSymptomsFor } from "@/lib/symptoms-store";
import { normalizeDateKeyToISO } from "@/lib/companion/context";
import { supabase } from "@/integrations/supabase/client";
import { getCurrentUserId, getCachedUserId, getLastKnownUserId, isNetworkError } from "@/lib/session";
import { saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";

/**
 * Move & Flow Session Completion Tracking & Cloud Persistence
 *
 * Provides typed, local-first persistence for completed movement sessions in Bloom Within,
 * seamlessly synchronized with Supabase `public.movement_sessions`.
 *
 * Privacy & Architecture Guarantees:
 * 1. LOCAL-FIRST: Stored immediately in localStorage under "bloom.move.sessions.v1" with in-memory fallback.
 * 2. NON-BLOCKING: Workout completion UI returns synchronously without waiting for network transport.
 * 3. STABLE IDENTIFIER: Session ID generated once (`move-session-${activityId}-${completedAt}`) and preserved.
 * 4. IDEMPOTENT SYNC: Cloud upserts use UNIQUE(user_id, client_session_id) on conflict.
 * 5. USER-SCOPED & CROSS-ACCOUNT SAFE: User A's un-synced sessions are never uploaded to User B.
 * 6. RETRY RESILIENT: Failed writes remain stored locally and are retried upon network reconnection.
 * 7. CANONICAL INTEGRATION: Connects completed movement to existing self-care timeline, restful days,
 *    and Companion context by ensuring "gentle movement" is marked in today's wellness check-in.
 */

export const MOVE_SESSIONS_STORAGE_KEY = "bloom.move.sessions.v1";
export const MOVE_SESSIONS_EVENT = "bloom-move-session-change";

export interface CompletedMoveSession {
  id: string; // Stable identifier: move-session-${activityId}-${completedAt}
  activityId: string;
  activityName: string;
  category?: ActivityCategory;
  durationSeconds: number;
  completedAt: number;
  dateKey: string;
  userId?: string;
  syncedAt?: number;
}

export interface RecordMoveSessionParams {
  activityId: string;
  activityName: string;
  category?: ActivityCategory;
  durationSeconds: number;
  dateKey?: string;
  completedAt?: number;
  userId?: string;
}

// In-memory fallback for SSR or environments without localStorage
let inMemorySessions: CompletedMoveSession[] = [];
let lastMoveStorageError: string | null = null;
let isSyncing = false;
let isHydrating = false;

export function getLastMoveStorageError(): string | null {
  return lastMoveStorageError;
}

export function clearLastMoveStorageError(): void {
  lastMoveStorageError = null;
}

export function isHydrationInProgress(): boolean {
  return isHydrating;
}

/**
 * Determines if an un-owned legacy session (created before userId tracking)
 * can be safely attributed to the current authenticated user.
 *
 * Rule: A legacy session is only backfilled if:
 * 1. A valid authenticated user is active.
 * 2. The device history has never recorded a different active user ID.
 */
export function canSafelyAttributeLegacySession(targetUserId: string): boolean {
  if (!targetUserId) return false;
  const lastKnown = getLastKnownUserId();
  return !lastKnown || lastKnown === targetUserId;
}

/**
 * Reads all completed movement sessions from localStorage or in-memory fallback.
 */
export function readAllMoveSessions(): CompletedMoveSession[] {
  if (typeof window === "undefined" || !window.localStorage) {
    return [...inMemorySessions];
  }
  try {
    const raw = window.localStorage.getItem(MOVE_SESSIONS_STORAGE_KEY);
    if (!raw) {
      lastMoveStorageError = null;
      return [];
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      lastMoveStorageError = "malformed_json";
      return [];
    }
    if (!Array.isArray(parsed)) {
      lastMoveStorageError = "invalid_format";
      return [];
    }
    const filtered = parsed.filter((item): item is CompletedMoveSession =>
      Boolean(
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.activityId === "string" &&
        typeof item.activityName === "string" &&
        typeof item.durationSeconds === "number" &&
        Number.isFinite(item.durationSeconds) &&
        item.durationSeconds > 0 &&
        typeof item.completedAt === "number" &&
        Number.isFinite(item.completedAt) &&
        item.completedAt > 0 &&
        typeof item.dateKey === "string",
      ),
    );
    lastMoveStorageError = null;
    return filtered;
  } catch {
    lastMoveStorageError = "storage_access_error";
    return [];
  }
}

/**
 * Persists all completed movement sessions and dispatches synchronization events.
 */
export function writeAllMoveSessions(
  sessions: CompletedMoveSession[],
  dispatchEvents = true,
): void {
  inMemorySessions = [...sessions];
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(MOVE_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    if (dispatchEvents) {
      window.dispatchEvent(new CustomEvent(MOVE_SESSIONS_EVENT, { detail: { sessions } }));
      try {
        window.dispatchEvent(new StorageEvent("storage", { key: MOVE_SESSIONS_STORAGE_KEY }));
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore storage quota or serialization error */
  }
}

/**
 * Marks a specific session as synced locally.
 */
function markSessionSyncedLocally(sessionId: string, userId: string): void {
  const current = readAllMoveSessions();
  let changed = false;
  const updated = current.map((s) => {
    if (s.id === sessionId) {
      changed = true;
      return {
        ...s,
        userId: s.userId || userId,
        syncedAt: s.syncedAt || Date.now(),
      };
    }
    return s;
  });
  if (changed) {
    writeAllMoveSessions(updated, false);
  }
}

/**
 * Upserts a single movement session to Supabase `public.movement_sessions`.
 * Idempotent: Uses (user_id, client_session_id) unique constraint on conflict.
 */
export async function upsertMoveSessionToCloud(
  session: CompletedMoveSession,
  targetUserId?: string,
): Promise<SaveResult> {
  const userId = targetUserId || session.userId || (await getCurrentUserId());
  if (!userId) {
    emitTelemetry({
      event: "supabase_sync",
      operation: "movement_sessions",
      action: "write",
      status: "offline",
      latencyBucket: "<100ms",
      failureCategory: "auth_error",
    });
    return saveFailed("auth", "Not signed in");
  }

  // Cross-user safety guard: Never upload User A's session to User B's account
  if (session.userId && session.userId !== userId) {
    return saveFailed("auth", "User identity mismatch");
  }

  // Legacy session safety check: If no userId, verify it is safe to attribute
  if (!session.userId && !canSafelyAttributeLegacySession(userId)) {
    return saveFailed("auth", "Unsafe legacy session attribution");
  }

  const sessionDate = normalizeDateKeyToISO(session.dateKey) || session.dateKey;
  const row = {
    user_id: userId,
    client_session_id: session.id,
    activity_id: session.activityId,
    activity_name: session.activityName,
    category: session.category ?? null,
    duration_seconds: session.durationSeconds,
    completed_at: new Date(session.completedAt).toISOString(),
    session_date: sessionDate,
  };

  const startTime = Date.now();
  try {
    const { error } = await supabase
      .from("movement_sessions")
      .upsert(row, { onConflict: "user_id,client_session_id" });

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOffline = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "movement_sessions",
        action: "write",
        status: isOffline ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return isOffline
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "movement_sessions",
      action: "write",
      status: "success",
      latencyBucket,
    });

    markSessionSyncedLocally(session.id, userId);
    return saveOk;
  } catch (e) {
    const durationMs = Date.now() - startTime;
    const isOffline = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "movement_sessions",
      action: "write",
      status: isOffline ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(e),
    });
    return isOffline
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", e instanceof Error ? e.message : "Unknown error");
  }
}

/**
 * Asynchronously synchronizes any pending (un-synced) local movement sessions to the cloud.
 */
export async function syncPendingMoveSessionsToCloud(targetUserId?: string): Promise<number> {
  if (isSyncing) return 0;
  isSyncing = true;
  try {
    const userId = targetUserId || (await getCurrentUserId());
    if (!userId) return 0;

    const all = readAllMoveSessions();
    const pending = all.filter((s) => !s.syncedAt);
    if (pending.length === 0) return 0;

    let successCount = 0;
    for (const session of pending) {
      // Validate ownership safety
      if (session.userId && session.userId !== userId) continue;
      if (!session.userId && !canSafelyAttributeLegacySession(userId)) continue;

      const res = await upsertMoveSessionToCloud(session, userId);
      if (res.ok) {
        successCount++;
      }
    }
    return successCount;
  } finally {
    isSyncing = false;
  }
}

/**
 * Records a completed movement session.
 *
 * Guarantees:
 * 1. Only completed sessions are recorded.
 * 2. Stable session identifier is assigned once at creation.
 * 3. Idempotent: Rapid duplicate calls (within 60 seconds) for the same activity on the same date
 *    return the existing completed record without duplicating.
 * 4. Local persistence is synchronous so the UI flow completes instantly.
 * 5. Asynchronously triggers cloud persistence and safely falls back when offline.
 * 6. Seamlessly ensures "gentle movement" is marked in today's wellness symptoms to connect
 *    with self-care timeline, restful days, and Companion context.
 */
export function recordMoveSession(params: RecordMoveSessionParams): CompletedMoveSession | null {
  const activityId = typeof params.activityId === "string" ? params.activityId.trim() : "";
  const activityName = typeof params.activityName === "string" ? params.activityName.trim() : "";

  if (!activityId || !activityName) {
    return null;
  }

  const completedAt =
    typeof params.completedAt === "number" &&
    Number.isFinite(params.completedAt) &&
    params.completedAt > 0
      ? params.completedAt
      : Date.now();

  const dateKey =
    typeof params.dateKey === "string" && params.dateKey.trim().length > 0
      ? params.dateKey.trim()
      : todayKey(new Date(completedAt));

  const rawDuration = params.durationSeconds;
  const durationSeconds =
    typeof rawDuration === "number" && Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.round(rawDuration)
      : 300;

  const existing = readAllMoveSessions();

  // Idempotency check: within 60s window for the same activity and date
  const DUPLICATE_WINDOW_MS = 60_000;
  const duplicate = existing.find(
    (s) =>
      s.activityId === activityId &&
      s.dateKey === dateKey &&
      Math.abs(s.completedAt - completedAt) < DUPLICATE_WINDOW_MS,
  );

  if (duplicate) {
    return duplicate;
  }

  const activeUserId = params.userId ?? getCachedUserId() ?? undefined;

  const session: CompletedMoveSession = {
    id: `move-session-${activityId}-${completedAt}`,
    activityId,
    activityName,
    ...(params.category ? { category: params.category } : {}),
    durationSeconds,
    completedAt,
    dateKey,
    ...(activeUserId ? { userId: activeUserId } : {}),
  };

  const updated = [session, ...existing];
  writeAllMoveSessions(updated);

  // Connect cleanly to existing wellness & Companion architecture:
  // ensure canonical "gentle movement" is present in symptoms for dateKey
  try {
    const CANONICAL_WELLNESS_TAG = "gentle movement";
    const currentSymptoms = getSymptomsFor(dateKey);
    const hasTag = currentSymptoms.some((s) => s.trim().toLowerCase() === CANONICAL_WELLNESS_TAG);
    if (!hasTag) {
      setSymptomsFor(dateKey, [...currentSymptoms, CANONICAL_WELLNESS_TAG]);
    }
  } catch {
    /* ignore wellness tag error */
  }

  // Trigger non-blocking cloud persistence
  void upsertMoveSessionToCloud(session).catch(() => {
    /* non-blocking */
  });

  return session;
}

/**
 * Hydrates movement sessions from Supabase into local storage.
 *
 * Rules:
 * 1. Confirms authenticated user.
 * 2. Fetches bounded initial window (past 90 days).
 * 3. Reconciles cloud records with local sessions by stable ID.
 * 4. Preserves older local sessions outside the 90-day window.
 * 5. Backfills any pending local sessions belonging to this user to the cloud.
 * 6. Dispatches movement-session change event if local state changes.
 */
export interface HydrationResult {
  importedCount: number;
  backfilledCount: number;
}

export async function hydrateMoveSessionsFromCloud(): Promise<HydrationResult> {
  if (isHydrating) return { importedCount: 0, backfilledCount: 0 };
  isHydrating = true;
  let importedCount = 0;
  let backfilledCount = 0;
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { importedCount: 0, backfilledCount: 0 };

    const now = new Date();
    const ninetyDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90, 12, 0, 0);
    const ninetyDaysAgoISO = `${ninetyDaysAgo.getFullYear()}-${String(ninetyDaysAgo.getMonth() + 1).padStart(2, "0")}-${String(ninetyDaysAgo.getDate()).padStart(2, "0")}`;

    const startTime = Date.now();
    const { data, error } = await supabase
      .from("movement_sessions")
      .select(
        "activity_id, activity_name, category, client_session_id, completed_at, created_at, duration_seconds, id, session_date, updated_at, user_id",
      )
      .eq("user_id", userId)
      .gte("session_date", ninetyDaysAgoISO)
      .order("session_date", { ascending: false })
      .order("completed_at", { ascending: false });

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOffline = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "movement_sessions",
        action: "read",
        status: isOffline ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return { importedCount: 0, backfilledCount: 0 };
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "movement_sessions",
      action: "read",
      status: "success",
      latencyBucket,
    });

    if (!data) return { importedCount: 0, backfilledCount: 0 };

    // In-flight race guard: ensure active user hasn't changed during fetch
    const currentUserId = await getCurrentUserId();
    if (currentUserId !== userId) return { importedCount: 0, backfilledCount: 0 };

    const localSessions = readAllMoveSessions();
    const cloudSessionMap = new Map<string, CompletedMoveSession>();

    for (const row of data) {
      cloudSessionMap.set(row.client_session_id, {
        id: row.client_session_id,
        activityId: row.activity_id,
        activityName: row.activity_name,
        category: (row.category as ActivityCategory) ?? undefined,
        durationSeconds: row.duration_seconds,
        completedAt: new Date(row.completed_at).getTime(),
        dateKey: row.session_date,
        userId: row.user_id,
        syncedAt: new Date(row.updated_at || row.created_at).getTime(),
      });
    }

    const mergedMap = new Map<string, CompletedMoveSession>();
    let changed = false;

    // 1. Process local sessions
    for (const local of localSessions) {
      const cloudMatch = cloudSessionMap.get(local.id);
      if (cloudMatch) {
        const updated: CompletedMoveSession = {
          ...local,
          userId: cloudMatch.userId,
          syncedAt: cloudMatch.syncedAt,
        };
        mergedMap.set(local.id, updated);
        if (!local.syncedAt || local.userId !== cloudMatch.userId) {
          changed = true;
        }
      } else {
        // Keep local session intact (pending upload or outside 90-day window)
        mergedMap.set(local.id, local);
      }
    }

    // 2. Add any cloud sessions that do not exist locally
    for (const [id, cloudSession] of cloudSessionMap.entries()) {
      if (!mergedMap.has(id)) {
        mergedMap.set(id, cloudSession);
        importedCount++;
        changed = true;
      }
    }

    const mergedList = Array.from(mergedMap.values()).sort(
      (a, b) => b.completedAt - a.completedAt,
    );

    if (changed || mergedList.length !== localSessions.length) {
      writeAllMoveSessions(mergedList);
    }

    // 3. Backfill any pending local sessions belonging to this user
    backfilledCount = await syncPendingMoveSessionsToCloud(userId);

    return { importedCount, backfilledCount };
  } catch (e) {
    const isOffline = isNetworkError(e);
    emitTelemetry({
      event: "supabase_sync",
      operation: "movement_sessions",
      action: "read",
      status: isOffline ? "offline" : "failure",
      latencyBucket: "<100ms",
      failureCategory: classifySupabaseFailure(e),
    });
    return { importedCount: 0, backfilledCount: 0 };
  } finally {
    isHydrating = false;
  }
}

/**
 * Returns all completed move sessions, optionally filtered by dateKey.
 * Normalizes date keys so both padded (YYYY-MM-DD) and unpadded (YYYY-M-D) keys match.
 */
export function getCompletedMoveSessions(dateKey?: string): CompletedMoveSession[] {
  const all = readAllMoveSessions();
  if (!dateKey) return all;
  const targetISO = normalizeDateKeyToISO(dateKey);
  return all.filter((s) => {
    if (s.dateKey === dateKey) return true;
    if (targetISO) {
      const sessionISO = normalizeDateKeyToISO(s.dateKey);
      return sessionISO === targetISO;
    }
    return false;
  });
}

/**
 * Returns completed move sessions for a specific date (padded or unpadded).
 */
export function getCompletedSessionsForDate(dateKey: string): CompletedMoveSession[] {
  return getCompletedMoveSessions(dateKey);
}

/**
 * Returns completed move sessions for today.
 */
export function getCompletedSessionsToday(): CompletedMoveSession[] {
  return getCompletedMoveSessions(todayKey());
}

/**
 * Returns all completed move sessions for export, filtered to the active user when authenticated.
 */
export function getMovementSessionsForExport(userId?: string | null): CompletedMoveSession[] {
  const all = readAllMoveSessions();
  if (!userId) return all;
  return all.filter((s) => !s.userId || s.userId === userId);
}

/**
 * Pure selector returning deduplicated, most-recent-first completed activity IDs
 * strictly scoped to the specified authenticated user ID.
 * Never mixes un-owned or cross-account sessions and safely ignores malformed entries.
 */
export function selectRecentCompletedActivityIdsForUser(
  sessions: readonly CompletedMoveSession[],
  userId?: string | null,
  referenceNow: number = Date.now(),
  lookbackMs: number = 48 * 60 * 60 * 1000,
  limit: number = 3,
): string[] {
  if (!userId || typeof userId !== "string" || !userId.trim()) {
    return [];
  }
  const cleanUserId = userId.trim();
  const safeNow = Number.isFinite(referenceNow) && referenceNow > 0 ? referenceNow : Date.now();
  const maxLimit = Math.max(0, Math.floor(limit));
  if (maxLimit === 0) return [];

  const latestByActivity = new Map<string, number>();

  for (const s of sessions) {
    if (!s || typeof s !== "object") continue;
    if (s.userId !== cleanUserId) continue;
    if (typeof s.activityId !== "string" || !s.activityId.trim()) continue;
    if (typeof s.completedAt !== "number" || !Number.isFinite(s.completedAt) || s.completedAt <= 0) {
      continue;
    }
    // Reject far-future corrupted timestamps and entries outside lookback window
    if (s.completedAt > safeNow + 60_000) continue;
    if (safeNow - s.completedAt > lookbackMs) continue;

    const actId = s.activityId.trim();
    const prev = latestByActivity.get(actId);
    if (prev === undefined || s.completedAt > prev) {
      latestByActivity.set(actId, s.completedAt);
    }
  }

  return Array.from(latestByActivity.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .slice(0, maxLimit)
    .map(([activityId]) => activityId);
}

/**
 * Clears all local move session records (e.g. on logout or account switch).
 */
export function clearLocalMoveSessions(): void {
  inMemorySessions = [];
  lastMoveStorageError = null;
  isSyncing = false;
  isHydrating = false;
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.removeItem(MOVE_SESSIONS_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(MOVE_SESSIONS_EVENT, { detail: { sessions: [] } }));
    try {
      window.dispatchEvent(new StorageEvent("storage", { key: MOVE_SESSIONS_STORAGE_KEY }));
    } catch {
      /* ignore */
    }
  } catch {
    /* ignore */
  }
}

/**
 * React hook to observe completed movement sessions.
 */
export function useCompletedMoveSessions(dateKey?: string): CompletedMoveSession[] {
  const [sessions, setSessions] = useState<CompletedMoveSession[]>(() =>
    getCompletedMoveSessions(dateKey),
  );

  useEffect(() => {
    setSessions(getCompletedMoveSessions(dateKey));

    const onCustomEvent = () => {
      setSessions(getCompletedMoveSessions(dateKey));
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === MOVE_SESSIONS_STORAGE_KEY) {
        setSessions(getCompletedMoveSessions(dateKey));
      }
    };

    window.addEventListener(MOVE_SESSIONS_EVENT, onCustomEvent);
    window.addEventListener("storage", onStorage);

    return () => {
      window.removeEventListener(MOVE_SESSIONS_EVENT, onCustomEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, [dateKey]);

  return sessions;
}
