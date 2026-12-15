import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRouterMock } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

const { Route: JournalRoute, runGuardedJournalSave, runGuardedJournalDelete } = await import(
  "./journal"
);
import type { JournalEntry } from "@/lib/journal-store";

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};

const JournalScreen =
  (JournalRoute as RouteLike)?.component ?? (JournalRoute as RouteLike)?.options?.component;

describe("Journal screen — save & delete safety guards", () => {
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

  it("renders Journal screen cleanly", () => {
    if (!JournalScreen) throw new Error("Unable to resolve Journal component");
    const html = renderToStaticMarkup(React.createElement(JournalScreen));
    expect(html).toContain("Save");
    expect(html).toContain("Recent entries");
  });

  it("prevents duplicate saves during rapid clicks while keeping empty saves ignored", async () => {
    let inFlight = false;
    const savingStates: boolean[] = [];
    let savedCallbacks = 0;
    let resolveAdd!: (v: JournalEntry | null) => void;
    let addCalls = 0;

    const deps = {
      add: () => {
        addCalls += 1;
        return new Promise<JournalEntry | null>((resolve) => {
          resolveAdd = resolve;
        });
      },
      isInFlight: () => inFlight,
      setInFlight: (next: boolean) => {
        inFlight = next;
      },
      setSavingState: (next: boolean) => {
        savingStates.push(next);
      },
      isMounted: () => true,
      getSessionEpoch: () => 0,
      onSaved: () => {
        savedCallbacks += 1;
      },
    };

    expect(await runGuardedJournalSave({ mood: "calm", text: "   " }, deps)).toBe("empty");
    expect(addCalls).toBe(0);

    const first = runGuardedJournalSave({ mood: "calm", text: "Quiet breath" }, deps);
    const second = runGuardedJournalSave({ mood: "calm", text: "Quiet breath" }, deps);
    const third = runGuardedJournalSave({ mood: "calm", text: "Quiet breath" }, deps);

    expect(await second).toBe("in_flight");
    expect(await third).toBe("in_flight");
    expect(addCalls).toBe(1);
    expect(inFlight).toBe(true);
    expect(savingStates).toEqual([true]);

    resolveAdd({
      id: "entry-1",
      createdAt: 1,
      dateLabel: "Dec 14",
      mood: "calm",
      text: "Quiet breath",
    });

    expect(await first).toBe("saved");
    expect(inFlight).toBe(false);
    expect(savingStates).toEqual([true, false]);
    expect(savedCallbacks).toBe(1);
  });

  it("keeps draft retryable on save failure and blocks stale UI updates on account switch", async () => {
    let inFlight = false;
    let epoch = 1;
    let savedCallbacks = 0;
    let shouldFail = true;

    const deps = {
      add: async () => {
        if (shouldFail) return null;
        return {
          id: "entry-retry",
          createdAt: 2,
          dateLabel: "Dec 14",
          mood: "tender",
          text: "Held gently",
        };
      },
      isInFlight: () => inFlight,
      setInFlight: (next: boolean) => {
        inFlight = next;
      },
      setSavingState: () => {},
      isMounted: () => true,
      getSessionEpoch: () => epoch,
      onSaved: () => {
        savedCallbacks += 1;
      },
    };

    expect(await runGuardedJournalSave({ mood: "tender", text: "Held gently" }, deps)).toBe(
      "failed",
    );
    expect(inFlight).toBe(false);
    expect(savedCallbacks).toBe(0);

    shouldFail = false;
    expect(await runGuardedJournalSave({ mood: "tender", text: "Held gently" }, deps)).toBe(
      "saved",
    );
    expect(savedCallbacks).toBe(1);

    // Account switch while async save is pending must NOT clear or flash Saved for new session
    let resolvePending!: (v: JournalEntry | null) => void;
    const staleDeps = {
      ...deps,
      add: () =>
        new Promise<JournalEntry | null>((resolve) => {
          resolvePending = resolve;
        }),
    };
    const pending = runGuardedJournalSave({ mood: "calm", text: "Old account note" }, staleDeps);
    epoch = 2;
    resolvePending({
      id: "old-entry",
      createdAt: 3,
      dateLabel: "Dec 14",
      mood: "calm",
      text: "Old account note",
    });
    expect(await pending).toBe("stale");
    expect(inFlight).toBe(false);
    expect(savedCallbacks).toBe(1);
  });

  it("deletes only confirmed entry once and blocks stale confirmation IDs or double clicks", async () => {
    let confirmId: string | null = "entry-a";
    let openId: string | null = "entry-a";
    const deletingIds = new Set<string>();
    const removedIds: string[] = [];
    let resolveRemove!: () => void;

    const deps = {
      getConfirmDeleteId: () => confirmId,
      setConfirmDeleteId: (next: string | null) => {
        confirmId = next;
      },
      closeOpenEntryIfId: (id: string) => {
        if (openId === id) openId = null;
      },
      deletingIds,
      getSessionEpoch: () => 0,
      remove: (id: string) => {
        removedIds.push(id);
        return new Promise<void>((resolve) => {
          resolveRemove = resolve;
        });
      },
    };

    // Unconfirmed / mismatched entry cannot be deleted
    expect(await runGuardedJournalDelete("entry-b", deps)).toBe("not_confirmed");
    expect(removedIds).toEqual([]);
    expect(confirmId).toBe("entry-a");

    // Confirmed entry A starts deletion, clears confirmDeleteId and closes openEntry
    const firstDelete = runGuardedJournalDelete("entry-a", deps);
    expect(confirmId).toBeNull();
    expect(openId).toBeNull();
    expect(removedIds).toEqual(["entry-a"]);

    // Even if confirmation were re-armed before async remove settles, duplicate delete is blocked
    confirmId = "entry-a";
    expect(await runGuardedJournalDelete("entry-a", deps)).toBe("in_flight");
    expect(removedIds).toEqual(["entry-a"]);

    resolveRemove();
    expect(await firstDelete).toBe("deleted");
    expect(deletingIds.has("entry-a")).toBe(false);
  });
});
