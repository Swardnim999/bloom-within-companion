import { describe, it, expect } from "bun:test";
import { computePhaseInsightsFromRecords } from "./emotional-patterns";
import type { DerivedProfile } from "./profile-store";
import type { CompletedMoveSession } from "./move/move-session-store";

function isoAndDayKey(daysAgo: number): { dateKey: string; completedAt: number } {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return {
    dateKey: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
    completedAt: d.getTime(),
  };
}

function makeProfile(daysSinceLastPeriod = 0): DerivedProfile {
  const lastPeriod = new Date();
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
});
