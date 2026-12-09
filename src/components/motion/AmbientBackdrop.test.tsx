import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MotionConfig } from "motion/react";
import * as actualRouter from "@tanstack/react-router";

let mockedPathname = "/dashboard";

mock.module("@tanstack/react-router", () => ({
  ...actualRouter,
  createFileRoute: () => (config: Record<string, unknown>) => ({ ...config, options: config }),
  Outlet: () => React.createElement("div", { "data-testid": "router-outlet" }),
  CatchBoundary: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  useRouterState: ({
    select,
  }: {
    select?: (state: { location: { pathname: string } }) => unknown;
  }) => {
    const state = { location: { pathname: mockedPathname } };
    return select ? select(state) : state;
  },
  useLocation: () => ({ pathname: mockedPathname }),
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
  AmbientBackdrop,
  AMBIENT_ROUTE_POSES,
  PersistentAmbientBackdrop,
  resolveAmbientBackdropPlan,
} = await import("./AmbientBackdrop");
const { AMBIENT_MOTION_TIMING, ORGANIC_EASE } = await import("@/lib/motion/bloom-motion");
const {
  AuthenticatedNavProvider,
  resolveAuthenticatedBackdropState,
  resolveAuthenticatedNavState,
} = await import("@/components/navigation/AuthenticatedNavContext");
const { AuthenticatedLayoutCore } = await import("@/routes/_authenticated/route");
const { Route: DashboardRoute } = await import("@/routes/_authenticated/dashboard");
const { Route: CycleRoute } = await import("@/routes/_authenticated/cycle");
const { Route: JournalRoute } = await import("@/routes/_authenticated/journal");
const { MeScreen } = await import("@/routes/_authenticated/me");
const { Route: CompanionRoute } = await import("@/routes/_authenticated/companion");
const { MoveScreen } = await import("@/components/move/MoveScreen");
const { MoveFlowPlayer } = await import("@/components/move/MoveFlowPlayer");
const { MoveCompletion } = await import("@/components/move/MoveCompletion");
const { MOVE_ACTIVITY_CATALOG } = await import("@/lib/move");
const { AmbientBloomContainer } = await import("@/components/ambient-bloom");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const resolveRouteComponent = (route: unknown): React.ComponentType => {
  const r = route as RouteLike | undefined;
  const Comp = r?.component ?? r?.options?.component;
  if (!Comp) throw new Error("Unable to resolve route component");
  return Comp;
};

const HomeDashboard = resolveRouteComponent(DashboardRoute);
const CycleScreen = resolveRouteComponent(CycleRoute);
const JournalScreen = resolveRouteComponent(JournalRoute);
const CompanionScreen = resolveRouteComponent(CompanionRoute);

describe("Bloom in Motion Phase 7 — Ambient Motion & Persistent AmbientBackdrop", () => {
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    mockedPathname = "/dashboard";
    origWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        clear: () => {},
        key: () => null,
        length: 0,
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  describe("1. Single Persistent Architecture & Layering Discipline", () => {
    it("mounts PersistentAmbientBackdrop once inside AuthenticatedLayoutCore separate from Outlet and BottomNav", () => {
      const dashTree = AuthenticatedLayoutCore({
        pathname: "/dashboard",
        children: React.createElement("main", null, "Dash"),
      }) as React.ReactElement<{ children?: React.ReactNode }>;

      const cycleTree = AuthenticatedLayoutCore({
        pathname: "/cycle",
        children: React.createElement("main", null, "Cycle"),
      }) as React.ReactElement<{ children?: React.ReactNode }>;

      const dashChildren = React.Children.toArray(dashTree.props.children) as React.ReactElement[];
      const cycleChildren = React.Children.toArray(cycleTree.props.children) as React.ReactElement[];

      // Slot 0 holds the persistent backdrop component cleanly before Outlet/content
      expect(dashChildren[0]?.type).toBe(PersistentAmbientBackdrop);
      expect(cycleChildren[0]?.type).toBe(PersistentAmbientBackdrop);
      // Component identity is identical across route switches (never keyed per pathname)
      expect(dashChildren[0]?.key).toBe(".0");
      expect(cycleChildren[0]?.key).toBe(dashChildren[0]?.key);
    });

    it("renders at most two decorative blur-free radial-gradient layers on primary routes", () => {
      for (const path of ["/dashboard", "/cycle", "/move", "/journal", "/me", "/companion"]) {
        const html = renderToStaticMarkup(
          React.createElement(AmbientBackdrop, {
            pathname: path,
            hasAmbientBackdrop: true,
          }),
        );

        const backdropMatches = html.match(/data-testid="ambient-backdrop"/g) ?? [];
        const layerMatches = html.match(/data-testid="ambient-backdrop-layer"/g) ?? [];

        expect(backdropMatches.length).toBe(1);
        expect(layerMatches.length).toBeLessThanOrEqual(2);
        expect(layerMatches.length).toBe(2);
        expect(html).toContain('aria-hidden="true"');
        expect(html).toContain("pointer-events-none");
        expect(html).toContain("radial-gradient");
        expect(html).not.toContain("blur-3xl");
        expect(html).not.toContain("filter:blur");
      }
    });

    it("preserves blush, lavender, and peach CSS color tokens across light & dark themes", () => {
      const html = renderToStaticMarkup(
        React.createElement(AmbientBackdrop, {
          pathname: "/dashboard",
          hasAmbientBackdrop: true,
        }),
      );

      expect(html).toContain("var(--blush)");
      expect(html).toContain("var(--lavender)");
      expect(html).toContain("var(--peach)");
    });

    it("keeps backdrop z-index positive above body background while below content and fixed controls", () => {
      const html = renderToStaticMarkup(
        React.createElement(AmbientBackdrop, {
          pathname: "/dashboard",
          hasAmbientBackdrop: true,
        }),
      );
      expect(html).toContain("fixed inset-0 z-0");
      expect(html).not.toContain("-z-10");
    });

    it("provides generous overscan, seamless edge fade to transparent, and clipped overflow without permanent will-change", () => {
      for (const route of ["/cycle", "/journal", "/move", "/me", "/companion"]) {
        const html = renderToStaticMarkup(
          React.createElement(AmbientBackdrop, {
            pathname: route,
            hasAmbientBackdrop: true,
          }),
        );
        // Full-viewport container clips overscanned inner layer cleanly so no scrollbars occur
        expect(html).toContain("fixed inset-0 z-0 overflow-hidden");
        // Layer 2 uses -inset-16 (64px bleed on all 4 sides) > max ±12px translation + 0.99 scale shrink even at 1440px+
        expect(html).toContain("absolute -inset-16");
        expect(html).not.toContain("will-change-transform");
        expect(html).toContain("transparent 100%");
      }
    });
  });

  describe("2. Backdrop Route Ownership & Duplicate Glow Suppression", () => {
    it("renders exactly ONE backdrop and ZERO duplicate blur-3xl orbs across all 6 primary screens", () => {
      const screens: Array<{ path: string; Screen: React.ComponentType }> = [
        { path: "/dashboard", Screen: HomeDashboard },
        { path: "/cycle", Screen: CycleScreen },
        { path: "/move", Screen: MoveScreen },
        { path: "/journal", Screen: JournalScreen },
        { path: "/me", Screen: MeScreen },
        { path: "/companion", Screen: CompanionScreen },
      ];

      for (const { path, Screen } of screens) {
        const html = renderToStaticMarkup(
          React.createElement(
            AuthenticatedLayoutCore,
            { pathname: path },
            React.createElement(Screen),
          ),
        );

        expect((html.match(/data-testid="ambient-backdrop"/g) ?? []).length).toBe(1);
        expect((html.match(/data-testid="ambient-backdrop-layer"/g) ?? []).length).toBe(2);
        expect(html).not.toContain("bg-blush/60 blur-3xl");
        expect(html).not.toContain("bg-lavender/60 blur-3xl");
        expect(html).not.toContain("bg-peach/50 blur-3xl");
      }
    });

    it("omits AmbientBackdrop completely on secondary routes (/onboarding, /settings, /profile, /symptoms, /moments-kept, /nourish)", () => {
      for (const secondaryPath of [
        "/onboarding",
        "/settings",
        "/profile",
        "/symptoms",
        "/moments-kept",
        "/nourish",
        "/nourish/preferences",
      ]) {
        const backdropState = resolveAuthenticatedBackdropState(secondaryPath);
        const navState = resolveAuthenticatedNavState(secondaryPath);
        expect(backdropState.hasAmbientBackdrop).toBe(false);
        expect(navState.visible).toBe(false);

        const html = renderToStaticMarkup(
          React.createElement(
            AuthenticatedLayoutCore,
            { pathname: secondaryPath },
            React.createElement("main", null, `Secondary ${secondaryPath}`),
          ),
        );
        expect(html).not.toContain('data-testid="ambient-backdrop"');
      }
    });

    it("preserves standalone fallback ambient glows when primary screens render outside AuthenticatedLayoutCore", () => {
      const screens = [HomeDashboard, CycleScreen, MoveScreen, JournalScreen, MeScreen, CompanionScreen];

      for (const Screen of screens) {
        const standaloneHtml = renderToStaticMarkup(React.createElement(Screen));
        expect(standaloneHtml).not.toContain('data-testid="ambient-backdrop"');
        expect(standaloneHtml).toContain("bg-blush/60 blur-3xl");
        expect(standaloneHtml).toContain("bg-lavender/60 blur-3xl");
        expect(standaloneHtml).toContain("bg-peach/50 blur-3xl");
      }
    });
  });

  describe("3. One-Shot Route Continuity, Static Rest & Zero Infinite Loops", () => {
    it("does NOT animate on initial mount or same-route re-renders (mood/hydration/affirmation/modals)", () => {
      const initialPlan = resolveAmbientBackdropPlan({
        pathname: "/dashboard",
        previousPathname: null,
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: false,
        isComfortMode: false,
        prefersReducedMotion: false,
      });
      expect(initialPlan.shouldRender).toBe(true);
      expect(initialPlan.shouldAnimate).toBe(false);
      expect(initialPlan.duration).toBe(0);

      const rerenderPlan = resolveAmbientBackdropPlan({
        pathname: "/dashboard",
        previousPathname: "/dashboard",
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: false,
        isComfortMode: false,
        prefersReducedMotion: false,
      });
      expect(rerenderPlan.shouldAnimate).toBe(false);
      expect(rerenderPlan.duration).toBe(0);
    });

    it("triggers a calm one-shot settle (~900–1200ms, <=12px shift) only across genuine route changes", () => {
      expect(AMBIENT_MOTION_TIMING.routeTransitionDuration).toBeGreaterThanOrEqual(0.9);
      expect(AMBIENT_MOTION_TIMING.routeTransitionDuration).toBeLessThanOrEqual(1.2);
      expect(AMBIENT_MOTION_TIMING.maxDisplacementPx).toBeLessThanOrEqual(14);
      expect(ORGANIC_EASE).toEqual([0.22, 1, 0.36, 1]);

      const routeSwitchPlan = resolveAmbientBackdropPlan({
        pathname: "/cycle",
        previousPathname: "/dashboard",
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: false,
        isComfortMode: false,
        prefersReducedMotion: false,
      });

      expect(routeSwitchPlan.shouldRender).toBe(true);
      expect(routeSwitchPlan.shouldAnimate).toBe(true);
      expect(routeSwitchPlan.mode).toBe("active");
      expect(routeSwitchPlan.duration).toBe(AMBIENT_MOTION_TIMING.routeTransitionDuration);
      expect(Math.abs(routeSwitchPlan.primaryLayer.x)).toBeLessThanOrEqual(12);
      expect(Math.abs(routeSwitchPlan.primaryLayer.y)).toBeLessThanOrEqual(12);
      expect(Math.abs(routeSwitchPlan.secondaryLayer.x)).toBeLessThanOrEqual(12);
      expect(Math.abs(routeSwitchPlan.secondaryLayer.y)).toBeLessThanOrEqual(12);
    });

    it("supports rapid route switching safely without stale timers or unbounded offsets", () => {
      const sequence = ["/dashboard", "/cycle", "/move", "/journal", "/me", "/companion"] as const;
      for (let i = 1; i < sequence.length; i += 1) {
        const plan = resolveAmbientBackdropPlan({
          pathname: sequence[i],
          previousPathname: sequence[i - 1],
          hasAmbientBackdrop: true,
          isPlayerActive: false,
          isDocumentHidden: false,
          isComfortMode: false,
          prefersReducedMotion: false,
        });
        expect(plan.shouldAnimate).toBe(true);
        expect(plan.primaryLayer).toEqual(AMBIENT_ROUTE_POSES[sequence[i]].primaryLayer);
      }
    });

    it("contains ZERO infinite animation loops, requestAnimationFrame loops, or blur animations", () => {
      const src = readFileSync(
        resolve(process.cwd(), "src/components/motion/AmbientBackdrop.tsx"),
        "utf8",
      );
      expect(src).not.toContain("repeat: Infinity");
      expect(src).not.toContain("repeat:Infinity");
      expect(src).not.toContain("requestAnimationFrame");
      expect(src).not.toContain("setInterval");
      expect(src).not.toContain("blur-3xl");
      expect(src).not.toContain("animate-pulse");
    });
  });

  describe("4. Reduced Motion, Comfort Mode, Visibility Pause & Move Player Suppression", () => {
    it("collapses to completely static zero-displacement rendering under Reduced Motion and MotionConfig='always'", () => {
      const reducedPlan = resolveAmbientBackdropPlan({
        pathname: "/cycle",
        previousPathname: "/dashboard",
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: false,
        isComfortMode: false,
        prefersReducedMotion: true,
      });

      expect(reducedPlan.shouldRender).toBe(true);
      expect(reducedPlan.shouldAnimate).toBe(false);
      expect(reducedPlan.mode).toBe("reduced-static");
      expect(reducedPlan.duration).toBe(0);
      expect(reducedPlan.primaryLayer).toEqual({ x: 0, y: 0, scale: 1 });
      expect(reducedPlan.secondaryLayer).toEqual({ x: 0, y: 0, scale: 1 });

      const html = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(AmbientBackdrop, {
            pathname: "/cycle",
            hasAmbientBackdrop: true,
            prefersReducedMotionOverride: true,
          }),
        ),
      );
      expect(html).toContain('data-ambient-mode="reduced-static"');
      expect(html).toContain('data-ambient-animated="false"');
    });

    it("uses a softer opacity and gentler displacement when Comfort Mode is enabled", () => {
      const comfortPlan = resolveAmbientBackdropPlan({
        pathname: "/journal",
        previousPathname: "/cycle",
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: false,
        isComfortMode: true,
        prefersReducedMotion: false,
      });
      const fullPlan = resolveAmbientBackdropPlan({
        pathname: "/journal",
        previousPathname: "/cycle",
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: false,
        isComfortMode: false,
        prefersReducedMotion: false,
      });

      expect(comfortPlan.mode).toBe("comfort-gentle");
      expect(comfortPlan.layerOpacity).toBe(AMBIENT_MOTION_TIMING.comfortOpacityScale);
      expect(comfortPlan.layerOpacity).toBeLessThan(fullPlan.layerOpacity);
      expect(Math.abs(comfortPlan.primaryLayer.x)).toBeLessThanOrEqual(
        Math.abs(fullPlan.primaryLayer.x),
      );
    });

    it("stops animation cleanly when document.hidden is true", () => {
      const hiddenPlan = resolveAmbientBackdropPlan({
        pathname: "/me",
        previousPathname: "/journal",
        hasAmbientBackdrop: true,
        isPlayerActive: false,
        isDocumentHidden: true,
        isComfortMode: false,
        prefersReducedMotion: false,
      });

      expect(hiddenPlan.shouldRender).toBe(true);
      expect(hiddenPlan.shouldAnimate).toBe(false);
      expect(hiddenPlan.mode).toBe("hidden-static");
      expect(hiddenPlan.duration).toBe(0);
    });

    it("keeps backdrop ownership true during Move flow player/completion while holding animation static", () => {
      const playerPlan = resolveAmbientBackdropPlan({
        pathname: "/move",
        previousPathname: "/dashboard",
        hasAmbientBackdrop: true,
        isPlayerActive: true,
        isDocumentHidden: false,
        isComfortMode: false,
        prefersReducedMotion: false,
      });

      expect(playerPlan.shouldRender).toBe(true);
      expect(playerPlan.shouldAnimate).toBe(false);
      expect(playerPlan.mode).toBe("player-static");
      expect(playerPlan.duration).toBe(0);

      const sampleActivity = MOVE_ACTIVITY_CATALOG[0];

      // MoveFlowPlayer and MoveCompletion still render unobstructed on /move
      const playerHtml = renderToStaticMarkup(
        React.createElement(
          AuthenticatedNavProvider,
          { pathname: "/move" },
          React.createElement(MoveFlowPlayer, {
            activity: sampleActivity,
            onDone: () => {},
            onTryAnother: () => {},
            onComplete: () => {},
            onExit: () => {},
          }),
        ),
      );
      expect(playerHtml).toContain('aria-label="Pause flow"');
      expect(playerHtml).toContain(sampleActivity.instructions[0]);

      const completionHtml = renderToStaticMarkup(
        React.createElement(
          AuthenticatedNavProvider,
          { pathname: "/move" },
          React.createElement(MoveCompletion, {
            activity: sampleActivity,
            onDone: () => {},
            onTryAnother: () => {},
          }),
        ),
      );
      expect(completionHtml).toContain('data-signature-bloom="animated"');
      expect(completionHtml).toContain("Flow complete");
    });

    it("leaves AmbientBloom toast container and functional overlays untouched", () => {
      const containerHtml = renderToStaticMarkup(
        React.createElement(
          AuthenticatedLayoutCore,
          { pathname: "/dashboard" },
          React.createElement("main", null, "Home"),
        ),
      );
      expect(containerHtml).toContain('data-testid="ambient-backdrop"');
      expect(AmbientBloomContainer).toBeDefined();
    });
  });
});
