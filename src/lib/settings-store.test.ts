import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  getSettings,
  saveSettings,
  clearLocalSettings,
  hydrateSettingsFromCloud,
  syncPendingSettingsToCloud,
  getPendingSettings,
  setPendingSettings,
  clearPendingSettings,
  DEFAULT_SETTINGS,
  type BloomSettings,
} from "./settings-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";

describe("Milestone B2 — Settings Conflict-Safe Hydration & Durable Sync", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  const testUserId = "user-settings-b2-test";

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
    clearLocalSettings(testUserId);
  });

  afterEach(() => {
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    clearLocalSettings(testUserId);
    globalThis.window = origWindow;
  });

  it("1. saves settings locally and marks pending when cloud write fails", async () => {
    // Failing cloud write
    supabase.from = (() => ({
      update: () => ({
        eq: async () => ({ error: { message: "Offline" } }),
      }),
    })) as unknown as typeof supabase.from;

    const updated: BloomSettings = {
      ...DEFAULT_SETTINGS,
      comfortMode: true,
      affirmationFrequency: "daily",
    };

    const res = await saveSettings(updated);
    expect(res.ok).toBe(false);

    // Local settings are updated immediately
    expect(getSettings().comfortMode).toBe(true);
    expect(getSettings().affirmationFrequency).toBe("daily");

    // Pending record is preserved in localStorage
    const pending = getPendingSettings(testUserId);
    expect(pending).not.toBeNull();
    expect(pending?.comfortMode).toBe(true);
    expect(pending?.affirmationFrequency).toBe("daily");
  });

  it("2. hydrateSettingsFromCloud never clobbers pending local settings with stale cloud data", async () => {
    // Local offline edit
    const pendingSettings: BloomSettings = {
      ...DEFAULT_SETTINGS,
      reducedMotion: true,
      privateMode: true,
    };
    setPendingSettings(testUserId, pendingSettings);
    saveSettings(pendingSettings);

    // Stale cloud data has default / opposite flags
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              settings: {
                comfortMode: false,
                reducedMotion: false,
                privateMode: false,
                affirmationFrequency: "rarely",
              },
            },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: async () => ({ error: { message: "Still offline" } }),
      }),
    })) as unknown as typeof supabase.from;

    await hydrateSettingsFromCloud();

    // Local settings MUST preserve the offline pending edits
    const current = getSettings();
    expect(current.reducedMotion).toBe(true);
    expect(current.privateMode).toBe(true);
  });

  it("3. syncPendingSettingsToCloud synchronizes pending settings and clears outbox", async () => {
    let cloudUpdatedPayload: Record<string, unknown> | null = null;

    supabase.from = (() => ({
      update: (payload: Record<string, unknown>) => ({
        eq: async () => {
          cloudUpdatedPayload = payload;
          return { error: null };
        },
      }),
    })) as unknown as typeof supabase.from;

    const pendingSettings: BloomSettings = {
      ...DEFAULT_SETTINGS,
      comfortMode: true,
      affirmationFrequency: "gentle",
    };
    setPendingSettings(testUserId, pendingSettings);

    expect(getPendingSettings(testUserId)).not.toBeNull();

    const synced = await syncPendingSettingsToCloud(testUserId);
    expect(synced.ok).toBe(true);
    expect(cloudUpdatedPayload).not.toBeNull();
    const payloadRecord = cloudUpdatedPayload as { settings: BloomSettings } | null;
    expect(payloadRecord?.settings.comfortMode).toBe(true);
    expect(payloadRecord?.settings.affirmationFrequency).toBe("gentle");

    // Pending record is cleared
    expect(getPendingSettings(testUserId)).toBeNull();
  });

  it("4. clearLocalSettings resets local cache while preserving durable pending settings across logout (Case H)", () => {
    setPendingSettings(testUserId, {
      ...DEFAULT_SETTINGS,
      comfortMode: true,
    });
    expect(getPendingSettings(testUserId)).not.toBeNull();

    clearLocalSettings(testUserId);

    // Active local cache is reset
    expect(getSettings().comfortMode).toBe(DEFAULT_SETTINGS.comfortMode);

    // Durable pending settings preserved
    expect(getPendingSettings(testUserId)).not.toBeNull();

    // Explicit purge clears outbox
    clearPendingSettings(testUserId);
    expect(getPendingSettings(testUserId)).toBeNull();
  });
});
