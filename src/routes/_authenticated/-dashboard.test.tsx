import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRouterMock } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

const { Route: DashboardRoute } = await import("./dashboard");
import { todayKey, setMoodFor, getMoodFor } from "@/lib/mood-store";
import { setWaterFor, getWaterFor } from "@/lib/daily-log-store";
import { setSymptomsFor, getSymptomsFor } from "@/lib/symptoms-store";
import { getLocalAffirmationDateKey, getDailyDefaultAffirmationIndex } from "@/lib/affirmations";
import { derive } from "@/lib/profile-store";
import { heroFor, fertileWindow } from "@/lib/cycle";

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};

const HomeDashboard =
  (DashboardRoute as RouteLike)?.component ?? (DashboardRoute as RouteLike)?.options?.component;

describe("Home Dashboard — midnight date rollover & continuity", () => {
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    origWindow = globalThis.window;
    const storage: Record<string, string> = {};
    globalThis.window = {
      localStorage: {
        getItem: (k: string) => storage[k] ?? null,
        setItem: (k: string, v: string) => {
          storage[k] = v;
        },
        removeItem: (k: string) => {
          delete storage[k];
        },
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  it("renders HomeDashboard SSR cleanly", () => {
    if (!HomeDashboard) throw new Error("Unable to resolve HomeDashboard");
    const html = renderToStaticMarkup(React.createElement(HomeDashboard));
    expect(html).toContain("How are you feeling?");
    expect(html).toContain("Daily affirmation");
    expect(html).toContain("Water");
  });

  it("rolls over daily keys, cycle day, and affirmations at midnight while keeping yesterday intact", () => {
    const beforeMidnight = new Date(2026, 11, 14, 23, 59, 0);
    const afterMidnight = new Date(2026, 11, 15, 0, 1, 0);

    const day1Key = todayKey(beforeMidnight);
    const day2Key = todayKey(afterMidnight);
    expect(day1Key).toBe("2026-12-14");
    expect(day2Key).toBe("2026-12-15");

    // Log Day 1 wellness records
    setMoodFor(day1Key, "calm", false);
    setWaterFor(day1Key, 6, false);
    setSymptomsFor(day1Key, ["Bloating"], false);

    // Day 2 starts clean while Day 1 records remain untouched
    expect(getMoodFor(day1Key)).toBe("calm");
    expect(getMoodFor(day2Key)).toBeNull();
    expect(getWaterFor(day1Key)).toBe(6);
    expect(getWaterFor(day2Key)).toBe(0);
    expect(getSymptomsFor(day1Key)).toEqual(["Bloating"]);
    expect(getSymptomsFor(day2Key)).toEqual([]);

    // Affirmation date key advances on new calendar day
    const affDay1 = getLocalAffirmationDateKey(beforeMidnight);
    const affDay2 = getLocalAffirmationDateKey(afterMidnight);
    expect(affDay1).toBe("2026-12-14");
    expect(affDay2).toBe("2026-12-15");
    expect(getDailyDefaultAffirmationIndex("daily", affDay2)).not.toBe(
      getDailyDefaultAffirmationIndex("daily", affDay1),
    );

    // Derived cycle state advances across midnight
    const baseProfile = {
      name: "Ada",
      goals: [],
      cycleLength: "28",
      periodLength: "5",
      lastPeriod: new Date(2026, 11, 10),
    };
    const derivedDay1 = derive(baseProfile, beforeMidnight);
    const derivedDay2 = derive(baseProfile, afterMidnight);
    expect(derivedDay1.cycleDay).toBe(5);
    expect(derivedDay2.cycleDay).toBe(6);
    expect(heroFor(derivedDay1, beforeMidnight).kind).toBe("period");
    expect(heroFor(derivedDay2, afterMidnight).kind).toBe("follicular");
    expect(fertileWindow(derivedDay2, afterMidnight)).not.toBeNull();
  });
});
