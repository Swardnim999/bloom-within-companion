import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRouterMock } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

const { Route: SymptomsRoute, scheduleSymptomsSaveRedirect } = await import("./symptoms");
import {
  getSymptomsFor,
  setSymptomsFor,
  SYMPTOMS_EVENT,
  SYMPTOMS_STORAGE_KEY,
  todayKey,
} from "@/lib/symptoms-store";

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};

const SymptomsScreen =
  (SymptomsRoute as RouteLike)?.component ?? (SymptomsRoute as RouteLike)?.options?.component;

describe("Symptoms screen — sync & timer cleanup guards", () => {
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    origWindow = globalThis.window;
    const storage: Record<string, string> = {};
    globalThis.window = {
      localStorage: {
        getItem: (k: string) => storage[k] ?? null,
        setItem: (k: string, v: string) => {
          storage[k] = v;
        },
        removeItem: (k: string) => {
          delete storage[k];
        },
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  it("renders Symptoms screen and exports consistent sync constants", () => {
    if (!SymptomsScreen) throw new Error("Unable to resolve SymptomsScreen");
    const html = renderToStaticMarkup(React.createElement(SymptomsScreen));
    expect(html).toContain("Save today&#x27;s reflections");
    expect(SYMPTOMS_EVENT).toBe("bloom-symptoms-change");
    expect(SYMPTOMS_STORAGE_KEY).toBe("bloom.symptoms.byDay.v1");
  });

  it("reflects external symptom updates on todayKey", () => {
    const dKey = todayKey(new Date(2026, 11, 14, 10, 0));
    setSymptomsFor(dKey, ["Cramps", "Fatigue"], false);
    expect(getSymptomsFor(dKey)).toEqual(["Cramps", "Fatigue"]);
  });

  it("cancels superseded save timers and blocks stale navigation on unmount, auth switch, or day rollover", () => {
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const timers: Array<{ id: number; fn: () => void }> = [];
    let nextId = 1;

    (globalThis as unknown as { setTimeout: unknown }).setTimeout = (fn: () => void) => {
      const id = nextId++;
      timers.push({ id, fn });
      return id;
    };
    (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = (id: number) => {
      const idx = timers.findIndex((t) => t.id === id);
      if (idx >= 0) timers.splice(idx, 1);
    };

    try {
      const ref: { current: ReturnType<typeof setTimeout> | null } = { current: null };
      let mounted = true;
      let epoch = 0;
      let currentKey = "2026-12-14";
      let navCount = 0;

      // 1. Rapid double save replaces prior pending timer
      scheduleSymptomsSaveRedirect({
        saveTimerRef: ref,
        targetDateKey: "2026-12-14",
        getCurrentDateKey: () => currentKey,
        sessionEpoch: epoch,
        getSessionEpoch: () => epoch,
        isMounted: () => mounted,
        onNavigate: () => {
          navCount += 1;
        },
      });
      expect(timers.length).toBe(1);

      scheduleSymptomsSaveRedirect({
        saveTimerRef: ref,
        targetDateKey: "2026-12-14",
        getCurrentDateKey: () => currentKey,
        sessionEpoch: epoch,
        getSessionEpoch: () => epoch,
        isMounted: () => mounted,
        onNavigate: () => {
          navCount += 1;
        },
      });
      expect(timers.length).toBe(1);

      timers.shift()?.fn();
      expect(navCount).toBe(1);

      // 2. Unmount suppresses pending redirect
      scheduleSymptomsSaveRedirect({
        saveTimerRef: ref,
        targetDateKey: "2026-12-14",
        getCurrentDateKey: () => currentKey,
        sessionEpoch: epoch,
        getSessionEpoch: () => epoch,
        isMounted: () => mounted,
        onNavigate: () => {
          navCount += 1;
        },
      });
      mounted = false;
      timers.shift()?.fn();
      expect(navCount).toBe(1);

      // 3. Account switch suppresses pending redirect
      mounted = true;
      scheduleSymptomsSaveRedirect({
        saveTimerRef: ref,
        targetDateKey: "2026-12-14",
        getCurrentDateKey: () => currentKey,
        sessionEpoch: epoch,
        getSessionEpoch: () => epoch,
        isMounted: () => mounted,
        onNavigate: () => {
          navCount += 1;
        },
      });
      epoch = 1;
      timers.shift()?.fn();
      expect(navCount).toBe(1);

      // 4. Date rollover past midnight suppresses yesterday's pending redirect
      scheduleSymptomsSaveRedirect({
        saveTimerRef: ref,
        targetDateKey: "2026-12-14",
        getCurrentDateKey: () => currentKey,
        sessionEpoch: epoch,
        getSessionEpoch: () => epoch,
        isMounted: () => mounted,
        onNavigate: () => {
          navCount += 1;
        },
      });
      currentKey = "2026-12-15";
      timers.shift()?.fn();
      expect(navCount).toBe(1);
    } finally {
      globalThis.setTimeout = origSetTimeout;
      globalThis.clearTimeout = origClearTimeout;
    }
  });
});
