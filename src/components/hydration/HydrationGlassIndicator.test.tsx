import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MotionConfig } from "motion/react";
import * as actualRouter from "@tanstack/react-router";

mock.module("@tanstack/react-router", () => ({
  ...actualRouter,
  createFileRoute: () => (config: Record<string, unknown>) => ({ ...config, options: config }),
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href: to, ...props }, children),
  useNavigate: () => () => {},
}));

const {
  HydrationGlassGrid,
  HydrationGlassIndicator,
  resolveHydrationTransitionPlan,
  DAILY_HYDRATION_GOAL,
} = await import("./HydrationGlassIndicator");
const { LIVING_HYDRATION_TIMING, ORGANIC_EASE } = await import("@/lib/motion/bloom-motion");
const { Route: DashboardRoute } = await import("@/routes/_authenticated/dashboard");
const {
  getWaterFor,
  setWaterFor,
  clearLocalDailyLogs,
  todayKey,
} = await import("@/lib/daily-log-store");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const HomeDashboard = (() => {
  const r = DashboardRoute as unknown as RouteLike;
  return (r.component ?? r.options?.component)!;
})();

describe("Bloom in Motion Phase 3 — Living Hydration", () => {
  let storage: Record<string, string> = {};
  let dispatchedEvents: Array<{ type: string; detail?: unknown }> = [];
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    storage = {};
    dispatchedEvents = [];
    origWindow = globalThis.window;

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
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  describe("1. Filled & Empty Indicator States & Dashboard Preservation", () => {
    it("renders exactly 8 indicators matching water counts (0, 4, 8, and >8)", () => {
      for (const count of [0, 4, 8, 10]) {
        const html = renderToStaticMarkup(
          React.createElement(HydrationGlassGrid, {
            water: count,
            dateKey: "2026-12-7",
            onSelectGlasses: () => {},
          }),
        );

        const filledCount = (html.match(/data-filled="true"/g) ?? []).length;
        const emptyCount = (html.match(/data-filled="false"/g) ?? []).length;
        const expectedFilled = Math.min(count, DAILY_HYDRATION_GOAL);

        expect(filledCount).toBe(expectedFilled);
        expect(emptyCount).toBe(DAILY_HYDRATION_GOAL - expectedFilled);
        expect(html).toContain('aria-label="Glass 1"');
        expect(html).toContain('aria-label="Glass 8"');
      }
    });

    it("preserves Dashboard Water card heading, count, Add button, and immediate stored count", () => {
      const key = todayKey();
      setWaterFor(key, 5, false);

      const html = renderToStaticMarkup(React.createElement(HomeDashboard));
      expect(html).toContain("Water");
      expect(html).toContain("5 of 8 glasses · keep flowing");
      expect(html).toContain('aria-label="Add a glass"');
      expect((html.match(/data-filled="true"/g) ?? []).length).toBe(5);
      expect((html.match(/data-filled="false"/g) ?? []).length).toBe(3);

      // No celebratory ripple emitted on initial mount
      expect(html).not.toContain('data-hydration-ripple="true"');
      expect(html).not.toContain('data-hydration-goal-ripple="true"');
    });
  });

  describe("2. Transition Planning, Rapid Logging & Daily Goal Ripple", () => {
    it("animates only newly filled glasses on increment and supports natural decrement falling", () => {
      // Single step 4 -> 5
      const stepUp = resolveHydrationTransitionPlan({
        previousGlasses: 4,
        currentGlasses: 5,
        previousDateKey: "2026-12-7",
        currentDateKey: "2026-12-7",
        isInitialMount: false,
        isReconciledOrCleared: false,
        prefersReducedMotion: false,
      });
      expect(stepUp.shouldAnimate).toBe(true);
      expect(stepUp.glasses.map((g) => g.animationKind)).toEqual([
        "settled-filled",
        "settled-filled",
        "settled-filled",
        "settled-filled",
        "filling",
        "settled-empty",
        "settled-empty",
        "settled-empty",
      ]);
      expect(stepUp.glasses.some((g) => g.isGoalCelebration)).toBe(false);

      // Decreasing count 6 -> 3 via clicking Glass 3 animates liquid falling smoothly on 4..6
      const stepDown = resolveHydrationTransitionPlan({
        previousGlasses: 6,
        currentGlasses: 3,
        previousDateKey: "2026-12-7",
        currentDateKey: "2026-12-7",
        isInitialMount: false,
        isReconciledOrCleared: false,
        prefersReducedMotion: false,
      });
      expect(stepDown.shouldAnimate).toBe(true);
      expect(stepDown.glasses.map((g) => g.animationKind)).toEqual([
        "settled-filled",
        "settled-filled",
        "settled-filled",
        "emptying",
        "emptying",
        "emptying",
        "settled-empty",
        "settled-empty",
      ]);
    });

    it("triggers goal celebration ripple only when intentionally reaching glass 8", () => {
      const reachGoal = resolveHydrationTransitionPlan({
        previousGlasses: 7,
        currentGlasses: 8,
        previousDateKey: "2026-12-7",
        currentDateKey: "2026-12-7",
        isInitialMount: false,
        isReconciledOrCleared: false,
        prefersReducedMotion: false,
      });

      expect(reachGoal.shouldAnimate).toBe(true);
      expect(reachGoal.glasses[7].animationKind).toBe("filling");
      expect(reachGoal.glasses[7].isGoalCelebration).toBe(true);
      expect(reachGoal.glasses.filter((g) => g.isGoalCelebration).length).toBe(1);

      // Re-rendering at 8 or already >= 8 does NOT replay goal celebration
      const alreadyAtGoal = resolveHydrationTransitionPlan({
        previousGlasses: 8,
        currentGlasses: 8,
        previousDateKey: "2026-12-7",
        currentDateKey: "2026-12-7",
        isInitialMount: false,
        isReconciledOrCleared: false,
        prefersReducedMotion: false,
      });
      expect(alreadyAtGoal.shouldAnimate).toBe(false);
    });

    it("updates stored hydration count immediately on rapid consecutive taps", () => {
      const key = "2026-12-7";
      for (const next of [1, 2, 3, 4, 5]) {
        expect(setWaterFor(key, next, false)).toBe(true);
        expect(getWaterFor(key)).toBe(next);
      }
      expect(getWaterFor(key)).toBe(5);
    });
  });

  describe("3. Initial Mount, Date Rollover, Reconciliation & Account Switching Safeguards", () => {
    it("suppresses celebratory animations during initial mount, unchanged re-renders, cloud reconciliation, and date rollover", () => {
      // Initial mount
      expect(
        resolveHydrationTransitionPlan({
          previousGlasses: 0,
          currentGlasses: 5,
          previousDateKey: "2026-12-7",
          currentDateKey: "2026-12-7",
          isInitialMount: true,
          isReconciledOrCleared: false,
          prefersReducedMotion: false,
        }).shouldAnimate,
      ).toBe(false);

      // Cloud reconciliation or account clear
      expect(
        resolveHydrationTransitionPlan({
          previousGlasses: 0,
          currentGlasses: 6,
          previousDateKey: "2026-12-7",
          currentDateKey: "2026-12-7",
          isInitialMount: false,
          isReconciledOrCleared: true,
          prefersReducedMotion: false,
        }).shouldAnimate,
      ).toBe(false);

      // Date rollover
      expect(
        resolveHydrationTransitionPlan({
          previousGlasses: 8,
          currentGlasses: 1,
          previousDateKey: "2026-12-6",
          currentDateKey: "2026-12-7",
          isInitialMount: false,
          isReconciledOrCleared: false,
          prefersReducedMotion: false,
        }).shouldAnimate,
      ).toBe(false);

      // Ordinary re-render with unchanged count
      expect(
        resolveHydrationTransitionPlan({
          previousGlasses: 4,
          currentGlasses: 4,
          previousDateKey: "2026-12-7",
          currentDateKey: "2026-12-7",
          isInitialMount: false,
          isReconciledOrCleared: false,
          prefersReducedMotion: false,
        }).shouldAnimate,
      ).toBe(false);
    });

    it("clears hydration cleanly on account transition via wildcard bloom-water-change event", () => {
      const key = "2026-12-7";
      setWaterFor(key, 6, false);
      expect(getWaterFor(key)).toBe(6);

      dispatchedEvents = [];
      clearLocalDailyLogs();

      expect(getWaterFor(key)).toBe(0);
      const waterWildcard = dispatchedEvents.find(
        (e) =>
          e.type === "bloom-water-change" &&
          (e.detail as { dateKey?: string } | undefined)?.dateKey === "*",
      );
      expect(waterWildcard).toBeDefined();
    });
  });

  describe("4. Reduced Motion, Timing Budget & Non-Looping Safety", () => {
    it("renders static filled/empty indicators with zero ripple or pulse under reduced motion", () => {
      const html = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(HydrationGlassIndicator, {
            index: 7,
            filled: true,
            fillToken: 1,
            goalToken: 1,
            skipMotion: false,
            prefersReducedMotion: true,
            onSelect: () => {},
          }),
        ),
      );

      expect(html).toContain('data-filled="true"');
      expect(html).toContain('style="transform:none"');
      expect(html).not.toContain('data-hydration-ripple="true"');
      expect(html).not.toContain('data-hydration-goal-ripple="true"');

      const emptyHtml = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(HydrationGlassIndicator, {
            index: 7,
            filled: false,
            fillToken: 0,
            goalToken: 0,
            skipMotion: false,
            prefersReducedMotion: true,
            onSelect: () => {},
          }),
        ),
      );
      expect(emptyHtml).toContain('data-filled="false"');
      expect(emptyHtml).toContain("translateY(100%)");

      expect(
        resolveHydrationTransitionPlan({
          previousGlasses: 7,
          currentGlasses: 8,
          previousDateKey: "2026-12-7",
          currentDateKey: "2026-12-7",
          isInitialMount: false,
          isReconciledOrCleared: false,
          prefersReducedMotion: true,
        }).shouldAnimate,
      ).toBe(false);
    });

    it("adheres strictly to approved timing bounds and avoids continuous animation loops", () => {
      expect(ORGANIC_EASE).toEqual([0.22, 1, 0.36, 1]);
      expect(LIVING_HYDRATION_TIMING.pressDuration).toBeGreaterThanOrEqual(0.1);
      expect(LIVING_HYDRATION_TIMING.pressDuration).toBeLessThanOrEqual(0.15);
      expect(LIVING_HYDRATION_TIMING.liquidRiseDuration).toBeGreaterThanOrEqual(0.6);
      expect(LIVING_HYDRATION_TIMING.liquidRiseDuration).toBeLessThanOrEqual(0.7);
      expect(LIVING_HYDRATION_TIMING.rippleDuration).toBeGreaterThanOrEqual(0.7);
      expect(LIVING_HYDRATION_TIMING.rippleDuration).toBeLessThanOrEqual(0.8);
      expect(LIVING_HYDRATION_TIMING.goalRippleDuration).toBeGreaterThanOrEqual(0.7);
      expect(LIVING_HYDRATION_TIMING.goalRippleDuration).toBeLessThanOrEqual(0.8);
      expect(LIVING_HYDRATION_TIMING.dropletPulseDuration).toBeGreaterThanOrEqual(0.3);
      expect(LIVING_HYDRATION_TIMING.dropletPulseDuration).toBeLessThanOrEqual(0.45);

      const indicatorSrc = readFileSync(
        resolve(process.cwd(), "src/components/hydration/HydrationGlassIndicator.tsx"),
        "utf8",
      );
      expect(indicatorSrc).not.toContain("repeat: Infinity");
      expect(indicatorSrc).not.toContain("animate-pulse");
      expect(indicatorSrc).not.toContain("blur(");
    });
  });
});
