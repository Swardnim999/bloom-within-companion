import { supabase } from "@/integrations/supabase/client";

/**
 * Session resolution that can tell "signed out" apart from "offline".
 *
 * Supabase's `getUser()` hits the network, so it fails while offline even when
 * the user has a perfectly valid, persisted session. We therefore read the
 * locally persisted session first and only fall back to a network check when
 * there is no session at all.
 */

export type SessionState =
  | { status: "authenticated"; userId: string }
  | { status: "unauthenticated" }
  | { status: "offline" };

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function looksLikeNetworkError(e: unknown): boolean {
  if (isOffline()) return true;
  const msg = (e instanceof Error ? e.message : String(e ?? "")).toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("fetch failed") ||
    msg.includes("timeout")
  );
}

/** True when the given Supabase error is a transport failure, not an auth denial. */
export function isNetworkError(e: unknown): boolean {
  if (!e) return false;
  const status = (e as { status?: number }).status;
  if (typeof status === "number" && status !== 0) return false;
  return looksLikeNetworkError(e);
}

let _cachedUserId: string | null = null;
let _lastKnownUserId: string | null = null;

function normalizeUserIdMarker(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "null" || trimmed === "undefined") return null;
  return trimmed;
}

export function setCachedUserId(id: string | null): void {
  const clean = normalizeUserIdMarker(id);
  if (clean) _lastKnownUserId = clean;
  _cachedUserId = clean;
}

/** Synchronous access to the currently known user ID from memory or local auth tokens. */
export function getCachedUserId(): string | null {
  if (_cachedUserId) return _cachedUserId;
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (
        key &&
        ((key.startsWith("sb-") && key.endsWith("-auth-token")) ||
          key.includes("supabase.auth.token"))
      ) {
        const item = window.localStorage.getItem(key);
        if (item) {
          const parsed = JSON.parse(item);
          const uid = normalizeUserIdMarker(parsed?.user?.id);
          if (uid) {
            _cachedUserId = uid;
            _lastKnownUserId = uid;
            return _cachedUserId;
          }
        }
      }
    }
  } catch {
    // Ignore JSON or storage errors
  }
  return null;
}

/** Returns the last known user ID prior to session termination, if available. */
export function getLastKnownUserId(): string | null {
  return _cachedUserId || _lastKnownUserId || getCachedUserId();
}

export function clearLastKnownUserId(): void {
  _lastKnownUserId = null;
}

if (typeof window !== "undefined") {
  try {
    supabase.auth.onAuthStateChange?.((_event, session) => {
      const uid = normalizeUserIdMarker(session?.user?.id);
      if (uid) {
        _lastKnownUserId = uid;
      }
      _cachedUserId = uid;
    });
  } catch {
    // Ignore in environments where Supabase proxy isn't initialized yet
  }
}

export async function getSessionState(): Promise<SessionState> {
  // 1. Locally persisted session — no network needed.
  try {
    const { data } = await supabase.auth.getSession();
    const uid = normalizeUserIdMarker(data.session?.user?.id);
    if (uid) {
      _cachedUserId = uid;
      _lastKnownUserId = uid;
      return { status: "authenticated", userId: uid };
    }
  } catch (e) {
    if (looksLikeNetworkError(e)) return { status: "offline" };
  }

  // 2. No local session. If we're offline we simply can't know.
  if (isOffline()) return { status: "offline" };

  // 3. Confirm with the auth server.
  try {
    const { data, error } = await supabase.auth.getUser();
    const uid = normalizeUserIdMarker(data.user?.id);
    if (uid) {
      _cachedUserId = uid;
      _lastKnownUserId = uid;
      return { status: "authenticated", userId: uid };
    }
    if (error && isNetworkError(error)) return { status: "offline" };
    _cachedUserId = null;
    return { status: "unauthenticated" };
  } catch (e) {
    if (looksLikeNetworkError(e)) return { status: "offline" };
    _cachedUserId = null;
    return { status: "unauthenticated" };
  }
}

/** Convenience: the current user id, or null when signed out / unknown. */
export async function getCurrentUserId(): Promise<string | null> {
  const state = await getSessionState();
  return state.status === "authenticated" ? state.userId : null;
}
