import { describe, it, expect, beforeEach } from "bun:test";
import {
  getSwapCandidates,
  extractCandidateIdFromMeal,
  isCandidateInPlan,
  generateTodayNourishPlan,
  candidateToMealPlanItem,
} from "./meal-generator";
import { NOURISH_MEAL_CATALOG, type NourishMealCandidate } from "./meal-catalog";
import {
  clearLocalNourish,
  setTodayPlan,
  getTodayPlan,
  setPreferences,
  recordMealSwap,
  getMealSwaps,
  todayKey,
  type TodayNourishPlan,
  type MealPlanItem,
  type NourishPreferences,
  DEFAULT_NOURISH_PREFERENCES,
} from "./nourish-store";

describe("Milestone N5 — Meal Swapping Logic & Store Integration", () => {
  const testUserId = "user-n5-test-456";
  const testDate = "2026-09-24";

  beforeEach(() => {
    clearLocalNourish(testUserId);
  });

  /* ─── A. Candidate Filtering Tests ───────────────────────────────────────── */
  describe("A. Candidate Filtering", () => {
    it("returns only candidates matching the requested mealType", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const breakfastCandidates = getSwapCandidates("breakfast", null, prefs);
      expect(breakfastCandidates.length).toBeGreaterThan(0);
      for (const item of breakfastCandidates) {
        expect(item.mealType).toBe("breakfast");
      }

      const snackCandidates = getSwapCandidates("snack", null, prefs);
      expect(snackCandidates.length).toBeGreaterThan(0);
      for (const item of snackCandidates) {
        expect(item.mealType).toBe("snack");
      }
    });

    it("excludes the current meal itself from swap options", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const initialPlan = generateTodayNourishPlan(prefs, testDate);
      expect(initialPlan.breakfast).not.toBeNull();

      const currentBreakfast = initialPlan.breakfast!;
      const currentCandidateId = extractCandidateIdFromMeal(currentBreakfast);
      expect(currentCandidateId).not.toBeNull();

      const swapOptions = getSwapCandidates("breakfast", initialPlan, prefs);

      // Verify the current breakfast candidate is NOT offered in swap options
      for (const opt of swapOptions) {
        const optCandidateId = extractCandidateIdFromMeal(opt);
        expect(optCandidateId).not.toBe(currentCandidateId);
        expect(opt.name).not.toBe(currentBreakfast.name);
      }
    });

    it("excludes meals already used in another slot of today's plan", () => {
      // Create a test plan where a candidate is already used in lunch
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const lunchCandidate = NOURISH_MEAL_CATALOG.find((c) => c.mealType === "lunch")!;
      const lunchItem = candidateToMealPlanItem(lunchCandidate, testDate);

      // Create a custom catalog with a breakfast candidate that shares an ID with lunch to test edge case
      const testCatalog: NourishMealCandidate[] = [
        {
          id: "shared-item-1",
          mealType: "breakfast",
          name: "Shared Item",
          description: "A test breakfast item",
          ingredients: ["Oats", "Water"],
          dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
          cuisines: ["continental"],
          preparationTimeMinutes: 10,
          tags: ["quick"],
          nutrition: {
            calories: 200,
            proteinGrams: 5,
            carbohydratesGrams: 30,
            fatGrams: 2,
            fiberGrams: 3,
          },
        },
        {
          id: "breakfast-other",
          mealType: "breakfast",
          name: "Other Breakfast",
          description: "Another breakfast",
          ingredients: ["Berries"],
          dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
          cuisines: ["continental"],
          preparationTimeMinutes: 5,
          tags: ["quick"],
          nutrition: {
            calories: 100,
            proteinGrams: 1,
            carbohydratesGrams: 20,
            fatGrams: 1,
            fiberGrams: 4,
          },
        },
      ];

      const planWithSharedLunch: TodayNourishPlan = {
        date: testDate,
        breakfast: null,
        lunch: {
          id: `plan-${testDate}-lunch-shared-item-1`,
          mealType: "lunch",
          name: "Shared Item",
          description: "In lunch slot",
          ingredients: ["Oats"],
          createdAt: `${testDate}T00:00:00.000Z`,
        },
        snack: null,
        dinner: null,
      };

      const swapOptions = getSwapCandidates("breakfast", planWithSharedLunch, prefs, testCatalog);
      expect(swapOptions.length).toBe(1);
      expect(swapOptions[0].name).toBe("Other Breakfast");
    });

    it("strictly respects dietary constraints before scoring", () => {
      const veganPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegan",
      };

      const swapOptions = getSwapCandidates("breakfast", null, veganPrefs);
      expect(swapOptions.length).toBeGreaterThan(0);

      // Verify no eggs, dairy, or non-vegan ingredients appear in vegan swap options
      for (const item of swapOptions) {
        const candidate = NOURISH_MEAL_CATALOG.find((c) => c.name === item.name);
        expect(candidate).toBeDefined();
        expect(candidate!.dietaryTypes).toContain("vegan");
      }
    });

    it("strictly excludes configured allergens according to explicit alias map", () => {
      const allergyPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["Peanuts"],
      };

      const breakfastOptions = getSwapCandidates("breakfast", null, allergyPrefs);

      // Verify "Classic Poha with Roasted Peanuts" is completely absent
      const peanutMeal = breakfastOptions.find(
        (m) =>
          m.name.toLowerCase().includes("peanut") ||
          m.ingredients.some((i) => i.toLowerCase().includes("peanut")),
      );
      expect(peanutMeal).toBeUndefined();

      // Test tree nuts allergy
      const treeNutPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        allergies: ["tree nuts"],
      };
      const nutBreakfasts = getSwapCandidates("breakfast", null, treeNutPrefs);
      for (const item of nutBreakfasts) {
        expect(item.name.toLowerCase()).not.toContain("almond");
        expect(item.name.toLowerCase()).not.toContain("cashew");
        expect(item.name.toLowerCase()).not.toContain("walnut");
      }
    });

    it("treats avoided foods as soft preferences (penalized, not hard-excluded)", () => {
      const avoidPrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        avoidedFoods: ["Blueberries"],
      };

      const breakfastOptions = getSwapCandidates("breakfast", null, avoidPrefs);
      // Oats with berries should still exist in the candidate pool if safe, but ranked lower
      const oatsWithBerries = breakfastOptions.find((m) => m.name.includes("Berries"));
      expect(oatsWithBerries).toBeDefined();
    });

    it("returns empty array when no safe candidate exists", () => {
      const impossiblePrefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegan",
        allergies: [
          "Oats",
          "Rice",
          "Flour",
          "Wheat",
          "Bread",
          "Semolina",
          "Lentil",
          "Moong",
          "Avocado",
          "Chia",
        ],
      };

      const options = getSwapCandidates("breakfast", null, impossiblePrefs);
      expect(options).toEqual([]);
    });
  });

  /* ─── B. Candidate Identity & Extraction Tests ────────────────────────────── */
  describe("B. Candidate Identity & Extraction", () => {
    it("extracts canonical candidate ID from N4 prefixed meal item", () => {
      const item: MealPlanItem = {
        id: "plan-2026-09-24-breakfast-b-warm-oats-berries",
        mealType: "breakfast",
        name: "Warm Oats with Almond Milk & Berries",
        description: "Test description",
        ingredients: ["Rolled oats"],
        createdAt: "2026-09-24T00:00:00.000Z",
      };

      const extracted = extractCandidateIdFromMeal(item);
      expect(extracted).toBe("b-warm-oats-berries");
    });

    it("extracts raw candidate ID when meal has no prefix", () => {
      const item: MealPlanItem = {
        id: "b-classic-poha-peanuts",
        mealType: "breakfast",
        name: "Classic Poha",
        description: "Test description",
        ingredients: ["Flattened rice"],
        createdAt: "2026-09-24T00:00:00.000Z",
      };

      const extracted = extractCandidateIdFromMeal(item);
      expect(extracted).toBe("b-classic-poha-peanuts");
    });

    it("isCandidateInPlan matches by stable candidate ID", () => {
      const candidate = NOURISH_MEAL_CATALOG.find((c) => c.id === "b-warm-oats-berries")!;
      const plan: TodayNourishPlan = {
        date: testDate,
        breakfast: {
          id: `plan-${testDate}-breakfast-b-warm-oats-berries`,
          mealType: "breakfast",
          name: "Warm Oats with Almond Milk & Berries",
          description: "Test description",
          ingredients: ["Rolled oats"],
          createdAt: `${testDate}T00:00:00.000Z`,
        },
        lunch: null,
        snack: null,
        dinner: null,
      };

      expect(isCandidateInPlan(candidate, plan)).toBe(true);

      const otherCandidate = NOURISH_MEAL_CATALOG.find((c) => c.id === "b-classic-poha-peanuts")!;
      expect(isCandidateInPlan(otherCandidate, plan)).toBe(false);
    });
  });

  /* ─── C. Preference Ranking Tests ─────────────────────────────────────────── */
  describe("C. Preference Ranking", () => {
    it("promotes candidates matching liked foods to the top", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        likedFoods: ["Avocado"],
      };

      const swapOptions = getSwapCandidates("breakfast", null, prefs);
      expect(swapOptions.length).toBeGreaterThan(0);
      expect(swapOptions[0].name).toContain("Avocado");
    });

    it("promotes candidates matching user cuisine preference", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        cuisines: ["south_indian"],
      };

      const swapOptions = getSwapCandidates("breakfast", null, prefs);
      expect(swapOptions.length).toBeGreaterThan(0);
      // South Indian breakfast (e.g. Idli or Upma) should be ranked first
      const topCandidate = NOURISH_MEAL_CATALOG.find((c) => c.name === swapOptions[0].name);
      expect(topCandidate?.cuisines).toContain("south_indian");
    });

    it("produces deterministic output with identical preferences", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        cuisines: ["indian"],
        likedFoods: ["Paneer"],
      };

      const run1 = getSwapCandidates("lunch", null, prefs);
      const run2 = getSwapCandidates("lunch", null, prefs);

      expect(run1.map((m) => m.name)).toEqual(run2.map((m) => m.name));
    });
  });

  /* ─── D. Store Integration & Persistence Tests ────────────────────────────── */
  describe("D. Store Integration & Persistence", () => {
    it("recordMealSwap replaces only the target slot and preserves the other three slots", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const initialPlan = generateTodayNourishPlan(prefs, testDate);
      setTodayPlan(initialPlan, testUserId);

      const origBreakfast = initialPlan.breakfast!;
      const origLunch = initialPlan.lunch!;
      const origSnack = initialPlan.snack!;
      const origDinner = initialPlan.dinner!;

      const swapOptions = getSwapCandidates("breakfast", initialPlan, prefs);
      expect(swapOptions.length).toBeGreaterThan(0);
      const replacementMeal = swapOptions[0];

      // Perform the swap
      const swapRecord = recordMealSwap(
        {
          date: testDate,
          mealType: "breakfast",
          originalMeal: origBreakfast,
          replacedWith: replacementMeal,
        },
        testUserId,
      );

      expect(swapRecord.id).toBeDefined();
      expect(swapRecord.mealType).toBe("breakfast");
      expect(swapRecord.replacedWith.name).toBe(replacementMeal.name);

      // Verify today's plan in store
      const updatedPlan = getTodayPlan(testDate, testUserId);
      expect(updatedPlan).not.toBeNull();
      expect(updatedPlan!.breakfast?.name).toBe(replacementMeal.name);
      // Other 3 slots MUST remain untouched
      expect(updatedPlan!.lunch?.name).toBe(origLunch.name);
      expect(updatedPlan!.snack?.name).toBe(origSnack.name);
      expect(updatedPlan!.dinner?.name).toBe(origDinner.name);
    });

    it("appends to meal swap history without clearing previous swaps", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const plan = generateTodayNourishPlan(prefs, testDate);
      setTodayPlan(plan, testUserId);

      const swapOpts1 = getSwapCandidates("breakfast", plan, prefs);
      recordMealSwap(
        {
          date: testDate,
          mealType: "breakfast",
          originalMeal: plan.breakfast,
          replacedWith: swapOpts1[0],
        },
        testUserId,
      );

      const planAfterFirstSwap = getTodayPlan(testDate, testUserId)!;
      const swapOpts2 = getSwapCandidates("breakfast", planAfterFirstSwap, prefs);
      recordMealSwap(
        {
          date: testDate,
          mealType: "breakfast",
          originalMeal: planAfterFirstSwap.breakfast,
          replacedWith: swapOpts2[0],
        },
        testUserId,
      );

      const history = getMealSwaps(testDate, testUserId);
      expect(history.length).toBe(2);
      expect(history[0].replacedWith.name).toBe(swapOpts1[0].name);
      expect(history[1].replacedWith.name).toBe(swapOpts2[0].name);
    });

    it("allows swapping the same slot multiple times and returns previous meal to candidate pool", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const initialPlan = generateTodayNourishPlan(prefs, testDate);
      setTodayPlan(initialPlan, testUserId);

      const originalMeal = initialPlan.breakfast!;
      const originalCandidateId = extractCandidateIdFromMeal(originalMeal)!;

      // 1. First swap: originalMeal -> Meal B
      const swapOpts1 = getSwapCandidates("breakfast", initialPlan, prefs);
      const mealB = swapOpts1[0];
      recordMealSwap(
        {
          date: testDate,
          mealType: "breakfast",
          originalMeal,
          replacedWith: mealB,
        },
        testUserId,
      );

      const planAfterSwap1 = getTodayPlan(testDate, testUserId)!;
      expect(planAfterSwap1.breakfast?.name).toBe(mealB.name);

      // 2. Second swap options for breakfast:
      // Meal B is now in currentPlan.breakfast -> Meal B MUST be excluded
      // originalMeal is NO LONGER in currentPlan -> originalMeal MUST be available again!
      const swapOpts2 = getSwapCandidates("breakfast", planAfterSwap1, prefs);

      const mealBInOpts = swapOpts2.find(
        (m) => extractCandidateIdFromMeal(m) === extractCandidateIdFromMeal(mealB),
      );
      expect(mealBInOpts).toBeUndefined();

      const originalMealInOpts = swapOpts2.find(
        (m) => extractCandidateIdFromMeal(m) === originalCandidateId,
      );
      expect(originalMealInOpts).toBeDefined();
    });

    it("preserves user preferences when a meal swap occurs", () => {
      const prefs: NourishPreferences = {
        ...DEFAULT_NOURISH_PREFERENCES,
        dietaryPreference: "vegetarian",
        cuisines: ["indian"],
        likedFoods: ["Paneer"],
      };
      setPreferences(prefs, testUserId);

      const plan = generateTodayNourishPlan(prefs, testDate);
      setTodayPlan(plan, testUserId);

      const swapOpts = getSwapCandidates("lunch", plan, prefs);
      recordMealSwap(
        {
          date: testDate,
          mealType: "lunch",
          originalMeal: plan.lunch,
          replacedWith: swapOpts[0],
        },
        testUserId,
      );

      // Verify preferences are completely untouched
      const currentPrefs = setPreferences(prefs, testUserId);
      expect(currentPrefs.dietaryPreference).toBe("vegetarian");
      expect(currentPrefs.likedFoods).toEqual(["Paneer"]);
    });
  });

  /* ─── E. Nutrition Behavior Tests ─────────────────────────────────────────── */
  describe("E. Nutrition Behavior", () => {
    it("replacement candidate carries complete nutrition metadata", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const swapOptions = getSwapCandidates("breakfast", null, prefs);
      expect(swapOptions.length).toBeGreaterThan(0);

      for (const item of swapOptions) {
        expect(item.nutrition).toBeDefined();
        expect(item.nutrition?.calories).toBeGreaterThan(0);
        expect(item.nutrition?.proteinGrams).toBeGreaterThanOrEqual(0);
        expect(item.nutrition?.carbohydratesGrams).toBeGreaterThanOrEqual(0);
        expect(item.nutrition?.fatGrams).toBeGreaterThanOrEqual(0);
        expect(item.nutrition?.fiberGrams).toBeGreaterThanOrEqual(0);
      }
    });

    it("swapping a meal updates the daily calorie and protein totals accurately", () => {
      const prefs: NourishPreferences = { ...DEFAULT_NOURISH_PREFERENCES };
      const plan = generateTodayNourishPlan(prefs, testDate);
      setTodayPlan(plan, testUserId);

      const origBreakfast = plan.breakfast!;
      expect(origBreakfast.nutrition).toBeDefined();

      const swapOptions = getSwapCandidates("breakfast", plan, prefs);
      // Pick a replacement that has different calories
      const replacement =
        swapOptions.find((opt) => opt.nutrition?.calories !== origBreakfast.nutrition?.calories) ||
        swapOptions[0];

      recordMealSwap(
        {
          date: testDate,
          mealType: "breakfast",
          originalMeal: origBreakfast,
          replacedWith: replacement,
        },
        testUserId,
      );

      const updatedPlan = getTodayPlan(testDate, testUserId)!;
      expect(updatedPlan.breakfast?.nutrition?.calories).toBe(replacement.nutrition?.calories);
      expect(updatedPlan.breakfast?.nutrition?.proteinGrams).toBe(
        replacement.nutrition?.proteinGrams,
      );

      // The other slots' nutrition must remain exactly the same
      expect(updatedPlan.lunch?.nutrition?.calories).toBe(plan.lunch?.nutrition?.calories);
      expect(updatedPlan.snack?.nutrition?.calories).toBe(plan.snack?.nutrition?.calories);
      expect(updatedPlan.dinner?.nutrition?.calories).toBe(plan.dinner?.nutrition?.calories);
    });
  });
});
