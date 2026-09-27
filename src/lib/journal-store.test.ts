import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  addJournalEntry,
  deleteJournalEntry,
  hydrateJournalFromCloud,
  clearLocalJournal,
  countCurrentMonthJournalDays,
  type JournalEntry,
} from "./journal-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";

describe("Milestone N9 — Journal Local-First Persistence & Offline Resilience", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  const JOURNAL_STORAGE_KEY = "bloom.journal.entries.v1";

  let origGetSession: typeof supabase.auth.getSession;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origGetSession = supabase.auth.getSession;

    const mockStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = String(val);
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
      clear: () => {
        storage = {};
      },
      key: (i: number) => Object.keys(storage)[i] ?? null,
      get length() {
        return Object.keys(storage).length;
      },
    };

    // @ts-expect-error test mock
    globalThis.location = { hostname: "localhost" };
    (globalThis as unknown as { localStorage: unknown }).localStorage = mockStorage;

    globalThis.window = {
      location: { hostname: "localhost" },
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    // @ts-expect-error mock auth session
    supabase.auth.getSession = async () => ({
      data: {
        session: {
          user: { id: "test-user-id" },
        },
      },
      error: null,
    });

    setCachedUserId("test-user-id");
    clearLocalJournal();
  });

  afterEach(() => {
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    clearLocalJournal();
    globalThis.window = origWindow;
  });

  it("1. Saves entry locally first and returns valid entry immediately", async () => {
    // Mock successful cloud insert
    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: {
              id: "server-uuid-1",
              mood: "calm",
              text: "Feeling peaceful this evening.",
              created_at: new Date().toISOString(),
            },
            error: null,
          }),
        }),
      }),
    }));

    try {
      const entry = await addJournalEntry({
        mood: "calm",
        text: "Feeling peaceful this evening.",
      });

      expect(entry).not.toBeNull();
      expect(entry?.text).toBe("Feeling peaceful this evening.");
      expect(entry?.mood).toBe("calm");
      expect(entry?.id).toBe("server-uuid-1");

      // Verify written to localStorage
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(1);
      expect(stored[0].id).toBe("server-uuid-1");
      expect(stored[0].text).toBe("Feeling peaceful this evening.");
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("2. Offline or cloud failure still leaves entry persisted locally", async () => {
    // Mock network failure / offline
    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: null,
            error: new Error("Failed to fetch"),
          }),
        }),
      }),
    }));

    try {
      const entry = await addJournalEntry({
        mood: "tender",
        text: "Offline reflection captured while disconnected.",
      });

      // Entry is still returned and preserved locally
      expect(entry).not.toBeNull();
      expect(entry?.text).toBe("Offline reflection captured while disconnected.");
      expect(entry?.mood).toBe("tender");

      // Verify entry exists in localStorage despite cloud failure
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(1);
      expect(stored[0].text).toBe("Offline reflection captured while disconnected.");
      expect(stored[0].id).toBe(entry!.id);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("3. Refresh (hydrate) after failed cloud save preserves local unsynced entry", async () => {
    // Populate an offline local entry
    const offlineId = "offline-entry-123";
    const offlineEntry: JournalEntry = {
      id: offlineId,
      createdAt: Date.now() - 5000,
      dateLabel: "Today",
      mood: "reflective",
      text: "Unsynced thought",
    };
    storage[JOURNAL_STORAGE_KEY] = JSON.stringify([offlineEntry]);

    // Mock cloud returning previously synced entries (without the offline one)
    const originalFrom = supabase.from;
    const originalGetSession = supabase.auth.getSession;
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: "test-user" } } },
    });
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                {
                  id: "cloud-uuid-already-synced",
                  mood: "blooming",
                  text: "An older thought synced yesterday.",
                  created_at: new Date(Date.now() - 86400000).toISOString(),
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();

      // Verify that the local offline entry was NOT wiped out by cloud hydration
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(2);
      expect(stored.some((e) => e.id === offlineId)).toBe(true);
      expect(stored.some((e) => e.id === "cloud-uuid-already-synced")).toBe(true);
    } finally {
      supabase.from = originalFrom;
      supabase.auth.getSession = originalGetSession;
    }
  });

  it("4. Reconciliation does not produce duplicate entries", async () => {
    const originalFrom = supabase.from;
    const serverUuid = "server-reconciled-uuid";

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      insert: () => ({
        select: () => ({
          single: async () => ({
            data: {
              id: serverUuid,
              mood: "blooming",
              text: "Joyful moment",
              created_at: new Date().toISOString(),
            },
            error: null,
          }),
        }),
      }),
    }));

    try {
      const entry = await addJournalEntry({
        mood: "blooming",
        text: "Joyful moment",
      });

      expect(entry?.id).toBe(serverUuid);

      // Verify exactly 1 entry exists in storage (client temp ID was reconciled to server ID)
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(1);
      expect(stored[0].id).toBe(serverUuid);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("5. Counting month journal days counts unique days accurately", () => {
    const now = new Date();
    const todayTs = now.getTime();
    const yesterdayTs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();

    const entries: JournalEntry[] = [
      { id: "1", createdAt: todayTs, dateLabel: "Today", mood: "calm", text: "Entry 1" },
      { id: "2", createdAt: todayTs, dateLabel: "Today", mood: "calm", text: "Entry 2 same day" },
      { id: "3", createdAt: yesterdayTs, dateLabel: "Yesterday", mood: "tender", text: "Entry 3" },
    ];

    expect(countCurrentMonthJournalDays(entries)).toBe(2);
  });
});
