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

mock.module("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    cancelQueries: async () => {},
    clear: () => {},
  }),
}));

const {
  AffirmationLightWash,
  AffirmationQuoteText,
  AffirmationRefreshButton,
  resolveAffirmationRevealPlan,
} = await import("./AffirmationReveal");
const { AFFIRMATION_REVEAL_TIMING, ORGANIC_EASE } = await import("@/lib/motion/bloom-motion");
const {
  AFFIRMATIONS,
  cycleAffirmationSelection,
  getAffirmationForDay,
  getAffirmationStorageKey,
  getDailyDefaultAffirmationIndex,
  getLocalAffirmationDateKey,
} = await import("@/lib/affirmations");
const { handleAuthUserTransition } = await import("@/lib/auth-session-cleanup");
const { setCachedUserId } = await import("@/lib/session");
const { Route: DashboardRoute } = await import("@/routes/_authenticated/dashboard");
const { Route: CycleRoute } = await import("@/routes/_authenticated/cycle");
const { Route: JournalRoute } = await import("@/routes/_authenticated/journal");
const { MeScreen } = await import("@/routes/_authenticated/me");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const resolveRouteComponent = (route: unknown): React.ComponentType => {
  const r = route as RouteLike | undefined;
  return (r?.component ?? r?.options?.component)!;
};

const HomeDashboard = resolveRouteComponent(DashboardRoute);
const CycleScreen = resolveRouteComponent(CycleRoute);
const JournalScreen = resolveRouteComponent(JournalRoute);

describe("Bloom in Motion Phase 6 — Affirmation Reveal", () => {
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
    setCachedUserId(null);
    globalThis.window = origWindow;
  });

  describe("1. Cross-Surface Initial Rendering & Layout Preservation", () => {
    it("renders daily, cycle, journal, and personal affirmations cleanly in resting state across all 4 surfaces", () => {
      const dateKey = getLocalAffirmationDateKey();
      const homeDefault = AFFIRMATIONS.daily[getDailyDefaultAffirmationIndex("daily", dateKey)];
      const cycleDefault = AFFIRMATIONS.unknown[getDailyDefaultAffirmationIndex("unknown", dateKey)];
      const journalDefault = AFFIRMATIONS.journal[getDailyDefaultAffirmationIndex("journal", dateKey)];
      const meDefault = AFFIRMATIONS.personal[getDailyDefaultAffirmationIndex("personal", dateKey)];

      const screens: Array<[React.ComponentType, string, string]> = [
        [HomeDashboard, "Daily affirmation", homeDefault],
        [CycleScreen, "Cycle affirmation", cycleDefault],
        [JournalScreen, "For you", journalDefault],
        [MeScreen, "bg-gradient-peach", meDefault],
      ];

      for (const [Comp, surfaceMarker, expectedCopy] of screens) {
        const html = renderToStaticMarkup(React.createElement(Comp));
        expect(html).toContain(surfaceMarker);
        expect(html).toContain(expectedCopy);
        expect(html).toContain('aria-label="Another affirmation"');
        expect(html).toContain('data-affirmation-quote="resting"');
        expect(html).toContain('data-affirmation-refresh-icon="idle"');
        expect(html).not.toContain('data-affirmation-wash="active"');
      }
    });

    it("removes AnimatePresence mode='wait' from all 4 affirmation cards and stabilizes text height", () => {
      const files = [
        { path: "src/routes/_authenticated/dashboard.tsx", marker: "{/* Affirmation */}", minH: "min-h-[3.25rem]" },
        { path: "src/routes/_authenticated/cycle.tsx", marker: "{/* Affirmation */}", minH: "min-h-[3.25rem]" },
        { path: "src/routes/_authenticated/journal.tsx", marker: "{/* Affirmation */}", minH: "min-h-[3.25rem]" },
        { path: "src/routes/_authenticated/me.tsx", marker: "{/* Gentle affirmation */}", minH: "min-h-[3rem]" },
      ];

      for (const { path, marker, minH } of files) {
        const src = readFileSync(resolve(process.cwd(), path), "utf8");
        const startIdx = src.indexOf(marker);
        expect(startIdx).toBeGreaterThan(-1);
        const sectionSlice = src.slice(startIdx, src.indexOf("</motion.section>", startIdx));
        expect(sectionSlice).not.toContain('mode="wait"');
        expect(sectionSlice).toContain("AffirmationLightWash");
        expect(sectionSlice).toContain("AffirmationRefreshButton");
        expect(sectionSlice).toContain("AffirmationQuoteText");
        expect(sectionSlice).toContain(minH);
      }
    });
  });

  describe("2. Transition Planner, Rapid Refreshes & Safeguards", () => {
    it("reveals ONLY for intentional refresh transitions on the same scope", () => {
      expect(
        resolveAffirmationRevealPlan({
          previousIndex: 0,
          currentIndex: 1,
          previousScopeKey: "home:daily:2026-12-08",
          currentScopeKey: "home:daily:2026-12-08",
          hasPendingRefresh: true,
          isInitialMount: false,
          isExternalOrStorageSync: false,
          prefersReducedMotion: false,
        }),
      ).toEqual({ shouldReveal: true });

      const washHtml = renderToStaticMarkup(
        React.createElement(AffirmationLightWash, {
          revealToken: 2,
          prefersReducedMotion: false,
        }),
      );
      expect(washHtml).toContain('data-affirmation-wash="active"');

      const btnHtml = renderToStaticMarkup(
        React.createElement(AffirmationRefreshButton, {
          onClick: () => {},
          revealToken: 2,
          prefersReducedMotion: false,
        }),
      );
      expect(btnHtml).toContain('data-affirmation-refresh-icon="active"');

      const quoteHtml = renderToStaticMarkup(
        React.createElement(AffirmationQuoteText, {
          revealToken: 2,
          prefersReducedMotion: false,
          children: "Sample affirmation",
        }),
      );
      expect(quoteHtml).toContain('data-affirmation-quote="reveal"');
      expect(quoteHtml).toContain("Sample affirmation");
    });

    it("suppresses reveal on initial mount, navigation returns, external/storage sync, date rollover, and unchanged index", () => {
      const suppressedInputs = [
        // Initial mount / navigation return
        {
          previousIndex: 0,
          currentIndex: 2,
          previousScopeKey: "home:daily:2026-12-08",
          currentScopeKey: "home:daily:2026-12-08",
          hasPendingRefresh: false,
          isInitialMount: true,
          isExternalOrStorageSync: false,
          prefersReducedMotion: false,
        },
        // Index changed externally without local refresh trigger
        {
          previousIndex: 1,
          currentIndex: 2,
          previousScopeKey: "home:daily:2026-12-08",
          currentScopeKey: "home:daily:2026-12-08",
          hasPendingRefresh: false,
          isInitialMount: false,
          isExternalOrStorageSync: false,
          prefersReducedMotion: false,
        },
        // Cloud hydration / storage sync / account switch reset
        {
          previousIndex: 2,
          currentIndex: 0,
          previousScopeKey: "home:daily:2026-12-08",
          currentScopeKey: "home:daily:2026-12-08",
          hasPendingRefresh: true,
          isInitialMount: false,
          isExternalOrStorageSync: true,
          prefersReducedMotion: false,
        },
        // Date rollover or cycle-phase transition
        {
          previousIndex: 1,
          currentIndex: 2,
          previousScopeKey: "cycle:luteal:2026-12-08",
          currentScopeKey: "cycle:menstrual:2026-12-08",
          hasPendingRefresh: true,
          isInitialMount: false,
          isExternalOrStorageSync: false,
          prefersReducedMotion: false,
        },
        // Same index re-render
        {
          previousIndex: 3,
          currentIndex: 3,
          previousScopeKey: "journal:journal:2026-12-08",
          currentScopeKey: "journal:journal:2026-12-08",
          hasPendingRefresh: true,
          isInitialMount: false,
          isExternalOrStorageSync: false,
          prefersReducedMotion: false,
        },
      ];

      for (const input of suppressedInputs) {
        expect(resolveAffirmationRevealPlan(input)).toEqual({ shouldReveal: false });
      }
    });

    it("handles rapid consecutive refreshes immediately without stale text, delays, or cross-user leakage", () => {
      const today = "2026-12-08";
      const start = getAffirmationForDay({
        surface: "home",
        category: "daily",
        userId: "user-a",
        dateKey: today,
      });

      let curr = start.index;
      const seenIndices: number[] = [curr];
      for (let step = 0; step < 4; step++) {
        const next = cycleAffirmationSelection({
          surface: "home",
          category: "daily",
          currentIndex: curr,
          userId: "user-a",
          dateKey: today,
        });
        expect(next.index).not.toBe(curr);
        curr = next.index;
        seenIndices.push(curr);
      }

      // Immediately persisted latest selection for user-a
      const latest = getAffirmationForDay({
        surface: "home",
        category: "daily",
        userId: "user-a",
        dateKey: today,
      });
      expect(latest.index).toBe(seenIndices[seenIndices.length - 1]);
      expect(latest.text).toBe(AFFIRMATIONS.daily[latest.index]);

      // Isolated from user-b & next day
      const userB = getAffirmationForDay({
        surface: "home",
        category: "daily",
        userId: "user-b",
        dateKey: today,
      });
      const nextDay = getAffirmationForDay({
        surface: "home",
        category: "daily",
        userId: "user-a",
        dateKey: "2026-12-09",
      });
      expect(userB.index).toBe(getDailyDefaultAffirmationIndex("daily", today));
      expect(nextDay.index).toBe(getDailyDefaultAffirmationIndex("daily", "2026-12-09"));

      // Account transition cleans prior local affirmation selection
      handleAuthUserTransition("user-a");
      expect(storage[getAffirmationStorageKey("user-a")]).toBeDefined();
      handleAuthUserTransition("user-b");
      expect(storage[getAffirmationStorageKey("user-a")]).toBeUndefined();
      expect(dispatchedEvents.some((e) => e.type === "bloom-affirmation-change")).toBe(true);
    });
  });

  describe("3. Reduced Motion, Timing Budget & Performance Hygiene", () => {
    it("renders static settled affirmations without wash or transform offsets under reduced motion", () => {
      expect(
        resolveAffirmationRevealPlan({
          previousIndex: 0,
          currentIndex: 1,
          previousScopeKey: "home:daily:2026-12-08",
          currentScopeKey: "home:daily:2026-12-08",
          hasPendingRefresh: true,
          isInitialMount: false,
          isExternalOrStorageSync: false,
          prefersReducedMotion: true,
        }),
      ).toEqual({ shouldReveal: false });

      const reducedWash = renderToStaticMarkup(
        React.createElement(AffirmationLightWash, {
          revealToken: 3,
          prefersReducedMotion: true,
        }),
      );
      expect(reducedWash).toBe("");

      const reducedBtn = renderToStaticMarkup(
        React.createElement(AffirmationRefreshButton, {
          onClick: () => {},
          revealToken: 3,
          prefersReducedMotion: true,
        }),
      );
      expect(reducedBtn).toContain('data-affirmation-refresh-icon="idle"');
      expect(reducedBtn).toContain('style="transform:none"');

      const reducedQuote = renderToStaticMarkup(
        React.createElement(AffirmationQuoteText, {
          revealToken: 3,
          prefersReducedMotion: true,
          children: "Static copy",
        }),
      );
      expect(reducedQuote).toContain('data-affirmation-quote="resting"');
      expect(reducedQuote).toContain('style="opacity:1;transform:none"');

      for (const Comp of [HomeDashboard, CycleScreen, JournalScreen, MeScreen]) {
        const html = renderToStaticMarkup(
          React.createElement(
            MotionConfig,
            { reducedMotion: "always" },
            React.createElement(Comp),
          ),
        );
        expect(html).toContain('data-affirmation-quote="resting"');
        expect(html).not.toContain('data-affirmation-wash="active"');
      }
    });

    it("adheres strictly to approved timing bounds without blur animations, loops, or timers", () => {
      expect(ORGANIC_EASE).toEqual([0.22, 1, 0.36, 1]);
      expect(AFFIRMATION_REVEAL_TIMING.pressDuration).toBeGreaterThanOrEqual(0.1);
      expect(AFFIRMATION_REVEAL_TIMING.pressDuration).toBeLessThanOrEqual(0.15);
      expect(AFFIRMATION_REVEAL_TIMING.textEntranceDuration).toBeGreaterThanOrEqual(0.35);
      expect(AFFIRMATION_REVEAL_TIMING.textEntranceDuration).toBeLessThanOrEqual(0.48);
      expect(AFFIRMATION_REVEAL_TIMING.textInitialOpacity).toBeGreaterThanOrEqual(0.65);
      expect(AFFIRMATION_REVEAL_TIMING.textInitialOpacity).toBeLessThanOrEqual(0.8);
      expect(AFFIRMATION_REVEAL_TIMING.textOffsetY).toBeGreaterThanOrEqual(4);
      expect(AFFIRMATION_REVEAL_TIMING.textOffsetY).toBeLessThanOrEqual(6);
      expect(AFFIRMATION_REVEAL_TIMING.lightWashDuration).toBeGreaterThanOrEqual(0.65);
      expect(AFFIRMATION_REVEAL_TIMING.lightWashDuration).toBeLessThanOrEqual(0.9);

      const src = readFileSync(
        resolve(process.cwd(), "src/components/motion/AffirmationReveal.tsx"),
        "utf8",
      );
      expect(src).not.toContain("blur(");
      expect(src).not.toContain("repeat: Infinity");
      expect(src).not.toContain("setTimeout");
      expect(src).not.toContain("setInterval");
      expect(src).not.toContain("<AnimatePresence");
    });
  });
});
