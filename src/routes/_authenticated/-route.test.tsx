import { describe, it, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRouterMock, applyRouterMockOverrides } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

const {
  Route,
  AuthenticatedLayoutShell,
  resolveAuthenticatedShellAccess,
  resolveSignInRedirectTarget,
} = await import("./route");

describe("Authenticated root layout — hydration & auth guard safety", () => {
  it("blocks protected content and schedules sign-in redirect when unauthenticated or context is missing (fail-closed)", () => {
    expect(resolveAuthenticatedShellAccess({ userId: null, unauthenticated: true })).toEqual({
      allowRender: false,
      redirectToSignIn: true,
    });
    expect(resolveAuthenticatedShellAccess(undefined)).toEqual({
      allowRender: false,
      redirectToSignIn: true,
    });
    expect(resolveAuthenticatedShellAccess({})).toEqual({
      allowRender: false,
      redirectToSignIn: true,
    });
  });

  it("allows rendering when authenticated or offline fallback applies", () => {
    expect(resolveAuthenticatedShellAccess({ userId: "user-123", unauthenticated: false })).toEqual(
      {
        allowRender: true,
        redirectToSignIn: false,
      },
    );
    expect(resolveAuthenticatedShellAccess({ userId: null, unauthenticated: false })).toEqual({
      allowRender: true,
      redirectToSignIn: false,
    });
  });

  it("prevents self-referential /sign-in redirect loops while preserving safe relative targets", () => {
    expect(
      resolveSignInRedirectTarget({
        pathname: "/dashboard",
        href: "/dashboard",
        routeRedirectTo: "/dashboard",
      }),
    ).toEqual({ shouldRedirect: true, redirectParam: "/dashboard" });

    expect(
      resolveSignInRedirectTarget({
        pathname: "/cycle",
        href: "/cycle?view=calendar",
        routeRedirectTo: "/cycle?view=calendar",
      }),
    ).toEqual({ shouldRedirect: true, redirectParam: "/cycle?view=calendar" });

    // Once router transitions onto /sign-in (even before unmount completes), suppress repeat redirects
    expect(
      resolveSignInRedirectTarget({
        pathname: "/sign-in",
        href: "/sign-in?redirect=%2Fdashboard",
        routeRedirectTo: "/dashboard",
      }),
    ).toEqual({ shouldRedirect: false });

    expect(
      resolveSignInRedirectTarget({
        pathname: "/dashboard",
        href: "/sign-in?redirect=%2Fdashboard",
      }),
    ).toEqual({ shouldRedirect: false });

    // Protocol-relative targets are stripped from redirectParam while still forcing sign-in
    expect(
      resolveSignInRedirectTarget({
        pathname: "/dashboard",
        href: "//evil.example",
      }),
    ).toEqual({ shouldRedirect: true, redirectParam: undefined });
  });

  it("renders empty markup when unauthenticated and never exposes protected outlet", () => {
    const origUseRouteContext = Route.useRouteContext;
    (Route as unknown as { useRouteContext: () => unknown }).useRouteContext = () => ({
      userId: null,
      unauthenticated: true,
      redirectTo: "/dashboard",
    });

    try {
      applyRouterMockOverrides({
        pathname: "/dashboard",
        stubOutlet: true,
        stubCatchBoundary: true,
      });
      const markup = renderToStaticMarkup(React.createElement(AuthenticatedLayoutShell));
      expect(markup).toBe("");
    } finally {
      (Route as unknown as { useRouteContext: typeof origUseRouteContext }).useRouteContext =
        origUseRouteContext;
    }
  });

  it("keeps ssr: false on _authenticated route and primitive useRouterState selectors", () => {
    const opts = (Route as unknown as { options?: { ssr?: boolean } })?.options;
    expect(opts?.ssr).toBe(false);

    const routeSrc = readFileSync(
      resolve(process.cwd(), "src/routes/_authenticated/route.tsx"),
      "utf8",
    );
    expect(/useRouterState\(\{\s*select:\s*\(state\)\s*=>\s*\(\{/.test(routeSrc)).toBe(false);
    expect(routeSrc).toContain("redirectedTargetRef");
  });

  it("sets root html background-color and min-height in styles.css to prevent dark-mode canvas seams", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toContain("min-height: 100%;");
    expect(css).toContain("background-color: var(--background);");
    expect(css).toContain("background-image: var(--gradient-soft);");
  });
});
