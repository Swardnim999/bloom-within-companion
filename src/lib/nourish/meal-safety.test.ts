import { describe, it, expect } from "bun:test";
import {
  isCandidateSafe,
  isDietaryCompatible,
  ingredientMatchesAllergen,
  expandAllergenTokens,
  candidateContainsAllergen,
  ALLERGEN_GROUPS,
} from "./meal-safety";
import type { NourishMealCandidate } from "./meal-catalog";
import type { NourishPreferences } from "./nourish-store";

describe("Milestone N4 — Meal Safety & Explicit Allergen Validation", () => {
  /* ─── Mock Candidate Helper ─── */
  const createCandidate = (
    overrides: Partial<NourishMealCandidate> = {},
  ): NourishMealCandidate => ({
    id: "test-meal-1",
    mealType: "lunch",
    name: "Test Dish",
    description: "A nourishing test meal.",
    ingredients: ["Rice", "Yellow lentils", "Ghee"],
    dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    cuisines: ["indian"],
    preparationTimeMinutes: 20,
    tags: ["wholesome", "balanced"],
    ...overrides,
  });

  const basePreferences: NourishPreferences = {
    dietaryPreference: "vegetarian",
    cuisines: ["indian"],
    likedFoods: [],
    avoidedFoods: [],
    allergies: [],
    cookingTime: "normal",
    wellnessGoal: "balanced_eating",
  };

  /* ─── 1. Positive Allergen Matches (Explicit Aliases) ─── */
  describe("1. Explicit Allergen Positive Matches", () => {
    it("peanut -> groundnut: match", () => {
      expect(ingredientMatchesAllergen("groundnut", "peanut")).toBe(true);
      expect(ingredientMatchesAllergen("groundnuts", "peanut")).toBe(true);
      expect(ingredientMatchesAllergen("roasted groundnuts", "peanut")).toBe(true);
      expect(ingredientMatchesAllergen("peanut oil", "peanut")).toBe(true);
    });

    it("groundnut -> peanut: match (symmetric alias resolution)", () => {
      expect(ingredientMatchesAllergen("peanuts", "groundnut")).toBe(true);
      expect(ingredientMatchesAllergen("peanut butter", "groundnut")).toBe(true);
    });

    it("tree nuts -> almond, cashew, walnut, pistachio, hazelnut: match", () => {
      expect(ingredientMatchesAllergen("almond", "tree nuts")).toBe(true);
      expect(ingredientMatchesAllergen("sliced almonds", "tree nuts")).toBe(true);
      expect(ingredientMatchesAllergen("almond milk", "tree nuts")).toBe(true);
      expect(ingredientMatchesAllergen("cashews", "tree nuts")).toBe(true);
      expect(ingredientMatchesAllergen("walnuts", "tree nuts")).toBe(true);
      expect(ingredientMatchesAllergen("pistachios", "tree nuts")).toBe(true);
      expect(ingredientMatchesAllergen("hazelnuts", "tree nuts")).toBe(true);
    });

    it("soy -> tofu, edamame, soybean: match", () => {
      expect(ingredientMatchesAllergen("tofu", "soy")).toBe(true);
      expect(ingredientMatchesAllergen("firm tofu", "soy")).toBe(true);
      expect(ingredientMatchesAllergen("silken tofu", "soy")).toBe(true);
      expect(ingredientMatchesAllergen("edamame", "soy")).toBe(true);
      expect(ingredientMatchesAllergen("soybeans", "soy")).toBe(true);
      expect(ingredientMatchesAllergen("soy sauce", "soy")).toBe(true);
    });

    it("dairy -> paneer, ghee, butter, milk, cheese, yogurt: match", () => {
      expect(ingredientMatchesAllergen("paneer", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("ghee", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("butter", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("milk", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("cheese", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("yogurt", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("curd", "dairy")).toBe(true);
      expect(ingredientMatchesAllergen("greek yogurt", "dairy")).toBe(true);
    });

    it("gluten -> wheat, semolina, bread, roti: match", () => {
      expect(ingredientMatchesAllergen("wheat", "gluten")).toBe(true);
      expect(ingredientMatchesAllergen("whole wheat flour", "gluten")).toBe(true);
      expect(ingredientMatchesAllergen("semolina", "gluten")).toBe(true);
      expect(ingredientMatchesAllergen("sooji", "gluten")).toBe(true);
      expect(ingredientMatchesAllergen("suji", "gluten")).toBe(true);
      expect(ingredientMatchesAllergen("sourdough bread", "gluten")).toBe(true);
      expect(ingredientMatchesAllergen("multigrain bread", "gluten")).toBe(true);
    });

    it("egg -> boiled egg, scrambled eggs: match", () => {
      expect(ingredientMatchesAllergen("egg", "eggs")).toBe(true);
      expect(ingredientMatchesAllergen("boiled eggs", "egg")).toBe(true);
      expect(ingredientMatchesAllergen("scrambled eggs", "eggs")).toBe(true);
    });

    it("shellfish -> shrimp, prawns: match", () => {
      expect(ingredientMatchesAllergen("shrimp", "shellfish")).toBe(true);
      expect(ingredientMatchesAllergen("prawns", "shellfish")).toBe(true);
    });

    it("sesame -> tahini, sesame seeds: match", () => {
      expect(ingredientMatchesAllergen("tahini", "sesame")).toBe(true);
      expect(ingredientMatchesAllergen("sesame seeds", "sesame")).toBe(true);
    });
  });

  /* ─── 2. Important Non-Matches & False Positive Prevention ─── */
  describe("2. Important Non-Matches & False Positive Prevention", () => {
    it("dairy does NOT match plant milks (almond milk, oat milk, coconut milk)", () => {
      expect(ingredientMatchesAllergen("almond milk", "dairy")).toBe(false);
      expect(ingredientMatchesAllergen("oat milk", "dairy")).toBe(false);
      expect(ingredientMatchesAllergen("coconut milk", "dairy")).toBe(false);
      expect(ingredientMatchesAllergen("soy milk", "dairy")).toBe(false);
    });

    it("dairy does NOT match peanut butter", () => {
      expect(ingredientMatchesAllergen("peanut butter", "dairy")).toBe(false);
    });

    it("gluten does NOT match buckwheat or buckwheat flour", () => {
      expect(ingredientMatchesAllergen("buckwheat", "gluten")).toBe(false);
      expect(ingredientMatchesAllergen("buckwheat flour", "gluten")).toBe(false);
      expect(ingredientMatchesAllergen("soba noodles (buckwheat)", "gluten")).toBe(false);
    });

    it("tree nuts does NOT match coconut, coconut water, nutmeg, or butternut squash", () => {
      expect(ingredientMatchesAllergen("coconut", "tree nuts")).toBe(false);
      expect(ingredientMatchesAllergen("coconut water", "tree nuts")).toBe(false);
      expect(ingredientMatchesAllergen("coconut milk", "tree nuts")).toBe(false);
      expect(ingredientMatchesAllergen("nutmeg", "tree nuts")).toBe(false);
      expect(ingredientMatchesAllergen("butternut squash", "tree nuts")).toBe(false);
      expect(ingredientMatchesAllergen("water chestnut", "tree nuts")).toBe(false);
    });

    it("tree nuts does NOT match peanuts (peanuts are legumes, tracked separately)", () => {
      expect(ingredientMatchesAllergen("peanuts", "tree nuts")).toBe(false);
      expect(ingredientMatchesAllergen("peanut butter", "tree nuts")).toBe(false);
    });

    it("peanut does NOT match tree nuts or coconut", () => {
      expect(ingredientMatchesAllergen("almond", "peanut")).toBe(false);
      expect(ingredientMatchesAllergen("walnut", "peanut")).toBe(false);
      expect(ingredientMatchesAllergen("coconut water", "peanut")).toBe(false);
    });

    it("unrelated neutral ingredients are never falsely flagged", () => {
      const neutralIngredients = [
        "Rice",
        "Basmati rice",
        "Brown rice",
        "Quinoa",
        "Yellow moong dal",
        "Spinach",
        "Tomato",
        "Cumin",
        "Turmeric",
        "Ginger",
        "Garlic",
        "Olive oil",
        "Chia seeds",
        "Blueberries",
        "Apple",
        "Carrots",
        "Zucchini",
      ];

      const allTestedAllergies = [
        "peanut",
        "tree nuts",
        "dairy",
        "gluten",
        "soy",
        "egg",
        "shellfish",
      ];

      for (const ing of neutralIngredients) {
        for (const allergy of allTestedAllergies) {
          expect(ingredientMatchesAllergen(ing, allergy)).toBe(false);
        }
      }
    });
  });

  /* ─── 3. Case Insensitivity & Whitespace Normalization ─── */
  describe("3. Normalization & Robustness", () => {
    it("handles arbitrary casing and whitespace cleanly", () => {
      expect(ingredientMatchesAllergen("  PEANUTS  ", "PeAnUt")).toBe(true);
      expect(ingredientMatchesAllergen("roasted Groundnuts", "   PEANUT  ")).toBe(true);
      expect(ingredientMatchesAllergen("PANEER", "Dairy")).toBe(true);
      expect(ingredientMatchesAllergen("Sourdough Bread", "GLUTEN")).toBe(true);
      expect(ingredientMatchesAllergen("Tree-Nuts", "tree nuts")).toBe(true);
    });

    it("handles standalone unlisted allergies gracefully", () => {
      expect(ingredientMatchesAllergen("fresh strawberries", "strawberry")).toBe(true);
      expect(ingredientMatchesAllergen("strawberries", "strawberry")).toBe(true);
      expect(ingredientMatchesAllergen("celery sticks", "celery")).toBe(true);
      expect(ingredientMatchesAllergen("carrots", "strawberry")).toBe(false);
    });
  });

  /* ─── 4. Dietary Constraint Validation ─── */
  describe("4. Dietary Compatibility Hard Constraints", () => {
    const veganMeal = createCandidate({
      dietaryTypes: ["vegan", "vegetarian", "eggetarian", "non_vegetarian"],
    });

    const vegWithDairy = createCandidate({
      dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
    });

    const eggMeal = createCandidate({
      dietaryTypes: ["eggetarian", "non_vegetarian"],
    });

    const meatMeal = createCandidate({
      dietaryTypes: ["non_vegetarian"],
    });

    it("vegan user: only vegan meals are compatible", () => {
      expect(isDietaryCompatible(veganMeal, "vegan")).toBe(true);
      expect(isDietaryCompatible(vegWithDairy, "vegan")).toBe(false);
      expect(isDietaryCompatible(eggMeal, "vegan")).toBe(false);
      expect(isDietaryCompatible(meatMeal, "vegan")).toBe(false);
    });

    it("vegetarian user: vegan and vegetarian meals allowed; egg/meat rejected", () => {
      expect(isDietaryCompatible(veganMeal, "vegetarian")).toBe(true);
      expect(isDietaryCompatible(vegWithDairy, "vegetarian")).toBe(true);
      expect(isDietaryCompatible(eggMeal, "vegetarian")).toBe(false);
      expect(isDietaryCompatible(meatMeal, "vegetarian")).toBe(false);
    });

    it("eggetarian user: vegan, vegetarian, and egg meals allowed; meat rejected", () => {
      expect(isDietaryCompatible(veganMeal, "eggetarian")).toBe(true);
      expect(isDietaryCompatible(vegWithDairy, "eggetarian")).toBe(true);
      expect(isDietaryCompatible(eggMeal, "eggetarian")).toBe(true);
      expect(isDietaryCompatible(meatMeal, "eggetarian")).toBe(false);
    });

    it("non-vegetarian user: all meals allowed", () => {
      expect(isDietaryCompatible(veganMeal, "non_vegetarian")).toBe(true);
      expect(isDietaryCompatible(vegWithDairy, "non_vegetarian")).toBe(true);
      expect(isDietaryCompatible(eggMeal, "non_vegetarian")).toBe(true);
      expect(isDietaryCompatible(meatMeal, "non_vegetarian")).toBe(true);
    });

    it("no dietary preference (null): all meals allowed", () => {
      expect(isDietaryCompatible(veganMeal, null)).toBe(true);
      expect(isDietaryCompatible(vegWithDairy, null)).toBe(true);
      expect(isDietaryCompatible(eggMeal, null)).toBe(true);
      expect(isDietaryCompatible(meatMeal, null)).toBe(true);
    });
  });

  /* ─── 5. Explicit Safety Regression Scenarios A–E ─── */
  describe("5. Safety Regression Scenarios A–E", () => {
    it("Scenario A: Vegetarian + allergy peanuts + cuisine Indian -> meal with peanuts is REJECTED", () => {
      const candidate = createCandidate({
        name: "Classic Poha with Roasted Peanuts",
        ingredients: ["Flattened rice", "Peanuts", "Onion", "Turmeric"],
        dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
        cuisines: ["indian"],
      });

      const prefs: NourishPreferences = {
        ...basePreferences,
        dietaryPreference: "vegetarian",
        allergies: ["peanuts"],
        cuisines: ["indian"],
      };

      const result = isCandidateSafe(candidate, prefs);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toBe("allergen_violation");
    });

    it("Scenario B: Vegetarian + allergy peanuts + liked food paneer -> meal containing peanuts is REJECTED despite liked food", () => {
      const candidate = createCandidate({
        name: "Paneer Peanut Salad",
        ingredients: ["Paneer", "Peanuts", "Tomato"],
        dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
      });

      const prefs: NourishPreferences = {
        ...basePreferences,
        dietaryPreference: "vegetarian",
        allergies: ["peanuts"],
        likedFoods: ["paneer"],
      };

      const result = isCandidateSafe(candidate, prefs);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toBe("allergen_violation");
    });

    it("Scenario C: Vegetarian + avoided food coriander -> meal with coriander is ELIGIBLE at safety gate", () => {
      const candidate = createCandidate({
        name: "Lentil Dahl",
        ingredients: ["Yellow lentils", "Rice", "Coriander"],
        dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"],
      });

      const prefs: NourishPreferences = {
        ...basePreferences,
        dietaryPreference: "vegetarian",
        avoidedFoods: ["coriander"],
        allergies: [],
      };

      // Avoided foods do NOT cause hard exclusion at safety gate
      const result = isCandidateSafe(candidate, prefs);
      expect(result.isSafe).toBe(true);
    });

    it("Scenario D: Vegan -> meal containing paneer is REJECTED", () => {
      const candidate = createCandidate({
        name: "Palak Paneer",
        ingredients: ["Paneer", "Spinach", "Ghee"],
        dietaryTypes: ["vegetarian", "eggetarian", "non_vegetarian"], // NOT vegan
      });

      const prefs: NourishPreferences = {
        ...basePreferences,
        dietaryPreference: "vegan",
      };

      const result = isCandidateSafe(candidate, prefs);
      expect(result.isSafe).toBe(false);
      expect(result.reason).toBe("dietary_incompatible");
    });

    it("Scenario E: No dietary preference, no cuisine, no allergies, no avoided foods -> ELIGIBLE", () => {
      const candidate = createCandidate({
        name: "Lemon Herb Grilled Chicken",
        ingredients: ["Chicken breast", "Olive oil", "Potatoes"],
        dietaryTypes: ["non_vegetarian"],
      });

      const prefs: NourishPreferences = {
        dietaryPreference: null,
        cuisines: [],
        likedFoods: [],
        avoidedFoods: [],
        allergies: [],
        cookingTime: null,
        wellnessGoal: null,
      };

      const result = isCandidateSafe(candidate, prefs);
      expect(result.isSafe).toBe(true);
    });
  });
});
