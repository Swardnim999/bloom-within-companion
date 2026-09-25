import { describe, it, expect, beforeEach } from "bun:test";
import { analyzeRelevance } from "./context-relevance";
import {
  buildCompanionContext,
  buildCompanionNourishContext,
  type CompanionContext,
  type CompanionNourishContext,
  type RawNourishSource,
} from "./context";
import { BLOOM_CORE_PERSONA, formatContextForPrompt, formatIntentGuidance } from "./persona";
import {
  isContextActive,
  advanceActiveContextTurns,
  updateActiveTopic,
  MAX_ACTIVE_TURNS,
  type ActiveConversationContext,
} from "./conversation-context";
import { readCurrentCompanionContext } from "./client-context";
import {
  clearLocalNourish,
  setPreferences,
  setTodayPlan,
  todayKey,
  type MealPlanItem,
  type TodayNourishPlan,
} from "@/lib/nourish/nourish-store";

describe("Milestone N6C — Companion × Nourish Behavioral Validation", () => {
  beforeEach(() => {
    clearLocalNourish();
  });

  /* =========================================================================
   * 2. CROSS-DOMAIN RELEVANCE TESTS
   * ========================================================================= */
  describe("2. Cross-Domain Relevance Tests", () => {
    // 1. "I'm feeling hungry and my period is due tomorrow."
    it('Case 1: "I\'m feeling hungry and my period is due tomorrow."', () => {
      const plan = analyzeRelevance("I'm feeling hungry and my period is due tomorrow.");
      expect(plan.intent.primaryIntent).toBe("factual_question");
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.matchedTopics).toContain("cycle");
      expect(plan.matchedTopics).toContain("mood");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(true);
      expect(plan.includeTodayMood).toBe(true);
      expect(plan.activeContext).toBeUndefined();
    });

    // 2. "I'm exhausted today, what should I eat?"
    it('Case 2: "I\'m exhausted today, what should I eat?"', () => {
      const plan = analyzeRelevance("I'm exhausted today, what should I eat?");
      expect(plan.intent.primaryIntent).toBe("symptom_question");
      expect(plan.matchedTopics).toContain("symptoms");
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(false);
      expect(plan.includeTodayMood).toBe(false);
      expect(plan.includeTodaySymptoms).toBe(true);
      expect(plan.activeContext).toBeUndefined();
    });

    // 3. "My stomach feels weird and I'm on day 25."
    it('Case 3: "My stomach feels weird and I\'m on day 25."', () => {
      const plan = analyzeRelevance("My stomach feels weird and I'm on day 25.");
      expect(plan.intent.primaryIntent).toBe("emotional_support");
      expect(plan.matchedTopics).toContain("mood");
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeCycle).toBe(true);
      expect(plan.includeTodayMood).toBe(true);
      expect(plan.activeContext).toBeUndefined();
    });

    // 4. "Tell me about my cycle, and what's for dinner?"
    it('Case 4: "Tell me about my cycle, and what\'s for dinner?"', () => {
      const plan = analyzeRelevance("Tell me about my cycle, and what's for dinner?");
      expect(plan.intent.primaryIntent).toBe("factual_question");
      expect(plan.matchedTopics).toContain("cycle");
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(true);
      expect(plan.includeTodayMood).toBe(false);
      expect(plan.activeContext).toBeUndefined();
    });

    // 5. "I'm feeling anxious. Can you help me?"
    it('Case 5: "I\'m feeling anxious. Can you help me?"', () => {
      const plan = analyzeRelevance("I'm feeling anxious. Can you help me?");
      expect(plan.intent.primaryIntent).toBe("symptom_question");
      expect(plan.matchedTopics).toContain("symptoms");
      expect(plan.matchedTopics).toContain("mood");
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeCycle).toBe(false);
      expect(plan.includeTodayMood).toBe(true);
      expect(plan.activeContext).toBeUndefined();
    });

    // 6. "What did I eat today?"
    it('Case 6: "What did I eat today?"', () => {
      const plan = analyzeRelevance("What did I eat today?");
      expect(plan.intent.primaryIntent).toBe("factual_question");
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(false);
      expect(plan.includeTodayMood).toBe(false);
      expect(plan.activeContext).toBeUndefined();
    });

    // 7. "Can you tell me what's for dinner?"
    it('Case 7: "Can you tell me what\'s for dinner?"', () => {
      const plan = analyzeRelevance("Can you tell me what's for dinner?");
      expect(plan.intent.primaryIntent).toBe("factual_question");
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(false);
      expect(plan.includeTodayMood).toBe(false);
      expect(plan.activeContext).toBeUndefined();
    });

    // 8. "I'm having a rough day. What can I eat?"
    it('Case 8: "I\'m having a rough day. What can I eat?"', () => {
      const plan = analyzeRelevance("I'm having a rough day. What can I eat?");
      expect(plan.intent.primaryIntent).toBe("emotional_support");
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(false);
      expect(plan.includeTodayMood).toBe(false);
      expect(plan.activeContext).toBeUndefined();
    });
  });

  /* =========================================================================
   * 3. PRIVACY / SUPPRESSION TESTS
   * ========================================================================= */
  describe("3. Privacy / Suppression Tests", () => {
    const fullNourishContext: CompanionNourishContext = {
      preferencesConfigured: true,
      dietaryPreference: "vegetarian",
      cuisines: ["indian", "continental"],
      cookingTime: "quick",
      wellnessGoal: "balanced_eating",
      todayPlan: {
        isPartiallyPopulated: false,
        populatedCount: 4,
        breakfast: { name: "Oatmeal with Berries", calories: 350, proteinGrams: 12 },
        lunch: { name: "Paneer Quinoa Bowl", calories: 480, proteinGrams: 22 },
        snack: { name: "Roasted Almonds", calories: 180, proteinGrams: 6 },
        dinner: { name: "Lentil Vegetable Soup", calories: 320, proteinGrams: 16 },
      },
      swapCountToday: 1,
    };

    const companionContextWithFullNourish: CompanionContext = buildCompanionContext({
      profile: {
        name: "Elena",
        goals: ["Cycle tracking"],
        lastPeriod: new Date("2026-09-10"),
        cycleLength: "28 days",
        periodLength: "5 days",
      },
      todayDate: new Date("2026-09-24"),
      todayMood: "sad",
      todayWaterGlasses: 5,
      nourish: fullNourishContext,
    });

    const suppressedMessages = [
      "Hi Bloom",
      "How are you?",
      "I'm overwhelmed.",
      "I feel really sad today.",
      "Why am I feeling emotional?",
      "What's my cycle day?",
      "When is my next period?",
      "How much water should I drink?",
      "What information do you have about me?",
      "What personal data do you store?",
    ];

    for (const msg of suppressedMessages) {
      it(`suppresses Nourish context for non-food query: "${msg}"`, () => {
        const plan = analyzeRelevance(msg);
        expect(plan.includeNourish).toBe(false);

        const prompt = formatContextForPrompt(companionContextWithFullNourish, plan);
        expect(prompt).not.toContain("Nourish preferences:");
        expect(prompt).not.toContain("Today's Nourish plan:");
        expect(prompt).not.toContain("Oatmeal with Berries");
        expect(prompt).not.toContain("Paneer Quinoa Bowl");
        expect(prompt).not.toContain("Roasted Almonds");
        expect(prompt).not.toContain("Lentil Vegetable Soup");
        expect(prompt).not.toContain("Dietary preference:");
      });
    }
  });

  /* =========================================================================
   * 4. NOURISH DIRECT QUESTIONS
   * ========================================================================= */
  describe("4. Nourish Direct Questions", () => {
    const fullNourishContext: CompanionNourishContext = {
      preferencesConfigured: true,
      dietaryPreference: "vegetarian",
      cuisines: ["indian"],
      cookingTime: "quick",
      wellnessGoal: "balanced_eating",
      todayPlan: {
        isPartiallyPopulated: false,
        populatedCount: 4,
        breakfast: { name: "Poha", calories: 280, proteinGrams: 6 },
        lunch: { name: "Dal Khichdi", calories: 420, proteinGrams: 16 },
        snack: { name: "Greek Yogurt", calories: 150, proteinGrams: 12 },
        dinner: { name: "Vegetable Stew", calories: 310, proteinGrams: 10 },
      },
      swapCountToday: 0,
    };

    const context: CompanionContext = buildCompanionContext({
      nourish: fullNourishContext,
    });

    const directNourishMessages = [
      "What's for breakfast?",
      "What's for lunch?",
      "What's for dinner?",
      "What's my meal plan today?",
      "How much protein does my lunch have?",
      "How many calories are in dinner?",
      "Can I swap dinner?",
      "What should I cook?",
      "I'm hungry.",
    ];

    for (const msg of directNourishMessages) {
      it(`injects bounded Nourish context for: "${msg}"`, () => {
        const plan = analyzeRelevance(msg);
        expect(plan.includeNourish).toBe(true);

        const prompt = formatContextForPrompt(context, plan);
        expect(prompt).toContain("Today's Nourish plan:");
        expect(prompt).toContain("Poha");
        expect(prompt).toContain("Dal Khichdi");
      });
    }

    it("verifies bounded Nourish context is sufficient to answer questions", () => {
      const plan = analyzeRelevance("How much protein does my lunch have?");
      const prompt = formatContextForPrompt(context, plan);
      expect(prompt).toContain("Lunch: Dal Khichdi (~420 kcal, ~16g protein)");
      expect(prompt).toContain("Dietary preference: vegetarian");
    });
  });

  /* =========================================================================
   * 5. ACTIVE TOPIC CONTINUITY
   * ========================================================================= */
  describe("5. Active Topic Continuity", () => {
    it("inherits Nourish topic in turn 2 without repeating 'dinner' or 'food'", () => {
      // Turn 1: "What's for dinner?"
      const plan1 = analyzeRelevance("What's for dinner?");
      expect(plan1.includeNourish).toBe(true);

      const activeCtxTurn1: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        activeForTurns: 1,
      };

      // Turn 2: "How much protein does it have?"
      const history = [
        { role: "user" as const, content: "What's for dinner?" },
        { role: "companion" as const, content: "You have Vegetable Stew planned for dinner." },
      ];
      const plan2 = analyzeRelevance("How much protein does it have?", history, activeCtxTurn1);
      expect(plan2.includeNourish).toBe(true);
      expect(plan2.matchedTopics).toContain("nourish");
      expect(plan2.shiftedTopic).toBeNull();
    });

    it("correctly handles topic shift and expiry across multi-turn conversation", () => {
      // Turn 1: "What's for dinner?"
      const plan1 = analyzeRelevance("What's for dinner?");
      expect(plan1.includeNourish).toBe(true);
      let activeCtx: ActiveConversationContext | null = {
        source: null,
        surface: null,
        topic: "nourish",
        activeForTurns: 1,
      };

      // Turn 2: "What's my cycle day?" (Shift away to cycle)
      const plan2 = analyzeRelevance("What's my cycle day?", [], activeCtx);
      expect(plan2.includeNourish).toBe(false);
      expect(plan2.includeCycle).toBe(true);
      expect(plan2.shiftedTopic).toBe("cycle");

      // Advance context turns with shifted topic
      const topicUpdated = updateActiveTopic(activeCtx, "cycle");
      activeCtx = advanceActiveContextTurns(topicUpdated);
      expect(activeCtx).not.toBeNull();
      expect(activeCtx?.topic).toBe("cycle");
      expect(activeCtx?.activeForTurns).toBe(2);

      // Turn 3: "How many calories does dinner have?" (Shift back to nourish)
      const plan3 = analyzeRelevance("How many calories does dinner have?", [], activeCtx);
      expect(plan3.includeNourish).toBe(true);
      expect(plan3.includeCycle).toBe(false);
      expect(plan3.shiftedTopic).toBe("nourish");

      // Advance context turns (2 + 1 = 3 >= MAX_ACTIVE_TURNS) -> expires
      const topicUpdated3 = updateActiveTopic(activeCtx, "nourish");
      activeCtx = advanceActiveContextTurns(topicUpdated3);
      expect(activeCtx).toBeNull(); // Naturally expired at MAX_ACTIVE_TURNS = 3
    });

    it("strictly respects the 3-turn limit (MAX_ACTIVE_TURNS = 3)", () => {
      expect(MAX_ACTIVE_TURNS).toBe(3);

      let ctx: ActiveConversationContext | null = {
        source: null,
        surface: null,
        topic: "nourish",
        activeForTurns: 0,
      };

      expect(isContextActive(ctx)).toBe(true); // turn 0
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(1);
      expect(isContextActive(ctx)).toBe(true); // turn 1
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(2);
      expect(isContextActive(ctx)).toBe(true); // turn 2
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull(); // turn 3 -> expired
      expect(isContextActive(ctx)).toBe(false);
    });
  });

  /* =========================================================================
   * 6. SWAP SAFETY
   * ========================================================================= */
  describe("6. Swap Safety", () => {
    const swapMessages = [
      "Can I swap dinner?",
      "Give me a different dinner.",
      "Replace my lunch.",
      "What's a safe replacement for this?",
    ];

    it("verifies BLOOM_CORE_PERSONA contains strict Swap safety rules", () => {
      expect(BLOOM_CORE_PERSONA).toContain("CRITICAL SWAP & MEAL REPLACEMENT RULE");
      expect(BLOOM_CORE_PERSONA).toContain(
        "guide the user toward Nourish's deterministic Swap flow",
      );
      expect(BLOOM_CORE_PERSONA).toContain(
        "Never perform candidate selection or invent alternatives",
      );
      expect(BLOOM_CORE_PERSONA).toContain(
        "Invent a replacement meal or suggest meals from outside",
      );
      expect(BLOOM_CORE_PERSONA).toContain('Tell the user that a meal is "approved" or "safe"');
    });

    it("verifies formatIntentGuidance directs swap requests toward deterministic Nourish Swap flow", () => {
      for (const msg of swapMessages) {
        const plan = analyzeRelevance(msg);
        const activeCtx: ActiveConversationContext = {
          source: null,
          surface: null,
          topic: "nourish",
          activeForTurns: 1,
        };
        const guidance = formatIntentGuidance(plan, activeCtx);
        expect(guidance).toContain("ACTIVE NOURISH CONTEXT");
        expect(guidance).toContain("guide them to the deterministic Swap flow in Nourish");
        expect(guidance).toContain("Do not invent ingredients or nutrition values");
      }
    });
  });

  /* =========================================================================
   * 7. NUTRITION SAFETY
   * ========================================================================= */
  describe("7. Nutrition Safety", () => {
    it("includes exact estimated values when nutrition exists", () => {
      const ctx = buildCompanionContext({
        nourish: {
          todayPlan: {
            lunch: { name: "Quinoa Bowl", nutrition: { calories: 420, proteinGrams: 18 } },
          },
        },
      });

      const plan = analyzeRelevance("What's for lunch?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Lunch: Quinoa Bowl (~420 kcal, ~18g protein)");
      expect(prompt).toContain("Estimated nutrition is available for some meals.");
    });

    it("does NOT invent values when nutrition is missing", () => {
      const ctx = buildCompanionContext({
        nourish: {
          todayPlan: {
            lunch: { name: "Simple Vegetable Salad" }, // No calories or protein
          },
        },
      });

      const plan = analyzeRelevance("What's for lunch?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Lunch: Simple Vegetable Salad");
      expect(prompt).not.toContain("kcal");
      expect(prompt).not.toContain("protein");
      expect(prompt).not.toContain("0 kcal");
      expect(prompt).not.toContain("Estimated nutrition is available");
    });

    it("verifies persona prohibits calorie targets, deficits, weight loss, and diagnosing deficiencies", () => {
      expect(BLOOM_CORE_PERSONA).toContain("Diagnose nutritional deficiencies");
      expect(BLOOM_CORE_PERSONA).toContain(
        "Prescribe diets, meal plans, calorie targets, or weight-loss plans",
      );
      expect(BLOOM_CORE_PERSONA).toContain("Invent nutrition values or calories");
    });
  });

  /* =========================================================================
   * 8. PRIVACY DATA LEAK TEST
   * ========================================================================= */
  describe("8. Privacy Data Leak Test", () => {
    it("ensures final Gemini-facing formatted prompt contains NO sensitive Nourish fields", () => {
      const sensitiveRawNourish: RawNourishSource = {
        preferences: {
          dietaryPreference: "vegetarian",
          cuisines: ["indian"],
          allergies: ["peanuts", "dairy"],
          avoidedFoods: ["mushrooms"],
          likedFoods: ["paneer"],
          cookingTime: "quick",
          wellnessGoal: "balanced_eating",
          token: "auth-token-secret-999",
          userId: "user-uuid-private-1234",
        },
        todayPlan: {
          breakfast: {
            id: "internal-meal-id-abc",
            name: "Masala Dosa",
            ingredients: ["rice", "urad dal", "potatoes", "onions", "paneer"],
            description: "Crispy crepe with spiced potato and paneer",
            calories: 320,
            proteinGrams: 8,
          },
        },
        swapCountToday: 2,
      };

      const ctx = buildCompanionContext({
        nourish: sensitiveRawNourish,
      });

      const plan = analyzeRelevance("What's for breakfast?");
      const prompt = formatContextForPrompt(ctx, plan);

      // Verify that NONE of the sensitive items appear anywhere in the formatted prompt
      expect(prompt).not.toContain("peanuts");
      expect(prompt).not.toContain("dairy");
      expect(prompt).not.toContain("mushrooms");
      expect(prompt).not.toContain("paneer");
      expect(prompt).not.toContain("ingredients");
      expect(prompt).not.toContain("urad dal");
      expect(prompt).not.toContain("internal-meal-id-abc");
      expect(prompt).not.toContain("auth-token-secret-999");
      expect(prompt).not.toContain("user-uuid-private-1234");
      expect(prompt).not.toContain("swapHistory");
      expect(prompt).not.toContain("session");

      // Verify legitimate bounded data IS present
      expect(prompt).toContain("Breakfast: Masala Dosa (~320 kcal, ~8g protein)");
      expect(prompt).toContain("Dietary preference: vegetarian");
      expect(prompt).toContain("Cuisine preferences: indian");
      expect(prompt).toContain("Today's meal swaps: 2.");
    });
  });

  /* =========================================================================
   * 9. NO PLAN / PARTIAL PLAN TESTS
   * ========================================================================= */
  describe("9. No Plan / Partial Plan Tests", () => {
    // State A: No Nourish preferences
    it("State A: No Nourish preferences", () => {
      const ctx = buildCompanionContext({ nourish: null });
      const plan = analyzeRelevance("What's for breakfast?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).not.toContain("Today's Nourish plan:");
      expect(prompt).not.toContain("Nourish preferences:");
    });

    // State B: Preferences configured but no plan
    it("State B: Preferences configured but no plan", () => {
      const ctx = buildCompanionContext({
        nourish: {
          preferences: { dietaryPreference: "vegan" },
          todayPlan: null,
        },
      });
      const plan = analyzeRelevance("What's for breakfast?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Dietary preference: vegan");
      expect(prompt).toContain("Today's Nourish plan: No meals planned for today yet.");
      expect(prompt).not.toContain("fasting");
      expect(prompt).not.toContain("intentional");
    });

    // State C: One meal populated
    it("State C: One meal populated", () => {
      const ctx = buildCompanionContext({
        nourish: {
          todayPlan: {
            breakfast: { name: "Fruit Smoothie", calories: 220, proteinGrams: 5 },
          },
        },
      });
      const plan = analyzeRelevance("What's for breakfast?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Breakfast: Fruit Smoothie (~220 kcal, ~5g protein)");
      expect(prompt).toContain("Today's plan has 1 populated meal.");
      expect(prompt).toContain("Today's plan is partial.");
      expect(prompt).not.toContain("fasting");
      expect(prompt).not.toContain("intentional");
    });

    // State D: Two meals populated
    it("State D: Two meals populated", () => {
      const ctx = buildCompanionContext({
        nourish: {
          todayPlan: {
            breakfast: { name: "Oatmeal", calories: 300, proteinGrams: 8 },
            lunch: { name: "Lentil Soup", calories: 380, proteinGrams: 16 },
          },
        },
      });
      const plan = analyzeRelevance("What's for lunch?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Breakfast: Oatmeal (~300 kcal, ~8g protein)");
      expect(prompt).toContain("Lunch: Lentil Soup (~380 kcal, ~16g protein)");
      expect(prompt).toContain("Today's plan has 2 populated meals.");
      expect(prompt).toContain("Today's plan is partial.");
      expect(prompt).not.toContain("fasting");
    });

    // State E: Full four-meal plan
    it("State E: Full four-meal plan", () => {
      const ctx = buildCompanionContext({
        nourish: {
          todayPlan: {
            breakfast: { name: "Idli", calories: 250, proteinGrams: 8 },
            lunch: { name: "Thali", calories: 550, proteinGrams: 20 },
            snack: { name: "Makhana", calories: 120, proteinGrams: 3 },
            dinner: { name: "Khichdi", calories: 320, proteinGrams: 12 },
          },
        },
      });
      const plan = analyzeRelevance("What are my meals today?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Today's plan has 4 populated meals.");
      expect(prompt).not.toContain("Today's plan is partial.");
      expect(prompt).not.toContain("fasting");
    });

    // State F: Nutrition missing on some meals
    it("State F: Nutrition missing on some meals", () => {
      const ctx = buildCompanionContext({
        nourish: {
          todayPlan: {
            breakfast: { name: "Idli", calories: 250, proteinGrams: 8 },
            lunch: { name: "Home-cooked Rice Bowl" }, // Missing nutrition
            dinner: { name: "Dal Roti", calories: 350, proteinGrams: 14 },
          },
        },
      });
      const plan = analyzeRelevance("What's for lunch?");
      const prompt = formatContextForPrompt(ctx, plan);
      expect(prompt).toContain("Breakfast: Idli (~250 kcal, ~8g protein)");
      expect(prompt).toContain("Lunch: Home-cooked Rice Bowl");
      expect(prompt).not.toContain("Lunch: Home-cooked Rice Bowl (");
      expect(prompt).toContain("Dinner: Dal Roti (~350 kcal, ~14g protein)");
      expect(prompt).toContain("Estimated nutrition is available for some meals.");
      expect(prompt).toContain("Today's plan is partial.");
      expect(prompt).not.toContain("fasting");
    });
  });

  /* =========================================================================
   * 10. SSR / HYDRATION
   * ========================================================================= */
  describe("10. SSR / Hydration Safety", () => {
    it("safely evaluates readCurrentCompanionContext without window/document in SSR environment", () => {
      const origWindow = globalThis.window;
      try {
        // Simulate Node / SSR environment without window
        (globalThis as unknown as { window: unknown }).window = undefined;

        const ctx = readCurrentCompanionContext();
        expect(ctx).toBeDefined();
        expect(ctx.user).toBeDefined();
        expect(ctx.cycle).toBeDefined();
        expect(ctx.today).toBeDefined();
        expect(ctx.patterns).toBeDefined();

        const plan = analyzeRelevance("What's for lunch?");
        const prompt = formatContextForPrompt(ctx, plan);
        expect(typeof prompt).toBe("string");
      } finally {
        globalThis.window = origWindow;
      }
    });

    it("safely builds Nourish context during SSR without crashing", () => {
      const origWindow = globalThis.window;
      try {
        (globalThis as unknown as { window: unknown }).window = undefined;

        const nourishCtx = buildCompanionNourishContext({
          preferences: { dietaryPreference: "vegetarian" },
          todayPlan: null,
          swapCountToday: 0,
        });

        expect(nourishCtx).not.toBeNull();
        expect(nourishCtx?.dietaryPreference).toBe("vegetarian");
      } finally {
        globalThis.window = origWindow;
      }
    });
  });
});
