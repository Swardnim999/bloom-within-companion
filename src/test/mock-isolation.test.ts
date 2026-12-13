import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as routerExports from "@tanstack/react-router";
import * as queryExports from "@tanstack/react-query";
import * as journalStoreExports from "@/lib/journal-store";
import * as profileStoreExports from "@/lib/profile-store";
import {
  applyRouterMockOverrides,
  getGenuineRouterExports,
  isRouterMockActive,
  resetRouterMockOverrides,
} from "./router-mock";
import {
  applyQueryClientMock,
  getGenuineQueryExports,
  isQueryClientMockActive,
  resetQueryClientMock,
} from "./query-mock";

describe("Release Readiness Phase 2 — Test Mock Isolation", () => {
  it("preserves all genuine @tanstack/react-router exports alongside the shared mock wrapper", () => {
    const genuine = getGenuineRouterExports();

    expect(typeof genuine.useRouter).toBe("function");
    expect(typeof genuine.createRouter).toBe("function");
    expect(typeof genuine.createFileRoute).toBe("function");
    expect("useRouter" in routerExports).toBe(true);
    expect("createRouter" in routerExports).toBe(true);
    expect("Outlet" in routerExports).toBe(true);
    expect("CatchBoundary" in routerExports).toBe(true);
    expect(typeof routerExports.createFileRoute).toBe("function");
  });

  it("preserves genuine createFileRoute route options and errorComponent metadata", () => {
    const SampleComponent = () => React.createElement("div", null, "sample");
    const SampleError = () => React.createElement("div", { role: "alert" }, "fallback");

    const route = routerExports.createFileRoute("/_authenticated/symptoms")({
      component: SampleComponent,
      errorComponent: SampleError,
    });

    expect(route.options.component).toBe(SampleComponent);
    expect(route.options.errorComponent).toBe(SampleError);
    expect(typeof route.useMatch).toBe("function");
  });

  it("scopes and resets mutable router and React Query overrides without leaking across tests", () => {
    resetRouterMockOverrides();
    resetQueryClientMock();

    expect(isRouterMockActive()).toBe(false);
    expect(isQueryClientMockActive()).toBe(false);

    applyRouterMockOverrides({
      pathname: "/cycle",
      stubOutlet: true,
      stubCatchBoundary: true,
      linkWithSearch: true,
    });
    expect(isRouterMockActive()).toBe(true);

    const loc = routerExports.useLocation();
    expect(loc.pathname).toBe("/cycle");

    const selected = routerExports.useRouterState({
      select: (s) => s.location.pathname,
    });
    expect(selected).toBe("/cycle");

    const linkHtml = renderToStaticMarkup(
      React.createElement(
        routerExports.Link as unknown as React.ComponentType<Record<string, unknown>>,
        { to: "/move", search: { activityId: "a1" } },
        "Open",
      ),
    );
    expect(linkHtml).toContain('href="/move?activityId=a1"');

    const customClearCalls: string[] = [];
    applyQueryClientMock(() => ({
      cancelQueries: async () => {},
      clear: () => {
        customClearCalls.push("cleared");
      },
    }));
    expect(isQueryClientMockActive()).toBe(true);
    const client = queryExports.useQueryClient();
    client.clear();
    expect(customClearCalls).toEqual(["cleared"]);

    resetRouterMockOverrides();
    resetQueryClientMock();
    expect(isRouterMockActive()).toBe(false);
    expect(isQueryClientMockActive()).toBe(false);
  });

  it("preserves genuine @tanstack/react-query, journal-store, and profile-store exports", () => {
    const genuineQuery = getGenuineQueryExports();
    expect(typeof genuineQuery.QueryClient).toBe("function");
    expect(typeof genuineQuery.QueryClientProvider).toBe("function");
    expect("QueryClient" in queryExports).toBe(true);
    expect("QueryClientProvider" in queryExports).toBe(true);

    expect(typeof journalStoreExports.countCurrentMonthJournalDays).toBe("function");
    expect(typeof journalStoreExports.useJournalEntries).toBe("function");
    expect(typeof profileStoreExports.displayName).toBe("function");
    expect(typeof profileStoreExports.useProfile).toBe("function");
  });
});
