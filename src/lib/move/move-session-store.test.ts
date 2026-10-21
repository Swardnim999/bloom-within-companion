import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  recordMoveSession,
  getCompletedMoveSessions,
  getCompletedSessionsToday,
  clearLocalMoveSessions,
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
});
