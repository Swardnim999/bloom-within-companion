import { describe, it, expect } from "bun:test";
import { analyzeRelevance } from "./context-relevance";
import {
  buildCompanionContext,
  buildCompanionNourishContext,
  type CompanionContext,
  type CompanionNourishContext,
} from "./context";
import { BLOOM_CORE_PERSONA, formatContextForPrompt, formatIntentGuidance } from "./persona";
import { companionInputSchema } from "@/lib/api/companion.functions";
import type { ActiveConversationContext } from "./conversation-context";

describe("Milestone N6B-2 — Connect Bounded Nourish Context to Companion", () => {
  /* ─── A. Relevance Analysis ─────────────────────────────────────────── */
  describe("A. Relevance Analysis (includeNourish)", () => {
    it("sets includeNourish = true for meal questions ('What\\'s for lunch?')", () => {
      const plan = analyzeRelevance("What's for lunch?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("sets includeNourish = true for food questions ('What food did I plan for today?')", () => {
      const plan = analyzeRelevance("What food did I plan for today?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("sets includeNourish = true for cooking questions ('What should I cook tonight?')", () => {
      const plan = analyzeRelevance("What should I cook tonight?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("sets includeNourish = true for hunger and nourishment questions", () => {
      const plan = analyzeRelevance("I'm feeling so hungry, what nourishment do I have planned?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("sets includeNourish = true for explicit meal plan questions ('How are my meals looking today?')", () => {
      const plan = analyzeRelevance("How are my meals looking today?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("sets includeNourish = true for meal swap questions ('Can I swap a meal?')", () => {
      const plan = analyzeRelevance("Can I swap a meal?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("sets includeNourish = false for generic greetings ('Hi Bloom')", () => {
      const plan = analyzeRelevance("Hi Bloom");
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeCycle).toBe(false);
    });

    it("sets includeNourish = false for emotional support ('I\\'m feeling really overwhelmed today.')", () => {
      const plan = analyzeRelevance("I'm feeling really overwhelmed today.");
      expect(plan.includeNourish).toBe(false);
    });

    it("sets includeNourish = false for emotional questions without food connection ('Why am I feeling emotional?')", () => {
      const plan = analyzeRelevance("Why am I feeling emotional?");
      expect(plan.includeNourish).toBe(false);
    });

    it("sets includeNourish = false for cycle-only questions ('What\\'s my cycle day?')", () => {
      const plan = analyzeRelevance("What's my cycle day?");
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeCycle).toBe(true);
    });

    it("sets includeNourish = false for hydration-only questions ('How much water should I drink?')", () => {
      const plan = analyzeRelevance("How much water should I drink?");
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeTodayHydration).toBe(true);
    });

    it("sets includeNourish = false for privacy questions ('What did I write in my journal about my meals?')", () => {
      const plan = analyzeRelevance("What did I write in my journal about my meals?");
      expect(plan.includeNourish).toBe(false);
    });

    it("maintains Nourish continuity for follow-up questions when active topic is nourish", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much protein does it have?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
    });

    it("switches away from Nourish when user explicitly asks about cycle during active nourish topic", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("What's my cycle day?", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeCycle).toBe(true);
      expect(plan.shiftedTopic).toBe("cycle");
    });
  });

  /* ─── B. Context Formatting ─────────────────────────────────────────── */
  describe("B. Context Formatting (formatContextForPrompt)", () => {
    const mockNourishContext: CompanionNourishContext = {
      preferencesConfigured: true,
      dietaryPreference: "vegetarian",
      cuisines: ["indian", "continental"],
      cookingTime: "quick",
      wellnessGoal: "more_energy",
      todayPlan: {
        isPartiallyPopulated: true,
        populatedCount: 3,
        breakfast: {
          name: "Oatmeal with Almond Butter & Berries",
          calories: 380,
          proteinGrams: 14,
        },
        lunch: {
          name: "Warm Quinoa Veggie Bowl",
          calories: 450,
          proteinGrams: 18,
        },
        snack: {
          name: "Greek Yogurt with Walnuts",
          calories: 220,
          proteinGrams: 15,
        },
        dinner: null,
      },
      swapCountToday: 1,
    };

    const mockCompanionContext: CompanionContext = buildCompanionContext({
      profile: {
        name: "Sarah",
        goals: ["nourish body"],
        lastPeriod: new Date("2026-09-10"),
        cycleLength: "28 days",
        periodLength: "5 days",
      },
      todayDate: new Date("2026-09-24"),
      todayMood: "calm",
      todayWaterGlasses: 4,
      hydrationStreak: 3,
      hydrationWeeklyAverage: 4.5,
      nourish: mockNourishContext,
    });

    it("formats bounded Nourish preferences, meal plan, and swap count when includeNourish is true", () => {
      const plan = analyzeRelevance("What's for lunch?");
      const formatted = formatContextForPrompt(mockCompanionContext, plan);

      expect(formatted).toContain("Nourish preferences:");
      expect(formatted).toContain("Dietary preference: vegetarian");
      expect(formatted).toContain("Cuisine preferences: indian, continental");
      expect(formatted).toContain("Cooking time: quick");
      expect(formatted).toContain("Wellness goal: more_energy");
      expect(formatted).toContain("Today's Nourish plan:");
      expect(formatted).toContain(
        "Breakfast: Oatmeal with Almond Butter & Berries (~380 kcal, ~14g protein)",
      );
      expect(formatted).toContain("Lunch: Warm Quinoa Veggie Bowl (~450 kcal, ~18g protein)");
      expect(formatted).toContain("Snack: Greek Yogurt with Walnuts (~220 kcal, ~15g protein)");
      expect(formatted).not.toContain("Dinner:");
      expect(formatted).toContain("Today's plan has 3 populated meals.");
      expect(formatted).toContain("Today's plan is partial.");
      expect(formatted).toContain("Estimated nutrition is available for some meals.");
      expect(formatted).toContain("Today's meal swaps: 1.");
    });

    it("suppresses Nourish context when includeNourish is false", () => {
      const plan = analyzeRelevance("What's my cycle day?");
      const formatted = formatContextForPrompt(mockCompanionContext, plan);

      expect(formatted).not.toContain("Nourish preferences:");
      expect(formatted).not.toContain("Today's Nourish plan:");
      expect(formatted).not.toContain("Oatmeal with Almond Butter & Berries");
      expect(formatted).not.toContain("Warm Quinoa Veggie Bowl");
    });

    it("strictly excludes forbidden Nourish fields (allergies, ingredients, meal IDs, macros, swap records)", () => {
      const plan = analyzeRelevance("What should I eat for dinner?");
      const formatted = formatContextForPrompt(mockCompanionContext, plan);

      // Verify strict exclusion of sensitive and unneeded internal data
      expect(formatted).not.toContain("allergies");
      expect(formatted).not.toContain("avoidedFoods");
      expect(formatted).not.toContain("likedFoods");
      expect(formatted).not.toContain("mealId");
      expect(formatted).not.toContain("ingredients");
      expect(formatted).not.toContain("carbs");
      expect(formatted).not.toContain("fat");
      expect(formatted).not.toContain("fiber");
      expect(formatted).not.toContain("swapHistory");
      expect(formatted).not.toContain("token");
      expect(formatted).not.toContain("password");
      expect(formatted).not.toContain("session");
    });

    it("handles empty plan state gracefully", () => {
      const emptyNourishCtx: CompanionNourishContext = {
        preferencesConfigured: true,
        dietaryPreference: "vegan",
        cuisines: [],
        cookingTime: null,
        wellnessGoal: null,
        todayPlan: null,
        swapCountToday: 0,
      };

      const ctx: CompanionContext = {
        ...mockCompanionContext,
        nourish: emptyNourishCtx,
      };

      const plan = analyzeRelevance("What's for breakfast?");
      const formatted = formatContextForPrompt(ctx, plan);

      expect(formatted).toContain("Dietary preference: vegan");
      expect(formatted).toContain("Today's Nourish plan: No meals planned for today yet.");
    });
  });

  /* ─── C. Persona Safety Rules ───────────────────────────────────────── */
  describe("C. Persona Safety Rules", () => {
    it("BLOOM_CORE_PERSONA includes explicit prohibitions against inventing ingredients or nutrition", () => {
      expect(BLOOM_CORE_PERSONA).toContain("Invent ingredients for a meal");
      expect(BLOOM_CORE_PERSONA).toContain("Invent nutrition values or calories");
    });

    it("BLOOM_CORE_PERSONA prohibits allergy-safe claims and medical diagnosis", () => {
      expect(BLOOM_CORE_PERSONA).toContain("Claim a meal is allergy-safe");
      expect(BLOOM_CORE_PERSONA).toContain("Diagnose nutritional deficiencies");
      expect(BLOOM_CORE_PERSONA).toContain(
        "Prescribe diets, meal plans, calorie targets, or weight-loss plans",
      );
    });

    it("BLOOM_CORE_PERSONA prohibits inventing meal replacements and redirects to deterministic Swap flow", () => {
      expect(BLOOM_CORE_PERSONA).toContain(
        "Invent a replacement meal or suggest meals from outside",
      );
      expect(BLOOM_CORE_PERSONA).toContain('Tell the user that a meal is "approved" or "safe"');
      expect(BLOOM_CORE_PERSONA).toContain("CRITICAL SWAP & MEAL REPLACEMENT RULE");
      expect(BLOOM_CORE_PERSONA).toContain(
        "guide the user toward Nourish's deterministic Swap flow",
      );
    });

    it("formatIntentGuidance includes active Nourish thread safety guidance", () => {
      const plan = analyzeRelevance("What's for lunch?");
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        activeForTurns: 1,
      };

      const guidance = formatIntentGuidance(plan, activeCtx);
      expect(guidance).toContain("ACTIVE NOURISH CONTEXT");
      expect(guidance).toContain("Do not invent ingredients or nutrition values");
      expect(guidance).toContain("guide them to the deterministic Swap flow in Nourish");
    });
  });

  /* ─── D. API Boundary & Payload Validation ──────────────────────────── */
  describe("D. API Boundary & Payload Validation", () => {
    it("validates well-formed clientNourish input with companionInputSchema", () => {
      const input = {
        message: "What's for dinner?",
        activeContext: {
          source: null,
          surface: null,
          topic: "nourish",
          activeForTurns: 1,
        },
        clientNourish: {
          preferencesConfigured: true,
          dietaryPreference: "vegetarian",
          cuisines: ["Indian"],
          cookingTime: "quick",
          wellnessGoal: "more_energy",
          todayPlan: {
            isPartiallyPopulated: false,
            populatedCount: 4,
            breakfast: { name: "Poha", calories: 300, proteinGrams: 8 },
            lunch: { name: "Khichdi", calories: 400, proteinGrams: 14 },
            snack: { name: "Roasted Makhana", calories: 150, proteinGrams: 4 },
            dinner: { name: "Moong Dal Soup", calories: 250, proteinGrams: 12 },
          },
          swapCountToday: 2,
        },
      };

      const parsed = companionInputSchema.safeParse(input);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.clientNourish?.preferencesConfigured).toBe(true);
        expect(parsed.data.clientNourish?.todayPlan?.populatedCount).toBe(4);
        expect(parsed.data.clientNourish?.todayPlan?.breakfast?.name).toBe("Poha");
      }
    });

    it("accepts null clientNourish when Nourish is unconfigured", () => {
      const input = {
        message: "Hello",
        activeContext: null,
        clientNourish: null,
      };

      const parsed = companionInputSchema.safeParse(input);
      expect(parsed.success).toBe(true);
    });

    it("sanitizes away arbitrary extra fields passed to buildCompanionNourishContext", () => {
      const dirtyNourish = {
        preferencesConfigured: true,
        dietaryPreference: "vegan",
        cuisines: ["indian"],
        allergies: ["peanuts", "dairy"], // Excluded
        avoidedFoods: ["mushrooms"], // Excluded
        likedFoods: ["mango"], // Excluded
        todayPlan: {
          breakfast: {
            id: "raw-meal-123", // Excluded
            name: "Oatmeal",
            description: "Delicious hearty oats", // Excluded
            ingredients: ["oats", "almond milk"], // Excluded
            calories: 350,
            proteinGrams: 10,
            carbsGrams: 55, // Excluded
            fatGrams: 8, // Excluded
          },
        },
        swapCountToday: 1,
        swapHistory: [{ mealId: "old-1" }], // Excluded
      };

      const cleaned = buildCompanionNourishContext(
        dirtyNourish as unknown as Record<string, unknown>,
      );
      expect(cleaned).not.toBeNull();
      expect(cleaned?.dietaryPreference).toBe("vegan");
      const record = cleaned as unknown as Record<string, unknown>;
      expect(record.allergies).toBeUndefined();
      expect(record.avoidedFoods).toBeUndefined();
      expect(record.likedFoods).toBeUndefined();
      expect(record.swapHistory).toBeUndefined();

      const b = cleaned?.todayPlan?.breakfast;
      expect(b?.name).toBe("Oatmeal");
      expect(b?.calories).toBe(350);
      expect(b?.proteinGrams).toBe(10);
      const bRecord = b as unknown as Record<string, unknown>;
      expect(bRecord.id).toBeUndefined();
      expect(bRecord.description).toBeUndefined();
      expect(bRecord.ingredients).toBeUndefined();
      expect(bRecord.carbsGrams).toBeUndefined();
    });
  });
});
