import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  BASE_NOURISH_STORAGE_KEY,
  DEFAULT_NOURISH_PREFERENCES,
  getPreferences,
  setPreferences,
  updatePreferences,
  resetPreferences,
  getTodayPlan,
  setTodayPlan,
  updateMeal,
  clearTodayPlan,
  recordMealSwap,
  getMealSwaps,
  clearMealSwaps,
  clearLocalNourish,
  subscribeNourishStore,
  todayKey,
  normalizeNourishPreferences,
  normalizeMealPlanItem,
  normalizeMealNutrition,
  getNourishStorageKey,
  upsertNourishPreferencesToCloud,
  upsertNourishPlanToCloud,
  deleteNourishPlanFromCloud,
  hydrateNourishFromCloud,
  isHydrationInProgress,
  canSafelyAttributeLegacyNourish,
  type NourishPreferences,
  type TodayNourishPlan,
  type MealPlanItem,
  type MealNutrition,
  type MealSwap,
} from "./nourish-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";

describe("Milestone N1 — Foundational Local-First Nourish Store", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;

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

    clearLocalNourish();
  });

  afterEach(() => {
    clearLocalNourish();
    globalThis.window = origWindow;
  });

  /* ─── 1. Default State ─── */
  it("1. Default state initializes with safe, unassumed defaults", () => {
    const prefs = getPreferences();
    expect(prefs.dietaryPreference).toBeNull();
    expect(prefs.cuisines).toEqual([]);
    expect(prefs.likedFoods).toEqual([]);
    expect(prefs.avoidedFoods).toEqual([]);
    expect(prefs.allergies).toEqual([]);
    expect(prefs.cookingTime).toBeNull();
    expect(prefs.wellnessGoal).toBeNull();

    const plan = getTodayPlan();
    expect(plan).toBeNull();

    const swaps = getMealSwaps();
    expect(swaps).toEqual([]);
  });

  /* ─── 2. Set Preferences ─── */
  it("2. Set preferences persists and returns updated preferences", () => {
    const newPrefs: NourishPreferences = {
      dietaryPreference: "vegetarian",
      cuisines: ["south_indian", "asian"],
      likedFoods: ["tofu", "spinach", "lentils"],
      avoidedFoods: ["refined sugar", "excess salt"],
      allergies: ["peanuts"],
      cookingTime: "quick",
      wellnessGoal: "more_energy",
    };

    const saved = setPreferences(newPrefs);
    expect(saved).toEqual(newPrefs);

    const retrieved = getPreferences();
    expect(retrieved).toEqual(newPrefs);
  });

  /* ─── 3. Update Individual Preferences ─── */
  it("3. Update individual preferences updates fields while preserving existing values", () => {
    setPreferences({
      dietaryPreference: "vegan",
      cuisines: ["continental"],
      likedFoods: ["avocado"],
      avoidedFoods: ["dairy"],
      allergies: ["tree nuts"],
      cookingTime: "normal",
      wellnessGoal: "balanced_eating",
    });

    const updated = updatePreferences({
      wellnessGoal: "fitness_support",
      cookingTime: "unhurried",
    });

    expect(updated.wellnessGoal).toBe("fitness_support");
    expect(updated.cookingTime).toBe("unhurried");
    // Preserved fields
    expect(updated.dietaryPreference).toBe("vegan");
    expect(updated.cuisines).toEqual(["continental"]);
    expect(updated.likedFoods).toEqual(["avocado"]);
    expect(updated.avoidedFoods).toEqual(["dairy"]);
    expect(updated.allergies).toEqual(["tree nuts"]);
  });

  /* ─── 4. Reset Preferences ─── */
  it("4. Reset preferences returns preferences to default values", () => {
    setPreferences({
      dietaryPreference: "non_vegetarian",
      cuisines: ["north_indian"],
      likedFoods: ["chicken soup"],
      avoidedFoods: ["cilantro"],
      allergies: ["shellfish"],
      cookingTime: "quick",
      wellnessGoal: "healthier_choices",
    });

    resetPreferences();

    const prefs = getPreferences();
    expect(prefs).toEqual({ ...DEFAULT_NOURISH_PREFERENCES });
  });

  /* ─── 5. Persistence to LocalStorage ─── */
  it("5. Persistence to localStorage stores versioned data under canonical key", () => {
    setPreferences({
      dietaryPreference: "eggetarian",
      cuisines: ["indian"],
      likedFoods: ["eggs", "paneer"],
      avoidedFoods: ["bitter gourd"],
      allergies: [],
      cookingTime: "quick",
      wellnessGoal: "regular_meals",
    });

    const raw = storage[BASE_NOURISH_STORAGE_KEY];
    expect(raw).toBeDefined();
    const parsed = JSON.parse(raw);
    expect(parsed.version).toBe(1);
    expect(parsed.preferences.dietaryPreference).toBe("eggetarian");
    expect(parsed.preferences.cuisines).toEqual(["indian"]);
  });

  /* ─── 6. Recovery from Malformed LocalStorage ─── */
  it("6. Recovery from malformed localStorage recovers gracefully with safe defaults", () => {
    // 6a: Corrupted JSON string
    storage[BASE_NOURISH_STORAGE_KEY] = "{corrupt-invalid-json:";
    const prefsFromCorrupt = getPreferences();
    expect(prefsFromCorrupt).toEqual({ ...DEFAULT_NOURISH_PREFERENCES });

    // 6b: Arbitrary non-object payload
    storage[BASE_NOURISH_STORAGE_KEY] = JSON.stringify("a string");
    expect(getPreferences()).toEqual({ ...DEFAULT_NOURISH_PREFERENCES });

    // 6c: Object with invalid field types
    storage[BASE_NOURISH_STORAGE_KEY] = JSON.stringify({
      version: 1,
      preferences: {
        dietaryPreference: "carnivore-carnivore", // invalid enum
        cuisines: ["moon_cuisine", "indian"], // invalid + valid
        likedFoods: 12345, // invalid type
        avoidedFoods: null,
        allergies: ["soy", null, 42],
        cookingTime: "instant", // invalid enum
        wellnessGoal: "lose_20_lbs", // invalid prescriptive goal
      },
      plansByDate: "invalid-plans",
      swaps: null,
    });

    const recovered = getPreferences();
    expect(recovered.dietaryPreference).toBeNull();
    expect(recovered.cuisines).toEqual(["indian"]); // filtered invalid cuisine
    expect(recovered.likedFoods).toEqual([]);
    expect(recovered.avoidedFoods).toEqual([]);
    expect(recovered.allergies).toEqual(["soy"]); // sanitized array
    expect(recovered.cookingTime).toBeNull();
    expect(recovered.wellnessGoal).toBeNull();

    expect(getTodayPlan()).toBeNull();
    expect(getMealSwaps()).toEqual([]);
  });

  /* ─── 7. Today's Plan Creation ─── */
  it("7. Today's plan creation persists meal slots and allows empty slots", () => {
    const today = todayKey();
    const breakfastItem: MealPlanItem = {
      id: "meal-b1",
      mealType: "breakfast",
      name: "Warm Oats with Almonds & Berries",
      description: "Creamy warm oats simmered with cinnamon and topped with fresh berries.",
      ingredients: ["rolled oats", "almond milk", "blueberries", "sliced almonds", "cinnamon"],
      preparationTimeMinutes: 10,
      tags: ["quick", "hearty"],
      createdAt: new Date().toISOString(),
    };

    const plan: TodayNourishPlan = {
      date: today,
      breakfast: breakfastItem,
      lunch: null, // intentionally empty slot
      snack: null,
      dinner: null,
    };

    setTodayPlan(plan);

    const retrieved = getTodayPlan(today);
    expect(retrieved).not.toBeNull();
    expect(retrieved?.date).toBe(today);
    expect(retrieved?.breakfast?.name).toBe("Warm Oats with Almonds & Berries");
    expect(retrieved?.lunch).toBeNull();
    expect(retrieved?.snack).toBeNull();
    expect(retrieved?.dinner).toBeNull();
  });

  /* ─── 8. Updating an Individual Meal ─── */
  it("8. Updating an individual meal updates the target slot while preserving other slots", () => {
    const today = todayKey();
    const breakfast: MealPlanItem = {
      id: "b-1",
      mealType: "breakfast",
      name: "Poha with Roasted Peanuts",
      description: "Light flattened rice tempered with mustard seeds and turmeric.",
      ingredients: ["flattened rice", "turmeric", "peanuts", "curry leaves"],
      createdAt: new Date().toISOString(),
    };
    const dinner: MealPlanItem = {
      id: "d-1",
      mealType: "dinner",
      name: "Moong Dal Khichdi",
      description: "Comforting one-pot lentils and rice.",
      ingredients: ["yellow moong dal", "rice", "ghee", "cumin"],
      createdAt: new Date().toISOString(),
    };

    setTodayPlan({
      date: today,
      breakfast,
      lunch: null,
      snack: null,
      dinner,
    });

    const lunch: MealPlanItem = {
      id: "l-1",
      mealType: "lunch",
      name: "Quinoa Veggie Bowl",
      description: "Fluffy quinoa with roasted vegetables and lemon tahini dressing.",
      ingredients: ["quinoa", "zucchini", "bell pepper", "tahini", "lemon"],
      preparationTimeMinutes: 20,
      createdAt: new Date().toISOString(),
    };

    const updatedPlan = updateMeal("lunch", lunch, today);
    expect(updatedPlan.lunch?.name).toBe("Quinoa Veggie Bowl");
    expect(updatedPlan.breakfast?.name).toBe("Poha with Roasted Peanuts");
    expect(updatedPlan.dinner?.name).toBe("Moong Dal Khichdi");
    expect(updatedPlan.snack).toBeNull();

    // Verify persisted state
    const retrieved = getTodayPlan(today);
    expect(retrieved?.lunch?.name).toBe("Quinoa Veggie Bowl");
    expect(retrieved?.breakfast?.name).toBe("Poha with Roasted Peanuts");
    expect(retrieved?.dinner?.name).toBe("Moong Dal Khichdi");
  });

  /* ─── 9. Clearing Today's Plan ─── */
  it("9. Clearing today's plan removes the plan for the specified date without affecting others", () => {
    const day1 = "2026-9-23";
    const day2 = "2026-9-24";

    const item: MealPlanItem = {
      id: "m-1",
      mealType: "dinner",
      name: "Lentil Stew",
      description: "Warm stew.",
      ingredients: ["lentils"],
      createdAt: new Date().toISOString(),
    };

    setTodayPlan({ date: day1, breakfast: null, lunch: null, snack: null, dinner: item });
    setTodayPlan({ date: day2, breakfast: null, lunch: null, snack: null, dinner: item });

    expect(getTodayPlan(day1)).not.toBeNull();
    expect(getTodayPlan(day2)).not.toBeNull();

    clearTodayPlan(day1);

    expect(getTodayPlan(day1)).toBeNull();
    expect(getTodayPlan(day2)).not.toBeNull();
  });

  /* ─── 10. Recording a Meal Swap ─── */
  it("10. Recording a meal swap stores replacement record and updates plan slot", () => {
    const today = todayKey();
    const originalMeal: MealPlanItem = {
      id: "orig-1",
      mealType: "lunch",
      name: "Tofu Salad",
      description: "Crisp salad with firm tofu.",
      ingredients: ["tofu", "greens"],
      createdAt: new Date().toISOString(),
    };

    setTodayPlan({
      date: today,
      breakfast: null,
      lunch: originalMeal,
      snack: null,
      dinner: null,
    });

    const replacementMeal: MealPlanItem = {
      id: "repl-1",
      mealType: "lunch",
      name: "Warm Lentil Soup & Sourdough",
      description: "Comforting warm soup on a cooler day.",
      ingredients: ["brown lentils", "carrots", "sourdough bread"],
      createdAt: new Date().toISOString(),
    };

    const swap = recordMealSwap({
      date: today,
      mealType: "lunch",
      originalMeal,
      replacedWith: replacementMeal,
      reason: "Wanted something warmer",
    });

    expect(swap.id).toBeDefined();
    expect(swap.mealType).toBe("lunch");
    expect(swap.replacedWith.name).toBe("Warm Lentil Soup & Sourdough");
    expect(swap.reason).toBe("Wanted something warmer");
    expect(swap.swappedAt).toBeDefined();

    // Verify today's plan was updated with the replacement meal
    const plan = getTodayPlan(today);
    expect(plan?.lunch?.name).toBe("Warm Lentil Soup & Sourdough");
  });

  /* ─── 11. Retrieving Meal Swaps ─── */
  it("11. Retrieving meal swaps returns all swaps or swaps filtered by dateKey", () => {
    const day1 = "2026-9-23";
    const day2 = "2026-9-24";

    const repl1: MealPlanItem = {
      id: "r1",
      mealType: "breakfast",
      name: "Smoothie Bowl",
      description: "Fresh smoothie.",
      ingredients: ["banana", "spinach"],
      createdAt: new Date().toISOString(),
    };
    const repl2: MealPlanItem = {
      id: "r2",
      mealType: "dinner",
      name: "Veggie Curry",
      description: "Spiced curry.",
      ingredients: ["chickpeas"],
      createdAt: new Date().toISOString(),
    };

    recordMealSwap({ date: day1, mealType: "breakfast", originalMeal: null, replacedWith: repl1 });
    recordMealSwap({ date: day2, mealType: "dinner", originalMeal: null, replacedWith: repl2 });

    const allSwaps = getMealSwaps();
    expect(allSwaps.length).toBe(2);

    const day1Swaps = getMealSwaps(day1);
    expect(day1Swaps.length).toBe(1);
    expect(day1Swaps[0].replacedWith.name).toBe("Smoothie Bowl");

    const day2Swaps = getMealSwaps(day2);
    expect(day2Swaps.length).toBe(1);
    expect(day2Swaps[0].replacedWith.name).toBe("Veggie Curry");
  });

  /* ─── 12. Clearing Meal Swaps ─── */
  it("12. Clearing meal swaps clears specific date or all swaps", () => {
    const day1 = "2026-9-23";
    const day2 = "2026-9-24";
    const item: MealPlanItem = {
      id: "i1",
      mealType: "snack",
      name: "Apple & Almonds",
      description: "Crunchy snack.",
      ingredients: ["apple", "almonds"],
      createdAt: new Date().toISOString(),
    };

    recordMealSwap({ date: day1, mealType: "snack", originalMeal: null, replacedWith: item });
    recordMealSwap({ date: day2, mealType: "snack", originalMeal: null, replacedWith: item });

    expect(getMealSwaps().length).toBe(2);

    // Clear day1 only
    clearMealSwaps(day1);
    expect(getMealSwaps(day1).length).toBe(0);
    expect(getMealSwaps(day2).length).toBe(1);

    // Clear all
    clearMealSwaps();
    expect(getMealSwaps().length).toBe(0);
  });

  /* ─── 13. Reactive Store Subscription / Update Behavior ─── */
  it("13. Reactive store subscription triggers listener on preferences, plan, or swap changes", () => {
    let callCount = 0;
    const unsubscribe = subscribeNourishStore(() => {
      callCount++;
    });

    // Event 1: Preferences change
    setPreferences({
      dietaryPreference: "vegan",
      cuisines: ["asian"],
      likedFoods: [],
      avoidedFoods: [],
      allergies: [],
      cookingTime: "quick",
      wellnessGoal: "balanced_eating",
    });
    expect(callCount).toBe(1);

    // Event 2: Update meal
    const meal: MealPlanItem = {
      id: "m-test",
      mealType: "breakfast",
      name: "Tea & Toast",
      description: "Simple toast.",
      ingredients: ["bread"],
      createdAt: new Date().toISOString(),
    };
    updateMeal("breakfast", meal);
    expect(callCount).toBe(2);

    // Event 3: Meal swap
    recordMealSwap({
      date: todayKey(),
      mealType: "breakfast",
      originalMeal: meal,
      replacedWith: { ...meal, name: "Herbal Infusion & Oats" },
    });
    expect(callCount).toBe(3);

    // Unsubscribe cleanly stops notifications
    unsubscribe();
    resetPreferences();
    expect(callCount).toBe(3);
  });

  /* ─── 14. Allergies Remain Separate from Avoided Foods ─── */
  it("14. Allergies remain strict hard constraints and are never mixed with avoided foods", () => {
    const rawInput = {
      dietaryPreference: "vegetarian",
      cuisines: ["indian"],
      likedFoods: ["mushrooms"],
      avoidedFoods: ["coriander", "spicy chilies"],
      allergies: ["peanuts", "gluten"],
      cookingTime: "normal",
      wellnessGoal: "general_wellness",
    };

    const normalized = normalizeNourishPreferences(rawInput);

    // Strict non-intersection and distinct containment
    expect(normalized.allergies).toEqual(["peanuts", "gluten"]);
    expect(normalized.avoidedFoods).toEqual(["coriander", "spicy chilies"]);
    expect(normalized.allergies).not.toContain("coriander");
    expect(normalized.avoidedFoods).not.toContain("peanuts");

    // Saving and retrieving maintains separation
    setPreferences(normalized);
    const retrieved = getPreferences();
    expect(retrieved.allergies).toEqual(["peanuts", "gluten"]);
    expect(retrieved.avoidedFoods).toEqual(["coriander", "spicy chilies"]);
  });

  /* ─── 15. No Accidental Persistence of Unrelated Auth/Session Data ─── */
  it("15. Strictly protects privacy: no auth tokens, passwords, Supabase keys, or raw chat in store", () => {
    // Attempting to pass polluted object with forbidden credentials
    const dirtyPreferences = {
      dietaryPreference: "vegan",
      cuisines: ["continental"],
      likedFoods: ["berries"],
      avoidedFoods: [],
      allergies: [],
      cookingTime: "quick",
      wellnessGoal: "balanced_eating",
      // Forbidden fields
      password: "SuperSecretPassword123!",
      token: "jwt-token-abcdef123456",
      supabaseKey: "anon-key-public-or-secret",
      session: { user_id: "user-uuid" },
      chatHistory: [{ user: "Hello Bloom", companion: "Hi!" }],
    };

    const normalized = normalizeNourishPreferences(dirtyPreferences);

    // Verify forbidden properties were stripped during normalization
    expect((normalized as Record<string, unknown>).password).toBeUndefined();
    expect((normalized as Record<string, unknown>).token).toBeUndefined();
    expect((normalized as Record<string, unknown>).supabaseKey).toBeUndefined();
    expect((normalized as Record<string, unknown>).session).toBeUndefined();
    expect((normalized as Record<string, unknown>).chatHistory).toBeUndefined();

    setPreferences(normalized as NourishPreferences);

    const stored = storage[BASE_NOURISH_STORAGE_KEY];
    expect(stored).toBeDefined();
    expect(stored).not.toContain("SuperSecretPassword123!");
    expect(stored).not.toContain("jwt-token-abcdef123456");
    expect(stored).not.toContain("anon-key-public-or-secret");
    expect(stored).not.toContain("chatHistory");
  });

  /* ─── 16. User Scoping ─── */
  it("16. Supports user-scoped storage key when userId is provided", () => {
    const userA = "user-alice-123";
    const userB = "user-bob-456";

    expect(getNourishStorageKey(userA)).toBe("bloom.nourish.v1.user-alice-123");
    expect(getNourishStorageKey(userB)).toBe("bloom.nourish.v1.user-bob-456");
    expect(getNourishStorageKey()).toBe("bloom.nourish.v1");

    setPreferences(
      {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegan",
      },
      userA,
    );

    setPreferences(
      {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "non_vegetarian",
      },
      userB,
    );

    expect(getPreferences(userA).dietaryPreference).toBe("vegan");
    expect(getPreferences(userB).dietaryPreference).toBe("non_vegetarian");
    expect(getPreferences().dietaryPreference).toBeNull();
  });

  /* ─── 17. Nutrition Metadata Persistence & Backward Compatibility ─── */
  it("17. Persists and reloads plans with nutrition metadata", () => {
    const nutrition: MealNutrition = {
      calories: 340,
      proteinGrams: 18,
      carbohydratesGrams: 28,
      fatGrams: 17,
      fiberGrams: 4,
    };

    const mealWithNutrition: MealPlanItem = {
      id: "meal-nutr-1",
      mealType: "breakfast",
      name: "Masala Scrambled Eggs with Multigrain Toast",
      description: "Soft eggs with toast.",
      ingredients: ["Eggs", "Multigrain bread", "Butter"],
      preparationTimeMinutes: 12,
      tags: ["quick", "protein"],
      nutrition,
      createdAt: "2026-09-23T00:00:00.000Z",
    };

    const testPlan: TodayNourishPlan = {
      date: todayKey(),
      breakfast: mealWithNutrition,
      lunch: null,
      snack: null,
      dinner: null,
    };

    setTodayPlan(testPlan);

    const reloaded = getTodayPlan(todayKey());
    expect(reloaded).not.toBeNull();
    expect(reloaded?.breakfast?.nutrition).toEqual(nutrition);
    expect(reloaded?.breakfast?.nutrition?.calories).toBe(340);
    expect(reloaded?.breakfast?.nutrition?.proteinGrams).toBe(18);
  });

  it("17. Safely parses legacy plans lacking nutrition metadata without crashing", () => {
    const rawLegacyMeal = {
      id: "legacy-meal-1",
      mealType: "lunch",
      name: "Classic Rice and Dal",
      description: "Simple soothing meal.",
      ingredients: ["Rice", "Moong dal", "Ghee"],
      preparationTimeMinutes: 20,
      tags: ["comforting"],
      createdAt: "2026-09-20T00:00:00.000Z",
    };

    const normalized = normalizeMealPlanItem(rawLegacyMeal);
    expect(normalized).not.toBeNull();
    expect(normalized?.name).toBe("Classic Rice and Dal");
    expect(normalized?.nutrition).toBeUndefined();
  });

  it("17. Normalizes and rejects invalid/negative nutrition values gracefully", () => {
    const invalidNutritionRaw = {
      calories: -100, // Invalid negative
      proteinGrams: "not-a-number", // Invalid type
      carbohydratesGrams: 50,
      fatGrams: 10,
      fiberGrams: 5,
    };

    expect(normalizeMealNutrition(invalidNutritionRaw)).toBeUndefined();
    expect(normalizeMealNutrition(null)).toBeUndefined();
    expect(normalizeMealNutrition({})).toBeUndefined();

    const validRaw = {
      calories: 320.4,
      proteinGrams: 14.1,
      carbohydratesGrams: 45.9,
      fatGrams: 12.0,
      fiberGrams: 6.2,
    };
    const normalized = normalizeMealNutrition(validRaw);
    expect(normalized).toEqual({
      calories: 320,
      proteinGrams: 14,
      carbohydratesGrams: 46,
      fatGrams: 12,
      fiberGrams: 6,
    });
  });

  describe("18. User-Scoped Logout Cleanup & Isolation", () => {
    it("clears user A Nourish state on logout while leaving user B state untouched", () => {
      const userA = "user-alice-123";
      const userB = "user-bob-456";

      // Configure distinct preferences for User A and User B
      setPreferences(
        { ...DEFAULT_NOURISH_PREFERENCES, dietaryPreference: "vegan", cuisines: ["asian"] },
        userA,
      );
      setPreferences(
        {
          ...DEFAULT_NOURISH_PREFERENCES,
          dietaryPreference: "non_vegetarian",
          cuisines: ["continental"],
        },
        userB,
      );

      expect(getPreferences(userA).dietaryPreference).toBe("vegan");
      expect(getPreferences(userB).dietaryPreference).toBe("non_vegetarian");

      // Set distinct plans for User A and User B
      const date = "2026-09-27";
      setTodayPlan(
        {
          date,
          breakfast: {
            id: "a-b",
            mealType: "breakfast",
            name: "Alice Smoothie",
            description: "Refreshing morning smoothie.",
            ingredients: ["berries", "oat milk"],
            createdAt: new Date().toISOString(),
          },
          lunch: null,
          snack: null,
          dinner: null,
        },
        userA,
      );
      setTodayPlan(
        {
          date,
          breakfast: {
            id: "b-b",
            mealType: "breakfast",
            name: "Bob Omelette",
            description: "Warm protein omelette.",
            ingredients: ["eggs", "spinach"],
            createdAt: new Date().toISOString(),
          },
          lunch: null,
          snack: null,
          dinner: null,
        },
        userB,
      );

      // Verify both exist
      expect(getTodayPlan(date, userA)?.breakfast?.name).toBe("Alice Smoothie");
      expect(getTodayPlan(date, userB)?.breakfast?.name).toBe("Bob Omelette");

      // User A logs out
      clearLocalNourish(userA);

      // Verify User A state was wiped clean
      expect(getPreferences(userA).dietaryPreference).toBeNull();
      expect(getTodayPlan(date, userA)).toBeNull();

      // Verify User B state remains completely intact and isolated
      expect(getPreferences(userB).dietaryPreference).toBe("non_vegetarian");
      expect(getPreferences(userB).cuisines).toEqual(["continental"]);
      expect(getTodayPlan(date, userB)?.breakfast?.name).toBe("Bob Omelette");
    });

    it("cleans up user state on SIGNED_OUT simulation and starts clean for next login", () => {
      const user = "user-current-session";
      const date = "2026-09-27";

      setPreferences({ ...DEFAULT_NOURISH_PREFERENCES, dietaryPreference: "vegetarian" }, user);
      setTodayPlan(
        {
          date,
          breakfast: {
            id: "veg-1",
            mealType: "breakfast",
            name: "Warm Oats",
            description: "Comforting warm oats.",
            ingredients: ["oats", "almonds"],
            createdAt: new Date().toISOString(),
          },
          lunch: null,
          snack: null,
          dinner: null,
        },
        user,
      );

      // Simulate SIGNED_OUT cleanup
      clearLocalNourish(user);

      // Verify wiped
      expect(getPreferences(user).dietaryPreference).toBeNull();
      expect(getTodayPlan(date, user)).toBeNull();

      // Simulate new login with User C: starts clean
      const userC = "user-new-session";
      expect(getPreferences(userC).dietaryPreference).toBeNull();
      expect(getTodayPlan(date, userC)).toBeNull();
    });
  });

  /* ─── 7. Milestone N10: Nourish Cloud Persistence & Supabase Integration ─── */
  describe("Milestone N10 — Nourish Cloud Persistence & Supabase Integration", () => {
    const testUserId = "user-nourish-n10-uuid";
    let origSupabaseFrom: typeof supabase.from;
    let origGetSession: typeof supabase.auth.getSession;

    beforeEach(() => {
      setCachedUserId(testUserId);
      origSupabaseFrom = supabase.from;
      origGetSession = supabase.auth.getSession;

      // Default mock for supabase.auth.getSession
      // @ts-expect-error test mock
      supabase.auth.getSession = async () => ({
        data: {
          session: {
            user: { id: testUserId },
          },
        },
        error: null,
      });
    });

    afterEach(() => {
      supabase.from = origSupabaseFrom;
      supabase.auth.getSession = origGetSession;
      setCachedUserId(null);
    });

    /* ── 1. Preferences Cloud Upsert & Allergy Separation ── */
    describe("1. Preferences Cloud Upsert & Allergy Separation", () => {
      it("upserts preferences to Supabase with onConflict user_id and strictly separated allergies", async () => {
        let capturedTable = "";
        let capturedPayload: any = null;
        let capturedOptions: any = null;

        // @ts-expect-error test mock
        supabase.from = mock((table: string) => {
          capturedTable = table;
          return {
            upsert: (payload: any, options: any) => {
              capturedPayload = payload;
              capturedOptions = options;
              return Promise.resolve({ data: null, error: null });
            },
          };
        });

        const prefs: NourishPreferences = {
          dietaryPreference: "vegetarian",
          cuisines: ["asian", "south_indian"],
          likedFoods: ["tofu", "spinach"],
          avoidedFoods: ["refined sugar"],
          allergies: ["peanuts", "tree nuts"],
          cookingTime: "quick",
          wellnessGoal: "more_energy",
        };

        const result = await upsertNourishPreferencesToCloud(prefs, testUserId);

        expect(result.ok).toBe(true);
        expect(capturedTable).toBe("nourish_preferences");
        expect(capturedOptions).toEqual({ onConflict: "user_id" });
        expect(capturedPayload.user_id).toBe(testUserId);
        expect(capturedPayload.dietary_preference).toBe("vegetarian");
        expect(capturedPayload.cuisines).toEqual(["asian", "south_indian"]);
        expect(capturedPayload.liked_foods).toEqual(["tofu", "spinach"]);
        expect(capturedPayload.avoided_foods).toEqual(["refined sugar"]);
        // Crucial: allergies must be isolated as their own text[] column
        expect(capturedPayload.allergies).toEqual(["peanuts", "tree nuts"]);
        expect(capturedPayload.cooking_time).toBe("quick");
        expect(capturedPayload.wellness_goal).toBe("more_energy");
      });

      it("handles network error gracefully and returns offline status", async () => {
        // @ts-expect-error test mock
        supabase.from = mock(() => ({
          upsert: () => {
            return Promise.reject(new TypeError("Failed to fetch"));
          },
        }));

        const prefs: NourishPreferences = {
          ...DEFAULT_NOURISH_PREFERENCES,
          dietaryPreference: "vegan",
        };

        const result = await upsertNourishPreferencesToCloud(prefs, testUserId);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.reason).toBe("offline");
          expect(result.message).toBe("You're offline");
        }
      });

      it("handles cloud error gracefully without throwing", async () => {
        // @ts-expect-error test mock
        supabase.from = mock(() => ({
          upsert: () => {
            return Promise.resolve({
              data: null,
              error: { message: "Database connection timeout", status: 500 },
            });
          },
        }));

        const prefs: NourishPreferences = {
          ...DEFAULT_NOURISH_PREFERENCES,
          dietaryPreference: "eggetarian",
        };

        const result = await upsertNourishPreferencesToCloud(prefs, testUserId);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.reason).toBe("error");
          expect(result.message).toBe("Database connection timeout");
        }
      });
    });

    /* ── 2. Meal Plan Cloud Upsert & Deletion ── */
    describe("2. Meal Plan Cloud Upsert & Deletion", () => {
      it("upserts plan with onConflict user_id,plan_date and serialized slots and swaps", async () => {
        let capturedTable = "";
        let capturedPayload: any = null;
        let capturedOptions: any = null;

        // @ts-expect-error test mock
        supabase.from = mock((table: string) => {
          capturedTable = table;
          return {
            upsert: (payload: any, options: any) => {
              capturedPayload = payload;
              capturedOptions = options;
              return Promise.resolve({ data: null, error: null });
            },
          };
        });

        const date = "2026-10-25";
        const plan: TodayNourishPlan = {
          date,
          breakfast: {
            id: "bf-1",
            mealType: "breakfast",
            name: "Berry Chia Bowl",
            description: "Fresh berries and chia pudding",
            ingredients: ["berries", "chia seeds", "almond milk"],
            nutrition: {
              calories: 340,
              proteinGrams: 10,
              carbohydratesGrams: 45,
              fatGrams: 12,
              fiberGrams: 6,
            },
            createdAt: new Date().toISOString(),
          },
          lunch: null,
          snack: null,
          dinner: null,
        };

        const swaps: any[] = [
          {
            id: "swap-1",
            date,
            mealType: "breakfast",
            originalMeal: null,
            replacedWith: {
              id: "bf-1",
              mealType: "breakfast",
              name: "Berry Chia Bowl",
              description: "Fresh berries and chia pudding",
              ingredients: ["berries", "chia seeds", "almond milk"],
              createdAt: new Date().toISOString(),
            },
            swappedAt: new Date().toISOString(),
            reason: "taste",
          },
        ];

        const result = await upsertNourishPlanToCloud(plan, swaps, testUserId);

        expect(result.ok).toBe(true);
        expect(capturedTable).toBe("nourish_plans");
        expect(capturedOptions).toEqual({ onConflict: "user_id,plan_date" });
        expect(capturedPayload.user_id).toBe(testUserId);
        expect(capturedPayload.plan_date).toBe("2026-10-25");
        expect(capturedPayload.breakfast.name).toBe("Berry Chia Bowl");
        expect(capturedPayload.breakfast.nutrition.calories).toBe(340);
        expect(capturedPayload.lunch).toBeNull();
        expect(capturedPayload.swaps.length).toBe(1);
        expect(capturedPayload.swaps[0].reason).toBe("taste");
      });

      it("deletes meal plan from cloud for specific date", async () => {
        let capturedTable = "";
        let eqCalls: Array<[string, any]> = [];

        // @ts-expect-error test mock
        supabase.from = mock((table: string) => {
          capturedTable = table;
          return {
            delete: () => ({
              eq: (col: string, val: any) => {
                eqCalls.push([col, val]);
                return {
                  eq: (col2: string, val2: any) => {
                    eqCalls.push([col2, val2]);
                    return Promise.resolve({ data: null, error: null });
                  },
                };
              },
            }),
          };
        });

        const result = await deleteNourishPlanFromCloud("2026-10-25", testUserId);

        expect(result.ok).toBe(true);
        expect(capturedTable).toBe("nourish_plans");
        expect(eqCalls).toEqual([
          ["user_id", testUserId],
          ["plan_date", "2026-10-25"],
        ]);
      });
    });

    /* ── 3. Cloud Hydration & In-Flight Protection ── */
    describe("3. Cloud Hydration & In-Flight Protection", () => {
      it("hydrates preferences and recent plans from cloud into local store", async () => {
        const cloudPrefRow = {
          dietary_preference: "vegan",
          cuisines: ["asian"],
          liked_foods: ["tofu"],
          avoided_foods: ["dairy"],
          allergies: ["gluten"],
          cooking_time: "quick",
          wellness_goal: "balanced_eating",
        };

        const cloudPlanRows = [
          {
            plan_date: "2026-10-25",
            breakfast: {
              id: "cloud-bf",
              mealType: "breakfast",
              name: "Cloud Avocado Toast",
              description: "Toasted sourdough with crushed avocado",
              ingredients: ["sourdough", "avocado"],
              nutrition: {
                calories: 320,
                proteinGrams: 8,
                carbohydratesGrams: 30,
                fatGrams: 15,
                fiberGrams: 5,
              },
              createdAt: new Date().toISOString(),
            },
            lunch: null,
            snack: null,
            dinner: null,
            swaps: [],
          },
        ];

        // @ts-expect-error test mock
        supabase.from = mock((table: string) => {
          if (table === "nourish_preferences") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: () => Promise.resolve({ data: cloudPrefRow, error: null }),
                }),
              }),
            };
          }
          if (table === "nourish_plans") {
            return {
              select: () => ({
                eq: () => ({
                  gte: () => ({
                    order: () => Promise.resolve({ data: cloudPlanRows, error: null }),
                  }),
                }),
              }),
            };
          }
          return {};
        });

        await hydrateNourishFromCloud();

        // Verify local store received cloud preferences
        const prefs = getPreferences(testUserId);
        expect(prefs.dietaryPreference).toBe("vegan");
        expect(prefs.cuisines).toEqual(["asian"]);
        expect(prefs.allergies).toEqual(["gluten"]);

        // Verify local store received cloud plan
        const plan = getTodayPlan("2026-10-25", testUserId);
        expect(plan?.breakfast?.name).toBe("Cloud Avocado Toast");
        expect(plan?.breakfast?.nutrition?.calories).toBe(320);
      });

      it("prevents stale cloud preferences from overwriting unsynced local changes (in-flight guard)", async () => {
        // Set local preferences first
        setPreferences(
          {
            ...DEFAULT_NOURISH_PREFERENCES,
            dietaryPreference: "non_vegetarian",
          },
          testUserId,
        );

        // Simulate cloud having older preference
        const cloudPrefRow = {
          dietary_preference: "vegetarian",
          cuisines: [],
          liked_foods: [],
          avoided_foods: [],
          allergies: [],
          cooking_time: null,
          wellness_goal: null,
        };

        let resolveUpsert: (val: any) => void;
        const upsertPromise = new Promise((res) => {
          resolveUpsert = res;
        });

        // @ts-expect-error test mock
        supabase.from = mock((table: string) => {
          if (table === "nourish_preferences") {
            return {
              upsert: () => upsertPromise,
              select: () => ({
                eq: () => ({
                  maybeSingle: () => Promise.resolve({ data: cloudPrefRow, error: null }),
                }),
              }),
            };
          }
          if (table === "nourish_plans") {
            return {
              select: () => ({
                eq: () => ({
                  gte: () => ({
                    order: () => Promise.resolve({ data: [], error: null }),
                  }),
                }),
              }),
            };
          }
          return {};
        });

        // Start cloud upsert in background (sets pendingPreferenceSync = true)
        const saveTask = upsertNourishPreferencesToCloud(getPreferences(testUserId), testUserId);

        // Concurrently run cloud hydration
        await hydrateNourishFromCloud();

        // Local preference must STILL be "non_vegetarian", NOT overwritten by cloud's "vegetarian"!
        expect(getPreferences(testUserId).dietaryPreference).toBe("non_vegetarian");

        // Complete save task
        resolveUpsert!({ data: null, error: null });
        await saveTask;
      });

      it("safely handles empty account with null cloud records", async () => {
        // @ts-expect-error test mock
        supabase.from = mock((table: string) => {
          if (table === "nourish_preferences") {
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: () => Promise.resolve({ data: null, error: null }),
                }),
              }),
            };
          }
          if (table === "nourish_plans") {
            return {
              select: () => ({
                eq: () => ({
                  gte: () => ({
                    order: () => Promise.resolve({ data: [], error: null }),
                  }),
                }),
              }),
            };
          }
          return {};
        });

        await hydrateNourishFromCloud();

        const prefs = getPreferences(testUserId);
        expect(prefs.dietaryPreference).toBeNull();
        const plan = getTodayPlan("2026-10-25", testUserId);
        expect(plan).toBeNull();
      });
    });
  });
});
