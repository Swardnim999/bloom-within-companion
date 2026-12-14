import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  recordMoveSession,
  getCompletedMoveSessions,
  getCompletedSessionsToday,
  getCompletedSessionsForDate,
  readAllMoveSessions,
  clearLocalMoveSessions,
  getLastMoveStorageError,
  clearLastMoveStorageError,
  syncPendingMoveSessionsToCloud,
  upsertMoveSessionToCloud,
  hydrateMoveSessionsFromCloud,
  canSafelyAttributeLegacySession,
  isHydrationInProgress,
  getPendingMoveSessions,
  clearPendingMoveSessions,
  PENDING_MOVE_SESSIONS_KEY,
  MOVE_SESSIONS_STORAGE_KEY,
  MOVE_SESSIONS_EVENT,
  type CompletedMoveSession,
} from "./move-session-store";
import { clearAllLocalUserData, purgeAllUnsyncedAccountData } from "@/lib/auth-session-cleanup";
import { getSymptomsFor, clearLocalSymptoms, todayKey } from "@/lib/symptoms-store";
import { getRecentBloomEvents, clearBloomEventListeners } from "@/lib/companion/events";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId, clearLastKnownUserId } from "@/lib/session";

describe("Move & Flow — Session Completion Tracking & Persistence", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  const testDateKey = "2026-10-21";

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    clearBloomEventListeners();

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

    clearLocalMoveSessions();
    clearLocalSymptoms();
  });

  afterEach(() => {
    clearLocalMoveSessions();
    clearLocalSymptoms();
    clearBloomEventListeners();
    globalThis.window = origWindow;
  });

  /* ─── 1. Successful Completion Recording ─────────────────────────────────── */
  describe("1. Successful completion recording", () => {
    it("records a movement session with canonical activity ID, name, duration, dateKey, and timestamp", () => {
      const now = Date.now();
      const session = recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        category: "yoga",
        durationSeconds: 300,
        dateKey: testDateKey,
        completedAt: now,
      });

      expect(session).not.toBeNull();
      expect(session?.activityId).toBe("move-gentle-cat-cow");
      expect(session?.activityName).toBe("Gentle Cat-Cow Flow");
      expect(session?.category).toBe("yoga");
      expect(session?.durationSeconds).toBe(300);
      expect(session?.dateKey).toBe(testDateKey);
      expect(session?.completedAt).toBe(now);
      expect(session?.id).toContain("move-session-move-gentle-cat-cow");

      // Verify retrieval
      const sessionsForDate = getCompletedMoveSessions(testDateKey);
      expect(sessionsForDate.length).toBe(1);
      expect(sessionsForDate[0].activityId).toBe("move-gentle-cat-cow");
    });

    it("rejects invalid or empty activity identifiers gracefully", () => {
      const session1 = recordMoveSession({
        activityId: "",
        activityName: "Empty ID Flow",
        durationSeconds: 300,
      });
      expect(session1).toBeNull();

      const session2 = recordMoveSession({
        activityId: "move-test",
        activityName: "   ",
        durationSeconds: 300,
      });
      expect(session2).toBeNull();

      expect(getCompletedMoveSessions().length).toBe(0);
    });

    it("falls back to default duration (300s) if duration is non-positive or invalid", () => {
      const session = recordMoveSession({
        activityId: "move-test",
        activityName: "Test Flow",
        durationSeconds: -50,
        dateKey: testDateKey,
      });

      expect(session).not.toBeNull();
      expect(session?.durationSeconds).toBe(300);
    });
  });

  /* ─── 2. Idempotent Duplicate Prevention ─────────────────────────────────── */
  describe("2. Idempotent duplicate prevention", () => {
    it("prevents duplicate entries when the same activity completes multiple times within 60 seconds", () => {
      const baseTime = 100000;

      const first = recordMoveSession({
        activityId: "move-restorative-childs-pose",
        activityName: "Restorative Child's Pose",
        category: "period_supportive",
        durationSeconds: 240,
        dateKey: testDateKey,
        completedAt: baseTime,
      });

      // Rapid subsequent call 5 seconds later
      const duplicate = recordMoveSession({
        activityId: "move-restorative-childs-pose",
        activityName: "Restorative Child's Pose",
        category: "period_supportive",
        durationSeconds: 240,
        dateKey: testDateKey,
        completedAt: baseTime + 5000,
      });

      expect(first).not.toBeNull();
      expect(duplicate).not.toBeNull();
      expect(first?.id).toBe(duplicate?.id);

      // Only 1 record should exist
      const records = getCompletedMoveSessions(testDateKey);
      expect(records.length).toBe(1);
    });

    it("allows recording distinct activities on the same day", () => {
      const baseTime = 100000;

      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
        completedAt: baseTime,
      });

      recordMoveSession({
        activityId: "move-wall-pushups",
        activityName: "Gentle Wall Push-Ups",
        durationSeconds: 180,
        dateKey: testDateKey,
        completedAt: baseTime + 2000,
      });

      const records = getCompletedMoveSessions(testDateKey);
      expect(records.length).toBe(2);
      expect(records.map((r) => r.activityId)).toEqual([
        "move-wall-pushups",
        "move-gentle-cat-cow",
      ]);
    });

    it("allows recording the same activity if completed after the 60s duplicate window has passed", () => {
      const baseTime = 100000;

      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
        completedAt: baseTime,
      });

      // 10 minutes later on the same day
      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
        completedAt: baseTime + 600000,
      });

      const records = getCompletedMoveSessions(testDateKey);
      expect(records.length).toBe(2);
    });
  });

  /* ─── 3. Persistence & Hydration Behavior ────────────────────────────────── */
  describe("3. Persistence and hydration behavior", () => {
    it("persists sessions to localStorage under bloom.move.sessions.v1", () => {
      recordMoveSession({
        activityId: "move-legs-up-the-wall",
        activityName: "Legs-Up-The-Wall Relaxation",
        durationSeconds: 420,
        dateKey: testDateKey,
        completedAt: 1234567,
      });

      expect(storage[MOVE_SESSIONS_STORAGE_KEY]).toBeDefined();
      const parsed: CompletedMoveSession[] = JSON.parse(storage[MOVE_SESSIONS_STORAGE_KEY]);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed.length).toBe(1);
      expect(parsed[0].activityId).toBe("move-legs-up-the-wall");
    });

    it("recovers safely from malformed or corrupted localStorage content", () => {
      storage[MOVE_SESSIONS_STORAGE_KEY] = "not-json{corrupt}";
      expect(getCompletedMoveSessions().length).toBe(0);

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify({ invalid: "shape" });
      expect(getCompletedMoveSessions().length).toBe(0);

      // Filtering invalid items inside array
      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([
        null,
        "string",
        { id: "partial" },
        {
          id: "valid-1",
          activityId: "act-1",
          activityName: "Valid Act",
          durationSeconds: 300,
          completedAt: 1000,
          dateKey: "2026-10-21",
        },
      ]);

      const records = getCompletedMoveSessions();
      expect(records.length).toBe(1);
      expect(records[0].id).toBe("valid-1");
    });

    it("filters sessions accurately by todayKey via getCompletedSessionsToday", () => {
      const today = todayKey();
      recordMoveSession({
        activityId: "move-today",
        activityName: "Today Flow",
        durationSeconds: 300,
        dateKey: today,
      });

      recordMoveSession({
        activityId: "move-yesterday",
        activityName: "Yesterday Flow",
        durationSeconds: 300,
        dateKey: "2026-10-20",
      });

      const todaySessions = getCompletedSessionsToday();
      expect(todaySessions.length).toBe(1);
      expect(todaySessions[0].activityId).toBe("move-today");
    });
  });

  /* ─── 4. User Scoping & Privacy Isolation ────────────────────────────────── */
  describe("4. User scoping and privacy isolation", () => {
    it("clearLocalMoveSessions purges all movement records", () => {
      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
      });

      expect(getCompletedMoveSessions().length).toBe(1);
      clearLocalMoveSessions();
      expect(getCompletedMoveSessions().length).toBe(0);
      expect(storage[MOVE_SESSIONS_STORAGE_KEY]).toBeUndefined();
    });

    it("clearAllLocalUserData purges movement sessions during user logout or account switch", () => {
      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
      });

      expect(getCompletedMoveSessions().length).toBe(1);

      // Trigger full session cleanup coordinator
      clearAllLocalUserData();

      expect(getCompletedMoveSessions().length).toBe(0);
      expect(storage[MOVE_SESSIONS_STORAGE_KEY]).toBeUndefined();
    });
  });

  /* ─── 5. Self-Care & Companion Cascades ───────────────────────────────────── */
  describe("5. Self-Care and Companion Cascades", () => {
    it("automatically connects to symptoms store by logging 'gentle movement' in today's wellness check-in", () => {
      expect(getSymptomsFor(testDateKey)).toEqual([]);

      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
      });

      // Verify that symptoms store now contains "gentle movement"
      const symptoms = getSymptomsFor(testDateKey);
      expect(symptoms).toContain("gentle movement");

      // Verify ambient event bus emitted self_care_logged event
      const recentEvents = getRecentBloomEvents();
      const selfCareEvent = recentEvents.find((e) => e.type === "self_care_logged");
      expect(selfCareEvent).toBeDefined();
      if (selfCareEvent && selfCareEvent.type === "self_care_logged") {
        expect(selfCareEvent.activities).toContain("gentle movement");
      }
    });

    it("does not duplicate 'gentle movement' if it was already selected by the user", () => {
      // User previously checked in with "gentle movement" and "calm"
      storage["bloom.symptoms.byDay.v1"] = JSON.stringify({
        [testDateKey]: ["gentle movement", "calm"],
      });

      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: testDateKey,
      });

      const symptoms = getSymptomsFor(testDateKey);
      const gentleOccurrences = symptoms.filter((s) => s.toLowerCase() === "gentle movement");
      expect(gentleOccurrences.length).toBe(1);
    });
  });

  /* ─── 6. Early Exit Semantics ────────────────────────────────────────────── */
  describe("6. Early exit semantics", () => {
    it("exiting early without completing does not record a session or modify wellness symptoms", () => {
      let sessionRecorded = false;
      const handleFlowComplete = () => {
        sessionRecorded = true;
        recordMoveSession({
          activityId: "move-gentle-cat-cow",
          activityName: "Gentle Cat-Cow Flow",
          durationSeconds: 300,
          dateKey: testDateKey,
        });
      };

      const handlePlayerExit = () => {
        // Early exit: closes player without calling handleFlowComplete
      };

      // User exits early
      handlePlayerExit();

      expect(sessionRecorded).toBe(false);
      expect(getCompletedMoveSessions().length).toBe(0);
      expect(getSymptomsFor(testDateKey)).toEqual([]);
      expect(storage[MOVE_SESSIONS_STORAGE_KEY]).toBeUndefined();
    });
  });

  /* ─── 7. Companion Context Hydration & Real-Time Awareness ───────────────── */
  describe("7. Companion context hydration & real-time updates", () => {
    it("hydrates today's completed movement into CompanionContext", async () => {
      const { readCurrentCompanionContext } = await import("@/lib/companion/client-context");

      const testDate = new Date(`${testDateKey}T12:00:00`);

      // 1. Initial state: 0 completed sessions
      const initialCtx = readCurrentCompanionContext({ date: testDate });
      expect(initialCtx.today.movement.completedCount).toBe(0);
      expect(initialCtx.today.movement.sessions.length).toBe(0);

      // 2. Record a session
      recordMoveSession({
        activityId: "move-neck-shoulder-unwind",
        activityName: "Neck & Shoulder Gentle Unwind",
        category: "stretching",
        durationSeconds: 300,
        dateKey: testDateKey,
      });

      // 3. Updated state: 1 session hydrated into context
      const updatedCtx = readCurrentCompanionContext({ date: testDate });
      expect(updatedCtx.today.movement.completedCount).toBe(1);
      expect(updatedCtx.today.movement.totalDurationMinutes).toBe(5);
      expect(updatedCtx.today.movement.sessions.length).toBe(1);
      expect(updatedCtx.today.movement.sessions[0].activityName).toBe(
        "Neck & Shoulder Gentle Unwind",
      );
    });

    it("dispatches MOVE_SESSIONS_EVENT when a session is recorded", () => {
      let eventDispatched = false;
      const customWindow = {
        ...globalThis.window,
        dispatchEvent: (evt: Event) => {
          if (evt.type === MOVE_SESSIONS_EVENT) {
            eventDispatched = true;
          }
          return true;
        },
      };
      globalThis.window = customWindow as unknown as typeof window;

      recordMoveSession({
        activityId: "move-neck-shoulder-unwind",
        activityName: "Neck & Shoulder Gentle Unwind",
        durationSeconds: 300,
        dateKey: testDateKey,
      });

      expect(eventDispatched).toBe(true);
    });
  });

  /* ─── 8. Phase 5: Historical Movement Retrieval & Store Date Normalization ─ */
  describe("8. Phase 5: Historical Movement Retrieval & Store Date Normalization", () => {
    it("matches sessions whether queried with padded or unpadded date key", () => {
      recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 300,
        dateKey: "2026-9-5",
      });

      // Query with normalized padded ISO key
      const paddedSessions = getCompletedMoveSessions("2026-09-05");
      expect(paddedSessions.length).toBe(1);
      expect(paddedSessions[0].activityName).toBe("Gentle Cat-Cow Flow");

      // Query with unpadded key
      const unpaddedSessions = getCompletedMoveSessions("2026-9-5");
      expect(unpaddedSessions.length).toBe(1);
      expect(unpaddedSessions[0].activityName).toBe("Gentle Cat-Cow Flow");
    });

    it("retrieves sessions via getCompletedSessionsForDate accurately", () => {
      recordMoveSession({
        activityId: "move-pelvic-tilt",
        activityName: "Gentle Pelvic Tilts",
        durationSeconds: 600,
        dateKey: "2026-10-20",
      });

      const forDate = getCompletedSessionsForDate("2026-10-20");
      expect(forDate.length).toBe(1);
      expect(forDate[0].activityId).toBe("move-pelvic-tilt");

      const emptyDate = getCompletedSessionsForDate("2026-10-19");
      expect(emptyDate.length).toBe(0);
    });

    it("records storage error on malformed JSON and recovers safely", () => {
      storage[MOVE_SESSIONS_STORAGE_KEY] = "{malformed-json-test";
      const sessions = getCompletedMoveSessions("2026-10-21");
      expect(sessions.length).toBe(0);
      expect(getLastMoveStorageError()).toBe("malformed_json");

      clearLastMoveStorageError();
      expect(getLastMoveStorageError()).toBeNull();
    });

    it("handles storage access errors gracefully without throwing", () => {
      const brokenStorage = {
        getItem: () => {
          throw new Error("localStorage blocked");
        },
        setItem: () => {},
        removeItem: () => {},
        clear: () => {},
        key: () => null,
        length: 0,
      };
      globalThis.window = {
        ...globalThis.window,
        localStorage: brokenStorage as unknown as Storage,
      } as unknown as typeof window;

      const sessions = getCompletedMoveSessions("2026-10-21");
      expect(Array.isArray(sessions)).toBe(true);
      expect(getLastMoveStorageError()).toBe("storage_access_error");
    });

    it("clears a previous storage error when a subsequent read succeeds", () => {
      storage[MOVE_SESSIONS_STORAGE_KEY] = "{invalid-json";
      readAllMoveSessions();
      expect(getLastMoveStorageError()).toBe("malformed_json");

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([
        {
          id: "sess-recovery-1",
          activityId: "move-recovery",
          activityName: "Recovery Flow",
          durationSeconds: 300,
          completedAt: 1788600000000,
          dateKey: "2026-10-21",
        },
      ]);
      const recovered = readAllMoveSessions();
      expect(recovered.length).toBe(1);
      expect(getLastMoveStorageError()).toBeNull();
    });

    it("clears a previous storage error when a subsequent read of an empty history succeeds", () => {
      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify({ notAnArray: true });
      readAllMoveSessions();
      expect(getLastMoveStorageError()).toBe("invalid_format");

      storage[MOVE_SESSIONS_STORAGE_KEY] = "[]";
      const emptySessions = readAllMoveSessions();
      expect(emptySessions.length).toBe(0);
      expect(getLastMoveStorageError()).toBeNull();

      storage[MOVE_SESSIONS_STORAGE_KEY] = "{another-malformed";
      readAllMoveSessions();
      expect(getLastMoveStorageError()).toBe("malformed_json");

      delete storage[MOVE_SESSIONS_STORAGE_KEY];
      const nullSessions = readAllMoveSessions();
      expect(nullSessions.length).toBe(0);
      expect(getLastMoveStorageError()).toBeNull();
    });

    it("sets the error again if a subsequent read fails after recovery", () => {
      storage[MOVE_SESSIONS_STORAGE_KEY] = "[]";
      readAllMoveSessions();
      expect(getLastMoveStorageError()).toBeNull();

      storage[MOVE_SESSIONS_STORAGE_KEY] = "12345";
      readAllMoveSessions();
      expect(getLastMoveStorageError()).toBe("invalid_format");
    });
  });

  /* ─── 7. Phase 6: Cloud Persistence, Upsert, Retry & Hydration ────────────── */
  describe("7. Phase 6: Cloud Persistence, Upsert, Retry & Hydration", () => {
    const testUserId = "user-phase6-test-uuid";
    let origSupabaseFrom: typeof supabase.from;
    let origGetSession: typeof supabase.auth.getSession;

    beforeEach(() => {
      setCachedUserId(testUserId);
      origSupabaseFrom = supabase.from;
      origGetSession = supabase.auth.getSession;

      // Default mock for supabase.auth.getSession
      // @ts-expect-error test mock
      supabase.auth.getSession = async () => ({
        data: {
          session: {
            user: { id: testUserId },
          },
        },
        error: null,
      });
    });

    afterEach(() => {
      supabase.from = origSupabaseFrom;
      supabase.auth.getSession = origGetSession;
      setCachedUserId(null);
      clearLastKnownUserId();
    });

    it("saves completed session locally before cloud synchronization and assigns active userId", () => {
      let cloudCalled = false;
      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: () => {
          cloudCalled = true;
          return Promise.resolve({ error: null });
        },
      }));

      const session = recordMoveSession({
        activityId: "move-flow-local-first",
        activityName: "Local First Flow",
        category: "mobility",
        durationSeconds: 400,
        dateKey: "2026-10-24",
      });

      expect(session).not.toBeNull();
      expect(session?.userId).toBe(testUserId);
      expect(session?.id).toContain("move-session-move-flow-local-first");

      // Verify immediate local persistence
      const stored = readAllMoveSessions();
      expect(stored.length).toBe(1);
      expect(stored[0].id).toBe(session?.id);
      expect(stored[0].activityName).toBe("Local First Flow");
      expect(stored[0].userId).toBe(testUserId);
    });

    it("successful upload uses the stable session ID and records syncedAt", async () => {
      let capturedUpsertPayload: any = null;
      let capturedConflictOptions: any = null;

      // @ts-expect-error test mock
      supabase.from = mock((table: string) => {
        expect(table).toBe("movement_sessions");
        return {
          upsert: (payload: any, options: any) => {
            capturedUpsertPayload = payload;
            capturedConflictOptions = options;
            return Promise.resolve({ error: null });
          },
        };
      });

      const session: CompletedMoveSession = {
        id: "stable-session-id-123",
        activityId: "move-stretch",
        activityName: "Morning Stretch",
        category: "stretching",
        durationSeconds: 600,
        completedAt: 1788600000000,
        dateKey: "2026-10-24",
        userId: testUserId,
      };

      // Put in local storage
      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([session]);

      const result = await upsertMoveSessionToCloud(session, testUserId);
      expect(result.ok).toBe(true);

      // Verify payload
      expect(capturedConflictOptions).toEqual({ onConflict: "user_id,client_session_id" });
      expect(capturedUpsertPayload.client_session_id).toBe("stable-session-id-123");
      expect(capturedUpsertPayload.user_id).toBe(testUserId);
      expect(capturedUpsertPayload.activity_id).toBe("move-stretch");
      expect(capturedUpsertPayload.activity_name).toBe("Morning Stretch");
      expect(capturedUpsertPayload.category).toBe("stretching");
      expect(capturedUpsertPayload.duration_seconds).toBe(600);
      expect(capturedUpsertPayload.session_date).toBe("2026-10-24");

      // Verify syncedAt recorded locally
      const updated = readAllMoveSessions();
      expect(updated[0].syncedAt).toBeDefined();
    });

    it("retrying an upload does not create duplicates or alter the stable session ID", async () => {
      const callIds: string[] = [];

      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: (payload: any) => {
          callIds.push(payload.client_session_id);
          return Promise.resolve({ error: null });
        },
      }));

      const session: CompletedMoveSession = {
        id: "stable-id-repeat-test",
        activityId: "move-gentle",
        activityName: "Gentle Move",
        durationSeconds: 300,
        completedAt: 1788600000000,
        dateKey: "2026-10-24",
        userId: testUserId,
      };

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([session]);

      await upsertMoveSessionToCloud(session, testUserId);
      await upsertMoveSessionToCloud(session, testUserId);

      expect(callIds).toEqual(["stable-id-repeat-test", "stable-id-repeat-test"]);
      const stored = readAllMoveSessions();
      expect(stored.length).toBe(1);
      expect(stored[0].id).toBe("stable-id-repeat-test");
    });

    it("failed uploads retain local data and remain retryable", async () => {
      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: () => {
          return Promise.resolve({ error: new Error("Failed to fetch") });
        },
      }));

      const session: CompletedMoveSession = {
        id: "failed-session-id-1",
        activityId: "move-yoga",
        activityName: "Evening Yoga",
        durationSeconds: 900,
        completedAt: 1788600000000,
        dateKey: "2026-10-24",
        userId: testUserId,
      };

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([session]);

      const result = await upsertMoveSessionToCloud(session, testUserId);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("offline");
      }

      // Local session must still be present and unsynced
      const stored = readAllMoveSessions();
      expect(stored.length).toBe(1);
      expect(stored[0].id).toBe("failed-session-id-1");
      expect(stored[0].syncedAt).toBeUndefined();
    });

    it("network recovery triggers a safe retry (syncPendingMoveSessionsToCloud)", async () => {
      const uploadedIds: string[] = [];

      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: (payload: any) => {
          uploadedIds.push(payload.client_session_id);
          return Promise.resolve({ error: null });
        },
      }));

      const pendingSession1: CompletedMoveSession = {
        id: "pending-1",
        activityId: "move-walk",
        activityName: "Outdoor Walk",
        durationSeconds: 1200,
        completedAt: 1788600000000,
        dateKey: "2026-10-24",
        userId: testUserId,
      };
      const pendingSession2: CompletedMoveSession = {
        id: "pending-2",
        activityId: "move-flow",
        activityName: "Flow",
        durationSeconds: 600,
        completedAt: 1788601000000,
        dateKey: "2026-10-24",
        userId: testUserId,
      };

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([pendingSession1, pendingSession2]);

      const count = await syncPendingMoveSessionsToCloud(testUserId);
      expect(count).toBe(2);
      expect(uploadedIds).toEqual(["pending-1", "pending-2"]);

      const stored = readAllMoveSessions();
      expect(stored[0].syncedAt).toBeDefined();
      expect(stored[1].syncedAt).toBeDefined();
    });

    function createQueryMock(resolveData: any, resolveError: any = null) {
      const query: any = {
        select: () => query,
        eq: () => query,
        gte: () => query,
        order: () => query,
        upsert: () => Promise.resolve({ error: null }),
        then: (resolve: any, reject: any) =>
          Promise.resolve({ data: resolveData, error: resolveError }).then(resolve, reject),
      };
      return query;
    }

    it("repeated hydration is idempotent and does not duplicate records", async () => {
      const cloudRows = [
        {
          id: "cloud-uuid-1",
          client_session_id: "client-sess-1",
          user_id: testUserId,
          activity_id: "move-core",
          activity_name: "Core Activation",
          category: "strength",
          duration_seconds: 480,
          completed_at: new Date("2026-10-24T10:00:00Z").toISOString(),
          session_date: "2026-10-24",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        {
          id: "cloud-uuid-2",
          client_session_id: "client-sess-2",
          user_id: testUserId,
          activity_id: "move-breath",
          activity_name: "Breathing Exercise",
          category: "breathwork",
          duration_seconds: 300,
          completed_at: new Date("2026-10-24T12:00:00Z").toISOString(),
          session_date: "2026-10-24",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];

      // @ts-expect-error test mock
      supabase.from = mock(() => createQueryMock(cloudRows));

      // Initial empty storage
      storage[MOVE_SESSIONS_STORAGE_KEY] = "[]";

      // Hydrate run 1
      const res1 = await hydrateMoveSessionsFromCloud();
      expect(res1.importedCount).toBe(2);
      expect(readAllMoveSessions().length).toBe(2);

      // Hydrate run 2 (should be idempotent)
      const res2 = await hydrateMoveSessionsFromCloud();
      expect(res2.importedCount).toBe(0);
      expect(readAllMoveSessions().length).toBe(2);
    });

    it("existing local legacy sessions can be backfilled safely when no conflicting user exists", async () => {
      let upsertedCount = 0;

      // @ts-expect-error test mock
      supabase.from = mock(() => {
        const query = createQueryMock([]);
        query.upsert = () => {
          upsertedCount++;
          return Promise.resolve({ error: null });
        };
        return query;
      });

      // Legacy session without userId
      const legacySession: CompletedMoveSession = {
        id: "legacy-session-phase5",
        activityId: "move-stretch",
        activityName: "Morning Stretch",
        durationSeconds: 300,
        completedAt: 1788600000000,
        dateKey: "2026-10-23",
      };

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([legacySession]);

      expect(canSafelyAttributeLegacySession(testUserId)).toBe(true);

      const res = await hydrateMoveSessionsFromCloud();
      expect(res.backfilledCount).toBe(1);

      const stored = readAllMoveSessions();
      expect(stored[0].userId).toBe(testUserId);
      expect(stored[0].syncedAt).toBeDefined();
    });

    it("cloud sessions merge with local history without duplication", async () => {
      const localSession: CompletedMoveSession = {
        id: "sess-shared-1",
        activityId: "move-yoga",
        activityName: "Restorative Yoga",
        durationSeconds: 900,
        completedAt: 1788600000000,
        dateKey: "2026-10-24",
        userId: testUserId,
        syncedAt: new Date("2026-10-24T10:05:00Z").getTime(),
      };

      const cloudNewSession = {
        id: "cloud-uuid-new",
        client_session_id: "sess-remote-2",
        user_id: testUserId,
        activity_id: "move-walk",
        activity_name: "Afternoon Walk",
        category: "walking",
        duration_seconds: 1200,
        completed_at: new Date("2026-10-24T14:00:00Z").toISOString(),
        session_date: "2026-10-24",
      };

      const cloudExistingSession = {
        id: "cloud-uuid-shared",
        client_session_id: "sess-shared-1",
        user_id: testUserId,
        activity_id: "move-yoga",
        activity_name: "Restorative Yoga",
        category: "yoga",
        duration_seconds: 900,
        completed_at: new Date("2026-10-24T10:00:00Z").toISOString(),
        session_date: "2026-10-24",
      };

      // @ts-expect-error test mock
      supabase.from = mock(() => createQueryMock([cloudExistingSession, cloudNewSession]));

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([localSession]);

      const res = await hydrateMoveSessionsFromCloud();
      expect(res.importedCount).toBe(1);

      const stored = readAllMoveSessions();
      expect(stored.length).toBe(2);
      expect(stored.some((s) => s.id === "sess-shared-1")).toBe(true);
      expect(stored.some((s) => s.id === "sess-remote-2")).toBe(true);
    });

    it("sessions outside the 90-day hydration window are preserved locally", async () => {
      const oldSession: CompletedMoveSession = {
        id: "sess-very-old",
        activityId: "move-old-stretch",
        activityName: "Ancient Stretch",
        durationSeconds: 300,
        completedAt: new Date("2026-05-01T10:00:00Z").getTime(),
        dateKey: "2026-05-01", // ~170 days ago
        userId: testUserId,
        syncedAt: new Date("2026-05-01T10:05:00Z").getTime(),
      };

      // @ts-expect-error test mock
      supabase.from = mock(() => createQueryMock([]));

      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([oldSession]);

      await hydrateMoveSessionsFromCloud();

      const stored = readAllMoveSessions();
      expect(stored.length).toBe(1);
      expect(stored[0].id).toBe("sess-very-old");
      expect(stored[0].dateKey).toBe("2026-05-01");
    });

    it("account switching cannot upload one user's pending records into another user's account", async () => {
      let upsertAttempted = false;

      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: () => {
          upsertAttempted = true;
          return Promise.resolve({ error: null });
        },
      }));

      const userASession: CompletedMoveSession = {
        id: "sess-user-a",
        activityId: "move-pilates",
        activityName: "Pilates Flow",
        durationSeconds: 600,
        completedAt: 1788600000000,
        dateKey: "2026-10-24",
        userId: "user-A",
      };

      // 1. Direct upsert attempt for user-B must be rejected
      const result = await upsertMoveSessionToCloud(userASession, "user-B");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("auth");
      }
      expect(upsertAttempted).toBe(false);

      // 2. Pending sync for user-B must NOT pick up user-A's pending session
      storage[MOVE_SESSIONS_STORAGE_KEY] = JSON.stringify([userASession]);
      const syncedCount = await syncPendingMoveSessionsToCloud("user-B");
      expect(syncedCount).toBe(0);
      expect(upsertAttempted).toBe(false);

      // 3. canSafelyAttributeLegacySession returns false if another user already owns sessions
      expect(canSafelyAttributeLegacySession("user-B")).toBe(false);
    });

    it("dispatches MOVE_SESSIONS_EVENT when new cloud sessions are hydrated", async () => {
      let eventDispatched = false;
      const origDispatch = globalThis.window.dispatchEvent;
      globalThis.window.dispatchEvent = (evt: any) => {
        if (evt?.type === MOVE_SESSIONS_EVENT) {
          eventDispatched = true;
        }
        return true;
      };

      // @ts-expect-error test mock
      supabase.from = mock(() =>
        createQueryMock([
          {
            id: "cloud-dispatch-1",
            client_session_id: "client-dispatch-1",
            user_id: testUserId,
            activity_id: "move-flow",
            activity_name: "Flow for Event",
            category: "yoga",
            duration_seconds: 300,
            completed_at: new Date().toISOString(),
            session_date: "2026-10-24",
          },
        ]),
      );

      storage[MOVE_SESSIONS_STORAGE_KEY] = "[]";

      await hydrateMoveSessionsFromCloud();
      expect(eventDispatched).toBe(true);
      globalThis.window.dispatchEvent = origDispatch;
    });

    it("preserves unsynced sessions across sign-out, isolates by user, deduplicates on re-login sync, and clears queue on success", async () => {
      const userA = testUserId;
      const userB = "user-other-move-account";
      clearPendingMoveSessions();

      // 1. Offline completion queues in User A's durable outbox
      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: async () => ({ error: new Error("Failed to fetch") }),
      }));

      const recorded = recordMoveSession({
        activityId: "move-gentle-cat-cow",
        activityName: "Gentle Cat-Cow Flow",
        category: "yoga",
        durationSeconds: 360,
        dateKey: "2026-12-10",
        completedAt: 1797205000000,
        userId: userA,
      });
      expect(recorded).not.toBeNull();
      await new Promise((r) => setTimeout(r, 15));

      expect(getPendingMoveSessions(userA).length).toBe(1);

      // 2. Sign out wipes shared cache but keeps User A's outbox intact
      clearAllLocalUserData(userA);
      expect(readAllMoveSessions().length).toBe(0);
      expect(getPendingMoveSessions(userA).length).toBe(1);

      // 3. Another user cannot access or upload User A's queued session
      // @ts-expect-error test mock
      supabase.auth.getSession = async () => ({
        data: { session: { user: { id: userB } } },
        error: null,
      });
      setCachedUserId(userB);
      expect(await syncPendingMoveSessionsToCloud(userB)).toBe(0);
      expect(readAllMoveSessions().length).toBe(0);
      expect(getPendingMoveSessions(userA).length).toBe(1);

      // 4. User A signs back in and connectivity returns
      // @ts-expect-error test mock
      supabase.auth.getSession = async () => ({
        data: { session: { user: { id: userA } } },
        error: null,
      });
      setCachedUserId(userA);

      const upsertedIds: string[] = [];
      // @ts-expect-error test mock
      supabase.from = mock(() => ({
        upsert: async (payload: { client_session_id: string }) => {
          upsertedIds.push(payload.client_session_id);
          return { error: null };
        },
      }));

      const synced = await syncPendingMoveSessionsToCloud(userA);
      expect(synced).toBe(1);
      expect(upsertedIds).toEqual([recorded!.id]);

      // Restored cleanly without duplicates and removed from pending queue
      const activeAfterSync = readAllMoveSessions();
      expect(activeAfterSync.length).toBe(1);
      expect(activeAfterSync[0].id).toBe(recorded!.id);
      expect(activeAfterSync[0].syncedAt).toBeDefined();
      expect(getPendingMoveSessions(userA).length).toBe(0);
      expect(storage[PENDING_MOVE_SESSIONS_KEY(userA)]).toBeUndefined();

      // Explicit deletion helper removes any pending entry
      recordMoveSession({
        activityId: "move-neck-shoulder-unwind",
        activityName: "Neck & Shoulder Unwind",
        durationSeconds: 300,
        dateKey: "2026-12-11",
        completedAt: 1797215000000,
        userId: userA,
      });
      purgeAllUnsyncedAccountData(userA);
      expect(getPendingMoveSessions(userA).length).toBe(0);
    });
  });
});
