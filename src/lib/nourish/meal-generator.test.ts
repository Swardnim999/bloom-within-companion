import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  generateTodayNourishPlan,
  scoreCandidate,
  filterSafeCandidates,
  calculateCookingTimeScore,
  calculateWellnessGoalScore,
  calculateVarietyScore,
  candidateToMealPlanItem,
  SCORING_WEIGHTS,
} from "./meal-generator";
import { NOURISH_MEAL_CATALOG, type NourishMealCandidate } from "./meal-catalog";
import {
  getPreferences,
  setPreferences,
  getTodayPlan,
  setTodayPlan,
  clearLocalNourish,
  todayKey,
  DEFAULT_NOURISH_PREFERENCES,
  type NourishPreferences,
  type MealType,
  MEAL_TYPES,
  DIETARY_PREFERENCES,
  CUISINE_PREFERENCES,
} from "./nourish-store";

describe("Milestone N4 — Meal Generator & Preference Scoring System", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  const testUserId = "user-n4-gen-test";

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;

    globalThis.window = {
      localStorage: {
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
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    clearLocalNourish(testUserId);
  });

  afterEach(() => {
    clearLocalNourish(testUserId);
    globalThis.window = origWindow;
  });

  /* ─── 1–4. CATALOG COMPLETENESS & QUALITY ─── */
  describe("1–4. Curated Meal Catalog Completeness", () => {
    it("1. Catalog contains realistic candidates with all required fields", () => {
      expect(NOURISH_MEAL_CATALOG.length >= 30).toBe(true);

      for (const item of NOURISH_MEAL_CATALOG) {
        expect(typeof item.id).toBe("string");
        expect(item.id.trim().length > 0).toBe(true);
        expect(typeof item.name).toBe("string");
        expect(item.name.trim().length > 0).toBe(true);
        expect(typeof item.description).toBe("string");
        expect(Array.isArray(item.ingredients)).toBe(true);
        expect(item.ingredients.length >= 2).toBe(true);
        expect(typeof item.preparationTimeMinutes).toBe("number");
        expect(item.preparationTimeMinutes > 0).toBe(true);
        expect(Array.isArray(item.tags)).toBe(true);
      }
    });

    it("2. Each candidate has a valid mealType and target counts per slot are satisfied", () => {
      const counts: Record<MealType, number> = {
        breakfast: 0,
        lunch: 0,
        snack: 0,
        dinner: 0,
      };

      for (const item of NOURISH_MEAL_CATALOG) {
        expect(MEAL_TYPES).toContain(item.mealType);
        counts[item.mealType]++;
      }

      // Approximately 8-12 breakfast, 8-12 lunch, 6-10 snack, 8-12 dinner
      expect(counts.breakfast >= 8).toBe(true);
      expect(counts.lunch >= 8).toBe(true);
      expect(counts.snack >= 6).toBe(true);
      expect(counts.dinner >= 8).toBe(true);
    });

    it("3. Each candidate has explicit dietary metadata from recognized types", () => {
      for (const item of NOURISH_MEAL_CATALOG) {
        expect(Array.isArray(item.dietaryTypes)).toBe(true);
        expect(item.dietaryTypes.length >= 1).toBe(true);
        for (const diet of item.dietaryTypes) {
          expect(DIETARY_PREFERENCES).toContain(diet);
        }
      }
    });

    it("4. Each candidate has explicit cuisine metadata", () => {
      for (const item of NOURISH_MEAL_CATALOG) {
        expect(Array.isArray(item.cuisines)).toBe(true);
        expect(item.cuisines.length >= 1).toBe(true);
        for (const cuisine of item.cuisines) {
          expect(CUISINE_PREFERENCES).toContain(cuisine);
        }
      }
    });
  });

  /* ─── 5–10. SAFETY & AVOIDED FOODS BEHAVIOR ─── */
  describe("5–10. Safety Gate & Avoided Food Behavior", () => {
    it("5. Allergic candidate is rejected before scoring", () => {
      const candidate: NourishMealCandidate = {
        id: "test-peanuts",
        mealType: "lunch",
        name: "Peanut Pad Thai",
        description: "Pad Thai with crushed peanuts.",
        ingredients: ["Rice noodles", "Tofu", "Peanuts"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["asian"],
        preparationTimeMinutes: 20,
        tags: ["wholesome"],
      };

      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["peanuts"],
      };

      const safe = filterSafeCandidates([candidate], prefs);
      expect(safe.length).toBe(0);
    });

    it("6. Allergy matching is case-insensitive and trims whitespace", () => {
      const candidate: NourishMealCandidate = {
        id: "test-poha",
        mealType: "breakfast",
        name: "Classic Poha",
        description: "Flattened rice with peanuts.",
        ingredients: ["Flattened rice", "Peanuts", "Turmeric"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["indian"],
        preparationTimeMinutes: 15,
        tags: ["quick"],
      };

      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["   PEANUT  "],
      };

      const safe = filterSafeCandidates([candidate], prefs);
      expect(safe.length).toBe(0);
    });

    it("7. Reasonable allergen variants (groundnut -> peanut) are handled cleanly", () => {
      const candidate: NourishMealCandidate = {
        id: "test-groundnut-dish",
        mealType: "dinner",
        name: "Dish with Groundnut Chutney",
        description: "Warm dish.",
        ingredients: ["Rice", "Groundnuts"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["indian"],
        preparationTimeMinutes: 20,
        tags: ["comforting"],
      };

      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["peanut"],
      };

      const safe = filterSafeCandidates([candidate], prefs);
      expect(safe.length).toBe(0);
    });

    it("8. Dietary incompatibility is rejected as a hard constraint", () => {
      const chickenDish: NourishMealCandidate = {
        id: "test-chicken",
        mealType: "dinner",
        name: "Herb Chicken",
        description: "Grilled chicken.",
        ingredients: ["Chicken breast", "Rosemary", "Olive oil"],
        dietaryTypes: ["non_vegetarian"],
        cuisines: ["continental"],
        preparationTimeMinutes: 25,
        tags: ["protein"],
      };

      const vegetarianPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
      };

      const safe = filterSafeCandidates([chickenDish], vegetarianPrefs);
      expect(safe.length).toBe(0);
    });

    it("9. Allergy rejection happens before scoring: score is never computed for unsafe meals", () => {
      const allergicCandidate: NourishMealCandidate = {
        id: "allergic-dish",
        mealType: "breakfast",
        name: "Peanut Oats",
        description: "Oats with peanuts.",
        ingredients: ["Rolled oats", "Peanuts"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["continental"],
        preparationTimeMinutes: 10,
        tags: ["quick"],
      };

      const safeCandidate: NourishMealCandidate = {
        id: "safe-dish",
        mealType: "breakfast",
        name: "Berry Oats",
        description: "Oats with blueberries.",
        ingredients: ["Rolled oats", "Blueberries"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["continental"],
        preparationTimeMinutes: 10,
        tags: ["quick"],
      };

      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["peanuts"],
        likedFoods: ["rolled oats"],
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23", [allergicCandidate, safeCandidate]);
      expect(plan.breakfast?.name).toBe("Berry Oats");
    });

    it("10. Avoided foods do NOT behave like allergies: candidate remains eligible but with negative score penalty", () => {
      const candidateWithAvoided: NourishMealCandidate = {
        id: "dish-coriander",
        mealType: "lunch",
        name: "Lentil Soup with Coriander",
        description: "Warm soup with a hint of fresh coriander.",
        ingredients: ["Yellow lentils", "Rice", "Coriander"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["indian"],
        preparationTimeMinutes: 20,
        tags: ["comforting"],
      };

      const prefsWithAvoided: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        avoidedFoods: ["coriander"],
      };

      // 1. Safety check passes (it is NOT an allergy)
      const safe = filterSafeCandidates([candidateWithAvoided], prefsWithAvoided);
      expect(safe.length).toBe(1);

      // 2. Score breakdown reflects avoided food penalty
      const breakdown = scoreCandidate(candidateWithAvoided, prefsWithAvoided);
      expect(breakdown.avoidedFoodScore).toBe(-SCORING_WEIGHTS.avoidedFoodPenalty);
    });
  });

  /* ─── 11–12. LIKED FOODS ─── */
  describe("11–12. Liked Foods Scoring", () => {
    const paneerDish: NourishMealCandidate = {
      id: "dish-paneer",
      mealType: "lunch",
      name: "Palak Paneer",
      description: "Creamy paneer in spinach.",
      ingredients: ["Paneer", "Spinach", "Garlic"],
      dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
      cuisines: ["north_indian"],
      preparationTimeMinutes: 25,
      tags: ["wholesome"],
    };

    it("11. Matching liked food increases score", () => {
      const neutralPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
      };

      const likedPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        likedFoods: ["paneer"],
      };

      const neutralScore = scoreCandidate(paneerDish, neutralPrefs).totalScore;
      const likedScore = scoreCandidate(paneerDish, likedPrefs).totalScore;

      expect(likedScore).toBe(neutralScore + SCORING_WEIGHTS.likedFoodMatch);
    });

    it("12. Matching liked food is case-insensitive", () => {
      const likedPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        likedFoods: ["  PANEER  "],
      };

      const breakdown = scoreCandidate(paneerDish, likedPrefs);
      expect(breakdown.likedFoodScore).toBe(SCORING_WEIGHTS.likedFoodMatch);
    });
  });

  /* ─── 13–14. CUISINE PREFERENCES ─── */
  describe("13–14. Cuisine Preferences Scoring", () => {
    const indianDish: NourishMealCandidate = {
      id: "dish-dal",
      mealType: "dinner",
      name: "Moong Dal Khichdi",
      description: "One pot khichdi.",
      ingredients: ["Yellow moong dal", "Rice", "Cumin"],
      dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
      cuisines: ["indian"],
      preparationTimeMinutes: 25,
      tags: ["comforting"],
    };

    it("13. Matching cuisine increases score", () => {
      const neutralPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
      };

      const cuisinePrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        cuisines: ["indian"],
      };

      const neutralScore = scoreCandidate(indianDish, neutralPrefs).totalScore;
      const matchingScore = scoreCandidate(indianDish, cuisinePrefs).totalScore;

      expect(matchingScore).toBe(neutralScore + SCORING_WEIGHTS.cuisineMatch);
    });

    it("14. No cuisine preference does not penalize any cuisine", () => {
      const emptyPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        cuisines: [],
      };

      const breakdown = scoreCandidate(indianDish, emptyPrefs);
      expect(breakdown.cuisineScore).toBe(0);
    });
  });

  /* ─── 15–16. COOKING TIME ─── */
  describe("15–16. Cooking Time Scoring", () => {
    it("15. Matching cooking-time preference scores higher", () => {
      const quickDishTime = 10;
      const longDishTime = 35;

      const scoreQuickWithQuickPref = calculateCookingTimeScore(quickDishTime, "quick");
      const scoreLongWithQuickPref = calculateCookingTimeScore(longDishTime, "quick");

      expect(scoreQuickWithQuickPref).toBe(SCORING_WEIGHTS.cookingTimeMatch);
      expect(scoreLongWithQuickPref).toBe(0);
      expect(scoreQuickWithQuickPref > scoreLongWithQuickPref).toBe(true);
    });

    it("16. Slightly-outside-range meals remain eligible with partial score", () => {
      const slightlyOutsideTime = 18; // >15 but <= 25 for quick
      const partialScore = calculateCookingTimeScore(slightlyOutsideTime, "quick");

      expect(partialScore > 0).toBe(true);
      expect(partialScore < SCORING_WEIGHTS.cookingTimeMatch).toBe(true);
    });
  });

  /* ─── 17. WELLNESS GOAL ─── */
  describe("17. Wellness Goal Scoring", () => {
    it("17. Wellness goal affects ranking without medical claims", () => {
      const balancedTags = ["wholesome", "balanced"];
      const scoreBalanced = calculateWellnessGoalScore(balancedTags, "balanced_eating");
      expect(scoreBalanced).toBe(SCORING_WEIGHTS.wellnessGoalMatch);

      const scoreUnmatched = calculateWellnessGoalScore(["unrelated"], "balanced_eating");
      expect(scoreUnmatched).toBe(0);
    });
  });

  /* ─── 18–19. VARIETY ─── */
  describe("18–19. Variety Handling", () => {
    it("18. Exact duplicate meal is never selected twice in the same plan", () => {
      const dualSlotCandidate: NourishMealCandidate = {
        id: "versatile-rice-dish",
        mealType: "lunch",
        name: "Versatile Rice Bowl",
        description: "Bowl of rice.",
        ingredients: ["Rice", "Veggies"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["asian"],
        preparationTimeMinutes: 20,
        tags: ["wholesome"],
      };

      // Even if candidate catalog had identical IDs, generator excludes selectedCandidateIds
      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23", [
        dualSlotCandidate,
      ]);

      const selectedIds = [
        plan.breakfast?.id,
        plan.lunch?.id,
        plan.snack?.id,
        plan.dinner?.id,
      ].filter(Boolean);

      const uniqueIds = new Set(selectedIds);
      expect(uniqueIds.size).toBe(selectedIds.length);
    });

    it("19. Variety behavior gives positive score bonus for novel ingredients", () => {
      const candidate: NourishMealCandidate = {
        id: "fresh-spinach",
        mealType: "dinner",
        name: "Fresh Spinach Salad",
        description: "Fresh spinach.",
        ingredients: ["Spinach", "Lemon", "Olive oil"],
        dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["continental"],
        preparationTimeMinutes: 10,
        tags: ["fresh"],
      };

      const emptyHistory = new Set<string>();
      const scoreWithNoPriorOverlap = calculateVarietyScore(candidate, emptyHistory);
      expect(scoreWithNoPriorOverlap).toBe(SCORING_WEIGHTS.varietyBonus);

      const heavilyOverlappingHistory = new Set(["spinach", "lemon", "olive oil"]);
      const scoreWithOverlap = calculateVarietyScore(candidate, heavilyOverlappingHistory);
      expect(scoreWithOverlap).toBe(0);
    });
  });

  /* ─── 20–29. GENERATION PIPELINE & INVARIANTS ─── */
  describe("20–29. Plan Generation Pipeline & Invariants", () => {
    it("20–23. Generates all four slots: breakfast, lunch, snack, dinner", () => {
      const prefs: NourishPreferences = {
        dietaryPreference: "vegetarian",
        cuisines: ["indian", "continental"],
        likedFoods: ["oats", "paneer"],
        avoidedFoods: [],
        allergies: [],
        cookingTime: "normal",
        wellnessGoal: "balanced_eating",
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23");

      expect(plan.breakfast).not.toBeNull();
      expect(plan.lunch).not.toBeNull();
      expect(plan.snack).not.toBeNull();
      expect(plan.dinner).not.toBeNull();

      expect(plan.breakfast?.mealType).toBe("breakfast");
      expect(plan.lunch?.mealType).toBe("lunch");
      expect(plan.snack?.mealType).toBe("snack");
      expect(plan.dinner?.mealType).toBe("dinner");
    });

    it("24. Correct mealType is enforced for each slot", () => {
      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23");

      if (plan.breakfast) expect(plan.breakfast.mealType).toBe("breakfast");
      if (plan.lunch) expect(plan.lunch.mealType).toBe("lunch");
      if (plan.snack) expect(plan.snack.mealType).toBe("snack");
      if (plan.dinner) expect(plan.dinner.mealType).toBe("dinner");
    });

    it("25. Existing TodayNourishPlan structure is returned correctly with MealPlanItem format", () => {
      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23");

      expect(plan.date).toBe("2026-9-23");
      const breakfast = plan.breakfast;
      expect(breakfast).toBeDefined();
      expect(typeof breakfast?.id).toBe("string");
      expect(typeof breakfast?.name).toBe("string");
      expect(typeof breakfast?.description).toBe("string");
      expect(Array.isArray(breakfast?.ingredients)).toBe(true);
      expect(typeof breakfast?.createdAt).toBe("string");
    });

    it("26. Generation is 100% deterministic for the same inputs", () => {
      const prefs: NourishPreferences = {
        dietaryPreference: "vegan",
        cuisines: ["asian", "south_indian"],
        likedFoods: ["tofu", "rice"],
        avoidedFoods: ["refined sugar"],
        allergies: ["peanuts"],
        cookingTime: "quick",
        wellnessGoal: "more_energy",
      };

      const planA = generateTodayNourishPlan(prefs, "2026-9-23");
      const planB = generateTodayNourishPlan(prefs, "2026-9-23");

      expect(planA).toEqual(planB);
      expect(planA.breakfast?.id).toBe(planB.breakfast?.id);
      expect(planA.lunch?.id).toBe(planB.lunch?.id);
      expect(planA.snack?.id).toBe(planB.snack?.id);
      expect(planA.dinner?.id).toBe(planB.dinner?.id);
    });

    it("27. Date key is preserved correctly in the generated plan", () => {
      const specificDate = "2026-10-15";
      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, specificDate);
      expect(plan.date).toBe(specificDate);
    });

    it("28. No safe candidate returns null for that meal slot", () => {
      // Create a mock catalog with no breakfast candidates
      const mockCatalog: NourishMealCandidate[] = [
        {
          id: "lunch-only",
          mealType: "lunch",
          name: "Lentil Bowl",
          description: "Warm bowl.",
          ingredients: ["Lentils", "Rice"],
          dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
          cuisines: ["indian"],
          preparationTimeMinutes: 20,
          tags: ["wholesome"],
        },
      ];

      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23", mockCatalog);
      expect(plan.breakfast).toBeNull();
      expect(plan.lunch).not.toBeNull();
      expect(plan.snack).toBeNull();
      expect(plan.dinner).toBeNull();
    });

    it("29. One unavailable slot does not break other slots", () => {
      // Mock catalog where dinner contains peanut (and user is allergic to peanuts)
      const mockCatalog: NourishMealCandidate[] = [
        {
          id: "safe-breakfast",
          mealType: "breakfast",
          name: "Warm Oats",
          description: "Oats with water.",
          ingredients: ["Oats", "Water"],
          dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
          cuisines: ["continental"],
          preparationTimeMinutes: 10,
          tags: ["simple"],
        },
        {
          id: "unsafe-dinner",
          mealType: "dinner",
          name: "Peanut Stew",
          description: "Stew with peanuts.",
          ingredients: ["Peanuts", "Water"],
          dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
          cuisines: ["continental"],
          preparationTimeMinutes: 20,
          tags: ["simple"],
        },
      ];

      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["peanuts"],
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23", mockCatalog);
      expect(plan.breakfast).not.toBeNull();
      expect(plan.breakfast?.name).toBe("Warm Oats");
      expect(plan.dinner).toBeNull(); // safely null without throwing error
    });
  });

  /* ─── 30–33. STORE INTEGRATION & PRESERVATION ─── */
  describe("30–33. Store Integration & Plan Preservation", () => {
    it("30. Generated plan persists cleanly through the existing N1 store", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
      };

      const plan = generateTodayNourishPlan(prefs, todayKey());
      setTodayPlan(plan, testUserId);

      const retrieved = getTodayPlan(todayKey(), testUserId);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.breakfast?.name).toBe(plan.breakfast?.name);
      expect(retrieved?.lunch?.name).toBe(plan.lunch?.name);
      expect(retrieved?.snack?.name).toBe(plan.snack?.name);
      expect(retrieved?.dinner?.name).toBe(plan.dinner?.name);
    });

    it("31. Existing plan is NOT overwritten automatically", () => {
      const today = todayKey();
      const existingPlan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, today);
      setTodayPlan(existingPlan, testUserId);

      // Verify it exists
      const saved = getTodayPlan(today, testUserId);
      expect(saved?.breakfast?.name).toBe(existingPlan.breakfast?.name);

      // Changing preferences must NOT overwrite existing plan in store
      setPreferences(
        {
          ...DEFAULT_NOURISH_PREFERENCES,
          dietaryPreference: "vegan",
          cuisines: ["asian"],
        },
        testUserId,
      );

      const afterPrefChange = getTodayPlan(today, testUserId);
      expect(afterPrefChange).toEqual(existingPlan);
    });

    it("32. Preferences changes do not silently regenerate an existing plan", () => {
      const today = todayKey();
      const initialPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
        likedFoods: ["paneer"],
      };

      const initialPlan = generateTodayNourishPlan(initialPrefs, today);
      setTodayPlan(initialPlan, testUserId);

      // User changes preferences to vegan and avoids paneer
      setPreferences(
        {
          ...DEFAULT_NOURISH_PREFERENCES,
          dietaryPreference: "vegan",
          avoidedFoods: ["paneer"],
        },
        testUserId,
      );

      // The plan in store remains exactly as it was when created
      const storedPlan = getTodayPlan(today, testUserId);
      expect(storedPlan?.lunch?.name).toBe(initialPlan.lunch?.name);
    });
  });

  /* ─── 34–38. SAFETY REGRESSION SCENARIOS A–E IN GENERATION ─── */
  describe("34–38. Safety Regression Scenarios A–E in Plan Generation", () => {
    it("Scenario A: Vegetarian + allergy peanuts -> no generated meal contains peanuts", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
        allergies: ["peanuts"],
        cuisines: ["indian"],
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23");
      const allMeals = [plan.breakfast, plan.lunch, plan.snack, plan.dinner].filter(Boolean);

      for (const meal of allMeals) {
        expect(meal!.ingredients).not.toContain("Peanuts");
        expect(meal!.ingredients).not.toContain("peanuts");
        expect(meal!.name.toLowerCase()).not.toContain("peanut");
      }
    });

    it("Scenario B: Vegetarian + allergy peanuts + liked food paneer -> peanut dish is never selected", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
        allergies: ["peanuts"],
        likedFoods: ["paneer"],
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23");
      const allMeals = [plan.breakfast, plan.lunch, plan.snack, plan.dinner].filter(Boolean);

      for (const meal of allMeals) {
        expect(meal!.ingredients).not.toContain("Peanuts");
      }
    });

    it("Scenario C: Vegetarian + avoided food coriander -> meal with coriander is eligible but preferred less", () => {
      const candidateWithCoriander: NourishMealCandidate = {
        id: "soup-coriander",
        mealType: "dinner",
        name: "Coriander Soup",
        description: "Soup.",
        ingredients: ["Lentils", "Coriander"],
        dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["indian"],
        preparationTimeMinutes: 20,
        tags: ["comforting"],
      };

      const candidateWithoutCoriander: NourishMealCandidate = {
        id: "soup-plain",
        mealType: "dinner",
        name: "Plain Lentil Soup",
        description: "Soup.",
        ingredients: ["Lentils", "Ginger"],
        dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["indian"],
        preparationTimeMinutes: 20,
        tags: ["comforting"],
      };

      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
        avoidedFoods: ["coriander"],
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23", [
        candidateWithCoriander,
        candidateWithoutCoriander,
      ]);

      expect(plan.dinner?.name).toBe("Plain Lentil Soup");
    });

    it("Scenario D: Vegan -> no paneer, dairy, or egg meals are generated", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegan",
      };

      const plan = generateTodayNourishPlan(prefs, "2026-9-23");
      const allMeals = [plan.breakfast, plan.lunch, plan.snack, plan.dinner].filter(Boolean);

      for (const meal of allMeals) {
        expect(meal!.ingredients).not.toContain("Paneer");
        expect(meal!.ingredients).not.toContain("Ghee");
        expect(meal!.ingredients).not.toContain("Butter");
        expect(meal!.ingredients).not.toContain("Eggs");
        expect(meal!.ingredients).not.toContain("Egg");
      }
    });

    it("Scenario E: No dietary preference, no cuisine, no allergies, no avoided foods -> generates full valid plan", () => {
      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23");

      expect(plan.breakfast).not.toBeNull();
      expect(plan.lunch).not.toBeNull();
      expect(plan.snack).not.toBeNull();
      expect(plan.dinner).not.toBeNull();
    });
  });

  /* ─── Milestone N4.5 — Nutrition Foundation Tests ─── */

  describe("Milestone N4.5 — Nutrition Foundation & Catalog Coverage", () => {
    it("all 38 catalog candidates have complete, valid nutrition metadata", () => {
      expect(NOURISH_MEAL_CATALOG.length).toBe(38);

      for (const meal of NOURISH_MEAL_CATALOG) {
        expect(meal.nutrition).toBeDefined();
        const n = meal.nutrition!;

        expect(typeof n.calories).toBe("number");
        expect(n.calories).toBeGreaterThan(0);
        expect(Number.isInteger(n.calories)).toBe(true);

        expect(typeof n.proteinGrams).toBe("number");
        expect(n.proteinGrams).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(n.proteinGrams)).toBe(true);

        expect(typeof n.carbohydratesGrams).toBe("number");
        expect(n.carbohydratesGrams).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(n.carbohydratesGrams)).toBe(true);

        expect(typeof n.fatGrams).toBe("number");
        expect(n.fatGrams).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(n.fatGrams)).toBe(true);

        expect(typeof n.fiberGrams).toBe("number");
        expect(n.fiberGrams).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(n.fiberGrams)).toBe(true);
      }
    });

    it("nutrition values satisfy plausible macro-to-calorie consistency checks", () => {
      for (const meal of NOURISH_MEAL_CATALOG) {
        const n = meal.nutrition!;
        // Standard Atwater factor: 4 kcal/g protein + 4 kcal/g carb + 9 kcal/g fat
        const macroCal = 4 * n.proteinGrams + 4 * n.carbohydratesGrams + 9 * n.fatGrams;
        const diff = Math.abs(n.calories - macroCal);
        // Plausible tolerance of <= 25 kcal accounts for rounding and fiber deductions
        expect(diff).toBeLessThanOrEqual(25);
      }
    });

    it("generated meals retain complete nutrition metadata from catalog candidates", () => {
      const plan = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23");

      const meals = [plan.breakfast, plan.lunch, plan.snack, plan.dinner].filter(Boolean);
      expect(meals.length).toBe(4);

      for (const meal of meals) {
        expect(meal!.nutrition).toBeDefined();
        expect(meal!.nutrition!.calories).toBeGreaterThan(0);
        expect(meal!.nutrition!.proteinGrams).toBeGreaterThanOrEqual(0);
      }
    });

    it("nutrition metadata does NOT affect preference scoring or safety filtering", () => {
      const sample = NOURISH_MEAL_CATALOG[0];
      const cloneWithoutNutrition: NourishMealCandidate = {
        ...sample,
        nutrition: undefined,
      };

      const scoreWith = scoreCandidate(sample, DEFAULT_NOURISH_PREFERENCES);
      const scoreWithout = scoreCandidate(cloneWithoutNutrition, DEFAULT_NOURISH_PREFERENCES);
      expect(scoreWith.totalScore).toBe(scoreWithout.totalScore);

      const safeWith = filterSafeCandidates([sample], DEFAULT_NOURISH_PREFERENCES);
      const safeWithout = filterSafeCandidates(
        [cloneWithoutNutrition],
        DEFAULT_NOURISH_PREFERENCES,
      );
      expect(safeWith.length).toBe(safeWithout.length);
    });

    it("generation determinism is strictly preserved with nutrition metadata", () => {
      const planA = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23");
      const planB = generateTodayNourishPlan(DEFAULT_NOURISH_PREFERENCES, "2026-9-23");

      expect(planA).toEqual(planB);
      expect(planA.breakfast?.nutrition).toEqual(planB.breakfast?.nutrition);
    });
  });
});
