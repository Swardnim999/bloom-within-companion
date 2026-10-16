import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as actualRouter from "@tanstack/react-router";

// Mock @tanstack/react-router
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

const { Route: DashboardRoute } = await import("./dashboard");
const { Route: CycleRoute } = await import("./cycle");
const { Route: JournalRoute } = await import("./journal");
const { Route: MeRoute, MeScreen } = await import("./me");
const { Route: CompanionRoute } = await import("./companion");

// Components
const { CompanionEntryButton } = await import("@/components/companion-entry-button");
const { BottomNav, MAIN_NAV_ITEMS } = await import("@/components/bottom-nav");
const { MoveHome, MoveActivityDetail, MoveFlowPlayer, MoveScreen } =
  await import("@/components/move");
const { MOVE_ACTIVITY_CATALOG, recommendActivities, evaluateActivitySafety } =
  await import("@/lib/move");

describe("UX/Navigation Refinement — Bloom Companion & Move Clearance (Phases 1–15)", () => {
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    origWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        clear: () => {},
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  /* ─── 1–5. Companion Entry Renders Across All 5 Primary Screens ──────────── */
  describe("Phases 2 & 3: Global Companion Entry Point Availability", () => {
    it("1. Companion entry renders on Home (dashboard)", () => {
      const HomeComponent = (DashboardRoute as unknown as { component: React.ComponentType })
        .component;
      const html = renderToStaticMarkup(React.createElement(HomeComponent));

      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
      expect(html).toContain("Ask Bloom");
    });

    it("2. Companion entry renders on Cycle", () => {
      const CycleComponent = (CycleRoute as unknown as { component: React.ComponentType })
        .component;
      const html = renderToStaticMarkup(React.createElement(CycleComponent));

      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
    });

    it("3. Companion entry renders on Move (MoveHome)", () => {
      const dummyContext = {
        cyclePhase: "menstrual" as const,
        symptoms: ["cramps"],
        energyLevel: "low" as const,
      };

      const html = renderToStaticMarkup(
        React.createElement(MoveHome, {
          context: dummyContext,
          selectedFeeling: "cramps",
          onToggleFeeling: () => {},
          onSelectCategory: () => {},
          onSelectActivity: () => {},
          onStartFlow: () => {},
        }),
      );

      expect(html).toContain("Move &amp; Flow");
      expect(html).toContain("Move with your body, not against it.");
      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
    });

    it("4. Companion entry renders on Journal", () => {
      const JournalComponent = (JournalRoute as unknown as { component: React.ComponentType })
        .component;
      const html = renderToStaticMarkup(React.createElement(JournalComponent));

      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
    });

    it("5. Companion entry renders on Me alongside settings", () => {
      const MeComponent =
        MeScreen || (MeRoute as unknown as { component: React.ComponentType }).component;
      const html = renderToStaticMarkup(React.createElement(MeComponent));

      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
      // Settings button must still be preserved
      expect(html).toContain('href="/settings"');
      expect(html).toContain('aria-label="Open settings"');
    });

    it("6. Clicking Companion entry navigates to /companion", () => {
      const html = renderToStaticMarkup(React.createElement(CompanionEntryButton));
      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
      expect(html).toContain('title="Open Bloom Companion"');
    });
  });

  /* ─── 7–8. Bottom Navigation Hierarchy & Destinations ─────────────────────── */
  describe("Phases 1 & 3: Bottom Navigation Architecture", () => {
    it("7. Bottom navigation remains exactly 5 primary items (NOT 6 items)", () => {
      expect(MAIN_NAV_ITEMS.length).toBe(5);
      expect(MAIN_NAV_ITEMS.map((item) => item.id)).toEqual([
        "home",
        "cycle",
        "move",
        "journal",
        "me",
      ]);

      const html = renderToStaticMarkup(React.createElement(BottomNav, { currentTab: "move" }));
      // Ensure Companion is NOT in the bottom navigation
      const navMatch = html.match(/<nav[\s\S]*?<\/nav>/);
      expect(navMatch).not.toBeNull();
      const navHtml = navMatch ? navMatch[0] : "";
      expect(navHtml).not.toContain('href="/companion"');
      expect(navHtml).not.toContain("Companion");
    });

    it("8. Move remains an active primary destination with aria-current='page'", () => {
      const html = renderToStaticMarkup(React.createElement(BottomNav, { currentTab: "move" }));
      expect(html).toContain('href="/move" aria-current="page"');
    });
  });

  /* ─── 9–11. Move Clearance, Sticky CTA, and Flow Player ───────────────────── */
  describe("Phases 6–9: Clearance, Safe Areas & Non-Colliding CTA", () => {
    const sampleActivity = MOVE_ACTIVITY_CATALOG[0];

    it("9. Activity detail has sufficient bottom clearance above bottom nav and sticky CTA", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity: sampleActivity,
          onBack: () => {},
          onStartFlow: () => {},
        }),
      );

      // Verify generous bottom clearance for both bottom nav and CTA (accounting for navigation height & safe-area)
      expect(html).toContain("pb-[calc(13.5rem+env(safe-area-inset-bottom,0px))]");
      // Safety guidance must be present
      expect(html).toContain("Comfort &amp; Safety Guidance");
    });

    it("10. Sticky Start Flow CTA sits above bottom nav without colliding at bottom-0", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity: sampleActivity,
          onBack: () => {},
          onStartFlow: () => {},
        }),
      );

      // Verify the CTA is positioned above BottomNav (accounting for BottomNav pill height and pb-1.5rem)
      expect(html).toContain("bottom-[calc(7.25rem+env(safe-area-inset-bottom,0px))]");
      expect(html).not.toContain('footer className="fixed inset-x-0 bottom-0');
      expect(html).toContain("Start Flow");
    });

    it("11. Flow player controls remain accessible with safe-area padding", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveFlowPlayer, {
          activity: sampleActivity,
          onExit: () => {},
          onDone: () => {},
          onTryAnother: () => {},
        }),
      );

      expect(html).toContain('aria-label="Exit flow"');
      expect(html).toContain('aria-label="Previous step"');
      expect(html).toContain('aria-label="Pause flow"');
      expect(html).toContain("pb-[max(2.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)))]");
    });

    it("MoveHome has safe-area bottom clearance above BottomNav", () => {
      const dummyContext = {
        cyclePhase: "menstrual" as const,
        symptoms: [],
        energyLevel: "steady" as const,
      };

      const html = renderToStaticMarkup(
        React.createElement(MoveHome, {
          context: dummyContext,
          selectedFeeling: null,
          onToggleFeeling: () => {},
          onSelectCategory: () => {},
          onSelectActivity: () => {},
          onStartFlow: () => {},
        }),
      );

      expect(html).toContain("pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]");
    });
  });

  /* ─── 12–14. Companion Route, Recommender & Safety Invariants ──────────────── */
  describe("Phases 5 & 15: Preservation of Existing Routes & Engine Logic", () => {
    it("12. Existing Companion route component still renders cleanly", () => {
      const CompanionComponent = (CompanionRoute as unknown as { component: React.ComponentType })
        .component;
      expect(CompanionComponent).toBeDefined();
      const html = renderToStaticMarkup(React.createElement(CompanionComponent));
      expect(html).toContain("Bloom");
      expect(html).toContain("Send reflection");
    });

    it("13. No recommendation behavior changed in recommender engine", () => {
      const context = {
        cyclePhase: "menstrual" as const,
        symptoms: ["cramps"],
        energyLevel: "low" as const,
      };
      const recs = recommendActivities(context, undefined, 3);
      expect(recs.length).toBeGreaterThan(0);
      expect(recs.length).toBeLessThanOrEqual(3);
      // Gentle/cramp-supportive activities should rank highest
      expect(recs[0].activity.intensity).not.toBe("invigorating");
    });

    it("14. No safety behavior changed in safety engine", () => {
      const acuteDizziness = {
        symptoms: ["dizziness"],
        redFlagSymptoms: ["fainting"],
      };
      const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-legs-up-the-wall")!;
      const safety = evaluateActivitySafety(activity, acuteDizziness);
      expect(safety.isEligible).toBe(false);
      expect(safety.rejectionReason).toBeDefined();
    });
  });
});
