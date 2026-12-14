import React from "react";
import { afterEach, beforeEach, mock } from "bun:test";
import * as routerNamespace from "@tanstack/react-router";

const GENUINE_ROUTER_SYMBOL = Symbol.for("bloom.test.genuineRouter");
const ROUTER_MOCK_REGISTERED_SYMBOL = Symbol.for("bloom.test.routerMockRegistered");

type RouterExports = typeof routerNamespace;

function captureGenuineRouter(): RouterExports {
  const g = globalThis as Record<symbol, unknown>;
  const existing = g[GENUINE_ROUTER_SYMBOL] as RouterExports | undefined;
  if (existing) {
    return existing;
  }

  // Only snapshot a complete real module namespace (never an already-mocked partial stub).
  if (
    "useRouter" in routerNamespace &&
    "createFileRoute" in routerNamespace &&
    "createRouter" in routerNamespace
  ) {
    const snapshot = Object.freeze({ ...routerNamespace }) as RouterExports;
    g[GENUINE_ROUTER_SYMBOL] = snapshot;
    return snapshot;
  }

  throw new Error(
    "[@/test/router-mock] @tanstack/react-router was replaced before genuine exports could be captured. Import '@/test/router-mock' before mocking.",
  );
}

const GENUINE_ROUTER = captureGenuineRouter();

export interface RouterMockOverrides {
  pathname?: string;
  search?: Record<string, unknown>;
  navigate?: (...args: unknown[]) => unknown;
  stubOutlet?: boolean;
  stubCatchBoundary?: boolean;
  linkWithSearch?: boolean;
}

interface ActiveRouterState {
  pathname: string;
  search?: Record<string, unknown>;
  navigate: (...args: unknown[]) => unknown;
  stubOutlet: boolean;
  stubCatchBoundary: boolean;
  linkWithSearch: boolean;
}

let activeRouterState: ActiveRouterState | null = null;

function MockLink({
  to,
  search,
  children,
  ...props
}: {
  to: string;
  search?: Record<string, unknown>;
  children?: React.ReactNode;
  [key: string]: unknown;
}) {
  let query = "";
  if (activeRouterState?.linkWithSearch && search) {
    const definedEntries = Object.entries(search).filter(
      ([, v]) => v !== undefined && v !== null,
    );
    if (definedEntries.length > 0) {
      const params = new URLSearchParams();
      for (const [k, v] of definedEntries) {
        params.set(k, String(v));
      }
      query = `?${params.toString()}`;
    }
  }
  return React.createElement("a", { href: `${to}${query}`, ...props }, children);
}

function ScopedLink(props: Record<string, unknown>) {
  if (!activeRouterState) {
    const RealLink = GENUINE_ROUTER.Link as unknown as React.ComponentType<Record<string, unknown>>;
    return React.createElement(RealLink, props);
  }
  return MockLink(
    props as {
      to: string;
      search?: Record<string, string>;
      children?: React.ReactNode;
      [key: string]: unknown;
    },
  );
}

function ScopedOutlet() {
  if (activeRouterState?.stubOutlet) {
    return React.createElement("div", { "data-testid": "router-outlet" });
  }
  const RealOutlet = GENUINE_ROUTER.Outlet as React.ComponentType;
  return React.createElement(RealOutlet);
}

function ScopedCatchBoundary(props: { children?: React.ReactNode; [key: string]: unknown }) {
  if (activeRouterState?.stubCatchBoundary) {
    return React.createElement(React.Fragment, null, props.children);
  }
  const RealCatchBoundary = GENUINE_ROUTER.CatchBoundary as unknown as React.ComponentType<{
    children?: React.ReactNode;
    [key: string]: unknown;
  }>;
  return React.createElement(RealCatchBoundary, props);
}

function ScopedUseNavigate() {
  if (!activeRouterState) {
    return GENUINE_ROUTER.useNavigate();
  }
  return activeRouterState.navigate;
}

function ScopedUseLocation() {
  if (!activeRouterState) {
    return GENUINE_ROUTER.useLocation();
  }
  return { pathname: activeRouterState.pathname };
}

function ScopedUseRouterState(opts?: {
  select?: (state: { location: { pathname: string } }) => unknown;
}) {
  if (!activeRouterState) {
    return GENUINE_ROUTER.useRouterState(opts as never);
  }
  const state = { location: { pathname: activeRouterState.pathname } };
  return opts?.select ? opts.select(state) : state;
}

function ScopedCreateFileRoute(path: string) {
  const genuineFactory = GENUINE_ROUTER.createFileRoute(path as never) as unknown as (
    config: Record<string, unknown>,
  ) => Record<string, unknown>;

  return (config: Record<string, unknown>) => {
    const realRoute = genuineFactory(config);
    const origUseRouteContext = realRoute.useRouteContext as
      | ((opts?: unknown) => unknown)
      | undefined;
    const origUseSearch = realRoute.useSearch as
      | ((opts?: unknown) => unknown)
      | undefined;

    return Object.assign(realRoute, {
      // Compatibility alias for tests accessing `Route.component` directly while keeping genuine `realRoute.options`.
      component:
        (realRoute.options as Record<string, unknown> | undefined)?.component ?? config.component,
      useRouteContext: (opts?: unknown) => {
        if (activeRouterState) {
          return undefined;
        }
        return origUseRouteContext?.call(realRoute, opts);
      },
      useSearch: (opts?: unknown) => {
        if (activeRouterState) {
          return activeRouterState.search ?? {};
        }
        return origUseSearch?.call(realRoute, opts);
      },
    });
  };
}

function ensureRouterModuleMockRegistered(): void {
  const g = globalThis as Record<symbol, unknown>;
  if (g[ROUTER_MOCK_REGISTERED_SYMBOL]) {
    return;
  }

  mock.module("@tanstack/react-router", () => ({
    ...GENUINE_ROUTER,
    // Delegate to genuine createFileRoute so Route.options.errorComponent and component registration remain authentic.
    createFileRoute: ScopedCreateFileRoute,
    Link: ScopedLink,
    Outlet: ScopedOutlet,
    CatchBoundary: ScopedCatchBoundary,
    useNavigate: ScopedUseNavigate,
    useLocation: ScopedUseLocation,
    useRouterState: ScopedUseRouterState,
  }));

  g[ROUTER_MOCK_REGISTERED_SYMBOL] = true;
}

ensureRouterModuleMockRegistered();

export function getGenuineRouterExports(): RouterExports {
  return GENUINE_ROUTER;
}

export function applyRouterMockOverrides(overrides: RouterMockOverrides = {}): void {
  ensureRouterModuleMockRegistered();
  activeRouterState = {
    pathname: overrides.pathname ?? "/dashboard",
    search: overrides.search,
    navigate: overrides.navigate ?? (() => {}),
    stubOutlet: overrides.stubOutlet ?? false,
    stubCatchBoundary: overrides.stubCatchBoundary ?? false,
    linkWithSearch: overrides.linkWithSearch ?? true,
  };
}

export function resetRouterMockOverrides(): void {
  activeRouterState = null;
}

export function isRouterMockActive(): boolean {
  return activeRouterState !== null;
}

/**
 * Installs scoped TanStack Router overrides in `beforeEach` and restores
 * real pass-through delegation in `afterEach` so state never leaks across files.
 */
export function useRouterMock(
  overrides: RouterMockOverrides | (() => RouterMockOverrides) = {},
): void {
  ensureRouterModuleMockRegistered();

  beforeEach(() => {
    const resolved = typeof overrides === "function" ? overrides() : overrides;
    applyRouterMockOverrides(resolved);
  });

  afterEach(() => {
    resetRouterMockOverrides();
  });
}
