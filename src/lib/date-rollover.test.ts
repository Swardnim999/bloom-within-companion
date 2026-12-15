import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  attachLocalDayRolloverListeners,
  getGreetingForDate,
  getMsUntilNextLocalMidnight,
  shouldRefreshDateState,
} from "./date-rollover";

describe("date-rollover", () => {
  const origDocument = globalThis.document;
  const origWindow = globalThis.window;

  beforeEach(() => {
    // Clean slate for DOM listener tests
  });

  afterEach(() => {
    globalThis.document = origDocument;
    globalThis.window = origWindow;
  });

  it("computes milliseconds until next local midnight (+50ms safety buffer)", () => {
    const almostMidnight = new Date(2026, 11, 14, 23, 59, 50, 0);
    expect(getMsUntilNextLocalMidnight(almostMidnight)).toBe(10_050);

    const exactlyMidnight = new Date(2026, 11, 15, 0, 0, 0, 0);
    const msFullDay = getMsUntilNextLocalMidnight(exactlyMidnight);
    const expectedNext = new Date(2026, 11, 16, 0, 0, 0, 50).getTime() - exactlyMidnight.getTime();
    expect(msFullDay).toBe(expectedNext);
  });

  it("computes correct local greeting buckets", () => {
    expect(getGreetingForDate(new Date(2026, 11, 14, 0, 5))).toBe("Good morning");
    expect(getGreetingForDate(new Date(2026, 11, 14, 11, 59))).toBe("Good morning");
    expect(getGreetingForDate(new Date(2026, 11, 14, 12, 0))).toBe("Good afternoon");
    expect(getGreetingForDate(new Date(2026, 11, 14, 17, 59))).toBe("Good afternoon");
    expect(getGreetingForDate(new Date(2026, 11, 14, 18, 0))).toBe("Good evening");
    expect(getGreetingForDate(new Date(2026, 11, 14, 23, 59))).toBe("Good evening");
  });

  it("detects calendar day changes and optional greeting transitions without extra refreshes", () => {
    const morning1 = new Date(2026, 11, 14, 9, 0);
    const morning2 = new Date(2026, 11, 14, 11, 15);
    const afternoon = new Date(2026, 11, 14, 14, 0);
    const nextMidnight = new Date(2026, 11, 15, 0, 0);

    expect(shouldRefreshDateState(null, morning1, true)).toBe(true);
    expect(shouldRefreshDateState(morning1, morning2, true)).toBe(false);
    expect(shouldRefreshDateState(morning1, afternoon, false)).toBe(false);
    expect(shouldRefreshDateState(morning1, afternoon, true)).toBe(true);
    expect(shouldRefreshDateState(morning1, nextMidnight, false)).toBe(true);
  });

  it("fires midnight rollover via scheduled timeout and cleans up listeners on dispose", () => {
    const docListeners: Record<string, Set<EventListener>> = {};
    const winListeners: Record<string, Set<EventListener>> = {};

    (globalThis as unknown as { document: unknown }).document = {
      visibilityState: "visible",
      addEventListener: (type: string, fn: EventListener) => {
        (docListeners[type] ??= new Set()).add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        docListeners[type]?.delete(fn);
      },
    };

    (globalThis as unknown as { window: unknown }).window = {
      addEventListener: (type: string, fn: EventListener) => {
        (winListeners[type] ??= new Set()).add(fn);
      },
      removeEventListener: (type: string, fn: EventListener) => {
        winListeners[type]?.delete(fn);
      },
    };

    let currentNow = new Date(2026, 11, 14, 23, 59, 59, 980);
    const updates: Date[] = [];

    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const scheduled: Array<{ id: number; fn: () => void; delay: number }> = [];
    let nextTimerId = 1;

    (globalThis as unknown as { setTimeout: unknown }).setTimeout = (
      fn: () => void,
      delay: number,
    ) => {
      const id = nextTimerId++;
      scheduled.push({ id, fn, delay });
      return id;
    };
    (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = (id: number) => {
      const idx = scheduled.findIndex((t) => t.id === id);
      if (idx >= 0) scheduled.splice(idx, 1);
    };

    try {
      const dispose = attachLocalDayRolloverListeners({
        includeGreetingBucket: true,
        now: () => currentNow,
        onDateChange: (d) => updates.push(d),
      });

      expect(scheduled.length).toBe(1);
      expect(scheduled[0]?.delay).toBe(70); // 20ms to midnight + 50ms buffer

      // Advance clock across midnight and run timer callback
      currentNow = new Date(2026, 11, 15, 0, 0, 0, 100);
      const firstTimer = scheduled.shift();
      firstTimer?.fn();

      expect(updates.length).toBe(1);
      expect(updates[0]?.getDate()).toBe(15);
      // Next midnight timer is automatically scheduled
      expect(scheduled.length).toBe(1);

      // Same-day same-bucket focus does not emit duplicate update
      winListeners.focus?.forEach((fn) => fn(new Event("focus")));
      expect(updates.length).toBe(1);

      // Backgrounded overnight -> hidden visibilitychange does NOT update, visible resume DOES update
      currentNow = new Date(2026, 11, 16, 8, 30, 0, 0);
      (globalThis.document as unknown as { visibilityState: string }).visibilityState = "hidden";
      docListeners.visibilitychange?.forEach((fn) => fn(new Event("visibilitychange")));
      expect(updates.length).toBe(1);

      (globalThis.document as unknown as { visibilityState: string }).visibilityState = "visible";
      docListeners.visibilitychange?.forEach((fn) => fn(new Event("visibilitychange")));
      expect(updates.length).toBe(2);
      expect(updates[1]?.getDate()).toBe(16);

      // Dispose clears timers & listeners
      dispose();
      expect(scheduled.length).toBe(0);
      expect(docListeners.visibilitychange?.size ?? 0).toBe(0);
      expect(winListeners.focus?.size ?? 0).toBe(0);
    } finally {
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  });
});
