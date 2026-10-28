import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  initiateAccountDeletion,
  isAccountDeletionInProgress,
  resetAccountDeletionState,
  type DeleteAccountOptions,
} from "./account-deletion";
import {
  setActiveStorageUserId,
  getActiveStorageUserId,
} from "./auth-session-cleanup";
import {
  recordPendingJournalEntry,
  getPendingJournalEntries,
  recordJournalTombstone,
  getJournalTombstones,
} from "./journal-store";
import {
  recordPendingNourishPreferences,
  getPendingNourishRecord,
  DEFAULT_NOURISH_PREFERENCES,
} from "./nourish/nourish-store";
import { recordPendingDailyLog, getPendingDailyLogs } from "./daily-log-store";
import { setPendingProfile, getPendingProfile } from "./profile-store";
import { setPendingSettings, getPendingSettings, DEFAULT_SETTINGS } from "./settings-store";
import {
  readAllMoveSessions,
  writeAllMoveSessions,
  clearLocalMoveSessions,
  type CompletedMoveSession,
} from "./move/move-session-store";
import { getCachedUserId } from "./session";

interface MockAuthClient {
  getSession: () => Promise<{
    data: {
      session: {
        user: { id: string; email?: string };
        access_token?: string;
      } | null;
    };
    error: null;
  }>;
  signOut: () => Promise<{ error: null }>;
}

interface MockQueryClient {
  cancelQueries: () => Promise<void>;
  clear: () => void;
}

describe("Account Deletion Orchestrator (Phase 2)", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origConsoleError: typeof console.error;
  let origConsoleWarn: typeof console.warn;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origConsoleError = console.error;
    origConsoleWarn = console.warn;
    console.error = (() => {}) as typeof console.error;
    console.warn = (() => {}) as typeof console.warn;

    const mockStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = String(val);
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
      clear: () => {
        storage = {};
      },
      key: (i: number) => Object.keys(storage)[i] ?? null,
      get length() {
        return Object.keys(storage).length;
      },
    };

    // @ts-expect-error test mock
    globalThis.location = { hostname: "localhost" };
    (globalThis as unknown as { localStorage: unknown }).localStorage = mockStorage;

    globalThis.window = {
      location: { hostname: "localhost" },
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    resetAccountDeletionState();
    clearLocalMoveSessions();
  });

  afterEach(() => {
    resetAccountDeletionState();
    clearLocalMoveSessions();
    globalThis.window = origWindow;
    console.error = origConsoleError;
    console.warn = origConsoleWarn;
  });

  function createMockSupabaseAuth(userId: string | null = "test-user-uuid") {
    let currentUserId = userId;
    let signOutCalled = false;

    const authClient: MockAuthClient = {
      getSession: async () => ({
        data: {
          session: currentUserId
            ? {
                user: { id: currentUserId, email: "user@example.com" },
                access_token: "mock-access-token",
              }
            : null,
        },
        error: null,
      }),
      signOut: async () => {
        signOutCalled = true;
        currentUserId = null;
        return { error: null };
      },
    };

    return {
      client: { auth: authClient },
      isSignedOut: () => signOutCalled,
      setCurrentUserId: (id: string | null) => {
        currentUserId = id;
      },
    };
  }

  function createMockQueryClient() {
    let cancelCalled = false;
    let clearCalled = false;

    const queryClient: MockQueryClient = {
      cancelQueries: async () => {
        cancelCalled = true;
      },
      clear: () => {
        clearCalled = true;
      },
    };

    return {
      queryClient,
      wasCancelled: () => cancelCalled,
      wasCleared: () => clearCalled,
    };
  }

  describe("1. Identity and Pre-Flight Verification", () => {
    it("rejects deletion when there is no active authenticated session", async () => {
      const auth = createMockSupabaseAuth(null);
      let serverFnCalled = false;

      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => {
          serverFnCalled = true;
          return { success: true };
        },
      });

      expect(result.status).toBe("unauthenticated");
      expect(result.success).toBe(false);
      if (result.status === "unauthenticated") {
        expect(result.error).toContain("Authentication required");
      }
      expect(serverFnCalled).toBe(false);
      expect(auth.isSignedOut()).toBe(false);
    });

    it("derives user ID strictly from the verified session without accepting caller parameters", async () => {
      const auth = createMockSupabaseAuth("session-derived-user-uuid");
      let calledWithArgs: unknown = undefined;

      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async (...args: unknown[]) => {
          calledWithArgs = args;
          return { success: true };
        },
      });

      expect(result.status).toBe("completed");
      expect(result.success).toBe(true);
      if (result.status === "completed") {
        expect(result.userId).toBe("session-derived-user-uuid");
      }
      // Server function must not be invoked with any target user ID argument
      expect(calledWithArgs).toEqual([]);
    });
  });

  describe("2. Server Request and Deletion Confirmation", () => {
    it("handles server failure without falsely reporting success and preserves local data", async () => {
      const userId = "user-server-fail";
      const auth = createMockSupabaseAuth(userId);
      setActiveStorageUserId(userId);

      // Pre-populate pending journal entry
      recordPendingJournalEntry(userId, {
        localId: "j1",
        clientEntryId: "c1",
        mood: "calm",
        text: "Important local moment",
        createdAt: Date.now(),
      });

      let serverCallCount = 0;
      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => {
          serverCallCount++;
          return {
            success: false,
            error: "Unable to delete account at this time. Please try again later.",
          };
        },
      });

      expect(result.status).toBe("server_deletion_failed");
      expect(result.success).toBe(false);
      if (result.status === "server_deletion_failed") {
        expect(result.error).toContain("Unable to delete account at this time");
      }
      expect(serverCallCount).toBe(1);

      // Verify local data was NOT wiped because deletion was rejected
      expect(getPendingJournalEntries(userId).length).toBe(1);
      expect(auth.isSignedOut()).toBe(false);
      expect(getActiveStorageUserId()).toBe(userId);
    });

    it("handles unexpected server exception safely without retrying or wiping data", async () => {
      const userId = "user-server-throws";
      const auth = createMockSupabaseAuth(userId);
      setActiveStorageUserId(userId);

      recordPendingNourishPreferences(userId, {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegan",
      });

      let serverCallCount = 0;
      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => {
          serverCallCount++;
          throw new Error("Network connection dropped");
        },
      });

      expect(result.status).toBe("server_deletion_failed");
      expect(result.success).toBe(false);
      if (result.status === "server_deletion_failed") {
        expect(result.error).toBe("Network connection dropped");
      }
      // Critical requirement: do NOT retry automatically
      expect(serverCallCount).toBe(1);

      // Local data preserved
      expect(getPendingNourishRecord(userId)).not.toBeNull();
      expect(auth.isSignedOut()).toBe(false);
    });
  });

  describe("3. Local Cleanup Sequence & Outbox Purge", () => {
    it("purges pending Nourish, journal, daily logs, settings, and tombstones upon server confirmation", async () => {
      const userId = "user-full-wipe";
      const auth = createMockSupabaseAuth(userId);
      setActiveStorageUserId(userId);
      const queryMock = createMockQueryClient();

      // Pre-populate data across all stores
      setPendingProfile(userId, { name: "Full Wipe User", goals: ["focus"] });
      setPendingSettings(userId, { ...DEFAULT_SETTINGS, privateMode: true });
      recordPendingDailyLog(userId, "2026-10-28", { mood: "calm", water_glasses: 5 });
      recordPendingJournalEntry(userId, {
        localId: "lj1",
        clientEntryId: "cj1",
        mood: "peaceful",
        text: "Secret text",
        createdAt: Date.now(),
      });
      recordJournalTombstone(userId, {
        id: "tomb1",
        clientEntryId: "ct1",
        deletedAt: Date.now(),
      });
      recordPendingNourishPreferences(userId, {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
      });

      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        queryClient: queryMock.queryClient,
        serverFnOverride: async () => ({ success: true }),
      });

      expect(result.status).toBe("completed");
      expect(result.success).toBe(true);
      if (result.status === "completed") {
        expect(result.userId).toBe(userId);
      }

      // 1. In-flight queries cancelled, then query cache cleared
      expect(queryMock.wasCancelled()).toBe(true);
      expect(queryMock.wasCleared()).toBe(true);

      // 2. All pending outboxes and tombstones for this user must be completely gone
      expect(getPendingProfile(userId)).toBeNull();
      expect(getPendingSettings(userId)).toBeNull();
      expect(getPendingDailyLogs(userId)).toEqual({});
      expect(getPendingJournalEntries(userId).length).toBe(0);
      expect(getJournalTombstones(userId).length).toBe(0);
      expect(getPendingNourishRecord(userId)).toBeNull();

      // 3. Auth session terminated
      expect(auth.isSignedOut()).toBe(true);
      expect(getActiveStorageUserId()).toBeNull();
      expect(getCachedUserId()).toBeNull();
    });

    it("purges movement sessions belonging to the deleted account", async () => {
      const userId = "user-move-wipe";
      const auth = createMockSupabaseAuth(userId);
      setActiveStorageUserId(userId);

      const session1: CompletedMoveSession = {
        id: "move-1",
        activityId: "gentle-walk",
        activityName: "Gentle Walk",
        durationSeconds: 900,
        completedAt: Date.now(),
        dateKey: "2026-10-28",
        userId,
      };
      writeAllMoveSessions([session1]);

      expect(readAllMoveSessions().length).toBe(1);

      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => ({ success: true }),
      });

      expect(result.status).toBe("completed");
      expect(readAllMoveSessions().length).toBe(0);
    });
  });

  describe("4. Account-Switching and Cross-Account Isolation", () => {
    it("does not clear another user's pending outbox or active session if account switches during deletion", async () => {
      const userA = "user-a-deleted";
      const userB = "user-b-active";
      const auth = createMockSupabaseAuth(userA);
      setActiveStorageUserId(userA);

      // Populate pending data for both User A and User B
      recordPendingNourishPreferences(userA, {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegan",
      });
      recordPendingJournalEntry(userA, {
        localId: "j-a",
        clientEntryId: "c-a",
        mood: "calm",
        text: "User A text",
        createdAt: 100,
      });

      recordPendingNourishPreferences(userB, {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "non_vegetarian",
      });
      recordPendingJournalEntry(userB, {
        localId: "j-b",
        clientEntryId: "c-b",
        mood: "energy",
        text: "User B text",
        createdAt: 200,
      });

      // Populate movement sessions for both
      const sessionA: CompletedMoveSession = {
        id: "move-a",
        activityId: "yoga",
        activityName: "Yoga",
        durationSeconds: 600,
        completedAt: 100,
        dateKey: "2026-10-28",
        userId: userA,
      };
      const sessionB: CompletedMoveSession = {
        id: "move-b",
        activityId: "running",
        activityName: "Running",
        durationSeconds: 1200,
        completedAt: 200,
        dateKey: "2026-10-28",
        userId: userB,
      };
      writeAllMoveSessions([sessionA, sessionB]);

      // Server function simulates an account switch happening while the remote deletion was in flight
      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => {
          // User B logs in during the operation
          setActiveStorageUserId(userB);
          auth.setCurrentUserId(userB);
          return { success: true };
        },
      });

      expect(result.status).toBe("completed");

      // User A's outbox is completely wiped
      expect(getPendingNourishRecord(userA)).toBeNull();
      expect(getPendingJournalEntries(userA).length).toBe(0);

      // User B's outbox is STRICTLY PRESERVED
      expect(getPendingNourishRecord(userB)).not.toBeNull();
      expect(getPendingNourishRecord(userB)?.preferences?.dietaryPreference).toBe("non_vegetarian");
      expect(getPendingJournalEntries(userB).length).toBe(1);
      expect(getPendingJournalEntries(userB)[0].text).toBe("User B text");

      // User A's movement session removed, User B's movement session PRESERVED
      const remainingSessions = readAllMoveSessions();
      expect(remainingSessions.some((s) => s.userId === userA)).toBe(false);
      expect(remainingSessions.some((s) => s.userId === userB)).toBe(true);

      // User B is NOT signed out because active user switched
      expect(auth.isSignedOut()).toBe(false);
      expect(getActiveStorageUserId()).toBe(userB);
    });
  });

  describe("5. Failure Recovery: Remote Success but Local Cleanup Failure", () => {
    it("reports cleanup_failed when local store cleanup throws, while executing best-effort sign out", async () => {
      const userId = "user-cleanup-fail";
      const auth = createMockSupabaseAuth(userId);
      setActiveStorageUserId(userId);

      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => ({ success: true }),
        cleanupOverrides: {
          clearAllLocalUserData: () => {
            throw new Error("Disk quota exceeded during local cleanup");
          },
        },
      });

      expect(result.status).toBe("cleanup_failed");
      expect(result.success).toBe(false);
      if (result.status === "cleanup_failed") {
        expect(result.userId).toBe(userId);
        expect(result.error).toContain("local data cleanup encountered one or more errors");
        expect(result.cleanupErrors.length).toBeGreaterThan(0);
        expect(result.cleanupErrors[0]).toContain("Disk quota exceeded");
      }

      // Crucial requirement: Best-effort signOut MUST still occur to prevent continued use of deleted account
      expect(auth.isSignedOut()).toBe(true);
      expect(getActiveStorageUserId()).toBeNull();
    });

    it("reports cleanup_failed when purgeAllUnsyncedAccountData throws", async () => {
      const userId = "user-purge-fail";
      const auth = createMockSupabaseAuth(userId);

      const result = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => ({ success: true }),
        cleanupOverrides: {
          purgeAllUnsyncedAccountData: () => {
            throw new Error("IndexedDB corruption");
          },
        },
      });

      expect(result.status).toBe("cleanup_failed");
      expect(result.success).toBe(false);
      if (result.status === "cleanup_failed") {
        expect(result.cleanupErrors.some((e) => e.includes("IndexedDB corruption"))).toBe(true);
      }
    });
  });

  describe("6. Concurrency and Duplicate Submission Guard", () => {
    it("rejects concurrent deletion attempts while an operation is in progress", async () => {
      const userId = "user-concurrent";
      const auth = createMockSupabaseAuth(userId);

      let resolveServerFn: (val: { success: boolean }) => void = () => {};
      const pendingPromise = new Promise<{ success: boolean }>((res) => {
        resolveServerFn = res;
      });

      // Launch first deletion
      const firstCallPromise = initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: () => pendingPromise,
      });

      expect(isAccountDeletionInProgress()).toBe(true);

      // Second concurrent invocation
      const secondCallResult = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => ({ success: true }),
      });

      expect(secondCallResult.status).toBe("already_in_progress");
      expect(secondCallResult.success).toBe(false);
      if (secondCallResult.status === "already_in_progress") {
        expect(secondCallResult.error).toContain("already in progress");
      }

      // Resolve first call
      resolveServerFn({ success: true });
      const firstCallResult = await firstCallPromise;

      expect(firstCallResult.status).toBe("completed");
      expect(firstCallResult.success).toBe(true);
      expect(isAccountDeletionInProgress()).toBe(false);

      // Now a new call is permitted
      const subsequentCall = await initiateAccountDeletion({
        supabaseClientOverride: auth.client,
        serverFnOverride: async () => ({ success: true }),
      });
      // unauthenticated because first call signed out
      expect(subsequentCall.status).toBe("unauthenticated");
    });

    it("resets in-progress lock even when unexpected exception occurs", async () => {
      const auth = createMockSupabaseAuth("user-exception-lock");

      try {
        await initiateAccountDeletion({
          supabaseClientOverride: auth.client,
          serverFnOverride: async () => {
            throw new Error("Fatal panic");
          },
        });
      } catch {
        /* ignore */
      }

      expect(isAccountDeletionInProgress()).toBe(false);
    });
  });
});
