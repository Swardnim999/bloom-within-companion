import { supabase } from "@/integrations/supabase/client";
import {
  purgeAllUnsyncedAccountData,
  clearAllLocalUserData,
  getActiveStorageUserId,
  setActiveStorageUserId,
} from "@/lib/auth-session-cleanup";
import {
  clearLocalMoveSessions,
  readAllMoveSessions,
  writeAllMoveSessions,
} from "@/lib/move/move-session-store";
import { clearLastKnownUserId, setCachedUserId } from "@/lib/session";
import {
  deleteUserAccountServerFn,
  type DeleteUserAccountResult,
} from "@/lib/api/account-deletion.functions";

/**
 * Result of client-side account deletion orchestration.
 *
 * Distinct outcomes:
 * - "completed": Remote deletion and all local cleanup completed successfully.
 * - "cleanup_failed": Remote deletion succeeded, but local cleanup encountered errors (best-effort sign out performed).
 * - "server_deletion_failed": Server rejected or encountered an error during deletion (no local data wiped).
 * - "unauthenticated": No valid authenticated session present to authorize deletion.
 * - "already_in_progress": Another account deletion operation is currently active.
 */
export type AccountDeletionResult =
  | {
      status: "completed";
      success: true;
      userId: string;
    }
  | {
      status: "cleanup_failed";
      success: false;
      userId: string;
      error: string;
      cleanupErrors: string[];
    }
  | {
      status: "server_deletion_failed";
      success: false;
      error: string;
    }
  | {
      status: "unauthenticated";
      success: false;
      error: string;
    }
  | {
      status: "already_in_progress";
      success: false;
      error: string;
    };

export interface QueryClientLike {
  cancelQueries: () => Promise<void>;
  clear: () => void;
}

export interface SupabaseAuthClientLike {
  getSession: () => Promise<{
    data: {
      session: {
        user: { id: string; email?: string };
        access_token?: string;
      } | null;
    };
    error?: unknown;
  }>;
  signOut: () => Promise<{ error: unknown }>;
}

export interface DeleteAccountOptions {
  queryClient?: QueryClientLike;
  serverFnOverride?: () => Promise<DeleteUserAccountResult>;
  supabaseClientOverride?: {
    auth: SupabaseAuthClientLike;
  };
  cleanupOverrides?: {
    purgeAllUnsyncedAccountData?: (userId: string) => void;
    clearAllLocalUserData?: (userId?: string | null) => void;
    clearLocalMoveSessions?: () => void;
  };
}

let isDeletionInProgress = false;

/**
 * Inspects whether an account deletion operation is currently in flight.
 */
export function isAccountDeletionInProgress(): boolean {
  return isDeletionInProgress;
}

/**
 * Resets the in-progress lock. Intended for test teardown.
 */
export function resetAccountDeletionState(): void {
  isDeletionInProgress = false;
}

/**
 * Client-Side Account Deletion Orchestrator (B3 Phase 2).
 *
 * Coordinates:
 * 1. Authoritative identity verification from the active Supabase session (rejects caller-supplied user IDs).
 * 2. Concurrency and duplicate-execution protection.
 * 3. In-flight query cancellation.
 * 4. Authenticated server-side account deletion via TanStack Start server function.
 * 5. Full local-first data wipe (purges durable pending outboxes, tombstones, and cached stores).
 * 6. Movement-session cleanup with cross-account race protection.
 * 7. TanStack Query cache reset and authentication session termination.
 * 8. Honest non-atomic failure reporting if cleanup fails after remote deletion.
 */
export async function initiateAccountDeletion(
  options: DeleteAccountOptions = {},
): Promise<AccountDeletionResult> {
  if (isDeletionInProgress) {
    return {
      status: "already_in_progress",
      success: false,
      error: "Account deletion is already in progress.",
    };
  }

  isDeletionInProgress = true;

  try {
    const supabaseClient = options.supabaseClientOverride ?? supabase;
    const serverFn = options.serverFnOverride ?? deleteUserAccountServerFn;
    const purgeUnsynced =
      options.cleanupOverrides?.purgeAllUnsyncedAccountData ?? purgeAllUnsyncedAccountData;
    const clearUserData =
      options.cleanupOverrides?.clearAllLocalUserData ?? clearAllLocalUserData;
    const clearMoveSessions =
      options.cleanupOverrides?.clearLocalMoveSessions ?? clearLocalMoveSessions;

    // 1. Identity & Session Verification
    let targetUserId: string | null = null;
    try {
      const { data, error } = await supabaseClient.auth.getSession();
      if (error || !data?.session?.user?.id) {
        return {
          status: "unauthenticated",
          success: false,
          error: "Authentication required to delete account.",
        };
      }
      targetUserId = data.session.user.id.trim();
    } catch {
      return {
        status: "unauthenticated",
        success: false,
        error: "Authentication required to delete account.",
      };
    }

    if (!targetUserId) {
      return {
        status: "unauthenticated",
        success: false,
        error: "Authentication required to delete account.",
      };
    }

    // 2. Stop in-flight queries if queryClient is provided
    if (options.queryClient) {
      try {
        await options.queryClient.cancelQueries();
      } catch (err) {
        console.warn("[AccountDeletion] Failed to cancel in-flight queries before deletion", err);
      }
    }

    // 3. Server Deletion Request
    let serverResult: DeleteUserAccountResult;
    try {
      // Server function takes no target user ID — identity is extracted from verified JWT claims on server
      serverResult = await serverFn();
    } catch (err: unknown) {
      console.error("[AccountDeletion] Server deletion invocation threw an exception", err);
      return {
        status: "server_deletion_failed",
        success: false,
        error:
          err instanceof Error
            ? err.message
            : "An unexpected error occurred while communicating with the deletion server.",
      };
    }

    if (!serverResult || !serverResult.success) {
      console.error(
        "[AccountDeletion] Server deletion rejected or failed",
        serverResult?.error,
      );
      return {
        status: "server_deletion_failed",
        success: false,
        error:
          serverResult?.error ||
          "Unable to delete account at this time. Please try again later.",
      };
    }

    // 4. Server confirmed deletion — execute local cleanup
    const cleanupErrors: string[] = [];

    // 4a. Purge all account-scoped durable pending outboxes and tombstones
    try {
      purgeUnsynced(targetUserId);
    } catch (err: unknown) {
      const msg = `purgeAllUnsyncedAccountData failed: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[AccountDeletion] ${msg}`);
      cleanupErrors.push(msg);
    }

    // 4b. Purge movement sessions belonging to targetUserId
    try {
      const activeStorageUser = getActiveStorageUserId();
      if (!activeStorageUser || activeStorageUser === targetUserId) {
        clearMoveSessions();
      } else {
        // Race safety: A different user became active during deletion. Filter out only targetUserId sessions.
        const remaining = readAllMoveSessions().filter((s) => s.userId !== targetUserId);
        writeAllMoveSessions(remaining, false);
      }
    } catch (err: unknown) {
      const msg = `movement session purge failed: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[AccountDeletion] ${msg}`);
      cleanupErrors.push(msg);
    }

    // 4c. Clear shared and account-scoped local stores (profiles, daily logs, journal, nourish, settings, etc.)
    try {
      clearUserData(targetUserId);
    } catch (err: unknown) {
      const msg = `clearAllLocalUserData failed: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[AccountDeletion] ${msg}`);
      cleanupErrors.push(msg);
    }

    // 4d. Clear query cache if queryClient is provided
    if (options.queryClient) {
      try {
        options.queryClient.clear();
      } catch (err: unknown) {
        const msg = `queryClient.clear failed: ${err instanceof Error ? err.message : String(err)}`;
        console.error(`[AccountDeletion] ${msg}`);
        cleanupErrors.push(msg);
      }
    }

    // 5. Terminate auth session
    try {
      // Only sign out if the current active session still matches targetUserId (avoid signing out a switched user)
      const currentSession = await supabaseClient.auth.getSession().catch(() => null);
      const currentUserId = currentSession?.data?.session?.user?.id;
      if (!currentUserId || currentUserId === targetUserId) {
        await supabaseClient.auth.signOut().catch((err) => {
          console.warn("[AccountDeletion] Best-effort signOut caught error", err);
        });
        setCachedUserId(null);
        clearLastKnownUserId();
        setActiveStorageUserId(null);
      }
    } catch (err: unknown) {
      const msg = `auth signOut failed: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[AccountDeletion] ${msg}`);
      cleanupErrors.push(msg);
    }

    // 6. Return honest status
    if (cleanupErrors.length > 0) {
      return {
        status: "cleanup_failed",
        success: false,
        userId: targetUserId,
        error:
          "Account was deleted on the server, but local data cleanup encountered one or more errors.",
        cleanupErrors,
      };
    }

    return {
      status: "completed",
      success: true,
      userId: targetUserId,
    };
  } finally {
    isDeletionInProgress = false;
  }
}
