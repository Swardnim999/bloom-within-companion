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
  resolveAuthenticatedBackdropState,
  resolveAuthenticatedNavState,
  AuthenticatedNavProvider,
  useAuthenticatedNav,
} = await import("./AuthenticatedNavContext");
const { BottomNav } = await import("@/components/bottom-nav");
const { AuthenticatedLayoutCore } = await import("@/routes/_authenticated/route");
const { Route: DashboardRoute } = await import("@/routes/_authenticated/dashboard");
const { Route: CycleRoute } = await import("@/routes/_authenticated/cycle");
const { Route: JournalRoute } = await import("@/routes/_authenticated/journal");
const { MeScreen } = await import("@/routes/_authenticated/me");
const { Route: CompanionRoute } = await import("@/routes/_authenticated/companion");
const { MoveScreen } = await import("@/components/move/MoveScreen");
const { FLUID_NAV_TIMING } = await import("@/lib/motion/bloom-motion");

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

describe("Bloom in Motion Phase 2 — Fluid Navigation Architecture", () => {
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

  describe("1. Route Visibility & Active Tab Matrix", () => {
    it("maps all 5 primary routes to visible BottomNav with matching active pill", () => {
      expect(resolveAuthenticatedNavState("/dashboard")).toEqual({
        visible: true,
        currentTab: "home",
      });
      expect(resolveAuthenticatedNavState("/cycle")).toEqual({
        visible: true,
        currentTab: "cycle",
      });
      expect(resolveAuthenticatedNavState("/move")).toEqual({
        visible: true,
        currentTab: "move",
      });
      expect(resolveAuthenticatedNavState("/move/?activityId=abc")).toEqual({
        visible: true,
        currentTab: "move",
      });
      expect(resolveAuthenticatedNavState("/journal")).toEqual({
        visible: true,
        currentTab: "journal",
      });
      expect(resolveAuthenticatedNavState("/me")).toEqual({
        visible: true,
        currentTab: "me",
      });
    });

    it("keeps BottomNav visible on /companion without highlighting a primary tab pill", () => {
      expect(resolveAuthenticatedNavState("/companion")).toEqual({
        visible: true,
        currentTab: undefined,
      });
    });

    it("hides BottomNav during Move flow player/completion views and restores immediately on route leave", () => {
      expect(resolveAuthenticatedNavState("/move", true)).toEqual({
        visible: false,
        currentTab: undefined,
      });

      // Even before cleanup finishes, navigating away from /move (e.g. Browser Back) restores nav visibility
      expect(resolveAuthenticatedNavState("/cycle", true)).toEqual({
        visible: true,
        currentTab: "cycle",
      });
      expect(resolveAuthenticatedNavState("/dashboard", true)).toEqual({
        visible: true,
        currentTab: "home",
      });
    });

    it("hides BottomNav across all secondary navigation-free subroutes", () => {
      const hiddenRoutes = [
        "/onboarding",
        "/profile",
        "/settings",
        "/symptoms",
        "/moments-kept",
        "/nourish",
        "/nourish/preferences",
      ];
      for (const path of hiddenRoutes) {
        expect(resolveAuthenticatedNavState(path)).toEqual({
          visible: false,
          currentTab: undefined,
        });
      }
    });

    it("resolves explicit AmbientBackdrop ownership independently from BottomNav visibility", () => {
      for (const path of ["/dashboard", "/cycle", "/move", "/journal", "/me", "/companion"]) {
        expect(resolveAuthenticatedBackdropState(path)).toEqual({
          hasAmbientBackdrop: true,
          normalizedPath: path,
        });
      }

      expect(resolveAuthenticatedBackdropState("/move/?activityId=abc")).toEqual({
        hasAmbientBackdrop: true,
        normalizedPath: "/move",
      });

      for (const secondary of [
        "/onboarding",
        "/profile",
        "/settings",
        "/symptoms",
        "/moments-kept",
        "/nourish",
        "/nourish/preferences",
      ]) {
        expect(resolveAuthenticatedBackdropState(secondary)).toEqual({
          hasAmbientBackdrop: false,
          normalizedPath: secondary,
        });
      }
    });
  });

  describe("2. Single Persistent BottomNav Guarantee & Standalone Compatibility", () => {
    it("renders exactly ONE <nav> when primary screens & Companion render inside AuthenticatedLayoutCore", () => {
      const cases: Array<{ path: string; Screen: React.ComponentType; expectedAria: string }> = [
        { path: "/dashboard", Screen: HomeDashboard, expectedAria: 'href="/dashboard" aria-current="page"' },
        { path: "/cycle", Screen: CycleScreen, expectedAria: 'href="/cycle" aria-current="page"' },
        { path: "/move", Screen: MoveScreen, expectedAria: 'href="/move" aria-current="page"' },
        { path: "/journal", Screen: JournalScreen, expectedAria: 'href="/journal" aria-current="page"' },
        { path: "/me", Screen: MeScreen, expectedAria: 'href="/me" aria-current="page"' },
        { path: "/companion", Screen: CompanionScreen, expectedAria: 'href="/dashboard"' },
      ];

      for (const { path, Screen, expectedAria } of cases) {
        const html = renderToStaticMarkup(
          React.createElement(
            AuthenticatedLayoutCore,
            { pathname: path },
            React.createElement(Screen),
          ),
        );
        const navMatches = html.match(/<nav\b/g) ?? [];
        expect(navMatches.length).toBe(1);
        expect(html).toContain(expectedAria);
        if (path === "/companion") {
          expect(html).not.toContain('aria-current="page"');
        }
      }
    });

    it("renders ZERO <nav> elements on hidden subroutes inside AuthenticatedLayoutCore (unfocusable & non-interactive)", () => {
      for (const path of ["/settings", "/profile", "/symptoms", "/onboarding", "/nourish", "/nourish/preferences"]) {
        const html = renderToStaticMarkup(
          React.createElement(
            AuthenticatedLayoutCore,
            { pathname: path },
            React.createElement("main", null, "Subroute"),
          ),
        );
        expect(html).not.toContain("<nav");
        expect(html).not.toContain("Main Navigation");
      }
    });

    it("preserves standalone BottomNav fallback when screens render directly in isolated tests", () => {
      const meHtml = renderToStaticMarkup(React.createElement(MeScreen));
      const moveHtml = renderToStaticMarkup(React.createElement(MoveScreen));

      expect((meHtml.match(/<nav\b/g) ?? []).length).toBe(1);
      expect(meHtml).toContain('href="/me" aria-current="page"');
      expect((moveHtml.match(/<nav\b/g) ?? []).length).toBe(1);
      expect(moveHtml).toContain('href="/move" aria-current="page"');
    });
  });

  describe("3. Fluid Timings, Persistent Identity & Reduced Motion", () => {
    it("removes delayed bottom slide-up from BottomNav and keeps content transitions in the 250–320ms window", () => {
      const bottomNavSrc = readFileSync(resolve(process.cwd(), "src/components/bottom-nav.tsx"), "utf8");
      const moveScreenSrc = readFileSync(resolve(process.cwd(), "src/components/move/MoveScreen.tsx"), "utf8");
      const routeSrc = readFileSync(resolve(process.cwd(), "src/routes/_authenticated/route.tsx"), "utf8");

      expect(bottomNavSrc).not.toContain("delay: 0.3");
      expect(bottomNavSrc).not.toContain("y: 60");
      expect(bottomNavSrc).toContain("LayoutGroup");
      expect(bottomNavSrc).toContain('layoutId="nav-pill"');

      expect(FLUID_NAV_TIMING.contentDuration).toBeGreaterThanOrEqual(0.25);
      expect(FLUID_NAV_TIMING.contentDuration).toBeLessThanOrEqual(0.32);
      expect(FLUID_NAV_TIMING.navMountDuration).toBeLessThanOrEqual(0.32);

      // Ensure stable Outlet (no AnimatePresence mode="wait") and synchronous player cleanup in MoveScreen
      expect(routeSrc).not.toContain('mode="wait"');
      expect(moveScreenSrc).toContain("return () => setPlayerNavHidden(false)");
    });

    it("renders immediately settled BottomNav without hidden opacity or Y transform under reduced motion", () => {
      const html = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(
            AuthenticatedNavProvider,
            { pathname: "/cycle" },
            React.createElement(BottomNav, { currentTab: "cycle" }),
          ),
        ),
      );

      expect(html).not.toContain("opacity:0");
      expect(html).not.toContain("translateY(8px)");
      expect(html).toContain('href="/cycle" aria-current="page"');
    });

    it("provides context hook access when mounted inside AuthenticatedNavProvider", () => {
      function Probe() {
        const ctx = useAuthenticatedNav();
        return React.createElement("span", {
          "data-persistent": String(ctx.hasPersistentNav),
          "data-backdrop": String(ctx.hasAmbientBackdrop),
          "data-player": String(ctx.isPlayerActive),
          "data-pathname": ctx.pathname,
          "data-visible": String(ctx.visible),
          "data-tab": ctx.currentTab ?? "none",
        });
      }

      const html = renderToStaticMarkup(
        React.createElement(
          AuthenticatedNavProvider,
          { pathname: "/journal" },
          React.createElement(Probe),
        ),
      );

      expect(html).toContain('data-persistent="true"');
      expect(html).toContain('data-backdrop="true"');
      expect(html).toContain('data-player="false"');
      expect(html).toContain('data-pathname="/journal"');
      expect(html).toContain('data-visible="true"');
      expect(html).toContain('data-tab="journal"');
    });
  });
});
