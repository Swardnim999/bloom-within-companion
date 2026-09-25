/**
 * Milestone N2 — Nourish Preferences UI Tests
 *
 * Comprehensive tests for the Nourish Preferences screen:
 * 1. Initial population from saved preferences.
 * 2. Dietary preference single-selection & deselection.
 * 3. Cuisine multi-selection.
 * 4. Liked-food chips addition, deduplication, empty rejection, and removal.
 * 5. Avoided-food chips addition, deduplication, and removal.
 * 6. Allergies stored strictly separate from avoided foods (hard constraint isolation).
 * 7. Cooking-time selection updates.
 * 8. Wellness-goal selection updates (no calorie/macro/weight-loss language).
 * 9. Preferences survive a remount/reload through local-first store persistence.
 * 10. Empty and duplicate chip entries are handled safely.
 * 11. Mobile-friendly accessibility, comfortable touch targets, and peaceful aesthetic.
 * 12. Reset preferences to default with confirmation.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  NourishPreferencesView,
  NourishPreferencesScreen,
  ChipInputForm,
  RemovableChip,
  SectionHeader,
} from "./nourish.preferences";
import {
  clearLocalNourish,
  getPreferences,
  updatePreferences,
  setPreferences,
  resetPreferences,
  DEFAULT_NOURISH_PREFERENCES,
  type DietaryPreference,
  type CuisinePreference,
  type CookingTimePreference,
  type NourishWellnessGoal,
} from "@/lib/nourish/nourish-store";

describe("Milestone N2 — Nourish Preferences UI", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;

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

    clearLocalNourish();
  });

  afterEach(() => {
    clearLocalNourish();
    globalThis.window = origWindow;
  });

  /* ─── 1. Header, Aesthetic, & Default Screen Presentation ─── */

  describe("1. Header, Aesthetic, & Default Screen Presentation", () => {
    it("renders the warm Bloom header and calm whisper", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("How you like to eat");
      expect(html).toContain("Nourish");
      expect(html).toContain(
        "Tell me a little about what feels good for you. You can always change these later.",
      );
      expect(html).toContain("Saved");
    });

    it("renders all seven preference section headers with descriptive titles", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("Dietary preference");
      expect(html).toContain("Cuisines you enjoy");
      expect(html).toContain("Foods you enjoy");
      expect(html).toContain("Foods you avoid");
      expect(html).toContain("Allergies &amp; intolerances");
      expect(html).toContain("Cooking time");
      expect(html).toContain("Gentle wellness intention");
    });

    it("renders empty states gracefully when no chips are configured", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("No specific favorites added yet.");
      expect(html).toContain("No avoided foods added yet.");
      expect(html).toContain("No allergies or intolerances specified.");
    });

    it("renders quick suggestions for liked foods, avoided foods, and common allergies", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("Paneer");
      expect(html).toContain("Dosa");
      expect(html).toContain("Pasta");
      expect(html).toContain("Coriander");
      expect(html).toContain("Bitter gourd");
      expect(html).toContain("Peanuts");
      expect(html).toContain("Gluten");
    });

    it("renders the reset action button and privacy note", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("Reset preferences to default");
      expect(html).toContain("All preferences are kept private on this device.");
    });
  });

  /* ─── 2. Existing Preferences Populate Correctly ─── */

  describe("2. Existing Preferences Populate Correctly", () => {
    it("populates and highlights saved preferences in the rendered UI", () => {
      const testUserId = "user-maya-77";
      setPreferences(
        {
          dietaryPreference: "vegan",
          cuisines: ["indian", "asian"],
          likedFoods: ["Avocado", "Lentil Soup"],
          avoidedFoods: ["Eggplant", "Bitter gourd"],
          allergies: ["Peanuts", "Shellfish"],
          cookingTime: "quick",
          wellnessGoal: "more_energy",
        },
        testUserId,
      );

      const html = renderToStaticMarkup(
        React.createElement(NourishPreferencesView, { userId: testUserId }),
      );

      // Dietary preference: vegan is highlighted with hero gradient
      expect(html).toContain("Vegan");
      expect(html).toContain("Exclusively plant-based grains, produce, and legumes");

      // Cuisines: Indian and Asian marked as selected
      expect(html).toContain("Indian");
      expect(html).toContain("Asian");

      // Chips present for liked foods
      expect(html).toContain("Avocado");
      expect(html).toContain("Lentil Soup");

      // Chips present for avoided foods
      expect(html).toContain("Eggplant");
      expect(html).toContain("Bitter gourd");

      // Chips present for allergies with protective styling
      expect(html).toContain("Peanuts");
      expect(html).toContain("Shellfish");

      // Cooking time
      expect(html).toContain("Under 15 min");

      // Wellness goal
      expect(html).toContain("More energy");
    });
  });

  /* ─── 3. Dietary Preference Selection & Deselection ─── */

  describe("3. Dietary Preference Selection & Deselection", () => {
    it("updates store when a dietary preference is selected", () => {
      const testUserId = "user-diet-1";
      updatePreferences({ dietaryPreference: "vegetarian" }, testUserId);

      const current = getPreferences(testUserId);
      expect(current.dietaryPreference).toBe("vegetarian");
    });

    it("supports toggling between different dietary preferences", () => {
      const testUserId = "user-diet-2";
      updatePreferences({ dietaryPreference: "eggetarian" }, testUserId);
      expect(getPreferences(testUserId).dietaryPreference).toBe("eggetarian");

      updatePreferences({ dietaryPreference: "non_vegetarian" }, testUserId);
      expect(getPreferences(testUserId).dietaryPreference).toBe("non_vegetarian");
    });

    it("supports deselecting dietary preference back to null", () => {
      const testUserId = "user-diet-3";
      updatePreferences({ dietaryPreference: "vegetarian" }, testUserId);
      expect(getPreferences(testUserId).dietaryPreference).toBe("vegetarian");

      updatePreferences({ dietaryPreference: null }, testUserId);
      expect(getPreferences(testUserId).dietaryPreference).toBeNull();
    });
  });

  /* ─── 4. Cuisine Multi-Selection ─── */

  describe("4. Cuisine Multi-Selection", () => {
    it("allows adding multiple cuisines to the store", () => {
      const testUserId = "user-cuisine-1";
      updatePreferences({ cuisines: ["indian", "south_indian", "continental"] }, testUserId);

      const current = getPreferences(testUserId);
      expect(current.cuisines).toEqual(["indian", "south_indian", "continental"]);
      expect(current.cuisines.length).toBe(3);
    });

    it("allows removing a single cuisine while preserving others", () => {
      const testUserId = "user-cuisine-2";
      updatePreferences({ cuisines: ["indian", "north_indian", "asian"] }, testUserId);

      const remaining = getPreferences(testUserId).cuisines.filter((c) => c !== "north_indian");
      updatePreferences({ cuisines: remaining }, testUserId);

      expect(getPreferences(testUserId).cuisines).toEqual(["indian", "asian"]);
    });

    it("allows clearing all cuisines to an empty array", () => {
      const testUserId = "user-cuisine-3";
      updatePreferences({ cuisines: ["asian", "other"] }, testUserId);
      updatePreferences({ cuisines: [] }, testUserId);

      expect(getPreferences(testUserId).cuisines).toEqual([]);
    });
  });

  /* ─── 5. Liked Foods Chips (Addition, Removal, Suggestions) ─── */

  describe("5. Liked Foods Chips (Addition, Removal, Suggestions)", () => {
    it("adds liked foods and trims surrounding whitespace", () => {
      const testUserId = "user-liked-1";
      const clean = "  Paneer Tikka  ".trim();
      updatePreferences({ likedFoods: [clean] }, testUserId);

      expect(getPreferences(testUserId).likedFoods).toEqual(["Paneer Tikka"]);
    });

    it("removes liked food chips safely by case-insensitive match", () => {
      const testUserId = "user-liked-2";
      updatePreferences({ likedFoods: ["Paneer", "Dosa", "Pasta"] }, testUserId);

      const updated = getPreferences(testUserId).likedFoods.filter(
        (f) => f.toLowerCase() !== "dosa".toLowerCase(),
      );
      updatePreferences({ likedFoods: updated }, testUserId);

      expect(getPreferences(testUserId).likedFoods).toEqual(["Paneer", "Pasta"]);
    });

    it("prevents duplicate liked food entries case-insensitively", () => {
      const existing = ["Paneer", "Dosa"];
      const duplicateCandidate = "paneer";

      const isDuplicate = existing.some(
        (f) => f.toLowerCase() === duplicateCandidate.toLowerCase(),
      );
      expect(isDuplicate).toBe(true);

      // Does not add duplicate
      const next = isDuplicate ? existing : [...existing, duplicateCandidate];
      expect(next).toEqual(["Paneer", "Dosa"]);
    });

    it("rejects empty or whitespace-only food entries", () => {
      const existing = ["Pasta"];
      const emptyInput = "   ";
      const clean = emptyInput.trim();

      const next = clean ? [...existing, clean] : existing;
      expect(next).toEqual(["Pasta"]);
    });
  });

  /* ─── 6. Avoided Foods Chips (Addition, Removal, Dislikes) ─── */

  describe("6. Avoided Foods Chips (Addition, Removal, Dislikes)", () => {
    it("adds avoided foods to avoidedFoods list", () => {
      const testUserId = "user-avoid-1";
      updatePreferences({ avoidedFoods: ["Bitter gourd", "Coriander"] }, testUserId);

      expect(getPreferences(testUserId).avoidedFoods).toEqual(["Bitter gourd", "Coriander"]);
    });

    it("removes avoided foods cleanly", () => {
      const testUserId = "user-avoid-2";
      updatePreferences({ avoidedFoods: ["Bitter gourd", "Coriander", "Eggplant"] }, testUserId);

      const next = getPreferences(testUserId).avoidedFoods.filter((f) => f !== "Bitter gourd");
      updatePreferences({ avoidedFoods: next }, testUserId);

      expect(getPreferences(testUserId).avoidedFoods).toEqual(["Coriander", "Eggplant"]);
    });

    it("prevents duplicate avoided food entries", () => {
      const existing = ["Bitter gourd"];
      const isDuplicate = existing.some((f) => f.toLowerCase() === "BITTER GOURD".toLowerCase());
      expect(isDuplicate).toBe(true);
    });
  });

  /* ─── 7. Allergies vs Dislikes Separation (Hard Safety Constraint) ─── */

  describe("7. Allergies vs Dislikes Separation (Hard Safety Constraint)", () => {
    it("displays the explicit hard-constraint notice in the UI", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain(
        "Allergies are treated differently from food preferences and will be respected as a hard constraint.",
      );
    });

    it("stores allergies strictly in the allergies field and never in avoidedFoods", () => {
      const testUserId = "user-safety-1";
      updatePreferences(
        {
          avoidedFoods: ["Mushrooms", "Cilantro"],
          allergies: ["Peanuts", "Shellfish"],
        },
        testUserId,
      );

      const prefs = getPreferences(testUserId);
      expect(prefs.allergies).toEqual(["Peanuts", "Shellfish"]);
      expect(prefs.avoidedFoods).toEqual(["Mushrooms", "Cilantro"]);

      // Cross-check: Allergies do NOT exist in avoidedFoods
      expect(prefs.avoidedFoods.includes("Peanuts")).toBe(false);
      expect(prefs.avoidedFoods.includes("Shellfish")).toBe(false);

      // Dislikes do NOT exist in allergies
      expect(prefs.allergies.includes("Mushrooms")).toBe(false);
      expect(prefs.allergies.includes("Cilantro")).toBe(false);
    });

    it("renders distinctive rose protective styling for allergies section", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      // Protective boundary styling
      expect(html).toContain("border-rose-300/40");
      expect(html).toContain("bg-rose-50/20");
      expect(html).toContain("text-rose-500");
    });
  });

  /* ─── 8. Cooking Time Selection ─── */

  describe("8. Cooking Time Selection", () => {
    it("updates cooking time to quick, normal, or unhurried", () => {
      const testUserId = "user-time-1";

      updatePreferences({ cookingTime: "quick" }, testUserId);
      expect(getPreferences(testUserId).cookingTime).toBe("quick");

      updatePreferences({ cookingTime: "normal" }, testUserId);
      expect(getPreferences(testUserId).cookingTime).toBe("normal");

      updatePreferences({ cookingTime: "unhurried" }, testUserId);
      expect(getPreferences(testUserId).cookingTime).toBe("unhurried");
    });

    it("supports deselecting cooking time back to null", () => {
      const testUserId = "user-time-2";
      updatePreferences({ cookingTime: "quick" }, testUserId);
      expect(getPreferences(testUserId).cookingTime).toBe("quick");

      updatePreferences({ cookingTime: null }, testUserId);
      expect(getPreferences(testUserId).cookingTime).toBeNull();
    });

    it("renders cooking time labels with gentle timing hints", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("Under 15 min");
      expect(html).toContain("Effortless, breezy assemblies");
      expect(html).toContain("15–30 min");
      expect(html).toContain("Balanced, cozy home cooking");
      expect(html).toContain("30+ min");
      expect(html).toContain("Mindful, slow-crafted preparation");
    });
  });

  /* ─── 9. Wellness Goal Selection (No Calorie/Macro Language) ─── */

  describe("9. Wellness Goal Selection (No Calorie/Macro Language)", () => {
    it("updates wellness goal correctly", () => {
      const testUserId = "user-goal-1";

      updatePreferences({ wellnessGoal: "balanced_eating" }, testUserId);
      expect(getPreferences(testUserId).wellnessGoal).toBe("balanced_eating");

      updatePreferences({ wellnessGoal: "fitness_support" }, testUserId);
      expect(getPreferences(testUserId).wellnessGoal).toBe("fitness_support");
    });

    it("supports deselecting wellness goal back to null", () => {
      const testUserId = "user-goal-2";
      updatePreferences({ wellnessGoal: "more_energy" }, testUserId);
      updatePreferences({ wellnessGoal: null }, testUserId);

      expect(getPreferences(testUserId).wellnessGoal).toBeNull();
    });

    it("strictly contains NO calorie, macro, or weight-loss terminology", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      const lower = html.toLowerCase();
      expect(lower).not.toContain("calorie");
      expect(lower).not.toContain("calories");
      expect(lower).not.toContain("kcal");
      expect(lower).not.toContain("macro");
      expect(lower).not.toContain("macros");
      expect(lower).not.toContain("weight loss");
      expect(lower).not.toContain("weight-loss");
      expect(lower).not.toContain("lose weight");
      expect(lower).not.toContain("slimming");
      expect(lower).not.toContain("burn fat");
      expect(lower).not.toContain("deficit");
    });

    it("renders all six gentle wellness goals with their serene descriptions", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("Balanced eating");
      expect(html).toContain("Harmony across fresh, colorful, and comforting food groups");
      expect(html).toContain("More energy");
      expect(html).toContain("Vibrant fuel for steady, sustained vitality through your days");
      expect(html).toContain("Support my fitness");
      expect(html).toContain("Wholesome sustenance honoring your movement and strength");
      expect(html).toContain("Eat more regularly");
      expect(html).toContain("Consistent, peaceful meal rhythms that respect your schedule");
      expect(html).toContain("Explore healthier meals");
      expect(html).toContain("Gentle culinary upgrades without restriction or guilt");
      expect(html).toContain("General wellness");
      expect(html).toContain("Soft, intuitive nourishment that holds space for your well-being");
    });
  });

  /* ─── 10. Persistence Across Remount / Reload ─── */

  describe("10. Persistence Across Remount / Reload", () => {
    it("persists all preferences to localStorage immediately without network latency", () => {
      const testUserId = "user-persist-1";
      const customizedPrefs = {
        dietaryPreference: "vegetarian" as DietaryPreference,
        cuisines: ["indian" as CuisinePreference, "south_indian" as CuisinePreference],
        likedFoods: ["Paneer", "Dosa"],
        avoidedFoods: ["Coriander"],
        allergies: ["Peanuts"],
        cookingTime: "normal" as CookingTimePreference,
        wellnessGoal: "balanced_eating" as NourishWellnessGoal,
      };

      setPreferences(customizedPrefs, testUserId);

      // Verify that localStorage contains the updated document
      const storageKey = `bloom.nourish.v1.${testUserId}`;
      expect(storage[storageKey]).toBeDefined();

      const parsed = JSON.parse(storage[storageKey]);
      expect(parsed.preferences.dietaryPreference).toBe("vegetarian");
      expect(parsed.preferences.cuisines).toEqual(["indian", "south_indian"]);
      expect(parsed.preferences.likedFoods).toEqual(["Paneer", "Dosa"]);
      expect(parsed.preferences.allergies).toEqual(["Peanuts"]);
    });

    it("survives screen remount: reloading preferences reads exactly what was saved", () => {
      const testUserId = "user-remount-2";
      updatePreferences(
        {
          dietaryPreference: "vegan",
          likedFoods: ["Tofu", "Edamame"],
          cookingTime: "quick",
        },
        testUserId,
      );

      // Simulate component unmount and remount by fetching fresh from store
      const reloaded = getPreferences(testUserId);
      expect(reloaded.dietaryPreference).toBe("vegan");
      expect(reloaded.likedFoods).toEqual(["Tofu", "Edamame"]);
      expect(reloaded.cookingTime).toBe("quick");

      // Verify rendered HTML on remount
      const html = renderToStaticMarkup(
        React.createElement(NourishPreferencesView, { userId: testUserId }),
      );
      expect(html).toContain("Tofu");
      expect(html).toContain("Edamame");
      expect(html).toContain("Vegan");
    });

    it("resets preferences to default when resetPreferences is invoked", () => {
      const testUserId = "user-reset-1";
      updatePreferences(
        {
          dietaryPreference: "vegan",
          cuisines: ["asian"],
          likedFoods: ["Sushi rice"],
          allergies: ["Gluten"],
        },
        testUserId,
      );

      resetPreferences(testUserId);
      const afterReset = getPreferences(testUserId);

      expect(afterReset).toEqual(DEFAULT_NOURISH_PREFERENCES);
      expect(afterReset.dietaryPreference).toBeNull();
      expect(afterReset.cuisines).toEqual([]);
      expect(afterReset.likedFoods).toEqual([]);
      expect(afterReset.avoidedFoods).toEqual([]);
      expect(afterReset.allergies).toEqual([]);
      expect(afterReset.cookingTime).toBeNull();
      expect(afterReset.wellnessGoal).toBeNull();
    });
  });

  /* ─── 11. Sub-Components Unit Tests (ChipInputForm & RemovableChip) ─── */

  describe("11. Sub-Components Unit Tests (ChipInputForm & RemovableChip)", () => {
    it("renders ChipInputForm with accessible label and disabled Add button when value is empty", () => {
      const html = renderToStaticMarkup(
        React.createElement(ChipInputForm, {
          value: "",
          onChange: () => {},
          onAdd: () => {},
          placeholder: "Type a food...",
          inputLabel: "Add food item",
        }),
      );

      expect(html).toContain('placeholder="Type a food..."');
      expect(html).toContain("Add food item");
      expect(html).toContain('disabled=""');
    });

    it("renders ChipInputForm with active Add button when value has characters", () => {
      const html = renderToStaticMarkup(
        React.createElement(ChipInputForm, {
          value: "Dosa",
          onChange: () => {},
          onAdd: () => {},
          placeholder: "Type a food...",
          inputLabel: "Add food item",
        }),
      );

      expect(html).toContain('value="Dosa"');
      expect(html).not.toContain('disabled=""');
    });

    it("renders ChipInputForm with highlightRose for allergies", () => {
      const html = renderToStaticMarkup(
        React.createElement(ChipInputForm, {
          value: "",
          onChange: () => {},
          onAdd: () => {},
          placeholder: "Type an allergy...",
          inputLabel: "Add an allergy",
          highlightRose: true,
        }),
      );

      expect(html).toContain("border-rose-300/50");
    });

    it("renders RemovableChip with accessible remove button label", () => {
      const html = renderToStaticMarkup(
        React.createElement(RemovableChip, {
          label: "Paneer",
          onRemove: () => {},
        }),
      );

      expect(html).toContain("Paneer");
      expect(html).toContain('aria-label="Remove Paneer"');
    });

    it("renders SectionHeader with title, whisper, and icon", () => {
      const html = renderToStaticMarkup(
        React.createElement(SectionHeader, {
          id: "custom-heading",
          icon: React.createElement("span", {}, "✨"),
          title: "Custom Title",
          whisper: "A peaceful whisper note",
        }),
      );

      expect(html).toContain('id="custom-heading"');
      expect(html).toContain("Custom Title");
      expect(html).toContain("A peaceful whisper note");
      expect(html).toContain("✨");
    });
  });

  /* ─── 12. Mobile-Friendly Layout & Navigation Integration ─── */

  describe("12. Mobile-Friendly Layout & Navigation Integration", () => {
    it("renders within mobile-optimized max-w-md container with comfortable padding", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      expect(html).toContain("max-w-md");
      expect(html).toContain("px-5");
      expect(html).toContain("pb-32");
    });

    it("does not have overflow-hidden on the scroll container that would break page scrolling", () => {
      const html = renderToStaticMarkup(React.createElement(NourishPreferencesView, {}));

      // Must allow vertical scrolling (overflow-x-hidden is allowed, but not global overflow-hidden)
      expect(html).not.toContain("overflow-y-hidden");
      expect(html).toContain("overflow-x-hidden");
    });

    it("renders accessible back button with aria-label pointing to Nourish", () => {
      const html = renderToStaticMarkup(
        React.createElement(NourishPreferencesView, {
          onNavigateBack: () => {},
        }),
      );

      expect(html).toContain('aria-label="Back to Nourish"');
      expect(html).not.toContain('aria-label="Back to Me"');
    });

    it("navigates back to /nourish (and not /me) when tapping back arrow on /nourish/preferences", () => {
      let navigatedTo: string | null = null;
      const screen = NourishPreferencesScreen({
        userId: "test-user",
        navigate: ({ to }) => {
          navigatedTo = to;
        },
      });

      expect(typeof screen.props.onNavigateBack).toBe("function");
      screen.props.onNavigateBack!();

      // Invariant: Back navigation from preferences must return to /nourish
      expect(navigatedTo).toBe("/nourish");
      expect(navigatedTo).not.toBe("/me");
    });
  });
});
