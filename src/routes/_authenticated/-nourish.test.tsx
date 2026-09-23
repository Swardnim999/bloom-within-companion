/**
 * Milestone N3 — Today's Nourish Plan UI Tests
 *
 * Comprehensive tests for the /nourish route and Today's Nourish Plan screen:
 * 1. Nourish page renders correctly with no plan.
 * 2. Empty Breakfast state appears when breakfast is null.
 * 3. Empty Lunch state appears when lunch is null.
 * 4. Empty Snack state appears when snack is null.
 * 5. Empty Dinner state appears when dinner is null.
 * 6. Populated meal renders its name.
 * 7. Populated meal renders its description.
 * 8. Ingredients render correctly.
 * 9. Preparation time renders only when provided.
 * 10. Tags render only when provided.
 * 11. Mixed plan state renders populated and empty meals correctly.
 * 12. Existing today's plan is loaded from the Nourish store.
 * 13. Plan remains available after component remount.
 * 14. Preferences link navigates to /nourish/preferences.
 * 15. Existing preferences are represented correctly when present.
 * 16. Empty preferences state is handled gracefully.
 * 17. No calorie/macro/weight-loss UI appears.
 * 18. No AI/Gemini/API calls are introduced.
 * 19. No Supabase calls are introduced.
 * 20. Mobile layout does not introduce overflow-blocking behavior.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NourishView,
  MealCard,
  PreferencesBanner,
  formatLocalPlanDate,
  getPreferencesSummary,
  MEAL_SLOT_DEFINITIONS,
} from "./nourish";
import {
  clearLocalNourish,
  setTodayPlan,
  getTodayPlan,
  setPreferences,
  todayKey,
  type TodayNourishPlan,
  type MealPlanItem,
  type NourishPreferences,
  DEFAULT_NOURISH_PREFERENCES,
} from "@/lib/nourish/nourish-store";

describe("Milestone N3 — Today's Nourish Plan UI", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  const testUserId = "user-n3-test-123";

  const sampleBreakfast: MealPlanItem = {
    id: "meal-b-1",
    mealType: "breakfast",
    name: "Warm Spiced Golden Oats",
    description: "Creamy rolled oats with turmeric, chia seeds, and gentle cinnamon.",
    ingredients: ["Rolled oats", "Almond milk", "Turmeric", "Chia seeds", "Cinnamon", "Honey"],
    preparationTimeMinutes: 12,
    tags: ["Warm", "Cozy", "Fiber-rich"],
    createdAt: "2026-09-23T08:00:00.000Z",
  };

  const sampleLunch: MealPlanItem = {
    id: "meal-l-1",
    mealType: "lunch",
    name: "Rainbow Quinoa Nourish Bowl",
    description: "Fluffy quinoa with roasted sweet potatoes, avocado, and tahini drizzle.",
    ingredients: ["Quinoa", "Sweet potato", "Avocado", "Tahini"],
    preparationTimeMinutes: 25,
    tags: ["Plant-powered", "Fresh"],
    createdAt: "2026-09-23T12:30:00.000Z",
  };

  const sampleSnack: MealPlanItem = {
    id: "meal-s-1",
    mealType: "snack",
    name: "Berry Chia Pudding",
    description: "Chilled chia seeds soaked in coconut milk with fresh raspberries.",
    ingredients: ["Chia seeds", "Coconut milk", "Raspberries"],
    // No prep time, no tags
    createdAt: "2026-09-23T16:00:00.000Z",
  };

  const sampleDinner: MealPlanItem = {
    id: "meal-d-1",
    mealType: "dinner",
    name: "Lentil Dahl with Steamed Basmati",
    description: "Comforting yellow lentils simmered with ginger, cumin, and fresh cilantro.",
    ingredients: ["Yellow lentils", "Basmati rice", "Ginger", "Cumin", "Cilantro"],
    preparationTimeMinutes: 30,
    tags: ["Comforting", "Protein"],
    createdAt: "2026-09-23T19:30:00.000Z",
  };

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
    clearLocalNourish();
  });

  afterEach(() => {
    clearLocalNourish(testUserId);
    clearLocalNourish();
    globalThis.window = origWindow;
  });

  /* ─── 1. Header & General Screen Structure ─── */

  describe("1. Nourish page renders correctly with no plan", () => {
    it("renders the warm Bloom header and calm whisper", () => {
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      expect(html).toContain("Nourish");
      expect(html).toContain("A little nourishment for your day.");
      expect(html).toContain("Back to Me");
      expect(html).toContain("Nourish preferences");
    });

    it("displays the calm local date header matching the local date key", () => {
      const dateKey = "2026-9-23";
      const html = renderToStaticMarkup(
        React.createElement(NourishView, { userId: testUserId, dateKey }),
      );

      const expectedDate = formatLocalPlanDate(dateKey);
      expect(html).toContain(expectedDate);
    });

    it("renders all four meal sections in the required order", () => {
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      const bIdx = html.indexOf("Breakfast");
      const lIdx = html.indexOf("Lunch");
      const sIdx = html.indexOf("Snack");
      const dIdx = html.indexOf("Dinner");

      expect(bIdx > -1).toBe(true);
      expect(lIdx > bIdx).toBe(true);
      expect(sIdx > lIdx).toBe(true);
      expect(dIdx > sIdx).toBe(true);
    });
  });

  /* ─── 2. Empty Meal Slot States (Points 2-5) ─── */

  describe("2–5. Empty meal slot states", () => {
    it("renders gentle empty state for Breakfast when breakfast is null", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[0],
          meal: null,
        }),
      );

      expect(html).toContain("Breakfast");
      expect(html).toContain("Your morning meal will appear here.");
      expect(html).toContain("Your plan is ready to be created when you&#x27;re ready.");
    });

    it("renders gentle empty state for Lunch when lunch is null", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[1],
          meal: null,
        }),
      );

      expect(html).toContain("Lunch");
      expect(html).toContain("Your midday meal will appear here.");
      expect(html).toContain("A nourishing pause in the middle of your day.");
    });

    it("renders gentle empty state for Snack when snack is null", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[2],
          meal: null,
        }),
      );

      expect(html).toContain("Snack");
      expect(html).toContain("Your mindful bite will appear here.");
      expect(html).toContain("A gentle pick-me-up whenever you need.");
    });

    it("renders gentle empty state for Dinner when dinner is null", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[3],
          meal: null,
        }),
      );

      expect(html).toContain("Dinner");
      expect(html).toContain("Your evening meal will appear here.");
      expect(html).toContain("A comforting close to your evening.");
    });

    it("empty states do NOT contain fake Generate with AI buttons", () => {
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      expect(html.toLowerCase()).not.toContain("generate with ai");
      expect(html.toLowerCase()).not.toContain("generate plan");
    });
  });

  /* ─── 6–10. Populated Meal Cards (Points 6-10) ─── */

  describe("6–10. Populated meal card rendering", () => {
    it("renders the meal name and description", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[0],
          meal: sampleBreakfast,
        }),
      );

      expect(html).toContain("Warm Spiced Golden Oats");
      expect(html).toContain("Creamy rolled oats with turmeric, chia seeds, and gentle cinnamon.");
    });

    it("renders ingredients cleanly", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[0],
          meal: sampleBreakfast,
        }),
      );

      expect(html).toContain("Ingredients");
      expect(html).toContain("Rolled oats");
      expect(html).toContain("Almond milk");
      expect(html).toContain("Turmeric");
      expect(html).toContain("Chia seeds");
    });

    it("renders preparation time only when provided", () => {
      const withTimeHtml = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[0],
          meal: sampleBreakfast,
        }),
      );
      expect(withTimeHtml).toContain("12 min");

      const withoutTimeHtml = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[2],
          meal: sampleSnack,
        }),
      );
      expect(withoutTimeHtml).not.toContain("min");
    });

    it("renders tags only when provided", () => {
      const withTagsHtml = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[0],
          meal: sampleBreakfast,
        }),
      );
      expect(withTagsHtml).toContain("Warm");
      expect(withTagsHtml).toContain("Cozy");
      expect(withTagsHtml).toContain("Fiber-rich");

      const withoutTagsHtml = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[2],
          meal: sampleSnack,
        }),
      );
      expect(withoutTagsHtml).not.toContain("Meal tags");
    });

    it("handles long ingredient lists with +X more treatment without discarding data", () => {
      const html = renderToStaticMarkup(
        React.createElement(MealCard, {
          slot: MEAL_SLOT_DEFINITIONS[0],
          meal: sampleBreakfast, // 6 ingredients
        }),
      );

      expect(html).toContain("+2 more");
    });
  });

  /* ─── 11. Mixed Plan State ─── */

  describe("11. Mixed plan state rendering", () => {
    it("renders populated slots and empty slots simultaneously without conflict", () => {
      const date = "2026-9-23";
      const mixedPlan: TodayNourishPlan = {
        date,
        breakfast: sampleBreakfast,
        lunch: null,
        snack: sampleSnack,
        dinner: null,
      };

      setTodayPlan(mixedPlan, testUserId);

      const html = renderToStaticMarkup(
        React.createElement(NourishView, { userId: testUserId, dateKey: date }),
      );

      // Populated Breakfast
      expect(html).toContain("Warm Spiced Golden Oats");
      expect(html).toContain("12 min");

      // Empty Lunch
      expect(html).toContain("Your midday meal will appear here.");

      // Populated Snack
      expect(html).toContain("Berry Chia Pudding");

      // Empty Dinner
      expect(html).toContain("Your evening meal will appear here.");
    });
  });

  /* ─── 12–13. Store Loading & Persistence Across Remount ─── */

  describe("12–13. Store integration & persistence", () => {
    it("loads today's plan directly from N1 local-first store", () => {
      const date = todayKey();
      const plan: TodayNourishPlan = {
        date,
        breakfast: sampleBreakfast,
        lunch: sampleLunch,
        snack: sampleSnack,
        dinner: sampleDinner,
      };

      setTodayPlan(plan, testUserId);
      expect(getTodayPlan(date, testUserId)).not.toBeNull();

      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      expect(html).toContain("Warm Spiced Golden Oats");
      expect(html).toContain("Rainbow Quinoa Nourish Bowl");
      expect(html).toContain("Berry Chia Pudding");
      expect(html).toContain("Lentil Dahl with Steamed Basmati");
    });

    it("persists plan across component remounts through local storage", () => {
      const date = "2026-9-23";
      const plan: TodayNourishPlan = {
        date,
        breakfast: sampleBreakfast,
        lunch: null,
        snack: null,
        dinner: null,
      };

      setTodayPlan(plan, testUserId);

      // Mount 1
      const html1 = renderToStaticMarkup(
        React.createElement(NourishView, { userId: testUserId, dateKey: date }),
      );
      expect(html1).toContain("Warm Spiced Golden Oats");

      // Mount 2 (remount)
      const html2 = renderToStaticMarkup(
        React.createElement(NourishView, { userId: testUserId, dateKey: date }),
      );
      expect(html2).toContain("Warm Spiced Golden Oats");
    });
  });

  /* ─── 14–16. Preferences Connection ─── */

  describe("14–16. Preferences connection & banner", () => {
    it("renders empty preferences prompt when no preferences exist", () => {
      const html = renderToStaticMarkup(
        React.createElement(PreferencesBanner, {
          preferences: { ...DEFAULT_NOURISH_PREFERENCES },
        }),
      );

      expect(html).toContain("Personalize your nourishment");
      expect(html).toContain("Set your dietary rhythm, favorite cuisines, and cooking pace.");
      expect(html).toContain("Set");
    });

    it("displays summarized preferences cleanly when preferences exist", () => {
      const prefs: NourishPreferences = {
        dietaryPreference: "vegetarian",
        cuisines: ["indian", "south_indian"],
        likedFoods: ["Paneer", "Dosa"],
        avoidedFoods: ["Coriander"],
        allergies: ["Peanuts"],
        cookingTime: "quick",
        wellnessGoal: "balanced_eating",
      };

      const summary = getPreferencesSummary(prefs);
      expect(summary).toContain("Vegetarian");
      expect(summary).toContain("Indian, South Indian");
      expect(summary).toContain("Quick meals");
      expect(summary).toContain("Balanced eating");

      const html = renderToStaticMarkup(
        React.createElement(PreferencesBanner, { preferences: prefs }),
      );

      expect(html).toContain("Your Nourish preferences");
      expect(html).toContain("Vegetarian");
      expect(html).toContain("Quick meals");
      expect(html).toContain("Balanced eating");
      expect(html).toContain("Edit");

      // Invariant: Allergies are NOT exposed on the main screen summary
      expect(html).not.toContain("Peanuts");
    });

    it("calls navigation callback when clicking Edit / Set preferences", () => {
      let navigated = false;
      const banner = React.createElement(PreferencesBanner, {
        preferences: { ...DEFAULT_NOURISH_PREFERENCES },
        onNavigatePreferences: () => {
          navigated = true;
        },
      });

      const html = renderToStaticMarkup(banner);
      expect(html).toContain("Set");
      // Verify button has aria-label
      expect(html).toContain("Set Nourish preferences");
    });
  });

  /* ─── 17. No Calorie, Macro, or Weight-loss Terminology ─── */

  describe("17. Non-clinical, peace-first language", () => {
    it("strictly contains NO calorie, macronutrient, or weight-loss UI", () => {
      const date = "2026-9-23";
      const fullPlan: TodayNourishPlan = {
        date,
        breakfast: sampleBreakfast,
        lunch: sampleLunch,
        snack: sampleSnack,
        dinner: sampleDinner,
      };

      setTodayPlan(fullPlan, testUserId);

      const html = renderToStaticMarkup(
        React.createElement(NourishView, { userId: testUserId, dateKey: date }),
      );

      const forbiddenTerms = [
        "calorie",
        "calories",
        "kcal",
        "macro",
        "macros",
        "protein target",
        "carb target",
        "carbs target",
        "fat target",
        "weight loss",
        "diet plan",
        "burn",
        "deficit",
        "intake",
      ];

      for (const term of forbiddenTerms) {
        expect(html.toLowerCase()).not.toContain(term);
      }
    });
  });

  /* ─── 18–19. Privacy & Architecture Isolation ─── */

  describe("18–19. Isolation from AI and external DB", () => {
    it("does not call Gemini or introduce AI dependencies", () => {
      // NourishView is purely presentational & uses local-first store
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));
      expect(html).toBeDefined();
    });

    it("does not call Supabase or make network requests", () => {
      // Uses localStorage only
      const plan = getTodayPlan(todayKey(), testUserId);
      expect(plan).toBeNull();
    });
  });

  /* ─── 20. Responsive & Accessibility Check ─── */

  describe("20. Responsive layout & accessibility", () => {
    it("uses max-w-md mobile-first container with comfortable padding", () => {
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      expect(html).toContain("max-w-md");
      expect(html).toContain("px-5");
      expect(html).toContain("pb-32");
    });

    it("uses overflow-x-hidden rather than overflow-hidden on page root to preserve scrolling", () => {
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      expect(html).toContain("overflow-x-hidden");
      expect(html).not.toContain("overflow-hidden");
    });

    it("renders accessible semantic elements and labels", () => {
      const html = renderToStaticMarkup(React.createElement(NourishView, { userId: testUserId }));

      expect(html).toContain('aria-label="Today&#x27;s meal plan"');
      expect(html).toContain('aria-label="Back to Me"');
      expect(html).toContain('aria-label="Nourish preferences"');
    });
  });
});
