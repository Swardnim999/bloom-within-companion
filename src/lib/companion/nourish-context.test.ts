import { describe, it, expect, beforeEach } from "bun:test";
import {
  buildCompanionContext,
  buildCompanionNourishContext,
  type CompanionContext,
  type RawNourishSource,
} from "./context";
import { readCurrentCompanionContext } from "./client-context";
import {
  DEFAULT_NOURISH_PREFERENCES,
  setPreferences,
  setTodayPlan,
  clearLocalNourish,
  recordMealSwap,
  todayKey,
  type MealPlanItem,
  type TodayNourishPlan,
  NOURISH_EVENT,
} from "@/lib/nourish/nourish-store";

import { setCachedUserId } from "@/lib/session";
import { formatContextForPrompt } from "./persona";

describe("Milestone N6B-1 — Nourish Companion Context Layer", () => {
  beforeEach(() => {
    clearLocalNourish();
    clearLocalNourish("user-qa-123");
    clearLocalNourish("user-qa-456");
    clearLocalNourish("user-uuid-789");
    setCachedUserId(null);
  });

  /* ── 1. Nourish context exists when Nourish preferences exist ── */
  it("creates a populated Nourish context when preferences are configured", () => {
    const rawNourish: RawNourishSource = {
      preferences: {
        dietaryPreference: "vegetarian",
        cuisines: ["south_indian", "continental"],
        likedFoods: ["paneer"],
        avoidedFoods: ["mushrooms"],
        allergies: ["peanuts"],
        cookingTime: "quick",
        wellnessGoal: "balanced_eating",
      },
      swapCountToday: 0,
    };

    const ctx = buildCompanionContext({
      nourish: rawNourish,
    });

    expect(ctx.nourish).not.toBeNull();
    expect(ctx.nourish?.preferencesConfigured).toBe(true);
    expect(ctx.nourish?.dietaryPreference).toBe("vegetarian");
    expect(ctx.nourish?.cuisines).toEqual(["south_indian", "continental"]);
    expect(ctx.nourish?.cookingTime).toBe("quick");
    expect(ctx.nourish?.wellnessGoal).toBe("balanced_eating");
    expect(ctx.nourish?.todayPlan).toBeNull();
    expect(ctx.nourish?.swapCountToday).toBe(0);
  });

  /* ── 2. Empty preferences produce an honest unconfigured state ── */
  it("produces an honest unconfigured state when preferences are default/empty", () => {
    const ctx = buildCompanionContext({
      nourish: {
        preferences: { ...DEFAULT_NOURISH_PREFERENCES },
      },
    });

    expect(ctx.nourish).not.toBeNull();
    expect(ctx.nourish?.preferencesConfigured).toBe(false);
    expect(ctx.nourish?.dietaryPreference).toBeNull();
    expect(ctx.nourish?.cuisines).toEqual([]);
    expect(ctx.nourish?.cookingTime).toBeNull();
    expect(ctx.nourish?.wellnessGoal).toBeNull();
    expect(ctx.nourish?.todayPlan).toBeNull();
    expect(ctx.nourish?.swapCountToday).toBe(0);
  });

  /* ── 3. Empty plan produces todayPlan === null ── */
  it("produces todayPlan === null when all slots in today's plan are null or empty", () => {
    const emptyPlan: TodayNourishPlan = {
      date: "2026-9-24",
      breakfast: null,
      lunch: null,
      snack: null,
      dinner: null,
    };

    const ctx = buildCompanionContext({
      nourish: {
        preferences: { ...DEFAULT_NOURISH_PREFERENCES, dietaryPreference: "vegan" },
        todayPlan: emptyPlan,
      },
    });

    expect(ctx.nourish?.preferencesConfigured).toBe(true);
    expect(ctx.nourish?.todayPlan).toBeNull();
  });

  /* ── 4. Partial plan correctly reports populatedCount & isPartiallyPopulated ── */
  it("correctly identifies a partial plan with populatedCount and isPartiallyPopulated === true", () => {
    const partialPlan = {
      date: "2026-9-24",
      breakfast: {
        id: "n-bf-01",
        mealType: "breakfast" as const,
        name: "Vegetable Upma with Mint Chutney",
        description: "Light semolina upma",
        ingredients: ["semolina", "carrots", "peas"],
        nutrition: {
          calories: 280,
          proteinGrams: 8,
          carbohydratesGrams: 42,
          fatGrams: 9,
          fiberGrams: 5,
        },
        createdAt: "2026-09-24T00:00:00.000Z",
      },
      lunch: {
        id: "n-lu-01",
        mealType: "lunch" as const,
        name: "Paneer Bhurji with Whole Wheat Paratha",
        description: "Scrambled spiced paneer",
        ingredients: ["paneer", "onions", "tomatoes"],
        nutrition: {
          calories: 420,
          proteinGrams: 22,
          carbohydratesGrams: 35,
          fatGrams: 20,
          fiberGrams: 6,
        },
        createdAt: "2026-09-24T00:00:00.000Z",
      },
      snack: null,
      dinner: null,
    };

    const ctx = buildCompanionContext({
      nourish: {
        preferences: { dietaryPreference: "vegetarian" },
        todayPlan: partialPlan,
      },
    });

    expect(ctx.nourish?.todayPlan).not.toBeNull();
    expect(ctx.nourish?.todayPlan?.isPartiallyPopulated).toBe(true);
    expect(ctx.nourish?.todayPlan?.populatedCount).toBe(2);
    expect(ctx.nourish?.todayPlan?.breakfast?.name).toBe("Vegetable Upma with Mint Chutney");
    expect(ctx.nourish?.todayPlan?.breakfast?.calories).toBe(280);
    expect(ctx.nourish?.todayPlan?.breakfast?.proteinGrams).toBe(8);
    expect(ctx.nourish?.todayPlan?.lunch?.name).toBe("Paneer Bhurji with Whole Wheat Paratha");
    expect(ctx.nourish?.todayPlan?.lunch?.calories).toBe(420);
    expect(ctx.nourish?.todayPlan?.lunch?.proteinGrams).toBe(22);
    expect(ctx.nourish?.todayPlan?.snack).toBeNull();
    expect(ctx.nourish?.todayPlan?.dinner).toBeNull();
  });

  /* ── 5. Complete plan maps all four meals with isPartiallyPopulated === false ── */
  it("maps all four meals in a complete plan and marks isPartiallyPopulated === false", () => {
    const makeMeal = (name: string, cal: number, pro: number): MealPlanItem => ({
      id: `meal-${name.toLowerCase().replace(/\s+/g, "-")}`,
      mealType: "breakfast",
      name,
      description: "Description",
      ingredients: ["ing1", "ing2"],
      nutrition: {
        calories: cal,
        proteinGrams: pro,
        carbohydratesGrams: 40,
        fatGrams: 10,
        fiberGrams: 5,
      },
      createdAt: "2026-09-24T00:00:00.000Z",
    });

    const fullPlan: TodayNourishPlan = {
      date: "2026-9-24",
      breakfast: makeMeal("Idli with Sambar", 260, 9),
      lunch: makeMeal("Palak Paneer with Roti", 450, 24),
      snack: makeMeal("Spiced Roasted Makhana", 180, 5),
      dinner: makeMeal("Moong Dal Khichdi", 320, 14),
    };

    const ctx = buildCompanionContext({
      nourish: {
        preferences: { dietaryPreference: "vegetarian" },
        todayPlan: fullPlan,
      },
    });

    expect(ctx.nourish?.todayPlan).not.toBeNull();
    expect(ctx.nourish?.todayPlan?.isPartiallyPopulated).toBe(false);
    expect(ctx.nourish?.todayPlan?.populatedCount).toBe(4);
    expect(ctx.nourish?.todayPlan?.breakfast?.name).toBe("Idli with Sambar");
    expect(ctx.nourish?.todayPlan?.lunch?.name).toBe("Palak Paneer with Roti");
    expect(ctx.nourish?.todayPlan?.snack?.name).toBe("Spiced Roasted Makhana");
    expect(ctx.nourish?.todayPlan?.dinner?.name).toBe("Moong Dal Khichdi");
  });

  /* ── 6. Calories/protein are preserved when available ── */
  it("accurately preserves calories and protein when present", () => {
    const ctx = buildCompanionContext({
      nourish: {
        todayPlan: {
          breakfast: {
            name: "Masala Omelette",
            nutrition: { calories: 310, proteinGrams: 18 },
          },
        },
      },
    });

    expect(ctx.nourish?.todayPlan?.breakfast?.calories).toBe(310);
    expect(ctx.nourish?.todayPlan?.breakfast?.proteinGrams).toBe(18);
  });

  /* ── 7. Missing nutrition remains missing ── */
  it("keeps calories and protein undefined when nutrition is omitted, never inventing values", () => {
    const ctx = buildCompanionContext({
      nourish: {
        todayPlan: {
          breakfast: {
            name: "Simple Porridge",
            // No nutrition property provided
          },
        },
      },
    });

    const bf = ctx.nourish?.todayPlan?.breakfast;
    expect(bf).toBeDefined();
    expect(bf?.name).toBe("Simple Porridge");
    expect(bf?.calories).toBeUndefined();
    expect(bf?.proteinGrams).toBeUndefined();
    expect("calories" in (bf ?? {})).toBe(false);
    expect("proteinGrams" in (bf ?? {})).toBe(false);
  });

  /* ── 8. Malformed Nourish data is safely normalized ── */
  it("safely normalizes malformed, corrupted, or unexpected Nourish data without throwing", () => {
    const malformedRaw = {
      preferences: {
        dietaryPreference: "carnivore_extreme_keto", // Invalid preference
        cuisines: ["south_indian", "martian_cuisine", 12345], // Contains invalid cuisines
        cookingTime: "teleportation", // Invalid cooking time
        wellnessGoal: "fly_to_moon", // Invalid wellness goal
        allergies: "peanut", // Invalid format (string instead of array)
      },
      todayPlan: "not-an-object", // Completely invalid plan
      swapCountToday: -5, // Negative number
      preferencesConfigured: "not-a-boolean",
    } as unknown as RawNourishSource;

    const result = buildCompanionNourishContext(malformedRaw);

    expect(result).not.toBeNull();
    expect(result?.dietaryPreference).toBeNull();
    expect(result?.cuisines).toEqual(["south_indian"]); // Only valid cuisine retained
    expect(result?.cookingTime).toBeNull();
    expect(result?.wellnessGoal).toBeNull();
    expect(result?.todayPlan).toBeNull();
    expect(result?.swapCountToday).toBe(0); // Normalized from negative number
  });

  /* ── 9. Swap count is derived without exposing swap records ── */
  it("derives swap count as a bounded number without exposing swap records or history", () => {
    const rawNourish: RawNourishSource = {
      preferences: { dietaryPreference: "vegetarian" },
      swapCountToday: 3,
    };

    const ctx = buildCompanionContext({ nourish: rawNourish });

    expect(ctx.nourish?.swapCountToday).toBe(3);
    const n = ctx.nourish as Record<string, unknown>;
    expect(n.swaps).toBeUndefined();
    expect(n.swapHistory).toBeUndefined();
    expect(n.records).toBeUndefined();
    expect(n.originalMeal).toBeUndefined();
    expect(n.replacedWith).toBeUndefined();
  });

  /* ── 10. Privacy: Strict absence of sensitive fields ── */
  it("strictly excludes raw allergies, avoided foods, meal IDs, ingredients, tags, macros, and credentials", () => {
    const fullPlanWithSecrets = {
      date: "2026-9-24",
      breakfast: {
        id: "internal-meal-uuid-12345",
        mealType: "breakfast" as const,
        name: "Avocado Toast",
        description: "Sourdough toast with crushed avocado",
        ingredients: ["sourdough bread", "avocado", "lemon juice", "chili flakes"],
        tags: ["vegan", "quick", "breakfast"],
        nutrition: {
          calories: 290,
          proteinGrams: 7,
          carbohydratesGrams: 32,
          fatGrams: 16,
          fiberGrams: 8,
        },
        createdAt: "2026-09-24T00:00:00.000Z",
        token: "secret-token",
        userId: "user-uuid-999",
      },
    };

    const ctx = buildCompanionContext({
      nourish: {
        preferences: {
          dietaryPreference: "vegan",
          cuisines: ["continental"],
          likedFoods: ["avocado", "sourdough"],
          avoidedFoods: ["cilantro", "bell pepper"],
          allergies: ["peanuts", "dairy", "shellfish"],
          cookingTime: "quick",
          wellnessGoal: "more_energy",
        },
        todayPlan: fullPlanWithSecrets,
        swapCountToday: 1,
      },
    });

    const nourish = ctx.nourish as unknown as Record<string, unknown>;

    // Preferences privacy checks
    expect(nourish.allergies).toBeUndefined();
    expect(nourish.avoidedFoods).toBeUndefined();
    expect(nourish.likedFoods).toBeUndefined();
    expect(nourish.token).toBeUndefined();
    expect(nourish.userId).toBeUndefined();
    expect(nourish.email).toBeUndefined();
    expect(nourish.password).toBeUndefined();

    // Meal item privacy checks
    const breakfast = ctx.nourish?.todayPlan?.breakfast as unknown as Record<string, unknown>;
    expect(breakfast).toBeDefined();
    expect(breakfast.id).toBeUndefined(); // Internal meal ID excluded
    expect(breakfast.description).toBeUndefined(); // Description excluded
    expect(breakfast.ingredients).toBeUndefined(); // Ingredients excluded
    expect(breakfast.tags).toBeUndefined(); // Tags excluded
    expect(breakfast.carbohydratesGrams).toBeUndefined(); // Carbs excluded
    expect(breakfast.fatGrams).toBeUndefined(); // Fat excluded
    expect(breakfast.fiberGrams).toBeUndefined(); // Fiber excluded
    expect(breakfast.createdAt).toBeUndefined(); // Timestamp excluded
    expect(breakfast.token).toBeUndefined();
    expect(breakfast.userId).toBeUndefined();

    // Only allowlisted fields exist on the meal item
    expect(Object.keys(breakfast).sort()).toEqual(["calories", "name", "proteinGrams"]);
  });

  /* ── 11. Client context integration with Nourish store & event reactivity ── */
  it("reads Nourish state in readCurrentCompanionContext and includes NOURISH_EVENT", () => {
    // 1. Verify NOURISH_EVENT constant
    expect(NOURISH_EVENT).toBe("bloom-nourish-change");

    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;

    try {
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

      // 2. Set up store data
      setPreferences({
        dietaryPreference: "vegetarian",
        cuisines: ["indian"],
        likedFoods: [],
        avoidedFoods: [],
        allergies: [],
        cookingTime: "normal",
        wellnessGoal: "balanced_eating",
      });

      const now = new Date();
      const dKey = todayKey(now);

      setTodayPlan({
        date: dKey,
        breakfast: {
          id: "n-bf-poha",
          mealType: "breakfast",
          name: "Kanda Poha",
          description: "Flattened rice with onions",
          ingredients: ["poha", "onion", "mustard seeds"],
          nutrition: {
            calories: 250,
            proteinGrams: 6,
            carbohydratesGrams: 45,
            fatGrams: 6,
            fiberGrams: 4,
          },
          createdAt: "2026-09-24T00:00:00.000Z",
        },
        lunch: null,
        snack: null,
        dinner: null,
      });

      recordMealSwap({
        date: dKey,
        mealType: "breakfast",
        originalMeal: null,
        replacedWith: {
          id: "n-bf-upma",
          mealType: "breakfast",
          name: "Vegetable Upma",
          description: "Semolina upma",
          ingredients: ["semolina", "carrots"],
          nutrition: {
            calories: 280,
            proteinGrams: 8,
            carbohydratesGrams: 40,
            fatGrams: 8,
            fiberGrams: 5,
          },
          createdAt: "2026-09-24T00:00:00.000Z",
        },
      });

      // Read companion context
      const ctx = readCurrentCompanionContext({ date: now });

      expect(ctx.nourish).not.toBeNull();
      expect(ctx.nourish?.preferencesConfigured).toBe(true);
      expect(ctx.nourish?.dietaryPreference).toBe("vegetarian");
      expect(ctx.nourish?.cuisines).toEqual(["indian"]);
      expect(ctx.nourish?.swapCountToday).toBe(1);
      expect(ctx.nourish?.todayPlan?.breakfast?.name).toBe("Vegetable Upma");
      expect(ctx.nourish?.todayPlan?.breakfast?.calories).toBe(280);
      expect(ctx.nourish?.todayPlan?.breakfast?.proteinGrams).toBe(8);
    } finally {
      globalThis.window = origWindow;
    }
  });

  /* ── 12. Existing Companion context behavior remains unchanged ── */
  it("preserves all existing user, cycle, today, patterns, and historical context behavior", () => {
    const ctx: CompanionContext = buildCompanionContext({
      profile: {
        name: "Sarah Parker",
        goals: ["Regular check-ins", "Better sleep"],
        cycleLength: "28",
        periodLength: "5",
      },
      todayMood: "blooming",
      todaySymptoms: ["cramps", "energized"],
      todayWaterGlasses: 6,
      hydrationStreak: 4,
      hydrationWeeklyAverage: 5.5,
      isRestfulDay: true,
      restfulDaysCountPastMonth: 8,
    });

    // Existing slices are intact
    expect(ctx.user.firstName).toBe("Sarah");
    expect(ctx.user.goals).toEqual(["Regular check-ins", "Better sleep"]);
    expect(ctx.today.mood?.key).toBe("blooming");
    expect(ctx.today.hydration.glasses).toBe(6);
    expect(ctx.today.hydration.streak).toBe(4);
    expect(ctx.today.selfCare.isRestfulDay).toBe(true);
    expect(ctx.patterns.restfulDaysCountPastMonth).toBe(8);

    // Nourish slice is null when omitted
    expect(ctx.nourish).toBeNull();
  });

  /* ── 13. N6D Regression: User-scoped Nourish plan handoff to Companion context ── */
  it("reproduces N6D blocker & verifies fix: user-scoped today's Nourish plan is read by Companion context when userId is passed", () => {
    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;

    try {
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

      const userId = "user-qa-123";
      const now = new Date();
      const dKey = todayKey(now);

      // Populate user-scoped Nourish plan (as done on /nourish)
      setPreferences(
        {
          dietaryPreference: "vegetarian",
          cuisines: ["indian"],
          likedFoods: ["berries"],
          avoidedFoods: [],
          allergies: ["peanuts"],
          cookingTime: "quick",
          wellnessGoal: "balanced_eating",
        },
        userId,
      );

      setTodayPlan(
        {
          date: dKey,
          breakfast: {
            id: "n-bf-oatmeal",
            mealType: "breakfast",
            name: "Warm Berry Oatmeal",
            description: "Hearty oats with fresh blueberries and chia seeds",
            ingredients: ["rolled oats", "blueberries", "chia seeds", "almond milk"],
            nutrition: {
              calories: 310,
              proteinGrams: 10,
              carbohydratesGrams: 52,
              fatGrams: 6,
              fiberGrams: 8,
            },
            createdAt: now.toISOString(),
          },
          lunch: {
            id: "n-lu-bowl",
            mealType: "lunch",
            name: "Quinoa Buddha Bowl",
            description: "Roasted vegetables with spiced chickpeas",
            ingredients: ["quinoa", "chickpeas", "avocado", "spinach"],
            nutrition: {
              calories: 450,
              proteinGrams: 16,
              carbohydratesGrams: 62,
              fatGrams: 14,
              fiberGrams: 12,
            },
            createdAt: now.toISOString(),
          },
          snack: {
            id: "n-sn-smoothie",
            mealType: "snack",
            name: "Berry Chia Smoothie",
            description: "Refreshing berry blend",
            ingredients: ["berries", "greek yogurt"],
            nutrition: {
              calories: 180,
              proteinGrams: 9,
              carbohydratesGrams: 28,
              fatGrams: 3,
              fiberGrams: 4,
            },
            createdAt: now.toISOString(),
          },
          dinner: {
            id: "n-di-curry",
            mealType: "dinner",
            name: "Lentil Coconut Dahl",
            description: "Soothing red lentils with coconut cream",
            ingredients: ["red lentils", "coconut milk", "turmeric", "spinach"],
            nutrition: {
              calories: 420,
              proteinGrams: 18,
              carbohydratesGrams: 54,
              fatGrams: 12,
              fiberGrams: 11,
            },
            createdAt: now.toISOString(),
          },
        },
        userId,
      );

      // Verify that the plan was persisted under the user-scoped key, not the unscoped key
      const userKey = `bloom.nourish.v1.${userId}`;
      const baseKey = "bloom.nourish.v1";
      expect(storage[userKey]).toBeDefined();
      expect(storage[baseKey]).toBeUndefined();

      // Read companion context with userId (as done on /companion)
      const ctx = readCurrentCompanionContext({ date: now, userId });

      expect(ctx.nourish).not.toBeNull();
      expect(ctx.nourish?.preferencesConfigured).toBe(true);
      expect(ctx.nourish?.dietaryPreference).toBe("vegetarian");
      expect(ctx.nourish?.todayPlan).not.toBeNull();
      expect(ctx.nourish?.todayPlan?.populatedCount).toBe(4);
      expect(ctx.nourish?.todayPlan?.isPartiallyPopulated).toBe(false);

      // Verify breakfast is populated with sanitized fields
      expect(ctx.nourish?.todayPlan?.breakfast?.name).toBe("Warm Berry Oatmeal");
      expect(ctx.nourish?.todayPlan?.breakfast?.calories).toBe(310);
      expect(ctx.nourish?.todayPlan?.breakfast?.proteinGrams).toBe(10);

      // Verify privacy isolation: ingredients, allergies, and raw UUIDs must NOT be on todayPlan
      expect(
        (ctx.nourish?.todayPlan?.breakfast as Record<string, unknown>).ingredients,
      ).toBeUndefined();
      expect(
        (ctx.nourish?.todayPlan?.breakfast as Record<string, unknown>).allergies,
      ).toBeUndefined();
      expect((ctx.nourish?.todayPlan?.breakfast as Record<string, unknown>).id).toBeUndefined();
    } finally {
      globalThis.window = origWindow;
    }
  });

  /* ── 14. N6D Regression: Auto-resolves user-scoped plan via getCachedUserId ── */
  it("resolves user-scoped plan via getCachedUserId when userId is omitted from options", () => {
    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;

    try {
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

      const userId = "user-qa-456";
      const now = new Date();
      const dKey = todayKey(now);

      // Simulate cached active session
      setCachedUserId(userId);

      setTodayPlan(
        {
          date: dKey,
          breakfast: {
            id: "n-bf-poha",
            mealType: "breakfast",
            name: "Lemon Poha",
            description: "Flattened rice with lemon and peanuts",
            ingredients: ["flattened rice", "lemon", "curry leaves"],
            nutrition: {
              calories: 260,
              proteinGrams: 5,
              carbohydratesGrams: 48,
              fatGrams: 6,
              fiberGrams: 3,
            },
            createdAt: now.toISOString(),
          },
          lunch: null,
          snack: null,
          dinner: null,
        },
        userId,
      );

      // Read companion context WITHOUT explicit userId option
      const ctx = readCurrentCompanionContext({ date: now });

      expect(ctx.nourish).not.toBeNull();
      expect(ctx.nourish?.todayPlan).not.toBeNull();
      expect(ctx.nourish?.todayPlan?.breakfast?.name).toBe("Lemon Poha");
      expect(ctx.nourish?.todayPlan?.breakfast?.calories).toBe(260);
      expect(ctx.nourish?.todayPlan?.breakfast?.proteinGrams).toBe(5);
    } finally {
      globalThis.window = origWindow;
    }
  });

  /* ── 15. N6D Regression: Full navigation transition simulation (Nourish -> Companion -> Prompt) ── */
  it("simulates /nourish -> /companion navigation transition, ensuring prompt formatting sees today's meals", () => {
    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;

    try {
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

      const userId = "user-uuid-789";
      const now = new Date();
      const dKey = todayKey(now);

      // 1. User enters /nourish and creates today's plan
      setTodayPlan(
        {
          date: dKey,
          breakfast: {
            id: "n-bf-avotoast",
            mealType: "breakfast",
            name: "Avocado Sourdough Toast",
            description: "Toasted sourdough topped with smashed avocado and seeds",
            ingredients: ["sourdough", "avocado", "pumpkin seeds"],
            nutrition: {
              calories: 340,
              proteinGrams: 9,
              carbohydratesGrams: 38,
              fatGrams: 16,
              fiberGrams: 7,
            },
            createdAt: now.toISOString(),
          },
          lunch: {
            id: "n-lu-lentil",
            mealType: "lunch",
            name: "Lentil Vegetable Soup",
            description: "Hearty warming soup with sourdough croutons",
            ingredients: ["green lentils", "carrots", "celery", "vegetable broth"],
            nutrition: {
              calories: 380,
              proteinGrams: 18,
              carbohydratesGrams: 52,
              fatGrams: 7,
              fiberGrams: 14,
            },
            createdAt: now.toISOString(),
          },
          snack: null,
          dinner: null,
        },
        userId,
      );

      // 2. User navigates to /companion (Route supplies userId)
      const companionContext = readCurrentCompanionContext({ date: now, userId });

      // 3. Format context for prompt as done when Gemini generates the reply
      const prompt = formatContextForPrompt(companionContext);

      // 4. Assert: Bloom context clearly includes the populated meals
      expect(prompt).toContain("Today's Nourish plan:");
      expect(prompt).toContain("Breakfast: Avocado Sourdough Toast (~340 kcal, ~9g protein)");
      expect(prompt).toContain("Lunch: Lentil Vegetable Soup (~380 kcal, ~18g protein)");
      expect(prompt).toContain("Today's plan has 2 populated meals.");
      expect(prompt).toContain("Today's plan is partial.");

      // 5. Assert: Does NOT contain the missing plan fallback
      expect(prompt).not.toContain("No meals planned for today yet.");

      // 6. Assert: Privacy boundary preserved — NO raw ingredients or userId in the prompt
      expect(prompt).not.toContain("pumpkin seeds");
      expect(prompt).not.toContain(userId);
    } finally {
      globalThis.window = origWindow;
    }
  });

  /* ── 16. N6D Regression: Strict User-Scoping Isolation & No Unscoped Fallback for Authenticated Users ── */
  it("enforces strict user-scoping: user A sees their plan, user B gets no plan, and authenticated users never read unscoped key", () => {
    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;

    try {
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

      const userA = "user-alice-111";
      const userB = "user-bob-222";
      const userC = "user-charlie-333";
      const now = new Date();
      const dKey = todayKey(now);

      // 1. Populate user A's scoped plan
      setTodayPlan(
        {
          date: dKey,
          breakfast: {
            id: "n-bf-pancake",
            mealType: "breakfast",
            name: "Berry Pancakes",
            description: "Fluffy pancakes with warm berries",
            ingredients: ["flour", "berries", "maple syrup"],
            nutrition: {
              calories: 350,
              proteinGrams: 8,
              carbohydratesGrams: 55,
              fatGrams: 8,
              fiberGrams: 4,
            },
            createdAt: now.toISOString(),
          },
          lunch: null,
          snack: null,
          dinner: null,
        },
        userA,
      );

      // 2. Populate a legacy/unscoped plan on the global key bloom.nourish.v1
      setTodayPlan({
        date: dKey,
        breakfast: {
          id: "n-bf-unscoped",
          mealType: "breakfast",
          name: "Legacy Unscoped Toast",
          description: "Unscoped toast from old version or guest",
          ingredients: ["bread"],
          nutrition: {
            calories: 150,
            proteinGrams: 4,
            carbohydratesGrams: 25,
            fatGrams: 2,
            fiberGrams: 2,
          },
          createdAt: now.toISOString(),
        },
        lunch: null,
        snack: null,
        dinner: null,
      });

      // Verify physical storage distribution
      expect(storage[`bloom.nourish.v1.${userA}`]).toBeDefined();
      expect(storage["bloom.nourish.v1"]).toBeDefined();
      expect(storage[`bloom.nourish.v1.${userB}`]).toBeUndefined();
      expect(storage[`bloom.nourish.v1.${userC}`]).toBeUndefined();

      // 3. User A reads Companion context -> sees user A's plan
      const ctxA = readCurrentCompanionContext({ date: now, userId: userA });
      expect(ctxA.nourish?.todayPlan).not.toBeNull();
      expect(ctxA.nourish?.todayPlan?.breakfast?.name).toBe("Berry Pancakes");

      // 4. User B reads Companion context (has no plan) -> returns NULL plan
      //    CRITICAL: User B must NEVER receive User A's plan or fall back to unscoped key
      const ctxB = readCurrentCompanionContext({ date: now, userId: userB });
      expect(ctxB.nourish?.todayPlan).toBeNull();

      // 5. User C reads Companion context via cached session -> returns NULL plan
      //    CRITICAL: Authenticated Companion must NEVER read the unscoped key
      setCachedUserId(userC);
      const ctxC = readCurrentCompanionContext({ date: now });
      expect(ctxC.nourish?.todayPlan).toBeNull();

      // 6. Explicit unauthenticated flow (userId: null) -> reads the unscoped key
      setCachedUserId(null);
      const ctxUnauthenticated = readCurrentCompanionContext({ date: now, userId: null });
      expect(ctxUnauthenticated.nourish?.todayPlan).not.toBeNull();
      expect(ctxUnauthenticated.nourish?.todayPlan?.breakfast?.name).toBe("Legacy Unscoped Toast");
    } finally {
      globalThis.window = origWindow;
    }
  });
});
