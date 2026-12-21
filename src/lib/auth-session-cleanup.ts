/**
 * Milestone N9 Step 6 — Multi-Session / Cross-User Privacy Isolation
 *
 * Centralized, race-safe coordinator for auth session transitions, cross-user cache invalidation,
 * and comprehensive signed-out local cleanup.
 *
 * PRIVACY GUARANTEES:
 * 1. ZERO CROSS-USER LEAKAGE: Switching users completely clears all previous-user local stores
 *    (journal, daily logs, moods, symptoms, profile, settings, nourish, conversation, onboarding)
 *    before hydrating the newly authenticated user's cloud data.
 * 2. LOCAL-FIRST PRESERVATION: Initial session and refresh for the SAME user strictly preserves
 *    valid local-first unsynced entries.
 * 3. SIGNED-OUT CLEANUP: Signing out purges all protected local user data across all stores.
 * 4. RACE RESILIENT: Guards against rapid auth transitions or out-of-order cleanup events.
 */

import {
  clearProfile,
  isOnboardingComplete,
  clearPendingProfile,
  clearPendingOnboarding,
} from "@/lib/profile-store";
import { clearLocalSettings, clearPendingSettings } from "@/lib/settings-store";
import {
  clearLocalJournal,
  clearPendingJournal,
  clearJournalTombstones,
} from "@/lib/journal-store";
import { clearLocalDailyLogs, clearPendingDailyLogs } from "@/lib/daily-log-store";
import { clearLocalMoods } from "@/lib/mood-store";
import { clearLocalSymptoms } from "@/lib/symptoms-store";
import { clearConversationStore } from "@/lib/companion/conversation-store";
import {
  clearLocalNourish,
  clearPendingNourish,
  getNourishStorageKey,
} from "@/lib/nourish/nourish-store";
import {
  clearLocalMoveSessions,
  clearPendingMoveSessions,
  MOVE_SESSIONS_STORAGE_KEY,
} from "@/lib/move/move-session-store";
import { clearLocalAffirmations } from "@/lib/affirmations";
import { getLastKnownUserId, clearLastKnownUserId, setCachedUserId } from "@/lib/session";
import { clearCompanionHandoff } from "@/lib/companion/ambient-handoff";
import { clearMoveHandoff } from "@/lib/companion/move-handoff";
import { clearNourishHandoff } from "@/lib/companion/nourish-handoff";
import { resetInterventionEngine } from "@/lib/companion/intervention";
import { clearAllOnboardingDrafts } from "@/lib/onboarding-draft";
import {
  clearCachedGentleRemindersSnapshot,
  unsubscribeLocalPushBestEffort,
} from "@/lib/notifications/client";

export const ACTIVE_USER_STORAGE_KEY = "bloom.active_user_id.v1";
export const AUTH_CLEANUP_EVENT = "bloom-auth-cleanup";

export const PROTECTED_DATA_KEYS = [
  "bloom.journal.entries.v1",
  "bloom.notes.byDay.v1",
  "bloom.mood.byDay.v1",
  "bloom.symptoms.byDay.v1",
  "bloom.symptoms.byDay",
  "bloom.water.byDay.v1",
  "bloom.onPeriod.byDay.v1",
  "bloom.settings.v1",
  MOVE_SESSIONS_STORAGE_KEY,
] as const;

/**
 * Returns the currently recorded active user ID from localStorage.
 */
export function getActiveStorageUserId(): string | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
    if (!raw) return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "null" || trimmed === "undefined") return null;
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Persists or removes the active user ID in localStorage.
 */
export function setActiveStorageUserId(id: string | null): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const trimmed = typeof id === "string" ? id.trim() : "";
    if (trimmed && trimmed !== "null" && trimmed !== "undefined") {
      window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
    }
  } catch {
    /* ignore storage write failures */
  }
}

/**
 * Clears all transient in-memory Companion handoffs, conversation context,
 * and ambient cooldown/banner state across session transitions.
 */
export function clearTransientCompanionState(): void {
  clearConversationStore();
  clearCompanionHandoff();
  clearMoveHandoff();
  clearNourishHandoff();
  resetInterventionEngine();
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent(AUTH_CLEANUP_EVENT));
    } catch {
      /* ignore */
    }
  }
}

/**
 * Detects whether any protected user data exists in local storage whose ownership cannot be established.
 * Excludes legitimate unauthenticated/pre-registration state (e.g. `bloom-onboarding` draft).
 */
export function hasUnscopedProtectedUserData(currentUserId?: string | null): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  try {
    for (const key of PROTECTED_DATA_KEYS) {
      const val = window.localStorage.getItem(key);
      if (!val) continue;
      const trimmed = val.trim();
      if (trimmed === "" || trimmed === "[]" || trimmed === "{}" || trimmed === "null") continue;
      return true;
    }

    // Check for any Nourish cache keys that do not belong to currentUserId (affirmations are already user-scoped per ID)
    const validNourishKey = currentUserId ? getNourishStorageKey(currentUserId) : null;
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key === "bloom.nourish.v1" ||
          (key.startsWith("bloom.nourish.") && !key.includes(".pending_sync.")))
      ) {
        if (key !== validNourishKey) {
          const val = window.localStorage.getItem(key);
          if (val && val.trim() && val.trim() !== "{}" && val.trim() !== "null") {
            return true;
          }
        }
      }
      if (key === "bloom.affirmations.v1.null") {
        const val = window.localStorage.getItem(key);
        if (val && val.trim() && val.trim() !== "{}" && val.trim() !== "null") {
          return true;
        }
      }
    }

    // Check if onboarding was completed by a prior user (not a guest draft)
    if (isOnboardingComplete()) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Explicitly purges all durable pending outboxes and tombstones for an account.
 * Intended for permanent account deletion, GDPR right-to-be-forgotten, and unit test cleanup.
 */
export function purgeAllUnsyncedAccountData(userId: string): void {
  clearPendingProfile(userId);
  clearPendingOnboarding(userId);
  clearPendingSettings(userId);
  clearPendingJournal(userId);
  clearJournalTombstones(userId);
  clearPendingDailyLogs(userId);
  clearPendingMoveSessions(userId);
  clearPendingNourish(userId);
}

/**
 * Centralized cleaner that resets all shared local-first data caches.
 * Protects against race conditions if targetUserId is specified and a new user session is already active.
 *
 * NOTE: Account-scoped pending outboxes (bloom.*.pending_sync.*) are intentionally preserved
 * so that offline / unsynchronized edits are never destroyed on logout or session transition.
 */
export function clearAllLocalUserData(targetUserId?: string | null): void {
  const activeUserId = getActiveStorageUserId();

  // Race safety: If targetUserId was specified, and a different user is currently active,
  // do not wipe the new user's newly established session state.
  if (targetUserId && activeUserId && activeUserId !== targetUserId) {
    clearLocalNourish(targetUserId);
    return;
  }

  const userToClear = targetUserId || activeUserId;

  // Clear all per-user stores using their existing clear functions
  clearProfile(userToClear);
  clearLocalSettings(userToClear);
  clearLocalJournal(userToClear);
  clearLocalDailyLogs(userToClear);
  clearLocalMoods();
  clearLocalSymptoms();
  clearLocalMoveSessions();
  clearLocalAffirmations(userToClear);
  clearTransientCompanionState();
  clearLocalNourish(userToClear);
  clearAllOnboardingDrafts();
  clearCachedGentleRemindersSnapshot();
  unsubscribeLocalPushBestEffort();
  clearLastKnownUserId();
  setCachedUserId(null);
  setActiveStorageUserId(null);

  // Clear any residual foreign or unscoped nourish keys (affirmations are handled cleanly per target/null in clearLocalAffirmations)
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (
          key &&
          (key === "bloom.nourish.v1" ||
            (key.startsWith("bloom.nourish.") && !key.includes(".pending_sync.")))
        ) {
          keysToRemove.push(key);
        }
      }
      for (const k of keysToRemove) {
        window.localStorage.removeItem(k);
      }
    } catch {
      /* ignore */
    }
  }
}

export type AuthTransitionResult = {
  isSwitch: boolean;
};

/**
 * Coordinates auth-state transitions (INITIAL_SESSION, SIGNED_IN, SIGNED_OUT, USER_UPDATED).
 *
 * Invariants:
 * - Same user: preserves valid local-first unsynced data without clearing.
 * - Different user: invalidates previous user's local stores before establishing new user identity.
 * - Signed out (newUserId === null): purges all protected local user data.
 * - Guest / Unauthenticated: does not wipe anonymous onboarding draft state unless an authenticated session previously existed.
 * - Missing marker + legacy protected data: purges unowned protected data before establishing the new user session.
 * - Missing marker + legitimate guest onboarding draft: preserves draft onboarding state.
 */
export function handleAuthUserTransition(newUserId: string | null): AuthTransitionResult {
  const previousUserId = getActiveStorageUserId();

  // 1. Signed out / session lost
  if (!newUserId) {
    const lastKnownId = getLastKnownUserId();
    const hasProtected = hasUnscopedProtectedUserData(null);
    if (!previousUserId && !lastKnownId && !hasProtected) {
      // Genuine guest/pre-registration user with only draft onboarding state:
      // clear only transient in-memory Companion state and cached identity.
      clearTransientCompanionState();
      setCachedUserId(null);
      return { isSwitch: false };
    }
    const targetId = previousUserId || lastKnownId;
    clearAllLocalUserData(targetId);
    return { isSwitch: false };
  }

  const cleanNewId = newUserId.trim();
  if (!cleanNewId || cleanNewId === "null" || cleanNewId === "undefined") {
    const lastKnownId = getLastKnownUserId();
    const hasProtected = hasUnscopedProtectedUserData(null);
    if (previousUserId || lastKnownId || hasProtected) {
      clearAllLocalUserData(previousUserId || lastKnownId);
    } else {
      clearTransientCompanionState();
      setCachedUserId(null);
    }
    return { isSwitch: false };
  }

  // 2. Account switch detected with known previous user (previous authenticated user != new authenticated user)
  if (previousUserId && previousUserId !== cleanNewId) {
    clearAllLocalUserData(previousUserId);
    setActiveStorageUserId(cleanNewId);
    setCachedUserId(cleanNewId);
    return { isSwitch: true };
  }

  // 3. Same user with active marker
  if (previousUserId && previousUserId === cleanNewId) {
    setActiveStorageUserId(cleanNewId);
    setCachedUserId(cleanNewId);
    return { isSwitch: false };
  }

  // 4. Missing / null active-user marker (previousUserId === null)
  const lastKnownId = getLastKnownUserId();

  // 4a. If session cache identifies a distinct prior user, execute full account switch
  if (lastKnownId && lastKnownId !== cleanNewId) {
    clearAllLocalUserData(lastKnownId);
    setActiveStorageUserId(cleanNewId);
    setCachedUserId(cleanNewId);
    return { isSwitch: true };
  }

  // 4b. If session cache confirms this is the same user returning (e.g. initial launch of N9 Step 6),
  // preserve valid local-first data
  if (lastKnownId && lastKnownId === cleanNewId) {
    setActiveStorageUserId(cleanNewId);
    setCachedUserId(cleanNewId);
    return { isSwitch: false };
  }

  // 4c. Active marker is missing and no trustworthy session ownership exists.
  // Check if legacy protected user data exists whose ownership cannot be established.
  if (hasUnscopedProtectedUserData(cleanNewId)) {
    // Privacy Invariant: If protected local data has no trustworthy user ownership marker
    // and an authenticated user is now entering the app, that protected data must never
    // be allowed to hydrate into the authenticated user's session.
    clearAllLocalUserData();
    setActiveStorageUserId(cleanNewId);
    setCachedUserId(cleanNewId);
    return { isSwitch: true };
  }

  // 4d. Legitimate unauthenticated / pre-registration onboarding draft with no legacy protected data.
  // Preserves draft onboarding state (`bloom-onboarding`) for the first-time user.
  setActiveStorageUserId(cleanNewId);
  setCachedUserId(cleanNewId);
  return { isSwitch: false };
}
