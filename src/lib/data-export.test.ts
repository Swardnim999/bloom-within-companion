import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  createBloomArchive,
  downloadBloomArchive,
  getDailyLogsForExport,
  normalizeExportDateKey,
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
import { supabase } from "@/integrations/supabase/client";

describe("Milestone D1 — Comprehensive Data Export & Archive Synchronization", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origDocument: typeof globalThis.document;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origDocument = globalThis.document;
    origFrom = supabase.from;
    origGetSession = supabase.auth.getSession;
    setCachedUserId(null);
    clearLastKnownUserId();

    // Default mock returning empty journal entries for export calls
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          or: () => ({
            order: () => ({
              order: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
          }),
          order: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
            limit: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    }));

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
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    setCachedUserId(null);
    clearLastKnownUserId();
  });

  /* ─── 1. Empty / New Account Behavior ────────────────────────────────── */

  it("1. exports a safe, predictable empty archive for a brand new account", async () => {
    const archive = await createBloomArchive();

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
    const archive = await createBloomArchive();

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

  it("3. respects the active user session and isolates user-scoped records", async () => {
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
    const archiveUser1 = await createBloomArchive();
    expect(archiveUser1.nourish.preferences.dietaryPreference).toBe("vegan");
    expect(archiveUser1.nourish.preferences.allergies).toEqual(["sesame"]);

    // User 2 active
    setCachedUserId(userId2);
    const archiveUser2 = await createBloomArchive();
    expect(archiveUser2.nourish.preferences.dietaryPreference).toBe("non_vegetarian");
    expect(archiveUser2.nourish.preferences.likedFoods).toEqual(["salmon"]);

    // Explicit userId parameter overrides cache
    const explicitArchive = await createBloomArchive(userId1);
    expect(explicitArchive.nourish.preferences.dietaryPreference).toBe("vegan");
  });

  /* ─── 4. Movement Session Cross-Account Filtering ─────────────────────── */

  it("4. excludes movement sessions belonging to other users", async () => {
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

    const archive = await createBloomArchive(activeUserId);
    expect(archive.movementSessions.some((s) => s.activityName === "Beta Flow")).toBe(false);
  });

  /* ─── 5. Secret and Token Exclusion ──────────────────────────────────── */

  it("5. strictly excludes auth tokens, secrets, and credentials from the archive", async () => {
    // Inject auth tokens into localStorage
    storage["sb-project-ref-auth-token"] = JSON.stringify({
      access_token: "secret-access-token-xyz",
      refresh_token: "secret-refresh-token-abc",
      user: { id: "test-user-id" },
    });
    storage["supabase.auth.token"] = "raw-supabase-secret";
    storage["gemini_api_key"] = "AIzaSySecretApiKey";

    const archive = await createBloomArchive();
    const serialized = JSON.stringify(archive);

    expect(serialized).not.toContain("secret-access-token-xyz");
    expect(serialized).not.toContain("secret-refresh-token-abc");
    expect(serialized).not.toContain("raw-supabase-secret");
    expect(serialized).not.toContain("AIzaSySecretApiKey");
  });

  /* ─── 6. JSON Roundtrip and Schema Integrity ─────────────────────────── */

  it("6. cleanly serializes to valid JSON and parses back with complete integrity", async () => {
    setMoodFor("2026-10-26", "tender", false);
    setWaterFor("2026-10-26", 6, false);

    const archive = await createBloomArchive();
    const serialized = JSON.stringify(archive);
    const parsed = JSON.parse(serialized) as BloomArchiveData;

    expect(parsed.schemaVersion).toBe("2.0");
    expect(parsed.dailyLogs.mood["2026-10-26"]).toBe("tender");
    expect(parsed.dailyLogs.water["2026-10-26"]).toBe(6);
    expect(parsed.nourish).toBeDefined();
    expect(parsed.movementSessions).toBeDefined();
  });

  /* ─── 7. Browser Download Invocation & URL Revocation ─────────────────── */

  it("7. creates a Blob, triggers download, and revokes object URL cleanly", async () => {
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

    const result = await downloadBloomArchive();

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

  it("8. handles SSR / missing window gracefully without throwing", async () => {
    // @ts-expect-error simulate SSR
    globalThis.window = undefined;
    // @ts-expect-error simulate SSR
    globalThis.document = undefined;

    const result = await downloadBloomArchive();
    expect(result).toBe(false);
  });

  it("9. catches DOM / Blob errors and returns false instead of crashing", async () => {
    const origCreateObjectURL = globalThis.URL.createObjectURL;
    globalThis.URL.createObjectURL = (() => {
      throw new Error("QuotaExceededError or security policy violation");
    }) as unknown as typeof globalThis.URL.createObjectURL;

    globalThis.document = {
      createElement: (() => ({})) as unknown as typeof document.createElement,
      body: { appendChild: (() => {}) as unknown as typeof document.body.appendChild },
    } as unknown as Document;

    const result = await downloadBloomArchive();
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

  /* ─── 10. Date Key Normalization & Collision Handling ───────────────── */

  it("11. normalizes unpadded month and day keys to canonical YYYY-MM-DD in dailyLogs.byDate while matching entry.dateKey", async () => {
    // 1. Unpadded month: 2026-9-27 -> 2026-09-27
    setMoodFor("2026-9-27", "tender", false);
    setWaterFor("2026-9-27", 6, false);

    // 2. Unpadded day: 2026-10-5 -> 2026-10-05
    setNotesFor("2026-10-5", "Crisp morning walk", false);
    setOnPeriodFor("2026-10-5", true, false);

    // 3. Unpadded month and day: 2026-4-8 -> 2026-04-08
    setSymptomsFor("2026-4-8", ["calm energy"], false);

    const archive = await createBloomArchive();

    // Verify canonical keys in byDate
    expect(archive.dailyLogs.byDate["2026-09-27"]).toBeDefined();
    expect(archive.dailyLogs.byDate["2026-09-27"].dateKey).toBe("2026-09-27");
    expect(archive.dailyLogs.byDate["2026-09-27"].mood).toBe("tender");
    expect(archive.dailyLogs.byDate["2026-09-27"].waterGlasses).toBe(6);

    expect(archive.dailyLogs.byDate["2026-10-05"]).toBeDefined();
    expect(archive.dailyLogs.byDate["2026-10-05"].dateKey).toBe("2026-10-05");
    expect(archive.dailyLogs.byDate["2026-10-05"].notes).toBe("Crisp morning walk");
    expect(archive.dailyLogs.byDate["2026-10-05"].onPeriod).toBe(true);

    expect(archive.dailyLogs.byDate["2026-04-08"]).toBeDefined();
    expect(archive.dailyLogs.byDate["2026-04-08"].dateKey).toBe("2026-04-08");
    expect(archive.dailyLogs.byDate["2026-04-08"].symptoms).toEqual(["calm energy"]);

    // Verify unpadded keys are not present as top-level keys in byDate
    expect(archive.dailyLogs.byDate["2026-9-27"]).toBeUndefined();
    expect(archive.dailyLogs.byDate["2026-10-5"]).toBeUndefined();
    expect(archive.dailyLogs.byDate["2026-4-8"]).toBeUndefined();
  });

  it("12. retains nonconflicting data from both entries when unpadded and canonical keys coexist", () => {
    // Populate unpadded entry: mood and symptoms
    setMoodFor("2026-9-27", "radiant", false);
    setSymptomsFor("2026-9-27", ["tender breasts"], false);

    // Populate canonical entry: notes, onPeriod, water, and complementary symptoms
    setNotesFor("2026-09-27", "Evening cup of chamomile tea", false);
    setOnPeriodFor("2026-09-27", true, false);
    setWaterFor("2026-09-27", 8, false);
    setSymptomsFor("2026-09-27", ["gentle energy"], false);

    const exportLogs = getDailyLogsForExport();
    const entry = exportLogs.byDate["2026-09-27"];

    expect(entry).toBeDefined();
    expect(entry.dateKey).toBe("2026-09-27");
    // Nonconflicting fields retained from both
    expect(entry.mood).toBe("radiant");
    expect(entry.notes).toBe("Evening cup of chamomile tea");
    expect(entry.onPeriod).toBe(true);
    expect(entry.waterGlasses).toBe(8);
    // Symptoms merged from both without duplicates
    expect(entry.symptoms).toContain("tender breasts");
    expect(entry.symptoms).toContain("gentle energy");
    expect(entry.symptoms.length).toBe(2);
  });

  it("13. resolves conflicting values deterministically without data loss", () => {
    // Canonical entry: defined mood, notes, water, onPeriod=false, symptoms
    setMoodFor("2026-09-27", "calm", false);
    setNotesFor("2026-09-27", "Morning meditation session", false);
    setWaterFor("2026-09-27", 8, false);
    setOnPeriodFor("2026-09-27", false, false);
    setSymptomsFor("2026-09-27", ["cramps", "fatigue"], false);

    // Unpadded entry with conflicting values: different mood, distinct notes, lower water, onPeriod=true, overlapping symptoms
    setMoodFor("2026-9-27", "reflective", false);
    setNotesFor("2026-9-27", "Evening quiet reflection", false);
    setWaterFor("2026-9-27", 5, false);
    setOnPeriodFor("2026-9-27", true, false);
    setSymptomsFor("2026-9-27", ["fatigue", "bloating"], false);

    const exportLogs = getDailyLogsForExport();
    const entry = exportLogs.byDate["2026-09-27"];

    expect(entry).toBeDefined();
    expect(entry.dateKey).toBe("2026-09-27");

    // 1. Mood: canonical ISO key prioritized when both defined
    expect(entry.mood).toBe("calm");

    // 2. Notes: both nonempty notes preserved and joined deterministically
    expect(entry.notes).toBe("Morning meditation session\n\nEvening quiet reflection");

    // 3. Symptoms: deduplicated union preserving order
    expect(entry.symptoms).toEqual(["cramps", "fatigue", "bloating"]);

    // 4. Period: true if either entry logged a period
    expect(entry.onPeriod).toBe(true);

    // 5. Water: maximum glasses recorded across the day
    expect(entry.waterGlasses).toBe(8);
  });

  it("14. strictly preserves legacy raw dictionaries and bloom.*.byDay.v1 fields unchanged", () => {
    setMoodFor("2026-9-27", "reflective", false);
    setNotesFor("2026-10-5", "Gentle breathing", false);
    setWaterFor("2026-9-27", 6, false);

    const exportLogs = getDailyLogsForExport();

    // Raw dictionaries must retain original storage keys verbatim
    expect(exportLogs.mood["2026-9-27"]).toBe("reflective");
    expect(exportLogs.mood["2026-09-27"]).toBeUndefined();

    expect(exportLogs.notes["2026-10-5"]).toBe("Gentle breathing");
    expect(exportLogs.notes["2026-10-05"]).toBeUndefined();

    expect(exportLogs.water["2026-9-27"]).toBe(6);
    expect(exportLogs.water["2026-09-27"]).toBeUndefined();

    // Legacy v1 keys must match raw dictionaries identically
    expect(exportLogs["bloom.mood.byDay.v1"]["2026-9-27"]).toBe("reflective");
    expect(exportLogs["bloom.notes.byDay.v1"]["2026-10-5"]).toBe("Gentle breathing");
    expect(exportLogs["bloom.water.byDay.v1"]["2026-9-27"]).toBe(6);
  });

  it("15. strictly validates calendar dates and does not convert invalid keys into incorrect dates", () => {
    // Direct validation helper testing
    expect(normalizeExportDateKey("2026-9-27")).toBe("2026-09-27");
    expect(normalizeExportDateKey("2026-09-27")).toBe("2026-09-27");
    expect(normalizeExportDateKey("2026-10-5")).toBe("2026-10-05");
    expect(normalizeExportDateKey("2026-02-29")).toBeNull(); // 2026 is not a leap year
    expect(normalizeExportDateKey("2024-02-29")).toBe("2024-02-29"); // 2024 is a leap year
    expect(normalizeExportDateKey("2026-04-31")).toBeNull(); // April has 30 days
    expect(normalizeExportDateKey("2026-13-10")).toBeNull(); // Month 13 is invalid
    expect(normalizeExportDateKey("not-a-date")).toBeNull();
    expect(normalizeExportDateKey("")).toBeNull();
    expect(normalizeExportDateKey(12345)).toBeNull();

    // Export aggregation with unparseable non-calendar key
    // Manually inject a corrupted/custom date key into localStorage
    window.localStorage.setItem(
      "bloom.notes.byDay.v1",
      JSON.stringify({ "corrupted-date-key": "Important health note" }),
    );

    const exportLogs = getDailyLogsForExport();

    // Must be preserved under raw key and NOT converted to NaN-NaN-NaN, 1970-01-01, etc.
    expect(exportLogs.byDate["corrupted-date-key"]).toBeDefined();
    expect(exportLogs.byDate["corrupted-date-key"].dateKey).toBe("corrupted-date-key");
    expect(exportLogs.byDate["corrupted-date-key"].notes).toBe("Important health note");
    expect(exportLogs.byDate["NaN-NaN-NaN"]).toBeUndefined();
    expect(exportLogs.byDate["1970-01-01"]).toBeUndefined();
  });

  /* ─── 11. Milestone B1: Resilient Complete Export ────────────────────── */

  it("16. archives contain older cloud journal entries even when normal UI hydration was bounded to 50", async () => {
    const testUserId = "user-deep-journal";
    setCachedUserId(testUserId);

    // Mock 75 cloud entries returned across two pages of 100 limit (page 1 has 75 rows < 100)
    const mockCloudEntries = Array.from({ length: 75 }).map((_, i) => ({
      id: `cloud-entry-${i}`,
      mood: i % 2 === 0 ? "blooming" : "calm",
      text: `Reflection ${i}`,
      created_at: new Date(Date.now() - i * 3600000).toISOString(),
    }));

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          or: () => ({
            order: () => ({
              order: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
          }),
          order: () => ({
            order: () => ({
              limit: async () => ({ data: mockCloudEntries, error: null }),
            }),
            limit: async () => ({ data: mockCloudEntries, error: null }),
          }),
        }),
      }),
    }));

    const archive = await createBloomArchive(testUserId);

    // Complete cloud history of 75 entries is included in export archive
    expect(archive.journalEntries.length).toBe(75);
    expect(archive.journalEntries[0].id).toBe("cloud-entry-0");
    expect(archive.journalEntries[74].id).toBe("cloud-entry-74");
  });

  it("17. deduplicates local and cloud journal entries by stable ID in export archive", async () => {
    const testUserId = "user-dedup";
    setCachedUserId(testUserId);

    // Add a local entry that already exists in cloud
    await addJournalEntry({
      text: "Local unsynced reflection",
      mood: "tender",
    });

    const mockCloudEntries = [
      {
        id: "duplicate-id-1",
        mood: "tender",
        text: "Cloud version of same entry",
        created_at: new Date(Date.now() - 1000).toISOString(),
      },
      {
        id: "unique-cloud-2",
        mood: "calm",
        text: "Cloud only entry",
        created_at: new Date(Date.now() - 5000).toISOString(),
      },
    ];

    // Simulate duplicate in local storage
    const current = JSON.parse(storage["bloom.journal.entries.v1"] || "[]");
    current.push({
      id: "duplicate-id-1",
      createdAt: Date.now() - 1000,
      dateLabel: "Today",
      mood: "tender",
      text: "Local version of same entry",
    });
    storage["bloom.journal.entries.v1"] = JSON.stringify(current);

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          or: () => ({
            order: () => ({
              order: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
          }),
          order: () => ({
            order: () => ({
              limit: async () => ({ data: mockCloudEntries, error: null }),
            }),
            limit: async () => ({ data: mockCloudEntries, error: null }),
          }),
        }),
      }),
    }));

    const archive = await createBloomArchive(testUserId);

    // Count occurrences of duplicate-id-1
    const matching = archive.journalEntries.filter((e) => e.id === "duplicate-id-1");
    expect(matching.length).toBe(1);
    expect(archive.journalEntries.some((e) => e.id === "unique-cloud-2")).toBe(true);
  });

  it("18. export fails visibly rather than claiming success when complete retrieval fails", async () => {
    const testUserId = "user-network-error";
    setCachedUserId(testUserId);

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          or: () => ({
            order: () => ({
              order: () => ({
                limit: async () => ({ data: null, error: { message: "Network connection lost" } }),
              }),
              limit: async () => ({ data: null, error: { message: "Network connection lost" } }),
            }),
          }),
          order: () => ({
            order: () => ({
              limit: async () => ({ data: null, error: { message: "Network connection lost" } }),
            }),
            limit: async () => ({ data: null, error: { message: "Network connection lost" } }),
          }),
        }),
      }),
    }));

    // createBloomArchive throws so partial archive is never accepted
    let threw = false;
    try {
      await createBloomArchive(testUserId);
    } catch (e) {
      threw = true;
      expect((e as Error).message).toContain("Failed to retrieve cloud journal entries for export");
    }
    expect(threw).toBe(true);

    // downloadBloomArchive returns false cleanly
    const result = await downloadBloomArchive(testUserId);
    expect(result).toBe(false);
  });

  it("19. aborts export if user switches accounts during export retrieval", async () => {
    const initialUser = "user-alice";
    setCachedUserId(initialUser);

    let callCount = 0;
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          or: () => ({
            order: () => ({
              order: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
          }),
          order: () => ({
            order: () => ({
              limit: async () => {
                callCount++;
                if (callCount === 1) {
                  // Switch user mid-export!
                  setCachedUserId("user-bob");
                  return {
                    data: Array.from({ length: 100 }).map((_, i) => ({
                      id: `page-1-entry-${i}`,
                      mood: "calm",
                      text: `Page 1 item ${i}`,
                      created_at: new Date(Date.now() - i * 1000).toISOString(),
                    })),
                    error: null,
                  };
                }
                return { data: [], error: null };
              },
            }),
            limit: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    }));

    // When session switches from alice to bob, paging aborts to prevent mixing
    let threwSwitch = false;
    try {
      await createBloomArchive(initialUser);
    } catch (e) {
      threwSwitch = true;
      expect((e as Error).message).toContain("Active user session changed during export journal retrieval.");
    }
    expect(threwSwitch).toBe(true);
  });

  /* ─── 12. Batch B: Complete Multi-Domain Paginated Cloud Export ──────── */

  it("20. exports complete paginated cloud history (>90d daily logs & movement sessions, >14d nourish plans, profile, settings, and tri-state periodStatus) plus unsynced pending mutations", async () => {
    const userId = "user-complete-export";
    setCachedUserId(userId);
    // Seed an active local pending period & mood edit for 2026-12-14 AND a stale unqueued false for 2026-06-01
    setNotesFor("2026-12-14", "Pending offline note", false);
    setOnPeriodFor("2026-06-01", false, false);
    storage[`bloom.daily_logs.pending_sync.${userId}.v1`] = JSON.stringify({
      "2026-12-14": {
        dateKey: "2026-12-14",
        partial: { notes: "Pending offline note", period_status: false, on_period: false },
        updatedAt: 1797220000000,
      },
    });
    storage[`bloom.move.pending_sync.${userId}.v1`] = JSON.stringify([
      {
        id: "move-pending-offline-1",
        activityId: "move-gentle-cat-cow",
        activityName: "Offline Pending Stretch",
        category: "yoga",
        durationSeconds: 300,
        completedAt: 1797220000000,
        dateKey: "2026-12-14",
        userId,
      },
    ]);

    // Build 105 cloud daily_logs rows (spans >1 page of 100 and >90 days ago)
    const cloudDailyLogs = Array.from({ length: 105 }).map((_, i) => {
      const d = new Date(Date.UTC(2026, 5, 1 + i)); // starting 2026-06-01
      const iso = d.toISOString().slice(0, 10);
      return {
        log_date: iso,
        mood: i === 0 ? "calm" : null,
        symptoms: i === 0 ? ["fatigue"] : [],
        notes: i === 0 ? "June anchor note" : "",
        on_period: i === 1,
        period_status: i === 0 ? null : i === 1 ? true : i === 2 ? false : null,
        water_glasses: i === 0 ? 4 : 0,
      };
    });

    // Build 105 cloud movement sessions (spans 2 pages of 100 and includes old records)
    const cloudMoveRows = Array.from({ length: 105 }).map((_, i) => ({
      id: `cloud-move-uuid-${i}`,
      client_session_id: `move-sess-${i}`,
      user_id: userId,
      activity_id: "move-stretch",
      activity_name: `Cloud Flow ${i}`,
      category: "yoga",
      duration_seconds: 300,
      completed_at: new Date(Date.UTC(2026, 2, 1) + (105 - i) * 86_400_000).toISOString(),
      session_date: new Date(Date.UTC(2026, 2, 1) + (105 - i) * 86_400_000)
        .toISOString()
        .slice(0, 10),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    // Build 105 cloud nourish plans (>14d window and >1 page)
    const cloudNourishPlans = Array.from({ length: 105 }).map((_, i) => {
      const d = new Date(Date.UTC(2026, 5, 1 + i));
      return {
        plan_date: d.toISOString().slice(0, 10),
        breakfast: {
          id: `meal-${i}`,
          mealType: "breakfast",
          name: `Oats ${i}`,
          description: "Warm oats",
          ingredients: ["oats"],
          preparationTimeMinutes: 10,
          createdAt: d.toISOString(),
        },
        lunch: null,
        snack: null,
        dinner: null,
        swaps: [],
      };
    });

    // Helper for paginated table query mocks
    const makeTableMock = (table: string) => {
      let ltField: string | null = null;
      let ltVal: string | null = null;
      let orFilter: string | null = null;
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        lt: (field: string, val: string) => {
          ltField = field;
          ltVal = val;
          return chain;
        },
        or: (expr: string) => {
          orFilter = expr;
          return chain;
        },
        order: () => chain,
        limit: async (n: number) => {
          if (table === "journal_entries") {
            return {
              data: orFilter
                ? []
                : [{ id: "j-cloud-1", mood: "calm", text: "Cloud journal", created_at: "2026-04-01T10:00:00Z" }],
              error: null,
            };
          }
          if (table === "profiles") {
            return {
              data: [
                {
                  user_id: userId,
                  name: "Cloud Maya",
                  dob: "1996-05-10",
                  last_period: "2026-12-01",
                  cycle_length: "29 days",
                  period_length: "4–5 days",
                  goals: ["Track my cycle"],
                  reminders: null,
                  settings: { ...DEFAULT_SETTINGS, reducedMotion: true, privateMode: false },
                },
              ],
              error: null,
            };
          }
          if (table === "daily_logs") {
            const sorted = [...cloudDailyLogs].sort((a, b) => b.log_date.localeCompare(a.log_date));
            const filtered = ltField === "log_date" && ltVal ? sorted.filter((r) => r.log_date < ltVal!) : sorted;
            return { data: filtered.slice(0, n), error: null };
          }
          if (table === "movement_sessions") {
            let filtered = cloudMoveRows;
            if (orFilter) {
              const m = /completed_at\.lt\.([^,]+)/.exec(orFilter);
              if (m) {
                filtered = cloudMoveRows.filter((r) => r.completed_at < m[1]);
              }
            }
            return { data: filtered.slice(0, n), error: null };
          }
          if (table === "nourish_preferences") {
            return {
              data: [
                {
                  user_id: userId,
                  dietary_preference: "vegetarian",
                  cuisines: ["indian"],
                  liked_foods: ["dal"],
                  avoided_foods: [],
                  allergies: ["cashews"],
                  cooking_time: "quick",
                  wellness_goal: "more_energy",
                },
              ],
              error: null,
            };
          }
          if (table === "nourish_plans") {
            const sorted = [...cloudNourishPlans].sort((a, b) => b.plan_date.localeCompare(a.plan_date));
            const filtered = ltField === "plan_date" && ltVal ? sorted.filter((r) => r.plan_date < ltVal!) : sorted;
            return { data: filtered.slice(0, n), error: null };
          }
          return { data: [], error: null };
        },
      };
      return chain;
    };

    // @ts-expect-error mock
    supabase.from = mock((table: string) => makeTableMock(table));
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userId } } },
      error: null,
    });

    const archive = await createBloomArchive(userId);

    // Profile & settings retrieved from cloud
    expect(archive.profile.name).toBe("Cloud Maya");
    expect(archive.profile.cycleLength).toBe("29 days");
    expect(archive.settings.reducedMotion).toBe(true);
    expect(archive.settings.privateMode).toBe(false);

    // Complete 105+ daily logs across pages + tri-state periodStatus preserved accurately
    expect(archive.dailyLogs.byDate["2026-06-01"]).toBeDefined();
    expect(archive.dailyLogs.byDate["2026-06-01"].notes).toBe("June anchor note");
    // 2026-06-01 had cloud period_status: null, which beats stale unqueued local false
    expect(archive.dailyLogs.periodStatus["2026-06-01"]).toBeNull();
    // 2026-06-02 true, 2026-06-03 explicit false
    expect(archive.dailyLogs.periodStatus["2026-06-02"]).toBe(true);
    expect(archive.dailyLogs.periodStatus["2026-06-03"]).toBe(false);
    // 2026-12-14 pending offline false preserved
    expect(archive.dailyLogs.periodStatus["2026-12-14"]).toBe(false);
    expect(archive.dailyLogs.byDate["2026-12-14"].notes).toBe("Pending offline note");

    // All 105 cloud movement sessions + 1 pending offline outbox session deduplicated
    expect(archive.movementSessions.length).toBe(106);
    expect(archive.movementSessions.some((s) => s.id === "move-pending-offline-1")).toBe(true);
    expect(archive.movementSessions.some((s) => s.id === "move-sess-104")).toBe(true);

    // All 105 cloud nourish plans + cloud preferences
    expect(archive.nourish.preferences.allergies).toEqual(["cashews"]);
    expect(archive.nourish.plans.history.length).toBe(105);
    expect(archive.nourish.plans.byDate["2026-06-01"]?.breakfast?.name).toBe("Oats 0");
  });

  it("21. reports incomplete export visibly (throws / returns false) when daily_logs or movement_sessions cloud retrieval fails", async () => {
    const userId = "user-partial-export-fail";
    setCachedUserId(userId);
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userId } } },
      error: null,
    });

    // Journal succeeds, daily_logs fails cleanly
    // @ts-expect-error mock
    supabase.from = mock((table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        lt: () => chain,
        or: () => chain,
        order: () => chain,
        limit: async () => {
          if (table === "daily_logs") {
            return { data: null, error: { message: "daily_logs read timeout" } };
          }
          return { data: [], error: null };
        },
      };
      return chain;
    });

    let errMsg = "";
    try {
      await createBloomArchive(userId);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : String(e);
    }
    expect(errMsg).toContain("Failed to retrieve cloud daily logs for export");
    expect(await downloadBloomArchive(userId)).toBe(false);
  });

  it("22. includes notificationPreferences in the archive without ever querying or exposing push credentials", async () => {
    const userId = "user-notif-export";
    setCachedUserId(userId);
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userId } } },
      error: null,
    });

    const queriedTables: string[] = [];
    // @ts-expect-error mock
    supabase.from = mock((table: string) => {
      queriedTables.push(table);
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        lt: () => chain,
        or: () => chain,
        order: () => chain,
        limit: async () => {
          if (table === "notification_preferences") {
            return {
              data: [{ gentle_reminders_enabled: true, timezone: "Asia/Kolkata" }],
              error: null,
            };
          }
          return { data: [], error: null };
        },
      };
      return chain;
    });

    const archive = await createBloomArchive(userId);
    expect(archive.notificationPreferences).toEqual({
      gentleRemindersEnabled: true,
      timezone: "Asia/Kolkata",
    });
    expect(queriedTables).not.toContain("push_subscriptions");
    const serialized = JSON.stringify(archive);
    expect(serialized).not.toContain("p256dh");
    expect(serialized).not.toContain("vapid");
    expect(serialized).not.toContain("push_subscriptions");
  });
});
