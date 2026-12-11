import { describe, it, expect, beforeEach, afterEach, setSystemTime } from "bun:test";
import { computePhaseInsightsFromRecords } from "./emotional-patterns";
import type { DerivedProfile } from "./profile-store";
import type { CompletedMoveSession } from "./move/move-session-store";

const DEFAULT_REFERENCE_TIME = new Date("2026-06-15T10:30:00");

function isoAndDayKey(
  daysAgo: number,
  referenceNow: Date = new Date(),
): { dateKey: string; completedAt: number } {
  const d = new Date(referenceNow);
  d.setDate(d.getDate() - daysAgo);
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();

  let completedAt: number;
  if (daysAgo === 0) {
    // Clamp today's timestamp into [startOfDay, referenceNow] so pre-noon runs never appear in the future.
    completedAt = Math.max(dayStart, referenceNow.getTime() - 60_000);
  } else {
    const pastNoon = new Date(d);
    pastNoon.setHours(12, 0, 0, 0);
    completedAt = pastNoon.getTime();
  }

  return {
    dateKey: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
    completedAt,
  };
}

function makeProfile(daysSinceLastPeriod = 0, referenceNow: Date = new Date()): DerivedProfile {
  const lastPeriod = new Date(referenceNow);
  lastPeriod.setHours(0, 0, 0, 0);
  lastPeriod.setDate(lastPeriod.getDate() - daysSinceLastPeriod);
  const cycleDay = (daysSinceLastPeriod % 28) + 1;
  const daysToNextPeriod = 28 - cycleDay;
  const nextPeriodDate = new Date(lastPeriod);
  nextPeriodDate.setDate(lastPeriod.getDate() + 28);
  return {
    name: "Maya",
    cycleLengthDays: 28,
    periodLengthDays: 5,
    cycleDay,
    daysToNextPeriod,
    nextPeriodDate,
    goals: [],
    lastPeriod,
    cycleLength: "28 days",
    periodLength: "5 days",
  };
}

describe("Emotional Patterns — Move & Flow Integration & Account Isolation", () => {
  beforeEach(() => {
    setSystemTime(DEFAULT_REFERENCE_TIME);
  });

  afterEach(() => {
    setSystemTime();
  });

  it("aggregates completed sessions by cycle phase, duration, and activity without double-counting wellness", () => {
    const dToday = isoAndDayKey(0);
    const dYesterday = isoAndDayKey(1);
    const profile = makeProfile(1); // Day 2 today, Day 1 yesterday -> both Menstrual

    const moveSessions: CompletedMoveSession[] = [
      {
        id: "s1",
        activityId: "move-restorative-childs-pose",
        activityName: "Restorative Child's Pose with Cushion",
        category: "period_supportive",
        durationSeconds: 300,
        completedAt: dToday.completedAt,
        dateKey: dToday.dateKey,
        userId: "user-maya",
      },
      {
        id: "s2",
        activityId: "move-restorative-childs-pose",
        activityName: "Restorative Child's Pose with Cushion",
        category: "period_supportive",
        durationSeconds: 300,
        completedAt: dYesterday.completedAt,
        dateKey: dYesterday.dateKey,
        userId: "user-maya",
      },
      // Duplicate ID must be ignored
      {
        id: "s2",
        activityId: "move-restorative-childs-pose",
        activityName: "Restorative Child's Pose with Cushion",
        category: "period_supportive",
        durationSeconds: 300,
        completedAt: dYesterday.completedAt,
        dateKey: dYesterday.dateKey,
        userId: "user-maya",
      },
    ];

    const insights = computePhaseInsightsFromRecords(
      profile,
      {
        moods: { [dToday.dateKey]: "calm" },
        // Auto-logged "gentle movement" on same days as Move sessions must not double-count in wellness
        symptoms: {
          [dToday.dateKey]: ["gentle movement", "cramps"],
          [dYesterday.dateKey]: ["gentle movement"],
        },
        moveSessions,
        userId: "user-maya",
      },
      "user-maya",
    );

    const menstrual = insights.Menstrual;
    expect(menstrual.hasData).toBe(true);
    expect(menstrual.daysLogged).toBe(2);
    expect(menstrual.movementSessionCount).toBe(2);
    expect(menstrual.movementTotalSeconds).toBe(600);
    expect(menstrual.movementActivities).toEqual([
      { label: "Restorative Child's Pose with Cushion", count: 2 },
    ]);
    expect(menstrual.movementSummary).toContain("2 movement sessions (10 min total)");
    expect(menstrual.wellness).toEqual([]);
    expect(menstrual.symptoms).toEqual([{ label: "Cramps", count: 1 }]);
  });

  it("strictly enforces user isolation, excludes invalid/future/stale sessions, and respects missing cycle data", () => {
    const dToday = isoAndDayKey(0);
    const dOld = isoAndDayKey(140); // outside 120-day lookback
    const profile = makeProfile(0);

    const mixedSessions: CompletedMoveSession[] = [
      {
        id: "valid-a",
        activityId: "move-cat-cow-gentle",
        activityName: "Gentle Cat-Cow Flow",
        durationSeconds: 240,
        completedAt: dToday.completedAt,
        dateKey: dToday.dateKey,
        userId: "user-a",
      },
      {
        id: "other-user",
        activityId: "move-cat-cow-gentle",
        activityName: "Other User Flow",
        durationSeconds: 600,
        completedAt: dToday.completedAt,
        dateKey: dToday.dateKey,
        userId: "user-b",
      },
      {
        id: "unowned",
        activityId: "move-cat-cow-gentle",
        activityName: "Unowned Flow",
        durationSeconds: 600,
        completedAt: dToday.completedAt,
        dateKey: dToday.dateKey,
      },
      {
        id: "zero-duration",
        activityId: "move-cat-cow-gentle",
        activityName: "Incomplete Flow",
        durationSeconds: 0,
        completedAt: dToday.completedAt,
        dateKey: dToday.dateKey,
        userId: "user-a",
      },
      {
        id: "future-ts",
        activityId: "move-cat-cow-gentle",
        activityName: "Future Flow",
        durationSeconds: 300,
        completedAt: Date.now() + 3600_000,
        dateKey: dToday.dateKey,
        userId: "user-a",
      },
      {
        id: "too-old",
        activityId: "move-cat-cow-gentle",
        activityName: "Old Flow",
        durationSeconds: 300,
        completedAt: dOld.completedAt,
        dateKey: dOld.dateKey,
        userId: "user-a",
      },
    ];

    const insightsA = computePhaseInsightsFromRecords(profile, {
      moveSessions: mixedSessions,
      userId: "user-a",
    });
    expect(insightsA.Menstrual.movementSessionCount).toBe(1);
    expect(insightsA.Menstrual.movementTotalSeconds).toBe(240);
    expect(insightsA.Menstrual.movementActivities).toEqual([
      { label: "Gentle Cat-Cow Flow", count: 1 },
    ]);

    // Unauthenticated / null userId must see zero sessions
    const insightsNullUser = computePhaseInsightsFromRecords(profile, {
      moveSessions: mixedSessions,
      userId: null,
    });
    expect(insightsNullUser.Menstrual.movementSessionCount).toBe(0);

    // Missing cycle data must never invent historical phase associations
    const noCycleInsights = computePhaseInsightsFromRecords(
      { ...profile, lastPeriod: undefined },
      { moveSessions: mixedSessions, userId: "user-a" },
    );
    expect(noCycleInsights.Menstrual.hasData).toBe(false);
    expect(noCycleInsights.Menstrual.movementSessionCount).toBe(0);
  });

  it("remains deterministic across early morning, pre-noon, afternoon, evening, month boundaries, and year boundaries", () => {
    const referenceTimes = [
      { label: "early morning", ts: "2026-06-15T00:15:00" },
      { label: "immediately before noon", ts: "2026-06-15T11:58:30" },
      { label: "afternoon", ts: "2026-06-15T14:30:00" },
      { label: "evening", ts: "2026-06-15T22:45:00" },
      { label: "first day of month", ts: "2026-03-01T08:00:00" },
      { label: "fifth day of month", ts: "2026-03-05T11:30:00" },
      { label: "last day of month", ts: "2026-01-31T23:30:00" },
      { label: "year boundary Dec 31", ts: "2026-12-31T23:50:00" },
      { label: "year boundary Jan 1", ts: "2027-01-01T00:15:00" },
    ];

    for (const ref of referenceTimes) {
      const refDate = new Date(ref.ts);
      setSystemTime(refDate);

      const dToday = isoAndDayKey(0, refDate);
      const dYesterday = isoAndDayKey(1, refDate);
      const dStale = isoAndDayKey(140, refDate);
      const profile = makeProfile(1, refDate);

      const sessions: CompletedMoveSession[] = [
        {
          id: `today-${ref.label}`,
          activityId: "move-restorative-childs-pose",
          activityName: "Restorative Child's Pose with Cushion",
          durationSeconds: 300,
          completedAt: dToday.completedAt,
          dateKey: dToday.dateKey,
          userId: "user-maya",
        },
        {
          id: `yesterday-${ref.label}`,
          activityId: "move-cat-cow-gentle",
          activityName: "Gentle Cat-Cow Flow",
          durationSeconds: 180,
          completedAt: dYesterday.completedAt,
          dateKey: dYesterday.dateKey,
          userId: "user-maya",
        },
        {
          id: `future-${ref.label}`,
          activityId: "move-cat-cow-gentle",
          activityName: "Future Flow",
          durationSeconds: 300,
          completedAt: refDate.getTime() + 120_000,
          dateKey: dToday.dateKey,
          userId: "user-maya",
        },
        {
          id: `stale-${ref.label}`,
          activityId: "move-cat-cow-gentle",
          activityName: "Stale Flow",
          durationSeconds: 300,
          completedAt: dStale.completedAt,
          dateKey: dStale.dateKey,
          userId: "user-maya",
        },
        {
          id: `other-user-${ref.label}`,
          activityId: "move-cat-cow-gentle",
          activityName: "Other User Flow",
          durationSeconds: 300,
          completedAt: dToday.completedAt,
          dateKey: dToday.dateKey,
          userId: "user-other",
        },
      ];

      const insights = computePhaseInsightsFromRecords(profile, {
        moveSessions: sessions,
        userId: "user-maya",
      });
      expect(insights.Menstrual.movementSessionCount).toBe(2);
      expect(insights.Menstrual.movementTotalSeconds).toBe(480);
    }
  });
});
