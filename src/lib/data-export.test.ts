import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  createBloomArchive,
  downloadBloomArchive,
  getDailyLogsForExport,
  resolveActiveUserId,
  type BloomArchiveData,
} from "./data-export";
import { saveProfile, clearProfile } from "@/lib/profile-store";
import { saveSettings, getSettings, DEFAULT_SETTINGS } from "@/lib/settings-store";
import { addJournalEntry, clearLocalJournal } from "@/lib/journal-store";
import { setMoodFor, clearLocalMoods } from "@/lib/mood-store";
import { setSymptomsFor, clearLocalSymptoms } from "@/lib/symptoms-store";
import {
  setNotesFor,
  setOnPeriodFor,
  setWaterFor,
  clearLocalDailyLogs,
} from "@/lib/daily-log-store";
import {
  recordMoveSession,
  clearLocalMoveSessions,
  getMovementSessionsForExport,
} from "@/lib/move/move-session-store";
import {
  setPreferences,
  setTodayPlan,
  recordMealSwap,
  clearLocalNourish,
  DEFAULT_NOURISH_PREFERENCES,
  type MealPlanItem,
} from "@/lib/nourish/nourish-store";
import { setCachedUserId, clearLastKnownUserId } from "@/lib/session";
import { setActiveStorageUserId } from "@/lib/auth-session-cleanup";

describe("Milestone D1 — Comprehensive Data Export & Archive Synchronization", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origDocument: typeof globalThis.document;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origDocument = globalThis.document;
    setCachedUserId(null);
    clearLastKnownUserId();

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

    // Reset stores
    clearProfile();
    clearLocalJournal();
    clearLocalDailyLogs();
    clearLocalMoods();
    clearLocalSymptoms();
    clearLocalMoveSessions();
    clearLocalNourish();
  });

  afterEach(() => {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    setCachedUserId(null);
    clearLastKnownUserId();
  });

  /* ─── 1. Empty / New Account Behavior ────────────────────────────────── */

  it("1. exports a safe, predictable empty archive for a brand new account", () => {
    const archive = createBloomArchive();

    expect(archive.schemaVersion).toBe("2.0");
    expect(archive.exportedAt).toBeDefined();
    expect(Number.isNaN(new Date(archive.exportedAt).getTime())).toBe(false);

    // Profile defaults
    expect(archive.profile.name).toBe("");
    expect(archive.profile.goals).toEqual([]);

    // Settings defaults
    expect(archive.settings).toEqual(DEFAULT_SETTINGS);

    // Journal defaults
    expect(archive.journalEntries).toEqual([]);

    // Daily logs defaults
    expect(archive.dailyLogs.mood).toEqual({});
    expect(archive.dailyLogs.symptoms).toEqual({});
    expect(archive.dailyLogs.notes).toEqual({});
    expect(archive.dailyLogs.onPeriod).toEqual({});
    expect(archive.dailyLogs.water).toEqual({});
    expect(archive.dailyLogs.byDate).toEqual({});
    expect(archive.dailyLogs["bloom.mood.byDay.v1"]).toEqual({});

    // Movement defaults
    expect(archive.movementSessions).toEqual([]);

    // Nourish defaults
    expect(archive.nourish.preferences).toEqual(DEFAULT_NOURISH_PREFERENCES);
    expect(archive.nourish.plans.byDate).toEqual({});
    expect(archive.nourish.plans.history).toEqual([]);
    expect(archive.nourish.plans.swaps).toEqual([]);
    expect(archive.nourish.swaps).toEqual([]);
  });

  /* ─── 2. Full Archive with Populated Stores ───────────────────────────── */

  it("2. exports complete, high-fidelity data across all domains when populated", async () => {
    // 1. Profile
    await saveProfile({
      name: "Aria",
      cycleLength: "29",
      periodLength: "5 days",
      goals: ["Track my cycle", "Gentle movement"],
    });

    // 2. Settings
    await saveSettings({
      ...DEFAULT_SETTINGS,
      comfortMode: true,
      reducedMotion: true,
      privateMode: true,
    });

    // 3. Journal
    await addJournalEntry({
      text: "Morning sun on the floor. Feeling rested and held.",
      mood: "calm",
    });

    // 4. Daily Logs across multiple days
    setMoodFor("2026-10-25", "radiant", false);
    setSymptomsFor("2026-10-25", ["tender breasts", "gentle energy"], false);
    setNotesFor("2026-10-25", "Warm tea in the afternoon", false);
    setOnPeriodFor("2026-10-25", true, false);
    setWaterFor("2026-10-25", 7, false);

    setMoodFor("2026-10-26", "calm", false);
    setSymptomsFor("2026-10-26", ["grounded"], false);
    setNotesFor("2026-10-26", "Soft morning stretch", false);
    setOnPeriodFor("2026-10-26", false, false);
    setWaterFor("2026-10-26", 5, false);

    // 5. Movement sessions
    recordMoveSession({
      activityId: "gentle-morning-yoga",
      activityName: "Gentle Morning Flow",
      category: "yoga",
      durationSeconds: 900,
      dateKey: "2026-10-25",
    });

    recordMoveSession({
      activityId: "evening-restorative",
      activityName: "Evening Restorative Stretch",
      category: "mobility",
      durationSeconds: 600,
      dateKey: "2026-10-26",
    });

    // 6. Nourish preferences & plan
    setPreferences({
      dietaryPreference: "vegetarian",
      cuisines: ["indian", "continental"],
      likedFoods: ["oats", "almonds", "warm soup"],
      avoidedFoods: ["spicy peppers"],
      allergies: ["peanuts"],
      cookingTime: "quick",
      wellnessGoal: "more_energy",
    });

    const testBreakfast: MealPlanItem = {
      id: "meal-oats-1",
      mealType: "breakfast",
      name: "Warm Golden Oats",
      description: "Creamy rolled oats with cinnamon and flaxseed",
      ingredients: ["oats", "almond milk", "cinnamon"],
      preparationTimeMinutes: 10,
      createdAt: "2026-10-26T07:30:00.000Z",
    };

    setTodayPlan({
      date: "2026-10-26",
      breakfast: testBreakfast,
      lunch: null,
      snack: null,
      dinner: null,
    });

    const replacementMeal: MealPlanItem = {
      id: "meal-smoothie-2",
      mealType: "snack",
      name: "Berry Glow Smoothie",
      description: "Hydrating antioxidant blend",
      ingredients: ["blueberries", "coconut water"],
      createdAt: "2026-10-26T15:00:00.000Z",
    };

    recordMealSwap({
      date: "2026-10-26",
      mealType: "snack",
      originalMeal: null,
      replacedWith: replacementMeal,
      reason: "Wanted something cool",
    });

    // Build archive
    const archive = createBloomArchive();

    // Verify root metadata
    expect(archive.schemaVersion).toBe("2.0");
    expect(typeof archive.exportedAt).toBe("string");

    // Verify Profile
    expect(archive.profile.name).toBe("Aria");
    expect(archive.profile.goals).toContain("Gentle movement");
    expect(archive.profile.cycleLength).toBe("29");

    // Verify Settings
    expect(archive.settings.comfortMode).toBe(true);
    expect(archive.settings.reducedMotion).toBe(true);
    expect(archive.settings.privateMode).toBe(true);

    // Verify Journal
    expect(archive.journalEntries.length).toBe(1);
    expect(archive.journalEntries[0].text).toContain("Morning sun on the floor");
    expect(archive.journalEntries[0].mood).toBe("calm");

    // Verify Daily Logs
    expect(archive.dailyLogs.mood["2026-10-25"]).toBe("radiant");
    expect(archive.dailyLogs.symptoms["2026-10-25"]).toEqual([
      "tender breasts",
      "gentle energy",
      "gentle movement",
    ]);
    expect(archive.dailyLogs.notes["2026-10-25"]).toBe("Warm tea in the afternoon");
    expect(archive.dailyLogs.onPeriod["2026-10-25"]).toBe(true);
    expect(archive.dailyLogs.water["2026-10-25"]).toBe(7);

    // Verify aggregated byDate structure
    expect(archive.dailyLogs.byDate["2026-10-25"]).toEqual({
      dateKey: "2026-10-25",
      mood: "radiant",
      symptoms: ["tender breasts", "gentle energy", "gentle movement"],
      notes: "Warm tea in the afternoon",
      onPeriod: true,
      waterGlasses: 7,
    });
    expect(archive.dailyLogs.byDate["2026-10-26"].notes).toBe("Soft morning stretch");

    // Verify legacy v1 back-compat keys in dailyLogs
    expect(archive.dailyLogs["bloom.mood.byDay.v1"]["2026-10-25"]).toBe("radiant");
    expect(archive.dailyLogs["bloom.water.byDay.v1"]["2026-10-26"]).toBe(5);

    // Verify Movement Sessions
    expect(archive.movementSessions.length).toBe(2);
    const activityNames = archive.movementSessions.map((s) => s.activityName);
    expect(activityNames).toContain("Gentle Morning Flow");
    expect(activityNames).toContain("Evening Restorative Stretch");

    // Verify Nourish Preferences
    expect(archive.nourish.preferences.dietaryPreference).toBe("vegetarian");
    expect(archive.nourish.preferences.allergies).toEqual(["peanuts"]);
    expect(archive.nourish.preferences.wellnessGoal).toBe("more_energy");

    // Verify Nourish Plans & Swaps
    expect(archive.nourish.plans.byDate["2026-10-26"]).toBeDefined();
    expect(archive.nourish.plans.byDate["2026-10-26"].breakfast?.name).toBe("Warm Golden Oats");
    expect(archive.nourish.plans.swaps.length).toBe(1);
    expect(archive.nourish.plans.swaps[0].replacedWith.name).toBe("Berry Glow Smoothie");
    expect(archive.nourish.plans.byDate["2026-10-26"].swaps.length).toBe(1);
    expect(archive.nourish.swaps.length).toBe(1);
  });

  /* ─── 3. User-Scoped Data Retrieval ──────────────────────────────────── */

  it("3. respects the active user session and isolates user-scoped records", () => {
    const userId1 = "user-bloom-aria";
    const userId2 = "user-bloom-clara";

    // Populate user 1 nourish state
    setPreferences(
      {
        dietaryPreference: "vegan",
        cuisines: ["asian"],
        likedFoods: ["tofu", "edamame"],
        avoidedFoods: [],
        allergies: ["sesame"],
        cookingTime: "normal",
        wellnessGoal: "balanced_eating",
      },
      userId1,
    );

    // Populate user 2 nourish state
    setPreferences(
      {
        dietaryPreference: "non_vegetarian",
        cuisines: ["continental"],
        likedFoods: ["salmon"],
        avoidedFoods: ["mushrooms"],
        allergies: [],
        cookingTime: "unhurried",
        wellnessGoal: "fitness_support",
      },
      userId2,
    );

    // User 1 active
    setCachedUserId(userId1);
    const archiveUser1 = createBloomArchive();
    expect(archiveUser1.nourish.preferences.dietaryPreference).toBe("vegan");
    expect(archiveUser1.nourish.preferences.allergies).toEqual(["sesame"]);

    // User 2 active
    setCachedUserId(userId2);
    const archiveUser2 = createBloomArchive();
    expect(archiveUser2.nourish.preferences.dietaryPreference).toBe("non_vegetarian");
    expect(archiveUser2.nourish.preferences.likedFoods).toEqual(["salmon"]);

    // Explicit userId parameter overrides cache
    const explicitArchive = createBloomArchive(userId1);
    expect(explicitArchive.nourish.preferences.dietaryPreference).toBe("vegan");
  });

  /* ─── 4. Movement Session Cross-Account Filtering ─────────────────────── */

  it("4. excludes movement sessions belonging to other users", () => {
    const activeUserId = "user-alpha";

    recordMoveSession({
      activityId: "alpha-flow",
      activityName: "Alpha Flow",
      durationSeconds: 300,
      userId: activeUserId,
    });

    recordMoveSession({
      activityId: "beta-flow",
      activityName: "Beta Flow",
      durationSeconds: 400,
      userId: "user-beta",
    });

    recordMoveSession({
      activityId: "unowned-flow",
      activityName: "Unowned Flow",
      durationSeconds: 500,
      // no userId (legacy/offline session)
    });

    setCachedUserId(activeUserId);
    const sessions = getMovementSessionsForExport(activeUserId);

    // Alpha flow and unowned flow are included; Beta flow is excluded
    expect(sessions.some((s) => s.activityName === "Alpha Flow")).toBe(true);
    expect(sessions.some((s) => s.activityName === "Unowned Flow")).toBe(true);
    expect(sessions.some((s) => s.activityName === "Beta Flow")).toBe(false);

    const archive = createBloomArchive(activeUserId);
    expect(archive.movementSessions.some((s) => s.activityName === "Beta Flow")).toBe(false);
  });

  /* ─── 5. Secret and Token Exclusion ──────────────────────────────────── */

  it("5. strictly excludes auth tokens, secrets, and credentials from the archive", () => {
    // Inject auth tokens into localStorage
    storage["sb-project-ref-auth-token"] = JSON.stringify({
      access_token: "secret-access-token-xyz",
      refresh_token: "secret-refresh-token-abc",
      user: { id: "test-user-id" },
    });
    storage["supabase.auth.token"] = "raw-supabase-secret";
    storage["gemini_api_key"] = "AIzaSySecretApiKey";

    const archive = createBloomArchive();
    const serialized = JSON.stringify(archive);

    expect(serialized).not.toContain("secret-access-token-xyz");
    expect(serialized).not.toContain("secret-refresh-token-abc");
    expect(serialized).not.toContain("raw-supabase-secret");
    expect(serialized).not.toContain("AIzaSySecretApiKey");
  });

  /* ─── 6. JSON Roundtrip and Schema Integrity ─────────────────────────── */

  it("6. cleanly serializes to valid JSON and parses back with complete integrity", () => {
    setMoodFor("2026-10-26", "tender", false);
    setWaterFor("2026-10-26", 6, false);

    const archive = createBloomArchive();
    const serialized = JSON.stringify(archive);
    const parsed = JSON.parse(serialized) as BloomArchiveData;

    expect(parsed.schemaVersion).toBe("2.0");
    expect(parsed.dailyLogs.mood["2026-10-26"]).toBe("tender");
    expect(parsed.dailyLogs.water["2026-10-26"]).toBe(6);
    expect(parsed.nourish).toBeDefined();
    expect(parsed.movementSessions).toBeDefined();
  });

  /* ─── 7. Browser Download Invocation & URL Revocation ─────────────────── */

  it("7. creates a Blob, triggers download, and revokes object URL cleanly", () => {
    let createdBlob: Blob | null = null;
    let createdUrl: string | null = null;
    let revokedUrl: string | null = null;
    let clicked = false;
    let removedChild = false;

    const origCreateObjectURL = globalThis.URL.createObjectURL;
    const origRevokeObjectURL = globalThis.URL.revokeObjectURL;

    globalThis.URL.createObjectURL = ((blob: Blob | MediaSource) => {
      createdBlob = blob as Blob;
      createdUrl = "blob:http://localhost/mock-uuid-123";
      return createdUrl;
    }) as unknown as typeof globalThis.URL.createObjectURL;

    globalThis.URL.revokeObjectURL = ((url: string) => {
      revokedUrl = url;
    }) as unknown as typeof globalThis.URL.revokeObjectURL;

    const mockAnchor = {
      href: "",
      download: "",
      click: () => {
        clicked = true;
      },
      remove: () => {
        removedChild = true;
      },
    };

    globalThis.document = {
      createElement: ((tag: string) => {
        if (tag === "a") return mockAnchor;
        return {};
      }) as unknown as typeof document.createElement,
      body: {
        appendChild: ((el: unknown) => {
          return el;
        }) as unknown as typeof document.body.appendChild,
      },
    } as unknown as Document;

    const result = downloadBloomArchive();

    expect(result).toBe(true);
    expect(createdBlob).not.toBeNull();
    const typedBlob = createdBlob as Blob | null;
    expect(typedBlob?.type).toContain("application/json");
    expect(createdUrl).toBe("blob:http://localhost/mock-uuid-123");
    expect(revokedUrl).toBe("blob:http://localhost/mock-uuid-123");
    expect(mockAnchor.download.startsWith("bloom-within-archive-")).toBe(true);
    expect(mockAnchor.download.endsWith(".json")).toBe(true);
    expect(clicked).toBe(true);
    expect(removedChild).toBe(true);

    globalThis.URL.createObjectURL = origCreateObjectURL;
    globalThis.URL.revokeObjectURL = origRevokeObjectURL;
  });

  /* ─── 8. Graceful Error Handling ─────────────────────────────────────── */

  it("8. handles SSR / missing window gracefully without throwing", () => {
    // @ts-expect-error simulate SSR
    globalThis.window = undefined;
    // @ts-expect-error simulate SSR
    globalThis.document = undefined;

    const result = downloadBloomArchive();
    expect(result).toBe(false);
  });

  it("9. catches DOM / Blob errors and returns false instead of crashing", () => {
    const origCreateObjectURL = globalThis.URL.createObjectURL;
    globalThis.URL.createObjectURL = (() => {
      throw new Error("QuotaExceededError or security policy violation");
    }) as unknown as typeof globalThis.URL.createObjectURL;

    globalThis.document = {
      createElement: (() => ({})) as unknown as typeof document.createElement,
      body: { appendChild: (() => {}) as unknown as typeof document.body.appendChild },
    } as unknown as Document;

    const result = downloadBloomArchive();
    expect(result).toBe(false);

    globalThis.URL.createObjectURL = origCreateObjectURL;
  });

  /* ─── 9. User ID Resolution Hierarchy ────────────────────────────────── */

  it("10. resolves active user ID through explicit param, cached session, or active storage marker", () => {
    // Explicit takes priority
    expect(resolveActiveUserId("explicit-user")).toBe("explicit-user");

    // Cached session
    setCachedUserId("cached-user");
    expect(resolveActiveUserId()).toBe("cached-user");

    // Active storage marker
    setCachedUserId(null);
    clearLastKnownUserId();
    setActiveStorageUserId("storage-marker-user");
    expect(resolveActiveUserId()).toBe("storage-marker-user");

    // Cleaned state
    setActiveStorageUserId(null);
    expect(resolveActiveUserId()).toBeNull();
  });
});
