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

export async function getSessionState(): Promise<SessionState> {
  // 1. Locally persisted session — no network needed.
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (user) return { status: "authenticated", userId: user.id };
  } catch (e) {
    if (looksLikeNetworkError(e)) return { status: "offline" };
  }

  // 2. No local session. If we're offline we simply can't know.
  if (isOffline()) return { status: "offline" };

  // 3. Confirm with the auth server.
  try {
    const { data, error } = await supabase.auth.getUser();
    if (data.user) return { status: "authenticated", userId: data.user.id };
    if (error && isNetworkError(error)) return { status: "offline" };
    return { status: "unauthenticated" };
  } catch (e) {
    if (looksLikeNetworkError(e)) return { status: "offline" };
    return { status: "unauthenticated" };
  }
}

/** Convenience: the current user id, or null when signed out / unknown. */
export async function getCurrentUserId(): Promise<string | null> {
  const state = await getSessionState();
  return state.status === "authenticated" ? state.userId : null;
}
