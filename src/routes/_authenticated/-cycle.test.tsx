import { describe, it, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MotionConfig } from "motion/react";
import { useRouterMock } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

const { Route: CycleRoute } = await import("./cycle");
const {
  applyPeriodToggleToDraft,
  applyStoreUpdateToDayDraft,
  categorizePeriodDate,
  evaluatePeriodToggleForDay,
  isCycleStartCorrectionCandidate,
  isSameCalendarDate,
  resolveCalendarDayCellState,
  resolveCalendarDayKind,
  resolveInitialDayDraft,
  runPeriodStartConfirmation,
  saveDaySheetCheckIn,
  scanCycleStartOverrides,
} = await import("@/lib/cycle-day-sheet");
const { getRecentBloomEvents, clearBloomEventListeners } = await import("@/lib/companion/events");
const { derive } = await import("@/lib/profile-store");
const { kindFor } = await import("@/lib/cycle");
const {
  clearLocalDailyLogs,
  getNotesFor,
  getOnPeriodFor,
  getRecordedOnPeriodFor,
  setNotesFor,
  setOnPeriodFor,
  setRecordedOnPeriodFor,
} = await import("@/lib/daily-log-store");
const { getMoodFor, setMoodFor, clearLocalMoods } = await import("@/lib/mood-store");
const { getSymptomsFor, setSymptomsFor, clearLocalSymptoms } = await import("@/lib/symptoms-store");
const { readProfile, saveProfile, clearProfile } = await import("@/lib/profile-store");
const { setCachedUserId } = await import("@/lib/session");
const { supabase } = await import("@/integrations/supabase/client");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const CycleScreen = (() => {
  const r = CycleRoute as unknown as RouteLike;
  return (r.component ?? r.options?.component)!;
})();

describe("Batch A — Cycle Day Sheet, Period Confirmation & Reduced Motion", () => {
  let storage: Record<string, string> = {};
  let dispatchedEvents: Array<{ type: string; detail?: unknown }> = [];
  let origWindow: typeof globalThis.window;
  let origLocation: typeof globalThis.location;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  const userId = "user-cycle-batch-a";

  beforeEach(() => {
    storage = {};
    dispatchedEvents = [];
    origWindow = globalThis.window;
    origLocation = globalThis.location;
    origFrom = supabase.from;
    origGetSession = supabase.auth.getSession;

    const mockStorage = {
      getItem: (key: string) => (key in storage ? storage[key] : null),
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
    globalThis.window = {
      location: { hostname: "localhost" },
      localStorage: mockStorage,
      dispatchEvent: (evt: Event) => {
        dispatchedEvents.push({
          type: evt.type,
          detail: (evt as CustomEvent).detail,
        });
        return true;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    // @ts-expect-error mock auth session
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userId } } },
      error: null,
    });
    setCachedUserId(userId);
    clearLocalDailyLogs(userId);
    clearLocalMoods();
    clearLocalSymptoms();
    clearProfile(userId);
  });

  afterEach(() => {
    setSystemTime();
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    globalThis.window = origWindow;
    globalThis.location = origLocation;
  });

  describe("1. Explicit Period False vs Predicted/Missing Status", () => {
    it("distinguishes explicit false from missing status in daily-log-store and resolves DayDraft accurately", () => {
      const dateKey = "2026-6-2";

      // Missing state returns null while boolean helper remains false
      expect(getRecordedOnPeriodFor(dateKey)).toBeNull();
      expect(getOnPeriodFor(dateKey)).toBe(false);

      // Missing value on a calculated period day falls back to calculated status (true)
      const predictedDraft = resolveInitialDayDraft({
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(predictedDraft.onPeriod).toBe(true);

      // Explicit false ("Not today") is stored and overrides calculated period status
      expect(setOnPeriodFor(dateKey, false, false)).toBe(true);
      expect(getRecordedOnPeriodFor(dateKey)).toBe(false);
      expect(getOnPeriodFor(dateKey)).toBe(false);

      const explicitFalseDraft = resolveInitialDayDraft({
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(explicitFalseDraft.onPeriod).toBe(false);

      // Period store updates must not re-enable onPeriod when explicit false is persisted
      const afterPeriodEvent = applyStoreUpdateToDayDraft(explicitFalseDraft, {
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
        source: "period",
        dirtyFields: { note: false, onPeriod: false },
      });
      expect(afterPeriodEvent.onPeriod).toBe(false);
    });

    it("clears explicit period overrides cleanly on logout / account switch to prevent cross-account leakage", () => {
      const dateKey = "2026-6-3";
      setOnPeriodFor(dateKey, false, false);
      expect(getRecordedOnPeriodFor(dateKey)).toBe(false);

      clearLocalDailyLogs(userId);
      setCachedUserId("user-cycle-other");

      expect(getRecordedOnPeriodFor(dateKey)).toBeNull();
      const nextUserDraft = resolveInitialDayDraft({
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(nextUserDraft.onPeriod).toBe(true);
    });
  });

  describe("2. Unsaved Note Preservation & Date Switching Isolation", () => {
    it("preserves unsaved notes during live mood, symptom, and period updates on the same date", () => {
      const dateKey = "2026-6-15";
      setNotesFor(dateKey, "Saved earlier note", false);

      let draft = resolveInitialDayDraft({
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: true,
        todayMood: null,
        todaySymptoms: [],
      });

      // User edits note without clicking Save yet and toggles Not today
      draft = {
        ...draft,
        note: "My unsaved evening note",
        onPeriod: false,
        recordedOnPeriod: false,
      };
      setOnPeriodFor(dateKey, false, false);
      const dirtyFields = { note: true, onPeriod: true };

      // Mood & symptoms update in store and dispatch change events
      setMoodFor(dateKey, "calm", false);
      draft = applyStoreUpdateToDayDraft(draft, {
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: true,
        todayMood: "calm",
        todaySymptoms: [],
        source: "mood",
        dirtyFields,
      });
      expect(draft.mood).toBe("Calm");
      expect(draft.note).toBe("My unsaved evening note");
      expect(draft.onPeriod).toBe(false);

      setSymptomsFor(dateKey, ["cramps", "fatigue"], false);
      draft = applyStoreUpdateToDayDraft(draft, {
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: true,
        todayMood: "calm",
        todaySymptoms: ["cramps", "fatigue"],
        source: "symptoms",
        dirtyFields,
      });
      expect(draft.symptoms).toEqual(["cramps", "fatigue"]);
      expect(draft.note).toBe("My unsaved evening note");
      expect(draft.onPeriod).toBe(false);

      // Even broad storage reconciliation must retain dirty note & onPeriod
      draft = applyStoreUpdateToDayDraft(draft, {
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: true,
        todayMood: "calm",
        todaySymptoms: ["cramps", "fatigue"],
        source: "storage",
        dirtyFields,
      });
      expect(draft.note).toBe("My unsaved evening note");
      expect(draft.onPeriod).toBe(false);
    });

    it("ignores mismatched-date updates and initializes clean state when opening another date", () => {
      const day10Draft = {
        dateKey: "2026-6-10",
        mood: "Radiant",
        symptoms: ["energized"],
        note: "Day 10 note",
        onPeriod: false,
        recordedOnPeriod: null,
      };

      // Update targeting 2026-6-15 must never leak into open 2026-6-10 draft
      const afterWrongDate = applyStoreUpdateToDayDraft(day10Draft, {
        dateKey: "2026-6-15",
        calculatedKind: "follicular",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
        source: "notes",
        dirtyFields: { note: false, onPeriod: false },
      });
      expect(afterWrongDate).toEqual(day10Draft);

      // Opening 2026-6-11 initializes cleanly with zero Day 10 leakage
      const day11Draft = resolveInitialDayDraft({
        dateKey: "2026-6-11",
        calculatedKind: "follicular",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(day11Draft.dateKey).toBe("2026-6-11");
      expect(day11Draft.note).toBe("");
      expect(day11Draft.mood).toBe("");
      expect(day11Draft.symptoms).toEqual([]);
      expect(getMoodFor("2026-6-11")).toBeNull();
      expect(getSymptomsFor("2026-6-11")).toEqual([]);
      expect(getNotesFor("2026-6-11")).toBe("");
    });
  });

  describe("3. Period-Start Confirmation Failure, Retry, Duplicate Prevention & Undo", () => {
    it("rolls back local profile & skips onPeriod/close/toast when profile persistence fails, allowing clean retry", async () => {
      const initialAnchor = new Date(2026, 5, 1);
      const newPeriodDate = new Date(2026, 5, 18);
      const key = "2026-6-18";

      // Seed existing profile successfully
      // @ts-expect-error mock
      supabase.from = () => ({ upsert: async () => ({ error: null }) });
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: initialAnchor,
        cycleLength: "28",
        periodLength: "4–5 days",
      });

      // Now fail cloud profile upsert
      supabase.from = (() => ({
        upsert: async () => ({ error: { message: "Server unavailable", status: 500 } }),
      })) as unknown as typeof supabase.from;

      const inFlightRef = { current: false };
      let appliedSuccess = false;
      let successToasted = false;
      const confirmingStates: boolean[] = [];

      const failedOutcome = await runPeriodStartConfirmation({
        dateKey: key,
        targetDate: newPeriodDate,
        inFlightRef,
        onConfirmingChange: (c) => confirmingStates.push(c),
        onApplySuccessState: () => {
          appliedSuccess = true;
        },
        notifySuccessFn: () => {
          successToasted = true;
        },
      });

      expect(failedOutcome.status).toBe("failed");
      expect(appliedSuccess).toBe(false);
      expect(successToasted).toBe(false);
      expect(inFlightRef.current).toBe(false);
      expect(confirmingStates).toEqual([true, false]);
      // Period day marker must NOT be written when profile save fails
      expect(getRecordedOnPeriodFor(key)).toBeNull();
      // Previous cycle anchor must remain intact
      expect(readProfile().lastPeriod?.getDate()).toBe(1);

      // Now recover cloud and retry cleanly
      // @ts-expect-error mock
      supabase.from = () => ({ upsert: async () => ({ error: null }) });
      let undoCallback: (() => void) | null = null;
      const retryOutcome = await runPeriodStartConfirmation({
        dateKey: key,
        targetDate: newPeriodDate,
        inFlightRef,
        onApplySuccessState: () => {
          appliedSuccess = true;
        },
        notifySuccessFn: (undo) => {
          successToasted = true;
          undoCallback = undo;
        },
      });

      expect(retryOutcome.status).toBe("succeeded");
      expect(appliedSuccess).toBe(true);
      expect(successToasted).toBe(true);
      expect(getRecordedOnPeriodFor(key)).toBe(true);
      expect(readProfile().lastPeriod?.getDate()).toBe(18);
      expect(undoCallback).not.toBeNull();

      // Trigger Undo and verify exact rollback (prevRecordedOnPeriod=null & prevLastPeriod=June 1)
      undoCallback!();
      expect(getRecordedOnPeriodFor(key)).toBeNull();
      expect(readProfile().lastPeriod?.getDate()).toBe(1);
    });

    it("prevents duplicate concurrent period-start submissions while confirmation is in flight", async () => {
      let releaseSave!: () => void;
      const saveGate = new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      let saveCalls = 0;

      const inFlightRef = { current: false };
      const firstCall = runPeriodStartConfirmation({
        dateKey: "2026-6-18",
        targetDate: new Date(2026, 5, 18),
        inFlightRef,
        saveProfileFn: async () => {
          saveCalls++;
          await saveGate;
          return { ok: true };
        },
        notifySuccessFn: () => {},
      });

      // Duplicate rapid click while first request is still pending
      const duplicateCall = await runPeriodStartConfirmation({
        dateKey: "2026-6-18",
        targetDate: new Date(2026, 5, 18),
        inFlightRef,
        saveProfileFn: async () => {
          saveCalls++;
          return { ok: true };
        },
        notifySuccessFn: () => {},
      });

      expect(duplicateCall.status).toBe("skipped");
      expect(saveCalls).toBe(1);

      releaseSave();
      const firstResult = await firstCall;
      expect(firstResult.status).toBe("succeeded");
      expect(inFlightRef.current).toBe(false);
    });

    it("categorizePeriodDate uses DST-safe calendar days for today/yesterday, historical, earlier, and later", () => {
      // Across US spring-forward (Mar 8 2026) and regular boundaries
      const ref = new Date(2026, 2, 9); // Day after spring-forward
      const nextPeriod = new Date(2026, 2, 20);

      expect(categorizePeriodDate(new Date(2026, 2, 9), nextPeriod, ref)).toBe("today");
      expect(categorizePeriodDate(new Date(2026, 2, 8), nextPeriod, ref)).toBe("today"); // Yesterday across 23h DST
      expect(categorizePeriodDate(new Date(2026, 2, 7), nextPeriod, ref)).toBe("historical");
      expect(categorizePeriodDate(new Date(2026, 2, 15), nextPeriod, ref)).toBe("earlier");
      expect(categorizePeriodDate(new Date(2026, 2, 25), nextPeriod, ref)).toBe("later");
    });

    it("restores explicit false onPeriod status cleanly on Undo when prior override was false", async () => {
      const key = "2026-6-5";
      setRecordedOnPeriodFor(key, false, false);
      // @ts-expect-error mock
      supabase.from = () => ({ upsert: async () => ({ error: null }) });

      const inFlightRef = { current: false };
      let undoFn: (() => void) | null = null;
      await runPeriodStartConfirmation({
        dateKey: key,
        targetDate: new Date(2026, 5, 5),
        inFlightRef,
        notifySuccessFn: (u) => {
          undoFn = u;
        },
      });
      expect(getRecordedOnPeriodFor(key)).toBe(true);
      undoFn!();
      expect(getRecordedOnPeriodFor(key)).toBe(false);
    });
  });

  describe("4. DayCell Ovulation Halo Reduced Motion", () => {
    it("renders a static ovulation indicator on CycleScreen under reduced motion and animated halo when motion is allowed", async () => {
      // Seed profile with lastPeriod 14 days before mid-month so the current visible month contains ovulation
      const now = new Date();
      const midMonth = new Date(now.getFullYear(), now.getMonth(), 15);
      const cycleStart = new Date(
        midMonth.getFullYear(),
        midMonth.getMonth(),
        midMonth.getDate() - 14,
      );
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: cycleStart,
        cycleLength: "28",
        periodLength: "4–5 days",
      });

      const staticHtml = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(CycleScreen),
        ),
      );
      expect(staticHtml).toContain("Cycle insights");
      expect(staticHtml).toContain('data-ovulation-halo="static"');
      expect(staticHtml).not.toContain('data-ovulation-halo="animated"');

      const animatedHtml = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "never" },
          React.createElement(CycleScreen),
        ),
      );
      expect(animatedHtml).toContain('data-ovulation-halo="animated"');
      expect(animatedHtml).not.toContain('data-ovulation-halo="static"');
    });
  });

  describe("5. Calendar DayCell Period Override Precedence", () => {
    it("respects explicit true/false over predicted period highlighting while keeping estimated phase independent", () => {
      const anchor = new Date(2026, 11, 1); // Dec 1, 2026
      const derived = derive(
        {
          name: "Maya",
          goals: ["Track my cycle"],
          lastPeriod: anchor,
          cycleLength: "28",
          periodLength: "4–5 days",
        },
        new Date(2026, 11, 3),
      );

      // Dec 1 & Dec 2 are predicted/current-cycle period days in shared engine
      const dec1 = new Date(2026, 11, 1);
      const dec2 = new Date(2026, 11, 2);
      const dec3 = new Date(2026, 11, 3);
      const dec10 = new Date(2026, 11, 10); // Follicular
      const nextCycleDay1 = new Date(2026, 11, 29); // Predicted period

      expect(kindFor(dec1, derived, dec3)).toBe("period");
      expect(kindFor(dec10, derived, dec3)).toBe("follicular");
      expect(kindFor(nextCycleDay1, derived, dec3)).toBe("predicted");

      // Unrecorded (null) retains estimated indicators
      expect(resolveCalendarDayKind(dec1, derived, null, dec3)).toBe("period");
      expect(resolveCalendarDayKind(dec3, derived, null, dec3)).toBe("period");
      expect(resolveCalendarDayKind(dec10, derived, null, dec3)).toBe("follicular");
      expect(resolveCalendarDayKind(nextCycleDay1, derived, null, dec3)).toBe("predicted");

      // Explicit false suppresses period & predicted highlights
      expect(resolveCalendarDayKind(dec1, derived, false, dec3)).toBe("follicular");
      expect(resolveCalendarDayKind(nextCycleDay1, derived, false, dec3)).toBe("follicular");
      // Non-period calculated kinds remain unchanged when explicit false
      expect(resolveCalendarDayKind(dec10, derived, false, dec3)).toBe("follicular");

      // Explicit true highlights day as period regardless of predicted phase
      expect(resolveCalendarDayKind(dec10, derived, true, dec3)).toBe("period");

      // Estimated cycle phase remains independent of recorded bleeding status
      expect(kindFor(dec1, derived, dec3)).toBe("period");
      expect(kindFor(dec10, derived, dec3)).toBe("follicular");
    });

    it("renders CycleScreen calendar cells without period highlight for explicit Not today dates while unrecorded period days stay highlighted", async () => {
      // Keep the current cycle anchored on day 1 of the displayed month.
      setSystemTime(new Date(2026, 11, 14, 12));
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      const cycleStart = new Date(year, month, 1);

      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: cycleStart,
        cycleLength: "28",
        periodLength: "4–5 days",
      });

      // Explicit "Not today" on day 1 and day 2; day 3 left unrecorded
      setOnPeriodFor(`${year}-${month + 1}-1`, false, false);
      setOnPeriodFor(`${year}-${month + 1}-2`, false, false);

      const html = renderToStaticMarkup(React.createElement(CycleScreen));

      expect(html).toContain('data-day-kind="follicular"');
      expect(html).toContain('aria-label="Day 1"');
      expect(html).toContain('aria-label="Day 2"');
      expect(html).toContain('aria-label="Day 3"');

      // Day 1 & Day 2 must NOT carry data-day-kind="period"; Day 3 remains predicted (unrecorded)
      expect(/data-day-kind="follicular"[^>]*data-period-source="excluded"[^>]*aria-label="Day 1"/.test(html)).toBe(true);
      expect(/data-day-kind="follicular"[^>]*data-period-source="excluded"[^>]*aria-label="Day 2"/.test(html)).toBe(true);
      expect(/data-day-kind="period"[^>]*data-period-source="predicted"[^>]*aria-label="Day 3"/.test(html)).toBe(true);
    });
  });

  describe("6. Decoupled Period Tracking & Explicit Cycle-Start Semantics", () => {
    it("records non-consecutive bleeding dates (Dec 7 then Dec 3) without shifting cycle anchor or ovulation, and supports independent Not today toggles", async () => {
      const dec1 = new Date(2026, 11, 1);
      const dec13 = new Date(2026, 11, 13);
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: dec1,
        cycleLength: "28",
        periodLength: "4–5 days",
      });

      const derived = derive(readProfile(), dec13);
      const originalOvulation = new Date(2026, 11, 15);
      expect(kindFor(originalOvulation, derived, dec13)).toBe("ovulation");

      // Record Dec 7 as "On my period": updates ONLY Dec 7, leaving Dec 1 anchor & Dec 8-11 & ovulation unchanged
      setOnPeriodFor("2026-12-7", true, false);
      expect(readProfile().lastPeriod?.getDate()).toBe(1);
      expect(getRecordedOnPeriodFor("2026-12-7")).toBe(true);
      expect(
        resolveCalendarDayCellState(new Date(2026, 11, 7), derived, true, dec13),
      ).toEqual({
        kind: "period",
        periodSource: "recorded",
        isRecordedPeriod: true,
      });
      // Dec 8-11 must NOT become period days
      for (const day of [8, 9, 10, 11]) {
        expect(
          resolveCalendarDayCellState(
            new Date(2026, 11, day),
            derived,
            getRecordedOnPeriodFor(`2026-12-${day}`),
            dec13,
          ).periodSource,
        ).not.toBe("recorded");
      }

      // Subsequently record Dec 3 as "On my period": still keeps Dec 1 anchor & ovulation Dec 15
      setOnPeriodFor("2026-12-3", true, false);
      expect(readProfile().lastPeriod?.getDate()).toBe(1);
      expect(kindFor(originalOvulation, derive(readProfile(), dec13), dec13)).toBe("ovulation");

      // Mark Dec 7 as "Not today" without affecting Dec 3 or other dates
      setOnPeriodFor("2026-12-7", false, false);
      expect(getRecordedOnPeriodFor("2026-12-7")).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-3")).toBe(true);
      expect(
        resolveCalendarDayCellState(new Date(2026, 11, 7), derived, false, dec13).periodSource,
      ).toBe("excluded");
      expect(
        resolveCalendarDayCellState(new Date(2026, 11, 3), derived, true, dec13).periodSource,
      ).toBe("recorded");
    });

    it("explicit cycle start recalculates anchor & future estimates while keeping historical recorded dates intact, and supports Undo", async () => {
      const dec1 = new Date(2026, 11, 1);
      const dec10 = new Date(2026, 11, 10);
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: dec1,
        cycleLength: "28",
        periodLength: "4–5 days",
      });

      // Pre-existing recorded period history before moving cycle anchor
      setOnPeriodFor("2026-12-3", true, false);
      setOnPeriodFor("2026-12-7", false, false);

      // Simulate explicit "Set as cycle start" confirmation on Dec 10
      const inFlightRef = { current: false };
      let undoFn: (() => void) | null = null;
      const outcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-10",
        targetDate: dec10,
        inFlightRef,
        notifySuccessFn: (u) => {
          undoFn = u;
        },
      });

      expect(outcome.status).toBe("succeeded");
      // Cycle anchor & future estimates recalculate relative to Dec 10
      expect(readProfile().lastPeriod?.getDate()).toBe(10);
      const newDerived = derive(readProfile(), dec10);
      expect(kindFor(new Date(2026, 11, 24), newDerived, dec10)).toBe("ovulation"); // Dec 10 + 14

      // Recorded historical dates Dec 3 (true) and Dec 7 (false) remain completely intact!
      expect(getRecordedOnPeriodFor("2026-12-3")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-7")).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-10")).toBe(true);

      // Reopening Dec 3 & Dec 7 preserves recorded statuses
      const reopenedDec3 = resolveInitialDayDraft({
        dateKey: "2026-12-3",
        calculatedKind: kindFor(new Date(2026, 11, 3), newDerived, dec10),
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(reopenedDec3.recordedOnPeriod).toBe(true);

      // Undo reverts cycle anchor back to Dec 1 and clears Dec 10 recorded state (was null) while keeping Dec 3 & Dec 7 intact
      undoFn!();
      expect(readProfile().lastPeriod?.getDate()).toBe(1);
      expect(getRecordedOnPeriodFor("2026-12-10")).toBeNull();
      expect(getRecordedOnPeriodFor("2026-12-3")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-7")).toBe(false);
    });

    it("saves unrelated mood, symptoms, and notes on an unrecorded predicted period day without recording period status", async () => {
      let syncedPayload: Record<string, unknown> | null = null;
      supabase.from = (() => ({
        upsert: async (row: Record<string, unknown>) => {
          syncedPayload = row;
          return { error: null };
        },
      })) as unknown as typeof supabase.from;

      const dateKey = "2026-12-2";
      // Day is unrecorded (recordedOnPeriod === null) even though calculated kind is predicted "period"
      const initial = resolveInitialDayDraft({
        dateKey,
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(initial.recordedOnPeriod).toBeNull();
      expect(initial.onPeriod).toBe(true);

      // Save mood + symptom + note WITHOUT touching the Period toggle
      const saveResult = await saveDaySheetCheckIn({
        ...initial,
        mood: "Calm",
        symptoms: ["fatigue"],
        note: "Quiet morning tea",
      });

      expect(saveResult.ok).toBe(true);
      expect(getMoodFor(dateKey)).toBe("calm");
      expect(getSymptomsFor(dateKey)).toEqual(["fatigue"]);
      expect(getNotesFor(dateKey)).toBe("Quiet morning tea");
      // Critical: period status must STILL be unrecorded (null), NOT recorded true
      expect(getRecordedOnPeriodFor(dateKey)).toBeNull();
      expect(syncedPayload).not.toBeNull();
      expect((syncedPayload as unknown as Record<string, unknown>).on_period).toBeUndefined();
    });

    it("visually distinguishes recorded, predicted, and Not today cells on CycleScreen and persists across reload", async () => {
      // Keep the current cycle anchored on day 1 of the displayed month.
      setSystemTime(new Date(2026, 11, 14, 12));
      const now = new Date();
      const year = now.getFullYear();
      const month = now.getMonth();
      const cycleStart = new Date(year, month, 1);

      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: cycleStart,
        cycleLength: "28",
        periodLength: "4–5 days",
      });

      // Day 1: recorded period; Day 2: unrecorded predicted period; Day 3: Not today; Day 7: recorded period outside anchor
      setOnPeriodFor(`${year}-${month + 1}-1`, true, false);
      setOnPeriodFor(`${year}-${month + 1}-3`, false, false);
      setOnPeriodFor(`${year}-${month + 1}-7`, true, false);

      const firstRender = renderToStaticMarkup(React.createElement(CycleScreen));
      expect(/data-day-kind="period"[^>]*data-period-source="recorded"[^>]*aria-label="Day 1"/.test(firstRender)).toBe(true);
      expect(/data-day-kind="period"[^>]*data-period-source="predicted"[^>]*aria-label="Day 2"/.test(firstRender)).toBe(true);
      expect(/data-day-kind="follicular"[^>]*data-period-source="excluded"[^>]*aria-label="Day 3"/.test(firstRender)).toBe(true);
      expect(/data-day-kind="period"[^>]*data-period-source="recorded"[^>]*aria-label="Day 7"/.test(firstRender)).toBe(true);
      expect(/data-day-kind="follicular"[^>]*data-period-source="none"[^>]*aria-label="Day 8"/.test(firstRender)).toBe(true);
      // Explicit cycle start control copy not active when unrecorded vs Set as cycle start present elsewhere
      expect(firstRender).toContain("Predicted");

      // Simulate reload (fresh render reading persisted localStorage)
      const reloadedRender = renderToStaticMarkup(React.createElement(CycleScreen));
      expect(/data-day-kind="period"[^>]*data-period-source="recorded"[^>]*aria-label="Day 7"/.test(reloadedRender)).toBe(true);
      expect(/data-day-kind="follicular"[^>]*data-period-source="excluded"[^>]*aria-label="Day 3"/.test(reloadedRender)).toBe(true);
    });

    it("handles 25-day / 5-day period window with and without prior overrides, and clears daily overrides cleanly", async () => {
      const dec1 = new Date(2026, 11, 1);
      const dec5 = new Date(2026, 11, 5);
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      await saveProfile({
        name: "Maya",
        goals: ["Track my cycle"],
        lastPeriod: dec1,
        cycleLength: "25",
        periodLength: "4–5 days",
      });

      const derived = derive(readProfile(), dec5);

      // 1. Fresh 5-day estimated period (Dec 1-5) without previous overrides:
      //    Dec 1 recorded via cycle start; Dec 2-5 show full expected window as predicted (never fabricated as recorded)
      setOnPeriodFor("2026-12-1", true, false);
      expect(
        resolveCalendarDayCellState(dec1, derived, getRecordedOnPeriodFor("2026-12-1"), dec5).periodSource,
      ).toBe("recorded");
      for (const day of [2, 3, 4, 5]) {
        const key = `2026-12-${day}`;
        expect(getRecordedOnPeriodFor(key)).toBeNull();
        expect(
          resolveCalendarDayCellState(new Date(2026, 11, day), derived, null, dec5),
        ).toEqual({
          kind: "period",
          periodSource: "predicted",
          isRecordedPeriod: false,
        });
      }

      // 2. With prior explicit overrides: Dec 4-5 false, Dec 7 true
      setOnPeriodFor("2026-12-4", false, false);
      setOnPeriodFor("2026-12-5", false, false);
      setOnPeriodFor("2026-12-7", true, false);

      // Changing cycle start anchor preserves existing historical overrides rather than silently deleting them
      const inFlightRef = { current: false };
      await runPeriodStartConfirmation({
        dateKey: "2026-12-1",
        targetDate: dec1,
        inFlightRef,
        notifySuccessFn: () => {},
      });
      expect(getRecordedOnPeriodFor("2026-12-4")).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-5")).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-7")).toBe(true);

      // 3. Clearing Dec 7 override returns ONLY Dec 7 to calculated estimate (follicular) without touching other dates or Dec 1 anchor
      const dec7Draft = resolveInitialDayDraft({
        dateKey: "2026-12-7",
        calculatedKind: "follicular",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      const clearedDec7 = applyPeriodToggleToDraft(dec7Draft, null, "follicular");
      expect(clearedDec7.recordedOnPeriod).toBeNull();
      expect(clearedDec7.onPeriod).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-7")).toBeNull();
      expect(getRecordedOnPeriodFor("2026-12-4")).toBe(false);
      expect(readProfile().lastPeriod?.getDate()).toBe(1);

      // 4. Clearing Dec 4 & Dec 5 overrides returns them to the 5-day predicted period window
      const dec4Draft = resolveInitialDayDraft({
        dateKey: "2026-12-4",
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      const clearedDec4 = applyPeriodToggleToDraft(dec4Draft, null, "period");
      expect(clearedDec4.recordedOnPeriod).toBeNull();
      expect(clearedDec4.onPeriod).toBe(true);
      expect(
        resolveCalendarDayCellState(new Date(2026, 11, 4), derived, getRecordedOnPeriodFor("2026-12-4"), dec5),
      ).toEqual({
        kind: "period",
        periodSource: "predicted",
        isRecordedPeriod: false,
      });
    });

    it("renders explicit estimated wording on CycleScreen for fertile window, ovulation, and next period", () => {
      const html = renderToStaticMarkup(React.createElement(CycleScreen));
      expect(html).toContain("Est. fertile");
      expect(html).toContain("Est. ovulation");
      expect(html).toContain("Est. fertile window");
      expect(html).toContain("Predicted");
    });
  });

  describe("Batch A — Cycle Start Invariant Fix", () => {
    it("blocks Not today and Use cycle estimate on the current cycle start without mutating anchor or records", async () => {
      const dec1 = new Date(2026, 11, 1);
      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "28",
        periodLength: "5",
      });
      setOnPeriodFor("2026-12-1", true);
      setOnPeriodFor("2026-12-2", true);

      const initialDraft = resolveInitialDayDraft({
        dateKey: "2026-12-1",
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(initialDraft.recordedOnPeriod).toBe(true);
      expect(initialDraft.onPeriod).toBe(true);

      const notTodayOutcome = evaluatePeriodToggleForDay(initialDraft, false, "period", true);
      expect(notTodayOutcome.blocked).toBe(true);
      if (notTodayOutcome.blocked) {
        expect(notTodayOutcome.reason).toBe("cycle_start_conflict");
        expect(notTodayOutcome.draft.recordedOnPeriod).toBe(true);
      }
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-2")).toBe(true);
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);

      const clearOutcome = evaluatePeriodToggleForDay(initialDraft, null, "period", true);
      expect(clearOutcome.blocked).toBe(true);
      if (clearOutcome.blocked) {
        expect(clearOutcome.reason).toBe("cycle_start_conflict");
      }
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);
    });

    it("allows Not today and Use cycle estimate on non-cycle-start dates independently", async () => {
      const dec1 = new Date(2026, 11, 1);
      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "28",
        periodLength: "5",
      });
      setOnPeriodFor("2026-12-1", true);
      setOnPeriodFor("2026-12-2", true);

      const dec2Draft = resolveInitialDayDraft({
        dateKey: "2026-12-2",
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });

      const offOutcome = evaluatePeriodToggleForDay(dec2Draft, false, "period", false);
      expect(offOutcome.blocked).toBe(false);
      expect(offOutcome.draft.recordedOnPeriod).toBe(false);
      expect(offOutcome.draft.onPeriod).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);

      const resetOutcome = evaluatePeriodToggleForDay(offOutcome.draft, null, "period", false);
      expect(resetOutcome.blocked).toBe(false);
      expect(resetOutcome.draft.recordedOnPeriod).toBeNull();
      expect(resetOutcome.draft.onPeriod).toBe(true);
    });

    it("supports recovering an inconsistent cycle start back to recordedOnPeriod=true without shifting the anchor", async () => {
      const dec1 = new Date(2026, 11, 1);
      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "28",
        periodLength: "5",
      });
      // Simulate pre-existing inconsistent record where cycle start has explicit false
      setOnPeriodFor("2026-12-1", false);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(false);

      const inconsistentDraft = resolveInitialDayDraft({
        dateKey: "2026-12-1",
        calculatedKind: "period",
        isFuture: false,
        isToday: false,
        todayMood: null,
        todaySymptoms: [],
      });
      expect(inconsistentDraft.recordedOnPeriod).toBe(false);

      const restoreOutcome = evaluatePeriodToggleForDay(inconsistentDraft, true, "period", true);
      expect(restoreOutcome.blocked).toBe(false);
      expect(restoreOutcome.draft.recordedOnPeriod).toBe(true);
      expect(restoreOutcome.draft.onPeriod).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);
    });

    it("compares calendar dates accurately regardless of time-of-day", () => {
      expect(isSameCalendarDate(new Date(2026, 11, 1, 0, 5), new Date(2026, 11, 1, 23, 55))).toBe(
        true,
      );
      expect(isSameCalendarDate(new Date(2026, 11, 1), new Date(2026, 11, 2))).toBe(false);
      expect(isSameCalendarDate(null, new Date(2026, 11, 1))).toBe(false);
    });
  });

  describe("Batch A — Cycle Start Correction Semantics", () => {
    it("corrects Dec 1 -> Dec 2 (25-day cycle, 5-day period), clears Dec 1 start record, recalculates Dec 2-6, and restores both on Undo", async () => {
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      const dec1 = new Date(2026, 11, 1);
      const dec2 = new Date(2026, 11, 2);
      const dec6 = new Date(2026, 11, 6);
      const dec7 = new Date(2026, 11, 7);

      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "25",
        periodLength: "5",
      });
      setOnPeriodFor("2026-12-1", true);

      expect(isCycleStartCorrectionCandidate(dec1, dec2, 25)).toBe(true);

      let capturedUndo: (() => void) | undefined;
      const outcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-2",
        targetDate: dec2,
        clearPreviousStartKey: "2026-12-1",
        inFlightRef: { current: false },
        notifySuccessFn: (u) => {
          capturedUndo = u;
        },
      });

      expect(outcome.status).toBe("succeeded");
      expect(isSameCalendarDate(readProfile().lastPeriod, dec2)).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBeNull();
      expect(getRecordedOnPeriodFor("2026-12-2")).toBe(true);

      const derived = derive(readProfile(), dec6);
      expect(derived.nextPeriodDate && isSameCalendarDate(derived.nextPeriodDate, new Date(2026, 11, 27))).toBe(true);
      expect(
        resolveCalendarDayCellState(dec1, derived, getRecordedOnPeriodFor("2026-12-1"), dec6),
      ).toEqual({
        kind: "luteal",
        periodSource: "none",
        isRecordedPeriod: false,
      });
      expect(
        resolveCalendarDayCellState(dec2, derived, getRecordedOnPeriodFor("2026-12-2"), dec6),
      ).toEqual({
        kind: "period",
        periodSource: "recorded",
        isRecordedPeriod: true,
      });
      expect(
        resolveCalendarDayCellState(dec6, derived, getRecordedOnPeriodFor("2026-12-6"), dec6),
      ).toEqual({
        kind: "period",
        periodSource: "predicted",
        isRecordedPeriod: false,
      });
      expect(
        resolveCalendarDayCellState(dec7, derived, getRecordedOnPeriodFor("2026-12-7"), dec6),
      ).toEqual({
        kind: "follicular",
        periodSource: "none",
        isRecordedPeriod: false,
      });

      // Undo must restore both the original cycle anchor (Dec 1) and affected daily records
      expect(capturedUndo).toBeDefined();
      capturedUndo?.();
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-2")).toBeNull();
    });

    it("leaves Dec 1 and Dec 2 records untouched when cycle-start correction persistence fails", async () => {
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      const dec1 = new Date(2026, 11, 1);
      const dec2 = new Date(2026, 11, 2);

      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "25",
        periodLength: "5",
      });
      setOnPeriodFor("2026-12-1", true);

      const outcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-2",
        targetDate: dec2,
        clearPreviousStartKey: "2026-12-1",
        inFlightRef: { current: false },
        saveProfileFn: async () => ({ ok: false, reason: "offline", message: "Offline" }),
      });

      expect(outcome.status).toBe("failed");
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-2")).toBeNull();
    });

    it("preserves previous cycle history when logging a genuinely new cycle or when user preserves independent bleeding", async () => {
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      const dec1 = new Date(2026, 11, 1);
      const dec26 = new Date(2026, 11, 26);

      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "25",
        periodLength: "5",
      });
      setOnPeriodFor("2026-12-1", true);

      // 25 days later on a 25-day cycle is a genuinely new cycle, not a correction
      expect(isCycleStartCorrectionCandidate(dec1, dec26, 25)).toBe(false);

      const outcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-26",
        targetDate: dec26,
        clearPreviousStartKey: null,
        inFlightRef: { current: false },
      });

      expect(outcome.status).toBe("succeeded");
      expect(isSameCalendarDate(readProfile().lastPeriod, dec26)).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-26")).toBe(true);
    });

    it("scans & resolves conflicting negative overrides in Dec 5 -> Dec 1 correction while preserving Dec 7 and full Undo", async () => {
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      const dec1 = new Date(2026, 11, 1);
      const dec5 = new Date(2026, 11, 5);
      const dec7 = new Date(2026, 11, 7);
      const refDec14 = new Date(2026, 11, 14);

      await saveProfile({
        ...readProfile(),
        lastPeriod: dec5,
        cycleLength: "25",
        periodLength: "4–5 days",
      });
      // Exact conflicting overrides from the audit
      setOnPeriodFor("2026-12-1", true, false);
      setOnPeriodFor("2026-12-2", true, false);
      setOnPeriodFor("2026-12-3", false, false);
      setOnPeriodFor("2026-12-4", false, false);
      setOnPeriodFor("2026-12-5", true, false);
      setOnPeriodFor("2026-12-7", true, false);

      const scan = scanCycleStartOverrides({
        targetDate: dec1,
        periodLengthDays: 5,
        previousLastPeriod: dec5,
      });
      expect(scan.previousStartKey).toBe("2026-12-5");
      expect(scan.conflictingNegativeOverrides.map((x) => x.dateKey)).toEqual([
        "2026-12-3",
        "2026-12-4",
      ]);
      expect(scan.positiveRecordsInNewWindow.map((x) => x.dateKey)).toEqual(["2026-12-2"]);
      expect(scan.otherRecordedBleedingDates.map((x) => x.dateKey)).toEqual(["2026-12-7"]);

      // User explicitly selects Dec 3 & Dec 4 negative overrides + Dec 5 old start to clear; preserves Dec 2 & Dec 7
      clearBloomEventListeners();
      let capturedUndo: (() => Promise<void> | void) | undefined;
      const outcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-1",
        targetDate: dec1,
        clearPreviousStartKey: "2026-12-5",
        keysToClear: ["2026-12-3", "2026-12-4"],
        emitAmbient: false,
        inFlightRef: { current: false },
        notifySuccessFn: (u) => {
          capturedUndo = u;
        },
      });

      expect(outcome.status).toBe("succeeded");
      expect(isSameCalendarDate(readProfile().lastPeriod, dec1)).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-2")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-3")).toBeNull();
      expect(getRecordedOnPeriodFor("2026-12-4")).toBeNull();
      expect(getRecordedOnPeriodFor("2026-12-5")).toBeNull();
      expect(getRecordedOnPeriodFor("2026-12-7")).toBe(true);

      // Historical correction must NOT emit "A new cycle begins"
      expect(getRecentBloomEvents().some((e) => e.type === "period_started")).toBe(false);

      const derivedAfter = derive(readProfile(), refDec14);
      for (const d of [3, 4, 5]) {
        expect(
          resolveCalendarDayCellState(
            new Date(2026, 11, d),
            derivedAfter,
            getRecordedOnPeriodFor(`2026-12-${d}`),
            refDec14,
          ),
        ).toEqual({
          kind: "period",
          periodSource: "predicted",
          isRecordedPeriod: false,
        });
      }
      expect(
        resolveCalendarDayCellState(dec7, derivedAfter, getRecordedOnPeriodFor("2026-12-7"), refDec14),
      ).toEqual({
        kind: "period",
        periodSource: "recorded",
        isRecordedPeriod: true,
      });

      // Undo restores Dec 5 anchor AND every modified daily record without emitting period_started
      await capturedUndo?.();
      expect(isSameCalendarDate(readProfile().lastPeriod, dec5)).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-5")).toBe(true);
      expect(getRecordedOnPeriodFor("2026-12-3")).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-4")).toBe(false);
      expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
      expect(getRecentBloomEvents().some((e) => e.type === "period_started")).toBe(false);
    });

    it("suppresses period_started on daily toggles, check-in re-saves, and account switch; emits only for new cycle today", async () => {
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      const dec1 = new Date(2026, 11, 1);
      await saveProfile({
        ...readProfile(),
        lastPeriod: dec1,
        cycleLength: "25",
        periodLength: "4–5 days",
      });

      clearBloomEventListeners();
      // Daily toggle on historical date
      applyPeriodToggleToDraft(
        {
          dateKey: "2026-12-7",
          mood: "",
          symptoms: [],
          note: "",
          onPeriod: false,
          recordedOnPeriod: null,
        },
        true,
        "follicular",
      );
      expect(getRecentBloomEvents().some((e) => e.type === "period_started")).toBe(false);

      // Check-in save on an already recorded period day
      await saveDaySheetCheckIn({
        dateKey: "2026-12-7",
        mood: "Calm",
        symptoms: [],
        note: "Updated note",
        onPeriod: true,
        recordedOnPeriod: true,
      });
      expect(getRecentBloomEvents().some((e) => e.type === "period_started")).toBe(false);

      // Account switch mid-confirmation aborts daily mutations cleanly
      let activeUid = userId;
      const switchOutcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-10",
        targetDate: new Date(2026, 11, 10),
        inFlightRef: { current: false },
        getActiveUserIdFn: () => activeUid,
        saveProfileFn: async () => {
          activeUid = "different-user";
          return { ok: true };
        },
      });
      expect(switchOutcome.status).toBe("failed");
      expect(getRecordedOnPeriodFor("2026-12-10")).toBeNull();

      // Intentional new cycle today DOES emit period_started when emitAmbient=true
      clearBloomEventListeners();
      const todayDate = new Date(2026, 11, 14);
      const newCycleOutcome = await runPeriodStartConfirmation({
        dateKey: "2026-12-14",
        targetDate: todayDate,
        emitAmbient: true,
        inFlightRef: { current: false },
      });
      expect(newCycleOutcome.status).toBe("succeeded");
      expect(getRecentBloomEvents().some((e) => e.type === "period_started")).toBe(true);
    });

    it("renders Day 1-5 as continuous solid pink (recorded + lighter estimated), future cycles dashed, and respects Not today overrides", async () => {
      // Keep the current cycle anchored on day 1 of the displayed month.
      setSystemTime(new Date(2026, 11, 14, 12));
      supabase.from = (() => ({ upsert: async () => ({ error: null }) })) as unknown as typeof supabase.from;
      const now = new Date();
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const y = firstOfMonth.getFullYear();
      const m = firstOfMonth.getMonth() + 1;

      await saveProfile({
        ...readProfile(),
        lastPeriod: firstOfMonth,
        cycleLength: "25",
        periodLength: "4–5 days",
      });
      setOnPeriodFor(`${y}-${m}-1`, true, false);

      const html = renderToStaticMarkup(React.createElement(CycleScreen));

      // Legend clearly distinguishes Recorded, Est. period, and Predicted
      expect(html).toContain("Recorded");
      expect(html).toContain("Est. period");
      expect(html).toContain("Predicted");

      // Day 1: recorded solid pink; Days 2-5: lighter solid estimated pink (without fabricating records)
      expect(/data-period-visual="recorded"[^>]*aria-label="Day 1"/.test(html)).toBe(true);
      for (const d of [2, 3, 4, 5]) {
        expect(
          new RegExp(`data-period-visual="estimated"[^>]*aria-label="Day ${d}"`).test(html),
        ).toBe(true);
        expect(getRecordedOnPeriodFor(`${y}-${m}-${d}`)).toBeNull();
      }
      // Future cycle Day 26 retains dashed predicted indicator
      expect(/data-period-visual="predicted"[^>]*aria-label="Day 26"/.test(html)).toBe(true);

      // Explicit "Not today" on Day 3 takes precedence over estimated period styling without a grey underline
      setOnPeriodFor(`${y}-${m}-3`, false, false);
      const htmlWithExclusion = renderToStaticMarkup(React.createElement(CycleScreen));
      expect(/data-period-visual="excluded"[^>]*aria-label="Day 3"/.test(htmlWithExclusion)).toBe(
        true,
      );
      expect(htmlWithExclusion).not.toContain("bg-muted-foreground/45");
      expect(getRecordedOnPeriodFor(`${y}-${m}-3`)).toBe(false);
      expect(/data-period-visual="estimated"[^>]*aria-label="Day 2"/.test(htmlWithExclusion)).toBe(
        true,
      );
      expect(/data-period-visual="estimated"[^>]*aria-label="Day 4"/.test(htmlWithExclusion)).toBe(
        true,
      );
    });
  });
});
