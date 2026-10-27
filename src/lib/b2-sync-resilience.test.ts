import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  addJournalEntry,
  deleteJournalEntry,
  hydrateJournalFromCloud,
  syncPendingJournalEntriesToCloud,
  getEntries,
  getPendingJournalEntries,
  getJournalTombstones,
  clearLocalJournal,
} from "./journal-store";
import {
  syncDailyLog,
  setNotesFor,
  setWaterFor,
  setOnPeriodFor,
  syncPendingDailyLogsToCloud,
  getPendingDailyLogs,
  getAllDailyNotes,
  getAllDailyWater,
  hydrateDailyLogsFromCloud,
  clearLocalDailyLogs,
} from "./daily-log-store";
import {
  setPreferences,
  updatePreferences,
  hydrateNourishFromCloud,
  getPreferences,
  clearLocalNourish,
  getPendingNourishRecord,
  syncPendingNourishToCloud,
} from "./nourish/nourish-store";
import {
  saveProfile,
  getPendingProfile,
  setPendingProfile,
  clearPendingProfile,
  clearProfile,
  readProfile,
} from "./profile-store";
import {
  saveSettings,
  getPendingSettings,
  clearPendingSettings,
  clearLocalSettings,
  DEFAULT_SETTINGS,
} from "./settings-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";
import { handleAuthUserTransition } from "@/lib/auth-session-cleanup";

describe("Milestone B2 — Sync Resilience, Outbox, Tombstones & Account Isolation", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  const userA = "user-sync-test-alpha";
  const userB = "user-sync-test-beta";

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origFrom = supabase.from;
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
      data: { session: { user: { id: userA } } },
      error: null,
    });

    setCachedUserId(userA);
    clearLocalJournal(userA);
    clearLocalDailyLogs(userA);
    clearLocalNourish(userA);
  });

  afterEach(() => {
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    clearLocalJournal(userA);
    clearLocalJournal(userB);
    clearLocalDailyLogs(userA);
    clearLocalDailyLogs(userB);
    clearLocalNourish(userA);
    clearLocalNourish(userB);
    globalThis.window = origWindow;
  });

  it("1. failed journal writes remain pending in durable outbox with stable clientEntryId", async () => {
    // Failing cloud write
    supabase.from = (() => ({
      upsert: async () => ({ error: { message: "Network offline" } }),
      insert: async () => ({ error: { message: "Network offline" } }),
    })) as unknown as typeof supabase.from;

    const entry = await addJournalEntry({
      mood: "calm",
      text: "My offline reflective journal entry",
    });
    expect(entry).not.toBeNull();
    if (!entry) throw new Error("Expected entry");
    expect(entry.text).toBe("My offline reflective journal entry");
    expect(entry.clientEntryId).toBeDefined();

    // The entry is in local active entries
    const localEntries = getEntries();
    expect(localEntries.length).toBe(1);
    expect(localEntries[0].clientEntryId).toBe(entry.clientEntryId);

    // The entry is preserved in the durable pending outbox
    const pending = getPendingJournalEntries(userA);
    expect(pending.length).toBe(1);
    expect(pending[0].clientEntryId).toBe(entry.clientEntryId);
    expect(pending[0].text).toBe("My offline reflective journal entry");
  });

  it("2. retrying journal writes reuses clientEntryId and does not create duplicates", async () => {
    let upsertCallCount = 0;
    let upsertedPayload: Record<string, unknown> | null = null;

    // First write fails
    supabase.from = (() => ({
      upsert: async () => {
        upsertCallCount++;
        return { error: { message: "Failed first attempt" } };
      },
    })) as unknown as typeof supabase.from;

    const entry = await addJournalEntry({ mood: "energized", text: "Entry to retry" });
    expect(entry).not.toBeNull();
    if (!entry) throw new Error("Expected entry");
    const stableClientId = entry.clientEntryId;
    expect(stableClientId).toBeDefined();

    // Now connection restored: mock succeeding upsert with select().single()
    supabase.from = (() => ({
      upsert: (payload: Record<string, unknown>) => {
        upsertCallCount++;
        upsertedPayload = payload;
        return {
          select: () => ({
            single: async () => ({
              data: {
                id: "server-assigned-uuid-123",
                user_id: userA,
                mood: payload.mood,
                text: payload.text,
                created_at: payload.created_at,
                client_entry_id: payload.client_entry_id,
              },
              error: null,
            }),
          }),
        };
      },
    })) as unknown as typeof supabase.from;

    const syncedCount = await syncPendingJournalEntriesToCloud(userA);
    expect(syncedCount).toBe(1);
    expect(upsertedPayload).not.toBeNull();
    const payloadRecord = upsertedPayload as Record<string, unknown> | null;
    expect(payloadRecord?.client_entry_id).toBe(stableClientId);

    // Local entry was reconciled with server-assigned UUID, keeping stable clientEntryId
    const entries = getEntries();
    expect(entries.length).toBe(1);
    expect(entries[0].id).toBe("server-assigned-uuid-123");
    expect(entries[0].clientEntryId).toBe(stableClientId);

    // Outbox is now empty
    expect(getPendingJournalEntries(userA).length).toBe(0);
  });

  it("3. offline journal deletion records durable tombstone and never resurrects on stale hydration", async () => {
    // Start with one synced entry
    storage["bloom.journal.entries.v1"] = JSON.stringify([
      {
        id: "server-id-to-delete",
        clientEntryId: "client-key-to-delete",
        createdAt: Date.now(),
        dateLabel: "Today",
        mood: "calm",
        text: "Delete me offline",
      },
    ]);

    // Deletion network call fails
    supabase.from = (() => ({
      delete: () => {
        const query: {
          eq: () => typeof query;
          or: () => typeof query;
          then: (resolve: (val: { error: { message: string } }) => void) => void;
        } = {
          eq: () => query,
          or: () => query,
          then: (resolve) => resolve({ error: { message: "Network unavailable" } }),
        };
        return query;
      },
    })) as unknown as typeof supabase.from;

    const delRes = await deleteJournalEntry("server-id-to-delete");
    expect(delRes.ok).toBe(false);

    // Locally, entry is hidden immediately!
    expect(getEntries().length).toBe(0);

    // Durable tombstone is preserved
    const tombstones = getJournalTombstones(userA);
    expect(tombstones.length).toBe(1);
    expect(tombstones[0].id).toBe("server-id-to-delete");
    expect(tombstones[0].clientEntryId).toBe("client-key-to-delete");

    // Stale cloud hydration returns the deleted entry while still offline
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                {
                  id: "server-id-to-delete",
                  user_id: userA,
                  mood: "calm",
                  text: "Delete me offline",
                  created_at: new Date().toISOString(),
                  client_entry_id: "client-key-to-delete",
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
      delete: () => {
        const p = Promise.resolve({ error: { message: "fetch failed" } }) as Promise<{
          error: { message: string };
        }> & {
          eq: () => typeof p;
          or: () => typeof p;
        };
        p.eq = () => p;
        p.or = () => p;
        return p;
      },
    })) as unknown as typeof supabase.from;

    await hydrateJournalFromCloud();

    // The deleted entry must NEVER be resurrected by stale cloud hydration!
    expect(getEntries().length).toBe(0);

    // Wait for background failed sync to settle and release mutex
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(getJournalTombstones(userA).length).toBe(1);

    // Now reconnection occurs: sync tombstones to cloud
    let cloudDeleted = false;
    supabase.from = (() => ({
      delete: () => {
        cloudDeleted = true;
        const p = Promise.resolve({ error: null }) as Promise<{ error: null }> & {
          eq: () => typeof p;
          or: () => typeof p;
        };
        p.eq = () => p;
        p.or = () => p;
        return p;
      },
    })) as unknown as typeof supabase.from;

    const count = await syncPendingJournalEntriesToCloud(userA);
    expect(cloudDeleted).toBe(true);
    expect(count).toBe(1);

    // Tombstone is removed after successful cloud deletion
    expect(getJournalTombstones(userA).length).toBe(0);
  });

  it("4. daily logs sync after network restoration and merge partial updates", async () => {
    // Failing cloud write
    supabase.from = (() => ({
      upsert: async () => ({ error: { message: "Offline" } }),
    })) as unknown as typeof supabase.from;

    // Use UI helpers setNotesFor and setWaterFor (without auto-sync), then await syncDailyLog
    setNotesFor("2026-10-27", "Feeling calm", false);
    setWaterFor("2026-10-27", 4, false);
    const res = await syncDailyLog("2026-10-27", { notes: "Feeling calm", water_glasses: 4 });
    expect(res.ok).toBe(false);

    // Preserved in local cache
    expect(getAllDailyNotes()["2026-10-27"]).toBe("Feeling calm");
    expect(getAllDailyWater()["2026-10-27"]).toBe(4);

    // Preserved in pending outbox
    const pending = getPendingDailyLogs(userA);
    expect(pending["2026-10-27"]).toBeDefined();
    expect(pending["2026-10-27"].partial.notes).toBe("Feeling calm");
    expect(pending["2026-10-27"].partial.water_glasses).toBe(4);

    // Now network succeeds
    let upsertedRow: Record<string, unknown> | null = null;
    supabase.from = (() => ({
      upsert: async (row: Record<string, unknown>) => {
        upsertedRow = row;
        return { error: null };
      },
    })) as unknown as typeof supabase.from;

    const synced = await syncPendingDailyLogsToCloud(userA);
    expect(synced).toBe(1);
    expect(upsertedRow).not.toBeNull();
    const rowRecord = upsertedRow as Record<string, unknown> | null;
    expect(rowRecord?.notes).toBe("Feeling calm");
    expect(rowRecord?.water_glasses).toBe(4);

    // Outbox is cleared
    expect(getPendingDailyLogs(userA)["2026-10-27"]).toBeUndefined();
  });

  it("5. partial daily log failures preserve remaining pending work", async () => {
    // Seed two days of offline logs
    const pendingState = {
      "2026-10-26": {
        dateKey: "2026-10-26",
        partial: { notes: "Day 1" },
        updatedAt: new Date().toISOString(),
      },
      "2026-10-27": {
        dateKey: "2026-10-27",
        partial: { notes: "Day 2" },
        updatedAt: new Date().toISOString(),
      },
    };
    storage[`bloom.daily_logs.pending_sync.${userA}.v1`] = JSON.stringify(pendingState);

    // Day 1 succeeds, Day 2 fails with network error
    let attempts = 0;
    supabase.from = (() => ({
      upsert: async (row: Record<string, unknown>) => {
        attempts++;
        if (row.log_date === "2026-10-26") {
          return { error: null };
        }
        return { error: { message: "Failed Day 2: fetch failed" } };
      },
    })) as unknown as typeof supabase.from;

    const synced = await syncPendingDailyLogsToCloud(userA);
    expect(synced).toBe(1);

    // Day 1 removed, Day 2 still pending
    const remaining = getPendingDailyLogs(userA);
    expect(remaining["2026-10-26"]).toBeUndefined();
    expect(remaining["2026-10-27"]).toBeDefined();
    expect(remaining["2026-10-27"].partial.notes).toBe("Day 2");
  });

  it("6. Nourish preferences survive stale cloud hydration when offline edits are pending", async () => {
    // Offline nourish update
    supabase.from = (() => ({
      upsert: async () => ({ error: { message: "Offline" } }),
    })) as unknown as typeof supabase.from;

    await updatePreferences({
      allergies: ["peanuts", "dairy"],
      wellnessGoal: "balanced_eating",
    });

    const pendingNourish = getPendingNourishRecord(userA);
    expect(pendingNourish).not.toBeNull();
    expect(pendingNourish?.preferences?.allergies).toContain("dairy");

    // Stale cloud hydration returns empty allergies
    supabase.from = ((table: string) => {
      if (table === "nourish_plans") {
        return {
          select: () => ({
            eq: () => ({
              gte: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                dietary_preference: null,
                cuisines: [],
                liked_foods: [],
                avoided_foods: [],
                allergies: [],
                cooking_time: null,
                wellness_goal: null,
                updated_at: new Date(Date.now() - 100000).toISOString(),
              },
              error: null,
            }),
          }),
        }),
      };
    }) as unknown as typeof supabase.from;

    await hydrateNourishFromCloud();

    // Local preferences must NOT be replaced with stale cloud data
    const current = getPreferences();
    expect(current.allergies).toContain("dairy");
    expect(current.allergies).toContain("peanuts");
  });

  it("7. User A's pending writes can never be uploaded into User B's account", async () => {
    // User A has pending daily logs and journal entries
    const pendingJournal = [
      {
        entry: {
          id: "entry-a",
          clientEntryId: "client-a-secret",
          createdAt: Date.now(),
          dateLabel: "Today",
          mood: "calm" as const,
          text: "User A sensitive health note",
        },
        retryCount: 0,
        createdAt: Date.now(),
      },
    ];
    storage[`bloom.journal.pending_sync.${userA}.v1`] = JSON.stringify(pendingJournal);

    // Switch to User B
    handleAuthUserTransition(userB);

    // Set auth session to User B
    // @ts-expect-error mock auth
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userB } } },
      error: null,
    });
    setCachedUserId(userB);

    let uploadedUserId: string | null = null;
    supabase.from = (() => ({
      upsert: async (row: Record<string, unknown>) => {
        uploadedUserId = row.user_id as string;
        return { error: null };
      },
    })) as unknown as typeof supabase.from;

    // Running pending sync for User B does NOT sync User A's pending writes
    const synced = await syncPendingJournalEntriesToCloud(userB);
    expect(synced).toBe(0);
    expect(uploadedUserId).toBeNull();
  });

  it("8. in-flight edit B is preserved when older request A succeeds (Case A)", async () => {
    let resolveFirstWrite: ((val: { error: null }) => void) | null = null;
    const writePromise = new Promise<{ error: null }>((resolve) => {
      resolveFirstWrite = resolve;
    });

    supabase.from = (() => ({
      upsert: async () => {
        return writePromise;
      },
    })) as unknown as typeof supabase.from;

    // Dispatch edit A (in flight)
    const savePromiseA = saveProfile({ name: "Alice Edit A", goals: ["energy"] });

    // Yield microtasks so saveProfile reaches the in-flight network call
    await new Promise((resolve) => setTimeout(resolve, 20));

    // While request A is in flight, user makes newer Edit B at a later timestamp
    const editBTimestamp = Date.now() + 50;
    setPendingProfile(userA, { name: "Alice Edit B", goals: ["focus"] }, editBTimestamp);

    // Verify outbox currently contains Edit B
    expect(getPendingProfile(userA)?.name).toBe("Alice Edit B");

    // Request A resolves successfully
    if (resolveFirstWrite) {
      (resolveFirstWrite as (v: { error: null }) => void)({ error: null });
    }
    const resultA = await savePromiseA;
    expect(resultA.ok).toBe(true);

    // Edit B MUST still remain pending in the outbox!
    const pendingAfter = getPendingProfile(userA);
    expect(pendingAfter).not.toBeNull();
    expect(pendingAfter?.name).toBe("Alice Edit B");
  });

  it("9. account switch during in-flight cloud write safely aborts without writing to new account (Case B)", async () => {
    let resolveWrite: ((val: { error: null }) => void) | null = null;
    const writeGate = new Promise<{ error: null }>((resolve) => {
      resolveWrite = resolve;
    });

    supabase.from = (() => ({
      upsert: async () => {
        return writeGate;
      },
    })) as unknown as typeof supabase.from;

    // User A starts pushing profile to cloud
    const inFlightPush = saveProfile({ name: "User A Confidential", goals: ["privacy"] });

    // User A logs out and User B logs in before the write completes
    handleAuthUserTransition(userB);
    // @ts-expect-error mock auth
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userB } } },
      error: null,
    });
    setCachedUserId(userB);

    // Release the network write
    if (resolveWrite) {
      (resolveWrite as (v: { error: null }) => void)({ error: null });
    }
    const result = await inFlightPush;

    // The in-flight push must either abort or fail auth check rather than writing under User B
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("auth");
    }

    // Local profile for User B must NOT be User A's data
    const userBProfile = readProfile();
    expect(userBProfile.name).not.toBe("User A Confidential");
  });

  it("10. logout preserves user-scoped pending outbox and re-login synchronizes it (Case H)", async () => {
    // Establish active User A session
    handleAuthUserTransition(userA);

    // User A writes a daily log and journal entry offline
    supabase.from = (() => ({
      upsert: async () => ({ error: { message: "Offline" } }),
    })) as unknown as typeof supabase.from;

    const jEntry = await addJournalEntry({ mood: "calm", text: "Offline note to survive logout" });
    expect(jEntry).not.toBeNull();
    await syncDailyLog("2026-10-27", { notes: "Offline daily log to survive logout" });

    // Verify outboxes have User A's items
    expect(getPendingJournalEntries(userA).length).toBe(1);
    expect(getPendingDailyLogs(userA)["2026-10-27"]).toBeDefined();

    // User signs out
    handleAuthUserTransition(null);
    supabase.auth.getSession = (async () => ({
      data: { session: null },
      error: null,
    })) as unknown as typeof supabase.auth.getSession;
    setCachedUserId(null);

    // Active local caches are cleared
    expect(getEntries().length).toBe(0);
    expect(getAllDailyNotes()["2026-10-27"]).toBeUndefined();

    // But User A's user-scoped durable outbox is strictly preserved in storage!
    expect(getPendingJournalEntries(userA).length).toBe(1);
    expect(getPendingDailyLogs(userA)["2026-10-27"]).toBeDefined();

    // User A logs back in
    handleAuthUserTransition(userA);
    // @ts-expect-error mock auth
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userA } } },
      error: null,
    });
    setCachedUserId(userA);

    // Cloud connection restored
    const syncedJournalEntries: Record<string, unknown>[] = [];
    const syncedDailyLogs: Record<string, unknown>[] = [];
    supabase.from = ((table: string) => {
      if (table === "journal_entries") {
        return {
          upsert: (payload: Record<string, unknown>) => {
            syncedJournalEntries.push(payload);
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: "server-j-1",
                    user_id: userA,
                    mood: payload.mood,
                    text: payload.text,
                    created_at: payload.created_at,
                    client_entry_id: payload.client_entry_id,
                  },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      if (table === "daily_logs") {
        return {
          upsert: async (payload: Record<string, unknown>) => {
            syncedDailyLogs.push(payload);
            return { error: null };
          },
        };
      }
      return {};
    }) as unknown as typeof supabase.from;

    const jCount = await syncPendingJournalEntriesToCloud(userA);
    const dCount = await syncPendingDailyLogsToCloud(userA);

    expect(jCount).toBe(1);
    expect(dCount).toBe(1);
    expect(syncedJournalEntries.length).toBe(1);
    expect(syncedDailyLogs.length).toBe(1);

    // User A's outboxes are now cleanly drained
    expect(getPendingJournalEntries(userA).length).toBe(0);
    expect(getPendingDailyLogs(userA)["2026-10-27"]).toBeUndefined();
  });

  it("11. localStorage quota exception on journal insert preserves valid state and reports failure", async () => {
    // Fill or mock localStorage.setItem to throw QuotaExceededError for entries
    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = (key: string, val: string) => {
      if (key === "bloom.journal.entries.v1" || key.startsWith("bloom.journal.pending_sync")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const entry = await addJournalEntry({ mood: "calm", text: "Entry that exceeds quota" });
      expect(entry).toBeNull();

      // Ensure local entries remain unchanged
      expect(getEntries().length).toBe(0);

      // Ensure pending outbox did not proceed as though safely queued
      expect(getPendingJournalEntries(userA).length).toBe(0);
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });

  it("12. localStorage quota exception on journal tombstone prevents un-tombstoned local deletion", async () => {
    // Seed one local entry
    storage["bloom.journal.entries.v1"] = JSON.stringify([
      {
        id: "entry-pre-quota",
        clientEntryId: "client-pre-quota",
        createdAt: Date.now(),
        dateLabel: "Today",
        mood: "tender",
        text: "Must not be deleted if tombstone fails",
      },
    ]);

    // Mock tombstone storage throwing QuotaExceededError
    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = (key: string, val: string) => {
      if (key.startsWith("bloom.journal.tombstones")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const delResult = await deleteJournalEntry("entry-pre-quota");
      expect(delResult.ok).toBe(false);
      if (!delResult.ok) {
        expect(delResult.reason).toBe("error");
      }

      // Crucial: The entry must NOT be deleted locally if its tombstone cannot be saved,
      // preventing silent resurrection on subsequent cloud hydration!
      const remaining = getEntries();
      expect(remaining.length).toBe(1);
      expect(remaining[0].id).toBe("entry-pre-quota");
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });

  it("13. localStorage quota exception on daily log returns failure and does not queue", async () => {
    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = (key: string, val: string) => {
      if (key.startsWith("bloom.daily_logs.pending_sync")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const res = await syncDailyLog("2026-10-27", { notes: "Quota exceeded note" });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("error");
      }
      expect(getPendingDailyLogs(userA)["2026-10-27"]).toBeUndefined();
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });

  it("14. localStorage quota exception on profile save rolls back and returns failure", async () => {
    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = (key: string, val: string) => {
      if (key.startsWith("bloom.profile.pending_sync")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const res = await saveProfile({ name: "Cannot Save Profile", goals: ["energy"] });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("error");
      }
      expect(getPendingProfile(userA)).toBeNull();
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });

  it("15. localStorage quota exception on settings save rolls back and returns failure", async () => {
    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = (key: string, val: string) => {
      if (key.startsWith("bloom.settings.pending_sync")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const res = await saveSettings({ ...DEFAULT_SETTINGS, comfortMode: true });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason).toBe("error");
      }
      expect(getPendingSettings(userA)).toBeNull();
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });

  it("16. localStorage quota exception on nourish preference save reverts inMemoryFallback, reports failure, and preserves previous preferences", async () => {
    // 1. Establish valid previous preferences
    const initialPrefs = updatePreferences(
      { dietaryPreference: "vegetarian", cuisines: ["indian"], allergies: ["dairy"] },
      userA,
    );
    expect(getPreferences(userA).dietaryPreference).toBe("vegetarian");
    expect(initialPrefs.dietaryPreference).toBe("vegetarian");

    const origSetItem = window.localStorage.setItem;

    // Subtest A: Quota exception when writing to bloom.nourish.*
    window.localStorage.setItem = (key: string, val: string) => {
      if (key.startsWith("bloom.nourish.")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const res = updatePreferences({ dietaryPreference: "vegan", cuisines: ["asian"] }, userA);
      // Returns previous preferences, NOT the failed mutation
      expect(res.dietaryPreference).toBe("vegetarian");
      expect(res.cuisines).toEqual(["indian"]);

      // getPreferences still returns valid previous state
      const current = getPreferences(userA);
      expect(current.dietaryPreference).toBe("vegetarian");
      expect(current.cuisines).toEqual(["indian"]);
    } finally {
      window.localStorage.setItem = origSetItem;
    }

    // Subtest B: Quota exception when writing to pending outbox (bloom.nourish.pending_sync.*)
    window.localStorage.setItem = (key: string, val: string) => {
      if (key.startsWith("bloom.nourish.pending_sync.")) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      origSetItem.call(window.localStorage, key, val);
    };

    try {
      const res = updatePreferences({ dietaryPreference: "vegan" }, userA);
      // Rolled back because outbox couldn't be durably recorded
      expect(res.dietaryPreference).toBe("vegetarian");
      expect(getPreferences(userA).dietaryPreference).toBe("vegetarian");
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });

  it("17. localStorage quota exception on legacy daily-log helpers (setNotesFor, setWaterFor, setOnPeriodFor) returns false and prevents false success", () => {
    // 1. Establish valid existing notes, water, and period
    setNotesFor("2026-10-27", "Morning reflection", false);
    setWaterFor("2026-10-27", 4, false);
    setOnPeriodFor("2026-10-27", true, false);

    expect(getAllDailyNotes()["2026-10-27"]).toBe("Morning reflection");
    expect(getAllDailyWater()["2026-10-27"]).toBe(4);

    const origSetItem = window.localStorage.setItem;
    window.localStorage.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };

    try {
      // 2. Attempt updates under quota exhaustion
      const noteOk = setNotesFor("2026-10-27", "This note should fail to persist", false);
      expect(noteOk).toBe(false);
      expect(getAllDailyNotes()["2026-10-27"]).toBe("Morning reflection");

      const waterOk = setWaterFor("2026-10-27", 10, false);
      expect(waterOk).toBe(false);
      expect(getAllDailyWater()["2026-10-27"]).toBe(4);

      const periodOk = setOnPeriodFor("2026-10-27", false, false);
      expect(periodOk).toBe(false);
    } finally {
      window.localStorage.setItem = origSetItem;
    }
  });
});
