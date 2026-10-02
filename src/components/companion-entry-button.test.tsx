import { describe, it, expect, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Mock @tanstack/react-router
mock.module("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href: to, ...props }, children),
}));

import { CompanionEntryButton } from "./companion-entry-button";

describe("CompanionEntryButton Component", () => {
  it("renders an accessible link pointing directly to /companion", () => {
    const html = renderToStaticMarkup(React.createElement(CompanionEntryButton));
    expect(html).toContain('href="/companion"');
    expect(html).toContain('aria-label="Open Bloom Companion"');
    expect(html).toContain('title="Open Bloom Companion"');
  });

  it("renders with responsive variant by default (icon on mobile, label on sm)", () => {
    const html = renderToStaticMarkup(React.createElement(CompanionEntryButton));
    expect(html).toContain("Ask Bloom");
    expect(html).toContain("hidden sm:inline");
    expect(html).toContain("h-10 w-10 sm:w-auto");
  });

  it("renders pure icon-only mode when variant='icon'", () => {
    const html = renderToStaticMarkup(
      React.createElement(CompanionEntryButton, { variant: "icon" }),
    );
    expect(html).toContain('href="/companion"');
    expect(html).toContain("h-10 w-10 p-0");
    expect(html).not.toContain("Ask Bloom");
    expect(html).toContain('aria-label="Open Bloom Companion"');
  });

  it("renders always-expanded pill mode when variant='pill'", () => {
    const html = renderToStaticMarkup(
      React.createElement(CompanionEntryButton, { variant: "pill", label: "✨ Bloom Companion" }),
    );
    expect(html).toContain("✨ Bloom Companion");
    expect(html).toContain("h-10 px-3.5 gap-1.5");
    expect(html).not.toContain("hidden sm:inline");
  });

  it("preserves focus, active, and glass styling tokens", () => {
    const html = renderToStaticMarkup(React.createElement(CompanionEntryButton));
    expect(html).toContain("glass");
    expect(html).toContain("shadow-soft");
    expect(html).toContain("hover:shadow-glow");
    expect(html).toContain("focus-visible:ring-primary/60");
  });
});
