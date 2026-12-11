import { describe, it, expect, beforeEach, afterEach, mock, setSystemTime } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Mock @tanstack/react-router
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
}));

// Mockable journal state
let mockJournalState = {
  entries: [] as Array<{
    id: string;
    createdAt: number;
    mood: string | null;
    text: string;
  }>,
  hydrated: true,
  add: async () => null,
  remove: async () => {},
  hasMore: false,
  loadingMore: false,
  loadMoreError: null as string | null,
  loadOlder: async () => ({ loaded: 0, hasMore: false }),
};

mock.module("@/lib/journal-store", () => ({
  useJournalEntries: () => mockJournalState,
}));

mock.module("@/lib/profile-store", () => ({
  useProfile: () => ({ profile: null }),
}));

const { MomentsKeptScreen } = await import("./moments-kept");

const DEFAULT_REFERENCE_TIME = new Date("2026-06-15T14:00:00");

describe("Milestone B1 — Moments Kept UI Pagination", () => {
  beforeEach(() => {
    setSystemTime(DEFAULT_REFERENCE_TIME);
    mockJournalState = {
      entries: [
        {
          id: "m-1",
          createdAt: Date.now() - 3600000,
          mood: "calm",
          text: "A peaceful moment by the window",
        },
        {
          id: "m-2",
          createdAt: Date.now() - 7200000,
          mood: "reflective",
          text: "Noticing gentle shifts in energy",
        },
      ],
      hydrated: true,
      add: async () => null,
      remove: async () => {},
      hasMore: false,
      loadingMore: false,
      loadMoreError: null,
      loadOlder: async () => ({ loaded: 0, hasMore: false }),
    };
  });

  afterEach(() => {
    setSystemTime();
  });

  it("1. hides 'Load older moments' button when hasMore is false", () => {
    mockJournalState.hasMore = false;
    const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));

    expect(html).not.toContain("Load older moments");
    expect(html).not.toContain("Gathering past moments...");
    // Entries are rendered
    expect(html).toContain("A peaceful moment by the window");
    expect(html).toContain("Noticing gentle shifts in energy");
  });

  it("2. displays calm 'Load older moments' button when hasMore is true", () => {
    mockJournalState.hasMore = true;
    mockJournalState.loadingMore = false;
    const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));

    expect(html).toContain("Load older moments");
    expect(html).toContain('aria-label="Load older moments"');
    // Button attribute is not disabled
    expect(html).not.toContain('disabled=""');
  });

  it("3. displays loading spinner, calm gathering text, and disabled state when loadingMore is true", () => {
    mockJournalState.hasMore = true;
    mockJournalState.loadingMore = true;
    const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));

    expect(html).toContain("Gathering past moments...");
    expect(html).toContain('disabled=""');
    expect(html).toContain("animate-spin");
    // Existing entries remain visible during loading
    expect(html).toContain("A peaceful moment by the window");
  });

  it("4. displays non-sensitive error message when loadMoreError is present", () => {
    mockJournalState.hasMore = true;
    mockJournalState.loadingMore = false;
    mockJournalState.loadMoreError = "You're offline. Older moments will be here when you return.";
    const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));

    expect(html).toContain("You&#x27;re offline. Older moments will be here when you return.");
    // Button remains available to retry
    expect(html).toContain("Load older moments");
    // Existing entries remain intact
    expect(html).toContain("A peaceful moment by the window");
  });

  it("5. keeps already loaded entries visible when more entries are appended", () => {
    mockJournalState.entries.push({
      id: "m-3-older",
      createdAt: Date.now() - 86400000 * 5,
      mood: "tender",
      text: "Older reflection from last week",
    });
    mockJournalState.hasMore = true;

    const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));

    expect(html).toContain("A peaceful moment by the window");
    expect(html).toContain("Noticing gentle shifts in energy");
    expect(html).toContain("Older reflection from last week");
  });

  it("6. renders calm empty state when no moments exist and hasMore is false", () => {
    mockJournalState.entries = [];
    mockJournalState.hasMore = false;

    const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));

    expect(html).toContain("No moments yet. Your first words will bloom here, gently.");
    expect(html).not.toContain("Load older moments");
  });

  it("7. renders deterministic month-grouping across early morning, pre-noon, evening, month boundaries, and year boundaries", () => {
    const sameMonthCases = [
      new Date("2026-06-15T00:25:00"),
      new Date("2026-06-15T11:58:00"),
      new Date("2026-06-15T22:30:00"),
      new Date("2026-03-31T23:30:00"),
    ];

    for (const ref of sameMonthCases) {
      setSystemTime(ref);
      const firstOfMonth = new Date(ref.getFullYear(), ref.getMonth(), 1, 9, 0, 0).getTime();
      mockJournalState.entries = [
        {
          id: "curr-ref",
          createdAt: ref.getTime(),
          mood: "calm",
          text: "Current month entry",
        },
        {
          id: "curr-start",
          createdAt: firstOfMonth,
          mood: "tender",
          text: "First day of same month entry",
        },
      ];
      const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));
      expect(html).toContain("Current month entry");
      expect(html).toContain("First day of same month entry");
    }

    // Days 1–5 of a month: current-month entries expand while entries 5 days earlier collapse under the prior month header
    for (const dayStr of ["2026-05-01T08:30:00", "2026-05-05T11:45:00"]) {
      const ref = new Date(dayStr);
      setSystemTime(ref);
      mockJournalState.entries = [
        {
          id: "may-entry",
          createdAt: ref.getTime(),
          mood: "calm",
          text: "May reflection visible",
        },
        {
          id: "apr-entry",
          createdAt: ref.getTime() - 86400000 * 5,
          mood: "reflective",
          text: "April reflection collapsed by default",
        },
      ];
      const html = renderToStaticMarkup(React.createElement(MomentsKeptScreen));
      expect(html).toContain("May 2026");
      expect(html).toContain("April 2026");
      expect(html).toContain("May reflection visible");
      expect(html).not.toContain("April reflection collapsed by default");
    }

    // Year boundary: Jan 1 keeps January 2027 expanded and December 2026 grouped cleanly in its own prior-month header
    const jan1 = new Date("2027-01-01T00:15:00");
    setSystemTime(jan1);
    mockJournalState.entries = [
      {
        id: "jan-2027",
        createdAt: jan1.getTime(),
        mood: "hopeful",
        text: "New year morning reflection",
      },
      {
        id: "dec-2026",
        createdAt: new Date("2026-12-31T23:50:00").getTime(),
        mood: "calm",
        text: "Year end reflection",
      },
    ];
    const janHtml = renderToStaticMarkup(React.createElement(MomentsKeptScreen));
    expect(janHtml).toContain("January 2027");
    expect(janHtml).toContain("December 2026");
    expect(janHtml).toContain("New year morning reflection");
    expect(janHtml).not.toContain("Year end reflection");
  });
});
