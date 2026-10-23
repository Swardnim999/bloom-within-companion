import { useEffect, useState } from "react";
import type { ActivityCategory } from "./activity-types";
import { todayKey, getSymptomsFor, setSymptomsFor } from "@/lib/symptoms-store";
import { normalizeDateKeyToISO } from "@/lib/companion/context";

/**
 * Move & Flow Session Completion Tracking
 *
 * Provides typed, local-first persistence for completed movement sessions in Bloom Within.
 *
 * Privacy & Architecture Guarantees:
 * 1. LOCAL-FIRST: Stored in localStorage under "bloom.move.sessions.v1" with in-memory fallback.
 * 2. USER-SCOPED: Registered in PROTECTED_DATA_KEYS and cleared on logout/account switch.
 * 3. IDEMPOTENT: Deduplicates rapid or repeated completions of the same activity on the same date.
 * 4. CANONICAL INTEGRATION: Connects completed movement to existing self-care timeline, restful days,
 *    and Companion context by safely ensuring "gentle movement" is marked in today's wellness check-in.
 */

export const MOVE_SESSIONS_STORAGE_KEY = "bloom.move.sessions.v1";
export const MOVE_SESSIONS_EVENT = "bloom-move-session-change";

export interface CompletedMoveSession {
  id: string;
  activityId: string;
  activityName: string;
  category?: ActivityCategory;
  durationSeconds: number;
  completedAt: number;
  dateKey: string;
}

export interface RecordMoveSessionParams {
  activityId: string;
  activityName: string;
  category?: ActivityCategory;
  durationSeconds: number;
  dateKey?: string;
  completedAt?: number;
}

// In-memory fallback for SSR or environments without localStorage
let inMemorySessions: CompletedMoveSession[] = [];
let lastMoveStorageError: string | null = null;

export function getLastMoveStorageError(): string | null {
  return lastMoveStorageError;
}

export function clearLastMoveStorageError(): void {
  lastMoveStorageError = null;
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
function writeAllMoveSessions(sessions: CompletedMoveSession[]): void {
  inMemorySessions = [...sessions];
  if (typeof window === "undefined" || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(MOVE_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    window.dispatchEvent(new CustomEvent(MOVE_SESSIONS_EVENT, { detail: { sessions } }));
    try {
      window.dispatchEvent(new StorageEvent("storage", { key: MOVE_SESSIONS_STORAGE_KEY }));
    } catch {
      /* ignore */
    }
  } catch {
    /* ignore storage quota or serialization error */
  }
}

/**
 * Records a completed movement session.
 *
 * Guarantees:
 * 1. Only completed sessions are recorded.
 * 2. Idempotent: Rapid duplicate calls (within 60 seconds) for the same activity on the same date
 *    return the existing completed record without duplicating.
 * 3. Seamlessly ensures "gentle movement" is marked in today's wellness symptoms to connect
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

  const session: CompletedMoveSession = {
    id: `move-session-${activityId}-${completedAt}`,
    activityId,
    activityName,
    ...(params.category ? { category: params.category } : {}),
    durationSeconds,
    completedAt,
    dateKey,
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

  return session;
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
 * Clears all local move session records (e.g. on logout or account switch).
 */
export function clearLocalMoveSessions(): void {
  inMemorySessions = [];
  lastMoveStorageError = null;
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
