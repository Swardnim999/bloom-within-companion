import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  addJournalEntry,
  deleteJournalEntry,
  hydrateJournalFromCloud,
  clearLocalJournal,
  countCurrentMonthJournalDays,
  fetchOlderJournalEntries,
  getHasMoreJournalEntries,
  getIsLoadingOlderJournalEntries,
  getLoadOlderJournalError,
  getOldestJournalCursor,
  resetJournalPaginationState,
  JOURNAL_INITIAL_PAGE_SIZE,
  JOURNAL_PAGE_SIZE,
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

  /* ─── Milestone B1: Journal Keyset Pagination Tests ─────────────────── */

  it("6. initial hydration limits query to bounded 50 entries and reports hasMore correctly", async () => {
    let capturedLimit = 0;
    const fiftyCloudRows = Array.from({ length: 50 }).map((_, i) => ({
      id: `cloud-entry-${i}`,
      mood: "calm",
      text: `Moment ${i}`,
      created_at: new Date(Date.now() - i * 60000).toISOString(),
    }));

    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: () => ({
              limit: async (lim: number) => {
                capturedLimit = lim;
                return { data: fiftyCloudRows, error: null };
              },
            }),
            limit: async (lim: number) => {
              capturedLimit = lim;
              return { data: fiftyCloudRows, error: null };
            },
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();

      expect(capturedLimit).toBe(JOURNAL_INITIAL_PAGE_SIZE);
      expect(capturedLimit).toBe(50);
      expect(getHasMoreJournalEntries()).toBe(true);

      const cursor = getOldestJournalCursor();
      expect(cursor).not.toBeNull();
      expect(cursor?.id).toBe("cloud-entry-49");
      expect(cursor?.createdAt).toBe(fiftyCloudRows[49].created_at);

      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(50);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("7. initial hydration with fewer than 50 entries sets hasMore to false", async () => {
    const twentyRows = Array.from({ length: 20 }).map((_, i) => ({
      id: `cloud-short-${i}`,
      mood: "blooming",
      text: `Short page ${i}`,
      created_at: new Date(Date.now() - i * 60000).toISOString(),
    }));

    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({ data: twentyRows, error: null }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();

      expect(getHasMoreJournalEntries()).toBe(false);
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(20);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("8. fetchOlderJournalEntries uses compound keyset pagination and appends in order", async () => {
    // 1. Initial 50 entries
    const initialRows = Array.from({ length: 50 }).map((_, i) => ({
      id: `entry-${i}`,
      mood: "calm",
      text: `Moment ${i}`,
      created_at: new Date(Date.now() - i * 60000).toISOString(),
    }));

    // 2. Next page of 25 older entries
    const olderRows = Array.from({ length: 25 }).map((_, i) => ({
      id: `older-entry-${i}`,
      mood: "tender",
      text: `Older moment ${i}`,
      created_at: new Date(Date.now() - (50 + i) * 60000).toISOString(),
    }));

    let capturedOrFilter = "";
    const originalFrom = supabase.from;

    // Initial hydration
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({ data: initialRows, error: null }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getHasMoreJournalEntries()).toBe(true);

      // Now mock pagination call
      // @ts-expect-error mock
      supabase.from = mock(() => ({
        select: () => ({
          eq: () => ({
            or: (filterStr: string) => {
              capturedOrFilter = filterStr;
              return {
                order: () => ({
                  order: () => ({
                    limit: async () => ({ data: olderRows, error: null }),
                  }),
                  limit: async () => ({ data: olderRows, error: null }),
                }),
              };
            },
          }),
        }),
      }));

      const res = await fetchOlderJournalEntries(50);

      expect(res.loaded).toBe(25);
      expect(res.hasMore).toBe(false); // 25 < 50, so no more cloud rows
      expect(getHasMoreJournalEntries()).toBe(false);

      // Compound cursor filter must include created_at.lt AND (created_at.eq AND id.lt)
      expect(capturedOrFilter).toContain("created_at.lt.");
      expect(capturedOrFilter).toContain("created_at.eq.");
      expect(capturedOrFilter).toContain("id.lt.entry-49");

      // Verify stored entries now has 75 entries in newest-first order
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(75);
      expect(stored[0].id).toBe("entry-0");
      expect(stored[74].id).toBe("older-entry-24");
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("9. compound keyset pagination resolves timestamp collisions without skipping entries", async () => {
    const collidedTimestamp = new Date("2026-10-26T12:00:00.000Z").toISOString();

    // 49 newer entries + uuid-z as the 50th (oldest of page 1)
    const initialPage = [
      ...Array.from({ length: 49 }, (_, i) => ({
        id: `head-${i}`,
        mood: "calm",
        text: `Head ${i}`,
        created_at: new Date(new Date(collidedTimestamp).getTime() + (50 - i) * 60000).toISOString(),
      })),
      { id: "uuid-z", mood: "calm", text: "Entry Z", created_at: collidedTimestamp },
    ];
    // Next page has the sibling with same timestamp but smaller UUID
    const secondPage = [
      { id: "uuid-a", mood: "calm", text: "Entry A same timestamp", created_at: collidedTimestamp },
      { id: "uuid-older", mood: "reflective", text: "Older", created_at: new Date("2026-10-25T12:00:00.000Z").toISOString() },
    ];

    let capturedFilter = "";
    const originalFrom = supabase.from;

    // Set cursor manually to simulate end of page 1
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({ data: initialPage, error: null }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getHasMoreJournalEntries()).toBe(true);

      // Mock older fetch
      // @ts-expect-error mock
      supabase.from = mock(() => ({
        select: () => ({
          eq: () => ({
            or: (filterStr: string) => {
              capturedFilter = filterStr;
              return {
                order: () => ({
                  order: () => ({
                    limit: async () => ({ data: secondPage, error: null }),
                  }),
                  limit: async () => ({ data: secondPage, error: null }),
                }),
              };
            },
          }),
        }),
      }));

      const res = await fetchOlderJournalEntries(50);

      expect(res.loaded).toBe(2);
      expect(capturedFilter).toContain(`created_at.eq.${collidedTimestamp},id.lt.uuid-z`);

      // Both uuid-z and uuid-a are present in local store
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.some((e) => e.id === "uuid-z")).toBe(true);
      expect(stored.some((e) => e.id === "uuid-a")).toBe(true);
      expect(stored.some((e) => e.id === "uuid-older")).toBe(true);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("10. deduplicates entries by stable ID if cloud returns an already loaded entry", async () => {
    const initialRows = [
      ...Array.from({ length: 49 }, (_, i) => ({
        id: `head-${i}`,
        mood: "calm",
        text: `Head ${i}`,
        created_at: new Date(Date.now() - (49 - i) * 60000).toISOString(),
      })),
      { id: "entry-1", mood: "calm", text: "Entry 1", created_at: new Date(Date.now() - 1000).toISOString() },
    ];

    const duplicateRows = [
      { id: "entry-1", mood: "calm", text: "Entry 1 duplicate", created_at: new Date(Date.now() - 1000).toISOString() },
      { id: "entry-2", mood: "tender", text: "Entry 2 unique", created_at: new Date(Date.now() - 2000).toISOString() },
    ];

    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({ data: initialRows, error: null }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getHasMoreJournalEntries()).toBe(true);

      // @ts-expect-error mock
      supabase.from = mock(() => ({
        select: () => ({
          eq: () => ({
            or: () => ({
              order: () => ({
                order: () => ({
                  limit: async () => ({ data: duplicateRows, error: null }),
                }),
                limit: async () => ({ data: duplicateRows, error: null }),
              }),
            }),
          }),
        }),
      }));

      const res = await fetchOlderJournalEntries(50);

      // Only 1 new entry was loaded (entry-2); entry-1 was deduplicated
      expect(res.loaded).toBe(1);

      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(51);
      expect(stored.filter((e) => e.id === "entry-1").length).toBe(1);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("11. concurrent calls to fetchOlderJournalEntries do not duplicate requests or pages", async () => {
    let requestCount = 0;
    let resolvePaging: (val: unknown) => void = () => {};
    const pagingPromise = new Promise((resolve) => {
      resolvePaging = resolve;
    });

    const initialRows = Array.from({ length: 50 }, (_, i) => ({
      id: `entry-head-${i}`,
      mood: "calm",
      text: `Head ${i}`,
      created_at: new Date(Date.now() - i * 60000).toISOString(),
    }));

    const originalFrom = supabase.from;
    // Set up an active cursor first
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: initialRows,
              error: null,
            }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getHasMoreJournalEntries()).toBe(true);

      // Now mock pagination with slow promise
      // @ts-expect-error mock
      supabase.from = mock(() => ({
        select: () => ({
          eq: () => ({
            or: () => ({
              order: () => ({
                order: () => ({
                  limit: () => {
                    requestCount++;
                    return pagingPromise;
                  },
                }),
                limit: () => {
                  requestCount++;
                  return pagingPromise;
                },
              }),
            }),
          }),
        }),
      }));

      // Fire two concurrent calls
      const p1 = fetchOlderJournalEntries(50);
      const p2 = fetchOlderJournalEntries(50);

      expect(getIsLoadingOlderJournalEntries()).toBe(true);

      // Resolve the request
      resolvePaging({
        data: [
          { id: "entry-older-1", mood: "calm", text: "Older 1", created_at: new Date(Date.now() - 5000000).toISOString() },
        ],
        error: null,
      });

      const [res1, res2] = await Promise.all([p1, p2]);

      // Only one network request was fired!
      expect(requestCount).toBe(1);
      // The second call returned 0 loaded
      expect(res1.loaded + res2.loaded).toBe(1);
      expect(getIsLoadingOlderJournalEntries()).toBe(false);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("12. failed requests preserve loaded entries and cursor without clearing", async () => {
    const originalFrom = supabase.from;

    const initialRows = [
      ...Array.from({ length: 49 }, (_, i) => ({
        id: `head-${i}`,
        mood: "calm",
        text: `Head ${i}`,
        created_at: new Date(new Date("2026-10-26T12:00:00.000Z").getTime() + (50 - i) * 60000).toISOString(),
      })),
      { id: "entry-persisted", mood: "calm", text: "Kept", created_at: "2026-10-26T10:00:00.000Z" },
    ];

    // Hydrate initial entries
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: initialRows,
              error: null,
            }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getHasMoreJournalEntries()).toBe(true);
      const cursorBefore = getOldestJournalCursor();

      // Mock network failure on older fetch
      // @ts-expect-error mock
      supabase.from = mock(() => ({
        select: () => ({
          eq: () => ({
            or: () => ({
              order: () => ({
                order: () => ({
                  limit: async () => ({ data: null, error: new Error("Failed to fetch") }),
                }),
                limit: async () => ({ data: null, error: new Error("Failed to fetch") }),
              }),
            }),
          }),
        }),
      }));

      const res = await fetchOlderJournalEntries(50);

      // Failed call does not report false for hasMore so user can retry
      expect(res.loaded).toBe(0);
      expect(res.hasMore).toBe(true);
      expect(getLoadOlderJournalError()).toContain("offline");

      // Cursor was NOT advanced or erased
      expect(getOldestJournalCursor()).toEqual(cursorBefore);

      // Existing local entries are intact
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(50);
      expect(stored.some((e) => e.id === "entry-persisted")).toBe(true);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("13. account switch during in-flight older fetch aborts without committing to new user", async () => {
    let resolvePaging: (val: unknown) => void = () => {};
    const pagingPromise = new Promise((resolve) => {
      resolvePaging = resolve;
    });

    const initialRows = Array.from({ length: 50 }, (_, i) => ({
      id: `user-a-entry-${i}`,
      mood: "calm",
      text: `User A ${i}`,
      created_at: new Date(Date.now() - i * 60000).toISOString(),
    }));

    const originalFrom = supabase.from;
    // Set up User A cursor
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: initialRows,
              error: null,
            }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getHasMoreJournalEntries()).toBe(true);

      // @ts-expect-error mock
      supabase.from = mock(() => ({
        select: () => ({
          eq: () => ({
            or: () => ({
              order: () => ({
                order: () => ({
                  limit: () => pagingPromise,
                }),
                limit: () => pagingPromise,
              }),
            }),
          }),
        }),
      }));

      const pendingOlder = fetchOlderJournalEntries(50);

      // User switches to User B!
      setCachedUserId("user-b");
      // @ts-expect-error mock auth session
      supabase.auth.getSession = async () => ({
        data: { session: { user: { id: "user-b" } } },
        error: null,
      });

      // Clear local journal for User B
      clearLocalJournal();

      resolvePaging({
        data: [
          { id: "stale-user-a-older", mood: "calm", text: "User A older", created_at: new Date(Date.now() - 5000000).toISOString() },
        ],
        error: null,
      });

      const res = await pendingOlder;

      expect(res.loaded).toBe(0);

      // User B storage is completely empty — stale User A older entry was discarded!
      const stored = JSON.parse(storage[JOURNAL_STORAGE_KEY] || "[]") as JournalEntry[];
      expect(stored.length).toBe(0);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("14. clearLocalJournal resets pagination cursor, error, and hasMore state", async () => {
    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                { id: "e1", mood: "calm", text: "Text", created_at: new Date().toISOString() },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      expect(getOldestJournalCursor()).not.toBeNull();

      clearLocalJournal();

      expect(getOldestJournalCursor()).toBeNull();
      expect(getHasMoreJournalEntries()).toBe(false);
      expect(getIsLoadingOlderJournalEntries()).toBe(false);
      expect(getLoadOlderJournalError()).toBeNull();
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("15. newly created journal entry at top of list does not disrupt cursor or cause pagination gaps", async () => {
    const originalFrom = supabase.from;

    const initialCloudRow = {
      id: "initial-tail",
      mood: "calm",
      text: "Older cloud reflection",
      created_at: "2026-10-26T08:00:00.000Z",
    };

    // 1. Hydrate
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({ data: [initialCloudRow], error: null }),
          }),
        }),
      }),
    }));

    try {
      await hydrateJournalFromCloud();
      const cursorAfterHydrate = getOldestJournalCursor();
      expect(cursorAfterHydrate?.id).toBe("initial-tail");

      // 2. Add a new local entry at the top of the list
      // @ts-expect-error mock insert
      supabase.from = mock(() => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: {
                id: "server-top-entry",
                mood: "blooming",
                text: "Brand new reflection right now",
                created_at: new Date().toISOString(),
              },
              error: null,
            }),
          }),
        }),
      }));

      await addJournalEntry({
        mood: "blooming",
        text: "Brand new reflection right now",
      });

      // 3. Verify oldestJournalCursor is STILL unchanged!
      const cursorAfterAdd = getOldestJournalCursor();
      expect(cursorAfterAdd?.id).toBe("initial-tail");
      expect(cursorAfterAdd?.createdAt).toBe(initialCloudRow.created_at);
    } finally {
      supabase.from = originalFrom;
    }
  });

  it("16. aborts outbox and cloud write if account switches mid-addJournalEntry", async () => {
    setCachedUserId("user-a");

    let upsertCalls = 0;
    const originalFrom = supabase.from;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      upsert: () => {
        upsertCalls += 1;
        return {
          select: () => ({
            single: async () => ({ data: null, error: null }),
          }),
        };
      },
    }));

    // @ts-expect-error mock auth session switched to user-b
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: "user-b" } } },
      error: null,
    });

    try {
      const res = await addJournalEntry({
        mood: "calm",
        text: "Account A entry during switch",
      });

      expect(res).toBeNull();
      expect(upsertCalls).toBe(0);
      expect(storage["bloom.journal.pending_sync.user-b.v1"]).toBeUndefined();
    } finally {
      supabase.from = originalFrom;
    }
  });
});
