import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  handleAuthUserTransition,
  clearAllLocalUserData,
  getActiveStorageUserId,
  setActiveStorageUserId,
  ACTIVE_USER_STORAGE_KEY,
} from "./auth-session-cleanup";
import {
  getEntries,
  clearLocalJournal,
  hydrateJournalFromCloud,
  type JournalEntry,
} from "@/lib/journal-store";
import { getMoodFor, clearLocalMoods } from "@/lib/mood-store";
import { getSymptomsFor, clearLocalSymptoms } from "@/lib/symptoms-store";
import { readProfile, clearProfile, isOnboardingComplete } from "@/lib/profile-store";
import { clearLocalNourish, getNourishStorageKey } from "@/lib/nourish/nourish-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";

describe("Milestone N9 Step 6 — Multi-Session / Cross-User Privacy Isolation", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origGetSession: typeof supabase.auth.getSession;
  let origFrom: typeof supabase.from;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origGetSession = supabase.auth.getSession;
    origFrom = supabase.from;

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
  });

  afterEach(() => {
    supabase.auth.getSession = origGetSession;
    supabase.from = origFrom;
    setCachedUserId(null);
    clearAllLocalUserData();
    globalThis.window = origWindow;
  });

  it("1. same-user INITIAL_SESSION preserves local journal data", () => {
    // User A has an active session and unsynced local journal entries
    setActiveStorageUserId("user-alpha");
    setCachedUserId("user-alpha");

    const sampleEntry: JournalEntry = {
      id: "local-entry-1",
      createdAt: Date.now(),
      dateLabel: "Today",
      mood: "calm",
      text: "Unsynced offline reflection from user A",
    };
    storage["bloom.journal.entries.v1"] = JSON.stringify([sampleEntry]);

    // Initial session fires for the SAME user
    const result = handleAuthUserTransition("user-alpha");

    expect(result.isSwitch).toBe(false);
    expect(getActiveStorageUserId()).toBe("user-alpha");
    const entries = getEntries();
    expect(entries.length).toBe(1);
    expect(entries[0].id).toBe("local-entry-1");
    expect(entries[0].text).toBe("Unsynced offline reflection from user A");
  });

  it("2. same-user SIGNED_IN preserves local-first data", () => {
    setActiveStorageUserId("user-alpha");
    setCachedUserId("user-alpha");

    storage["bloom.mood.byDay.v1"] = JSON.stringify({ "2026-9-29": "radiant" });
    storage["bloom.symptoms.byDay.v1"] = JSON.stringify({ "2026-9-29": ["tender", "calm"] });

    // SIGNED_IN fires for the same user
    const result = handleAuthUserTransition("user-alpha");

    expect(result.isSwitch).toBe(false);
    expect(getMoodFor("2026-9-29")).toBe("radiant");
    expect(getSymptomsFor("2026-9-29")).toEqual(["tender", "calm"]);
  });

  it("3. user switch clears previous-user local data", () => {
    // Populate user A data across multiple stores
    setActiveStorageUserId("user-alpha");
    setCachedUserId("user-alpha");

    storage["bloom.journal.entries.v1"] = JSON.stringify([
      {
        id: "entry-a",
        createdAt: Date.now(),
        dateLabel: "Today",
        mood: "low",
        text: "User A private thought",
      },
    ]);
    storage["bloom.mood.byDay.v1"] = JSON.stringify({ "2026-9-29": "low" });
    storage["bloom.symptoms.byDay.v1"] = JSON.stringify({ "2026-9-29": ["cramps"] });
    storage["bloom-onboarding"] = JSON.stringify({ name: "Alice", goals: ["calm"] });
    storage["bloom-onboarding-complete"] = "1";
    storage[getNourishStorageKey("user-alpha")] = JSON.stringify({
      version: 1,
      preferences: { likedFoods: ["strawberries"] },
      plansByDate: {},
      swaps: [],
    });

    // Account switch: User B logs in
    const result = handleAuthUserTransition("user-beta");

    expect(result.isSwitch).toBe(true);
    expect(getActiveStorageUserId()).toBe("user-beta");

    // All User A local caches must be wiped
    expect(getEntries().length).toBe(0);
    expect(getMoodFor("2026-9-29")).toBeNull();
    expect(readProfile()).toEqual({ name: "", goals: [] });
    expect(isOnboardingComplete()).toBe(false);
    expect(storage[getNourishStorageKey("user-alpha")]).toBeUndefined();
  });

  it("4. signed-out state clears protected local data", () => {
    setActiveStorageUserId("user-alpha");
    setCachedUserId("user-alpha");

    storage["bloom.journal.entries.v1"] = JSON.stringify([
      { id: "entry-a", createdAt: Date.now(), dateLabel: "Today", mood: "calm", text: "Secret" },
    ]);
    storage["bloom.mood.byDay.v1"] = JSON.stringify({ "2026-9-29": "calm" });
    storage["bloom-onboarding-complete"] = "1";

    const result = handleAuthUserTransition(null);

    expect(result.isSwitch).toBe(false);
    expect(getActiveStorageUserId()).toBeNull();
    expect(getEntries().length).toBe(0);
    expect(getMoodFor("2026-9-29")).toBeNull();
    expect(isOnboardingComplete()).toBe(false);
  });

  it("5. User B hydration cannot merge User A's journal entries", async () => {
    // User A has an entry in local storage
    setActiveStorageUserId("user-alpha");
    storage["bloom.journal.entries.v1"] = JSON.stringify([
      {
        id: "user-a-entry",
        createdAt: 1000,
        dateLabel: "Sep 20",
        mood: "low",
        text: "User A journal",
      },
    ]);

    // Account switch to User B
    handleAuthUserTransition("user-beta");

    // Mock Supabase cloud entries for User B
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: "user-beta" } } },
      error: null,
    });
    setCachedUserId("user-beta");

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                {
                  id: "user-b-entry",
                  mood: "radiant",
                  text: "User B cloud reflection",
                  created_at: new Date(2000).toISOString(),
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }));

    // Hydrate for User B
    await hydrateJournalFromCloud();

    const finalEntries = getEntries();
    expect(finalEntries.length).toBe(1);
    expect(finalEntries[0].id).toBe("user-b-entry");
    expect(finalEntries[0].text).toBe("User B cloud reflection");
    // User A's entry was NOT merged into User B's state!
    expect(finalEntries.some((e) => e.id === "user-a-entry")).toBe(false);
  });

  it("6. rapid auth transitions cannot repopulate stale User A data", async () => {
    // User A starts hydration
    setActiveStorageUserId("user-alpha");
    setCachedUserId("user-alpha");

    let resolveUserAFetch: (val: unknown) => void = () => {};
    const userAFetchPromise = new Promise((resolve) => {
      resolveUserAFetch = resolve;
    });

    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: getActiveStorageUserId() ?? "unknown" } } },
      error: null,
    });

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => userAFetchPromise,
          }),
        }),
      }),
    }));

    // Start in-flight hydration for User A
    const pendingHydration = hydrateJournalFromCloud();

    // While fetch is pending, User A logs out and User B logs in!
    handleAuthUserTransition("user-beta");
    expect(getActiveStorageUserId()).toBe("user-beta");

    // Now User A's slow cloud response finally resolves
    resolveUserAFetch({
      data: [
        {
          id: "stale-user-a-entry",
          mood: "reflective",
          text: "Stale data for User A",
          created_at: new Date(1500).toISOString(),
        },
      ],
      error: null,
    });

    await pendingHydration;

    // The in-flight race check should have rejected User A's response because currentId !== userId
    const currentEntries = getEntries();
    expect(currentEntries.some((e) => e.id === "stale-user-a-entry")).toBe(false);
  });

  it("7. guest pre-registration onboarding state is not wiped on null auth event", () => {
    // Guest visits without prior login
    setActiveStorageUserId(null);
    setCachedUserId(null);

    storage["bloom-onboarding"] = JSON.stringify({ name: "Draft User", goals: ["energy"] });

    // Auth event with no user (e.g. initial guest session check)
    const result = handleAuthUserTransition(null);

    expect(result.isSwitch).toBe(false);
    // Draft onboarding state is preserved for pre-registration flow
    expect(storage["bloom-onboarding"]).toBeDefined();
    expect(JSON.parse(storage["bloom-onboarding"]).name).toBe("Draft User");
  });

  it("8. clearAllLocalUserData protects active session when called with outdated targetUserId", () => {
    // User B is actively logged in
    setActiveStorageUserId("user-beta");
    setCachedUserId("user-beta");

    storage["bloom.journal.entries.v1"] = JSON.stringify([
      {
        id: "entry-b",
        createdAt: Date.now(),
        dateLabel: "Today",
        mood: "calm",
        text: "User B text",
      },
    ]);
    storage[getNourishStorageKey("user-alpha")] = JSON.stringify({
      preferences: { likedFoods: ["apples"] },
    });

    // Out-of-order cleanup for user-alpha arrives
    clearAllLocalUserData("user-alpha");

    // User B's active session is NOT wiped
    expect(getActiveStorageUserId()).toBe("user-beta");
    expect(getEntries().length).toBe(1);
    expect(getEntries()[0].id).toBe("entry-b");
    // But user-alpha's scoped nourish cache was cleaned
    expect(storage[getNourishStorageKey("user-alpha")]).toBeUndefined();
  });

  it("9. legacy unscoped protected data + missing active marker + User B login => protected data cannot enter User B state", async () => {
    // Legacy local storage has unscoped protected data, but active marker is missing
    setActiveStorageUserId(null);
    setCachedUserId(null);

    storage["bloom.journal.entries.v1"] = JSON.stringify([
      {
        id: "legacy-entry-a",
        createdAt: 1000,
        dateLabel: "Sep 20",
        mood: "tender",
        text: "User A legacy reflection",
      },
    ]);
    storage["bloom.mood.byDay.v1"] = JSON.stringify({ "2026-9-29": "radiant" });
    storage["bloom.symptoms.byDay.v1"] = JSON.stringify({ "2026-9-29": ["cramps"] });
    storage["bloom.water.byDay.v1"] = JSON.stringify({ "2026-9-29": 5 });
    storage["bloom.notes.byDay.v1"] = JSON.stringify({ "2026-9-29": "Legacy note" });
    storage["bloom.onPeriod.byDay.v1"] = JSON.stringify({ "2026-9-29": true });
    storage["bloom.settings.v1"] = JSON.stringify({ affirmationFrequency: "never" });

    // User B authenticates
    const result = handleAuthUserTransition("user-beta");

    // Must detect unowned protected data and execute cleanup
    expect(result.isSwitch).toBe(true);
    expect(getActiveStorageUserId()).toBe("user-beta");
    expect(getEntries().length).toBe(0);
    expect(getMoodFor("2026-9-29")).toBeNull();
    expect(getSymptomsFor("2026-9-29")).toEqual([]);
    expect(storage["bloom.journal.entries.v1"]).toBeUndefined();
    expect(storage["bloom.notes.byDay.v1"]).toBeUndefined();
    expect(storage["bloom.water.byDay.v1"]).toBeUndefined();
    expect(storage["bloom.onPeriod.byDay.v1"]).toBeUndefined();

    // Verify User B hydration cannot resurrect User A's legacy entry
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: "user-beta" } } },
      error: null,
    });
    setCachedUserId("user-beta");

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                {
                  id: "user-b-entry",
                  mood: "calm",
                  text: "User B fresh cloud entry",
                  created_at: new Date(2000).toISOString(),
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }));

    await hydrateJournalFromCloud();

    const finalEntries = getEntries();
    expect(finalEntries.length).toBe(1);
    expect(finalEntries[0].id).toBe("user-b-entry");
    expect(finalEntries.some((e) => e.id === "legacy-entry-a")).toBe(false);
  });

  it("10. missing active marker + legitimate guest onboarding draft => onboarding draft remains available where appropriate", () => {
    // Guest goes through onboarding wizard before sign-up (only bloom-onboarding draft exists)
    setActiveStorageUserId(null);
    setCachedUserId(null);

    storage["bloom-onboarding"] = JSON.stringify({
      name: "Guest Clara",
      goals: ["calm", "cycle"],
    });
    // Ensure no protected user data stores are present
    expect(storage["bloom.journal.entries.v1"]).toBeUndefined();
    expect(storage["bloom.mood.byDay.v1"]).toBeUndefined();

    // User Clara signs in / registers
    const result = handleAuthUserTransition("user-clara");

    // Legitimate guest onboarding draft is strictly preserved
    expect(result.isSwitch).toBe(false);
    expect(getActiveStorageUserId()).toBe("user-clara");
    expect(storage["bloom-onboarding"]).toBeDefined();
    const profile = readProfile();
    expect(profile.name).toBe("Guest Clara");
    expect(profile.goals).toEqual(["calm", "cycle"]);
  });

  it("11. missing active marker + legacy session token for User A + User B login => clears User A data via lastKnownId mismatch", () => {
    setActiveStorageUserId(null);
    setCachedUserId("user-alpha"); // Legacy session token existed for user-alpha

    storage["bloom.journal.entries.v1"] = JSON.stringify([
      { id: "entry-a", createdAt: 1000, dateLabel: "Today", mood: "calm", text: "Alpha secret" },
    ]);

    // User B logs in
    const result = handleAuthUserTransition("user-beta");

    expect(result.isSwitch).toBe(true);
    expect(getActiveStorageUserId()).toBe("user-beta");
    expect(getEntries().length).toBe(0);
  });

  it("12. missing active marker + legacy session token for User A + User A returning => preserves User A local-first data", () => {
    setActiveStorageUserId(null);
    setCachedUserId("user-alpha"); // Pre-Step-6 active session for user-alpha

    storage["bloom.journal.entries.v1"] = JSON.stringify([
      { id: "entry-a", createdAt: 1000, dateLabel: "Today", mood: "calm", text: "Alpha unsynced" },
    ]);

    // User A launches app
    const result = handleAuthUserTransition("user-alpha");

    expect(result.isSwitch).toBe(false);
    expect(getActiveStorageUserId()).toBe("user-alpha");
    expect(getEntries().length).toBe(1);
    expect(getEntries()[0].id).toBe("entry-a");
  });
});
