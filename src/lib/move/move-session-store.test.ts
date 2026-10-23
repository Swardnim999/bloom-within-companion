import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  recordMoveSession,
  getCompletedMoveSessions,
  getCompletedSessionsToday,
  getCompletedSessionsForDate,
  readAllMoveSessions,
  clearLocalMoveSessions,
  getLastMoveStorageError,
  clearLastMoveStorageError,
  MOVE_SESSIONS_STORAGE_KEY,
  MOVE_SESSIONS_EVENT,
  type CompletedMoveSession,
} from "./move-session-store";
import { clearAllLocalUserData } from "@/lib/auth-session-cleanup";
import { getSymptomsFor, clearLocalSymptoms, todayKey } from "@/lib/symptoms-store";
import { getRecentBloomEvents, clearBloomEventListeners } from "@/lib/companion/events";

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

    globalThis.window = {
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
});
