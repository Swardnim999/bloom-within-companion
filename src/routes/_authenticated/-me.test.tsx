import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Mock @tanstack/react-router before importing the route module
mock.module("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({ component: () => null }),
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

// Dynamically import me module after mocking router
const { MeScreen, NourishSanctuaryCard } = await import("./me");

describe("MeScreen — Nourish Navigation & Feature Entry", () => {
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

  describe("NourishSanctuaryCard component", () => {
    it("renders with link pointing to /nourish", () => {
      const html = renderToStaticMarkup(React.createElement(NourishSanctuaryCard));
      expect(html).toContain('href="/nourish"');
      expect(html).toContain('aria-label="Open Nourish plan and meals"');
    });

    it("displays appropriate title and peaceful description", () => {
      const html = renderToStaticMarkup(React.createElement(NourishSanctuaryCard));
      expect(html).toContain("Nourish");
      expect(html).toContain("Today&#x27;s plan");
      expect(html).toContain("Mindful meals &amp; rhythm");
      expect(html).toContain("Gentle, peaceful daily nourishment tailored to you");
    });
  });

  describe("MeScreen integration", () => {
    it("renders the Me screen sanctuary header", () => {
      const html = renderToStaticMarkup(React.createElement(MeScreen));
      expect(html).toContain("Your sanctuary");
      expect(html).toContain("A space for you");
    });

    it("contains the Nourish sanctuary card within the screen flow", () => {
      const html = renderToStaticMarkup(React.createElement(MeScreen));
      expect(html).toContain('href="/nourish"');
      expect(html).toContain('aria-label="Open Nourish plan and meals"');
      expect(html).toContain("Mindful meals &amp; rhythm");
    });

    it("preserves standard 5-item bottom navigation without overcrowding", () => {
      const html = renderToStaticMarkup(React.createElement(MeScreen));

      // Standard bottom nav items
      expect(html).toContain('href="/dashboard"');
      expect(html).toContain('href="/cycle"');
      expect(html).toContain('href="/journal"');
      expect(html).toContain('href="/companion"');
      expect(html).toContain('href="/me"');

      // Nourish is not added to bottom nav (it's accessible via the Me screen card)
      // Bottom nav specifically has 5 items
      const bottomNavMatch = html.match(/<nav[\s\S]*?<\/nav>/);
      if (bottomNavMatch) {
        const bottomNavHtml = bottomNavMatch[0];
        expect(bottomNavHtml).not.toContain('href="/nourish"');
      }
    });
  });
});
