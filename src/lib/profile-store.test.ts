import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  readProfile,
  saveProfile,
  clearProfile,
  hydrateProfileFromCloud,
  syncPendingProfileToCloud,
  isOnboardingComplete,
  markOnboardingComplete,
  getPendingProfile,
  setPendingProfile,
  clearPendingProfile,
  getPendingOnboarding,
  setPendingOnboarding,
  clearPendingOnboarding,
  type Profile,
} from "./profile-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";

describe("Milestone B2 — Profile Conflict-Safe Hydration & Durable Sync", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  const testUserId = "user-profile-b2-test";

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
      data: { session: { user: { id: testUserId } } },
      error: null,
    });

    setCachedUserId(testUserId);
    clearProfile(testUserId);
  });

  afterEach(() => {
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    clearProfile(testUserId);
    globalThis.window = origWindow;
  });

  it("1. saves profile locally and marks pending when cloud write fails", async () => {
    // Mock failing cloud write
    supabase.from = (() => ({
      upsert: async () => ({ error: { message: "Network connection lost" } }),
    })) as unknown as typeof supabase.from;

    const profile: Profile = {
      name: "Maya Offline",
      cycleLength: "28",
      periodLength: "5",
      goals: ["Cycle tracking"],
    };

    const res = await saveProfile(profile);
    expect(res.ok).toBe(false);

    // Profile is persisted locally
    const local = readProfile();
    expect(local.name).toBe("Maya Offline");

    // Pending record is durably saved in localStorage
    const pending = getPendingProfile(testUserId);
    expect(pending).not.toBeNull();
    expect(pending?.name).toBe("Maya Offline");
  });

  it("2. hydrateProfileFromCloud never clobbers pending local edits with stale cloud data", async () => {
    // Setup pending local edit
    const pendingProfile: Profile = {
      name: "Maya New Offline Edit",
      cycleLength: "30",
      periodLength: "6",
      goals: ["Better sleep"],
    };
    setPendingProfile(testUserId, pendingProfile);

    // Write it to local profile store
    saveProfile(pendingProfile);

    // Mock cloud returning older data
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              name: "Maya Stale Cloud Data",
              dob: null,
              last_period: null,
              cycle_length: "28",
              period_length: "5",
              goals: ["Old Goal"],
              reminders: null,
              is_onboarded: true,
            },
            error: null,
          }),
        }),
      }),
    })) as unknown as typeof supabase.from;

    await hydrateProfileFromCloud();

    // Local profile MUST retain the pending edit, NOT the stale cloud data
    const local = readProfile();
    expect(local.name).toBe("Maya New Offline Edit");
    expect(local.cycleLength).toBe("30");
  });

  it("3. syncPendingProfileToCloud synchronizes pending profile and clears outbox", async () => {
    let cloudUpsertedRow: Record<string, unknown> | null = null;

    supabase.from = (() => ({
      upsert: async (row: Record<string, unknown>) => {
        cloudUpsertedRow = row;
        return { error: null };
      },
    })) as unknown as typeof supabase.from;

    const pendingProfile: Profile = {
      name: "Reconnected Maya",
      cycleLength: "29",
      goals: ["Rest"],
    };
    setPendingProfile(testUserId, pendingProfile);

    expect(getPendingProfile(testUserId)).not.toBeNull();

    const synced = await syncPendingProfileToCloud(testUserId);
    expect(synced.ok).toBe(true);
    expect(cloudUpsertedRow).not.toBeNull();
    const rowRecord = cloudUpsertedRow as Record<string, unknown> | null;
    expect(rowRecord?.name).toBe("Reconnected Maya");

    // Pending record is removed upon success
    expect(getPendingProfile(testUserId)).toBeNull();
  });

  it("4. markOnboardingComplete persists pending onboarding and survives hydration", async () => {
    // Simulate offline completion
    supabase.from = (() => ({
      upsert: async () => ({ error: { message: "Offline" } }),
    })) as unknown as typeof supabase.from;

    await markOnboardingComplete();
    expect(isOnboardingComplete()).toBe(true);
    expect(getPendingOnboarding(testUserId)).toBe(true);

    // Stale cloud hydration returns is_onboarded: false
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              name: "Maya",
              is_onboarded: false,
            },
            error: null,
          }),
        }),
      }),
    })) as unknown as typeof supabase.from;

    await hydrateProfileFromCloud();

    // Local onboarding MUST remain true
    expect(isOnboardingComplete()).toBe(true);
  });

  it("5. clearProfile clears active local cache while preserving durable pending outbox across logout (Case H)", () => {
    setPendingProfile(testUserId, { name: "To Preserve", goals: [] });
    setPendingOnboarding(testUserId, true);

    expect(getPendingProfile(testUserId)).not.toBeNull();
    expect(getPendingOnboarding(testUserId)).toBe(true);

    clearProfile(testUserId);

    // Active local cache is reset
    expect(readProfile().name).toBe("");
    expect(isOnboardingComplete()).toBe(false);

    // User-scoped outbox is preserved for synchronization when user signs back in
    expect(getPendingProfile(testUserId)).not.toBeNull();
    expect(getPendingOnboarding(testUserId)).toBe(true);

    // Explicit purge functions clear the outbox
    clearPendingProfile(testUserId);
    clearPendingOnboarding(testUserId);
    expect(getPendingProfile(testUserId)).toBeNull();
    expect(getPendingOnboarding(testUserId)).toBeNull();
  });
});
