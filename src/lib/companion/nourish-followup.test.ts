/**
 * Milestone N7D — Companion -> Nourish Meal Follow-Up Intelligence Tests
 *
 * Validates conversational follow-up intelligence around EXISTING planned meals:
 * 1. MEAL-SLOT FOLLOW-UP CONTINUITY: Follow-ups ("How much protein?", "How many calories?")
 *    resolve to the active meal slot (dinner, lunch, breakfast, snack).
 * 2. CONTEXT SWITCHING: Shifting from one meal slot (dinner) to another (lunch) updates active focus.
 * 3. CURRENT STATE AUTHORITY: Current Nourish snapshot is strictly authoritative.
 *    Stale conversation turns never override current meal or nutrition.
 * 4. EMPTY STATE INTEGRITY: If a slot is null, follow-up reports no meal is planned.
 *    Never resurrects old meals or old nutrition from history.
 * 5. MISSING INFORMATION (STRICT NON-INVENTION): Ingredients, fiber, carbs, fats, recipes
 *    must NEVER be invented from general knowledge. Bloom states that details are not in context.
 * 6. DIETARY & ALLERGY BOUNDARIES: Dietary preferences can be acknowledged, but never certified
 *    as allergy-safe. Preserves N6/N7 food safety handoffs.
 * 7. ZERO OVER-TRIGGERING: Casual greetings, emotional sharing ("I'm tired", "Tell me something nice"),
 *    and cycle/hydration inquiries do not unnecessarily dump Nourish context.
 * 8. ZERO PRIVATE DATA LEAKAGE: No allergies, avoided/liked foods, catalog IDs, meal IDs, or personal info.
 */

import { describe, it, expect, beforeEach } from "bun:test";
import {
  BLOOM_CORE_PERSONA,
  buildBloomSystemPrompt,
  formatContextForPrompt,
  formatIntentGuidance,
} from "./persona";
import {
  getCurrentSlotMeal,
  extractMealType,
  evaluateNourishSwapIntent,
  isSwapIntent,
  type CurrentSlotMealInfo,
} from "./nourish-handoff";
import {
  buildCompanionContext,
  buildCompanionNourishContext,
  type CompanionContext,
  type CompanionTodayPlanContext,
} from "./context";
import { analyzeRelevance } from "./context-relevance";
import type { ActiveConversationContext } from "./conversation-context";
import type { CompanionProvider, CompanionProviderInput } from "./provider";

/* ─── Grounded Follow-Up Provider for Testing ───────────────────────────── */

class GroundedN7DFollowUpProvider implements CompanionProvider {
  public lastInput: CompanionProviderInput | null = null;

  async generateReply(input: CompanionProviderInput): Promise<string> {
    this.lastInput = input;
    const msg = input.message.toLowerCase();
    const todayPlan = input.context.nourish?.todayPlan;
    const actCtx = input.activeContext;

    // Detect active slot from message or activeContext
    const slotInMsg = extractMealType(input.message);
    const activeSlot = slotInMsg ?? (actCtx?.topic === "nourish" ? actCtx.mealSlot : null);

    // 1. Missing information inquiry: ingredients, fiber, carbs, fats, recipes
    if (msg.includes("ingredient") || msg.includes("recipe") || msg.includes("cook")) {
      return "I don't have the ingredient list or recipe for that meal in my current Nourish context. 🌸";
    }
    if (msg.includes("fiber")) {
      return "My current meal context doesn't include the fiber count for that meal. 🌸";
    }
    if (msg.includes("carb")) {
      return "I don't have the carbohydrate breakdown for that meal in my current context. 🌸";
    }

    // 2. Factual follow-up about protein
    if (msg.includes("protein")) {
      if (!activeSlot) {
        return "Which meal's protein would you like to check — breakfast, lunch, snack, or dinner? 🌸";
      }
      const meal = getCurrentSlotMeal(activeSlot, todayPlan ?? null);
      if (!meal) {
        return `You don't have a ${activeSlot} planned for today yet. 🌸`;
      }
      if (meal.proteinGrams != null) {
        return `About ${meal.proteinGrams} grams of protein. 🌸`;
      }
      return `I don't have the protein estimate for ${meal.name} in today's context. 🌸`;
    }

    // 3. Factual follow-up about calories
    if (msg.includes("calorie") || msg.includes("calories")) {
      if (!activeSlot) {
        return "Which meal's calories would you like to check — breakfast, lunch, snack, or dinner? 🌸";
      }
      const meal = getCurrentSlotMeal(activeSlot, todayPlan ?? null);
      if (!meal) {
        return `You don't have a ${activeSlot} planned for today yet. 🌸`;
      }
      if (meal.calories != null) {
        return `About ${meal.calories} calories. 🌸`;
      }
      return `I don't have the calorie estimate for ${meal.name} in today's context. 🌸`;
    }

    // 4. Meal Slot Query: "What's for dinner?", "What about lunch?"
    if (activeSlot) {
      const meal = getCurrentSlotMeal(activeSlot, todayPlan ?? null);
      if (!meal) {
        return `You don't have a ${activeSlot} planned for today yet. You can set it up in Nourish. 🌸`;
      }
      const nutParts: string[] = [];
      if (meal.calories != null) nutParts.push(`around ${meal.calories} calories`);
      if (meal.proteinGrams != null) nutParts.push(`${meal.proteinGrams}g protein`);
      const nutSummary = nutParts.length > 0 ? `, ${nutParts.join(" and ")}` : "";
      return `Tonight's ${activeSlot} is ${meal.name}${nutSummary}. 🌸`;
    }

    // 5. Non-nourish / casual fallback
    return "I'm here with you. How are you feeling today? 🌸";
  }
}

describe("Milestone N7D — Companion -> Nourish Meal Follow-Up Intelligence", () => {
  let provider: GroundedN7DFollowUpProvider;

  const sampleTodayPlan: CompanionTodayPlanContext = {
    isPartiallyPopulated: false,
    populatedCount: 4,
    breakfast: {
      name: "Overnight Oats with Berries",
      calories: 380,
      proteinGrams: 14,
    },
    lunch: {
      name: "Mediterranean Chickpea Salad",
      calories: 420,
      proteinGrams: 16,
    },
    snack: {
      name: "Greek Yogurt with Walnuts",
      calories: 190,
      proteinGrams: 12,
    },
    dinner: {
      name: "Paneer Tikka Masala with Whole Wheat Roti",
      calories: 470,
      proteinGrams: 21,
    },
  };

  const sampleContext: CompanionContext = buildCompanionContext({
    nourish: {
      preferencesConfigured: true,
      preferences: {
        dietaryPreference: "vegetarian",
        cuisines: ["Indian", "Mediterranean"],
        cookingTime: "moderate",
        wellnessGoal: "balanced_energy",
      },
      todayPlan: sampleTodayPlan,
      swapCountToday: 0,
    },
  });

  beforeEach(() => {
    provider = new GroundedN7DFollowUpProvider();
  });

  /* =========================================================================
   * 1. MEAL-SLOT FOLLOW-UP CONTINUITY
   * ========================================================================= */
  describe("1. Meal-Slot Follow-Up Continuity", () => {
    it("dinner question establishes activeContext.mealSlot = 'dinner'", () => {
      const plan = analyzeRelevance("What's for dinner?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");

      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const systemPrompt = buildBloomSystemPrompt(sampleContext, plan, activeCtx);
      expect(systemPrompt).toContain("ACTIVE MEAL SLOT FOCUS: DINNER");
      expect(systemPrompt).toContain("The active meal slot is dinner");
      expect(systemPrompt).toContain("Paneer Tikka Masala with Whole Wheat Roti");
    });

    it("dinner follow-up 'How much protein?' resolves to dinner protein (~21g)", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much protein?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.intent.primaryIntent).toBe("factual_question");

      const reply = await provider.generateReply({
        message: "How much protein?",
        history: [{ role: "user", content: "What's for dinner?" }],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("21 grams of protein");
    });

    it("dinner follow-up 'How many calories?' resolves to dinner calories (~470 kcal)", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 2,
      };

      const plan = analyzeRelevance("How many calories?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);
      expect(plan.intent.primaryIntent).toBe("factual_question");

      const reply = await provider.generateReply({
        message: "How many calories?",
        history: [{ role: "user", content: "How much protein?" }],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("470 calories");
    });

    it("dinner follow-up 'And calories?' resolves to dinner calories", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 2,
      };

      const plan = analyzeRelevance("And calories?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "And calories?",
        history: [],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("470 calories");
    });

    it("lunch follow-up 'How much protein?' resolves to lunch protein (~16g)", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much protein?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How much protein?",
        history: [{ role: "user", content: "What's for lunch?" }],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("16 grams of protein");
    });

    it("breakfast follow-up 'How many calories?' resolves to breakfast calories (~380 kcal)", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "breakfast",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How many calories?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How many calories?",
        history: [{ role: "user", content: "What's for breakfast?" }],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("380 calories");
    });

    it("snack follow-up 'How much protein?' resolves to snack protein (~12g)", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "snack",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much protein?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How much protein?",
        history: [{ role: "user", content: "What's my snack?" }],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("12 grams of protein");
    });
  });

  /* =========================================================================
   * 2. CONTEXT SWITCHING ACROSS MEAL SLOTS
   * ========================================================================= */
  describe("2. Context Switching Across Meal Slots", () => {
    it("switches focus from dinner to lunch and subsequent protein query refers to lunch", async () => {
      // Step 1: In dinner context
      let activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      // Step 2: User asks "What about lunch?"
      const planLunch = analyzeRelevance("What about lunch?", [], activeCtx);
      expect(planLunch.includeNourish).toBe(true);

      // Context switches to lunch
      const slot = extractMealType("What about lunch?");
      expect(slot).toBe("lunch");

      activeCtx = {
        ...activeCtx,
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const lunchPrompt = buildBloomSystemPrompt(sampleContext, planLunch, activeCtx);
      expect(lunchPrompt).toContain("ACTIVE MEAL SLOT FOCUS: LUNCH");
      expect(lunchPrompt).toContain("The active meal slot is lunch");

      // Step 3: User asks "How much protein?" -> must refer to lunch (16g), NOT dinner (21g)
      const planProtein = analyzeRelevance("How much protein?", [], activeCtx);
      expect(planProtein.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How much protein?",
        history: [
          { role: "user", content: "What's for dinner?" },
          { role: "companion", content: "Dinner is Paneer Tikka Masala." },
          { role: "user", content: "What about lunch?" },
          { role: "companion", content: "Lunch is Mediterranean Chickpea Salad." },
        ],
        context: sampleContext,
        relevancePlan: planProtein,
        activeContext: activeCtx,
      });

      expect(reply).toContain("16 grams of protein");
      expect(reply).not.toContain("21 grams");
    });

    it("switches focus from lunch to dinner and subsequent calories query refers to dinner", async () => {
      // Step 1: In lunch context
      let activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      // Step 2: User asks "What about dinner?"
      const planDinner = analyzeRelevance("What about dinner?", [], activeCtx);
      expect(planDinner.includeNourish).toBe(true);

      activeCtx = {
        ...activeCtx,
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      // Step 3: User asks "How many calories?" -> must refer to dinner (470), NOT lunch (420)
      const planCalories = analyzeRelevance("How many calories?", [], activeCtx);
      expect(planCalories.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How many calories?",
        history: [],
        context: sampleContext,
        relevancePlan: planCalories,
        activeContext: activeCtx,
      });

      expect(reply).toContain("470 calories");
      expect(reply).not.toContain("420 calories");
    });
  });

  /* =========================================================================
   * 3. CURRENT STATE AUTHORITY OVER CONVERSATION HISTORY
   * ========================================================================= */
  describe("3. Current State Authority", () => {
    it("reports Dinner B protein when conversation history contained Dinner A", async () => {
      // Current context has Dinner B (Paneer Tikka Masala: 470 kcal, 21g protein)
      // Stale history contained Dinner A (Minestrone Soup: 280 kcal, 9g protein)
      const staleHistory = [
        { role: "user" as const, content: "What's for dinner?" },
        {
          role: "companion" as const,
          content: "Tonight's dinner is Minestrone Vegetable Soup (~280 kcal, ~9g protein).",
        },
        { role: "user" as const, content: "Can I swap dinner?" },
        { role: "companion" as const, content: "Absolutely 🌸 Let's find another dinner." },
      ];

      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 2,
      };

      const plan = analyzeRelevance("How much protein?", staleHistory, activeCtx);
      expect(plan.includeNourish).toBe(true);

      // System prompt strictly instructs to use current snapshot
      const prompt = buildBloomSystemPrompt(sampleContext, plan, activeCtx);
      expect(prompt).toContain("CURRENT NOURISH STATE IS AUTHORITATIVE");
      expect(prompt).toContain("Paneer Tikka Masala with Whole Wheat Roti");
      expect(prompt).not.toContain("Minestrone Vegetable Soup");

      // Reply must state Dinner B protein (21g), never Dinner A protein (9g)
      const reply = await provider.generateReply({
        message: "How much protein?",
        history: staleHistory,
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("21 grams of protein");
      expect(reply).not.toContain("9 grams");
    });

    it("reports Dinner B calories when conversation history contained Dinner A", async () => {
      const staleHistory = [
        { role: "user" as const, content: "What's for dinner?" },
        {
          role: "companion" as const,
          content: "Tonight's dinner is Minestrone Vegetable Soup (~280 kcal).",
        },
      ];

      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How many calories?", staleHistory, activeCtx);
      const reply = await provider.generateReply({
        message: "How many calories?",
        history: staleHistory,
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("470 calories");
      expect(reply).not.toContain("280 calories");
    });
  });

  /* =========================================================================
   * 4. EMPTY MEAL SLOT INTEGRITY
   * ========================================================================= */
  describe("4. Empty Meal Slot Integrity", () => {
    it("reports no dinner planned when current dinner is null, even if conversation had an old dinner", async () => {
      // Context where dinner is null
      const contextWithNullDinner = buildCompanionContext({
        nourish: {
          preferencesConfigured: true,
          todayPlan: {
            isPartiallyPopulated: true,
            populatedCount: 3,
            breakfast: sampleTodayPlan.breakfast,
            lunch: sampleTodayPlan.lunch,
            snack: sampleTodayPlan.snack,
            dinner: null, // Empty!
          },
        },
      });

      const staleHistory = [
        { role: "user" as const, content: "What's for dinner?" },
        {
          role: "companion" as const,
          content: "Tonight's dinner is Vegetable Stew (~350 kcal, 12g protein).",
        },
      ];

      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much protein?", staleHistory, activeCtx);
      expect(plan.includeNourish).toBe(true);

      const prompt = buildBloomSystemPrompt(contextWithNullDinner, plan, activeCtx);
      expect(prompt).toContain(
        "If that slot currently has no meal planned (null or empty), state clearly that no dinner is currently planned",
      );

      const reply = await provider.generateReply({
        message: "How much protein?",
        history: staleHistory,
        context: contextWithNullDinner,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply.toLowerCase()).toContain("don't have a dinner planned");
      expect(reply).not.toContain("12 grams");
      expect(reply).not.toContain("Vegetable Stew");
    });

    it("protein follow-up does not resurrect old dinner calories when slot is empty", async () => {
      const contextWithNullDinner = buildCompanionContext({
        nourish: {
          preferencesConfigured: true,
          todayPlan: {
            isPartiallyPopulated: true,
            populatedCount: 1,
            dinner: null,
          },
        },
      });

      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How many calories?", [], activeCtx);
      const reply = await provider.generateReply({
        message: "How many calories?",
        history: [],
        context: contextWithNullDinner,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply.toLowerCase()).toContain("don't have a dinner planned");
    });
  });

  /* =========================================================================
   * 5. MISSING INFORMATION (STRICT NON-INVENTION)
   * ========================================================================= */
  describe("5. Missing Information (Strict Non-Invention)", () => {
    it("refuses to invent ingredients and states they are not in the bounded context", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("What are the ingredients?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const prompt = buildBloomSystemPrompt(sampleContext, plan, activeCtx);
      expect(prompt).toContain("STRICT NON-INVENTION OF INGREDIENTS & MISSING NUTRITION");
      expect(prompt).toContain("It does NOT contain ingredients, fiber, carbs, fats, recipes");
      expect(prompt).toContain("Do not invent ingredients or nutrition values");

      const reply = await provider.generateReply({
        message: "What are the ingredients?",
        history: [{ role: "user", content: "What's for dinner?" }],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("don't have the ingredient list");
      // Must not invent ingredients
      expect(reply).not.toContain("tomatoes");
      expect(reply).not.toContain("garlic");
    });

    it("refuses to estimate fiber when fiber is not in bounded context", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much fiber?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How much fiber?",
        history: [],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("doesn't include the fiber count");
    });

    it("refuses to estimate carbohydrates when carbs are not in bounded context", async () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How many carbs are in it?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const reply = await provider.generateReply({
        message: "How many carbs are in it?",
        history: [],
        context: sampleContext,
        relevancePlan: plan,
        activeContext: activeCtx,
      });

      expect(reply).toContain("don't have the carbohydrate breakdown");
    });
  });

  /* =========================================================================
   * 6. DIETARY QUESTIONS & SAFETY BOUNDARIES
   * ========================================================================= */
  describe("6. Dietary Questions & Safety Boundaries", () => {
    it("recognizes dietary preference inquiry while maintaining allergy safety boundary", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("Is that vegetarian?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);

      const prompt = buildBloomSystemPrompt(sampleContext, plan, activeCtx);
      expect(prompt).toContain("Dietary preference: vegetarian");
      expect(prompt).toContain("Never claim a meal is safe or allergy-safe");
    });

    it("strictly preserves N6 allergy safety handoff and refuses to certify meals as allergy-safe", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("Is this safe for my peanut allergy?", [], activeCtx);
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("food_safety");

      const prompt = buildBloomSystemPrompt(sampleContext, plan, activeCtx);
      expect(prompt).toContain("FOOD SAFETY & ALLERGY BOUNDARY (CRITICAL)");
      expect(prompt).toContain("Bloom Companion is NOT the safety engine");
      expect(prompt).toContain("direct the user to Nourish");
    });
  });

  /* =========================================================================
   * 7. ZERO OVER-TRIGGERING ON NON-NOURISH QUERIES
   * ========================================================================= */
  describe("7. Zero Over-Triggering on Non-Nourish Queries", () => {
    it("does not expose Nourish context for 'How are you?' even after a dinner turn", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How are you?", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
      expect(plan.intent.primaryIntent).toBe("casual_conversation");
    });

    it("does not expose Nourish context for 'I\\'m feeling stressed.' even after a dinner turn", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("I'm feeling stressed.", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
      expect(plan.intent.primaryIntent).toBe("emotional_support");
    });

    it("does not expose Nourish context for 'Tell me something nice.' even after a dinner turn", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("Tell me something nice.", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
      expect(["casual_conversation", "emotional_support"]).toContain(plan.intent.primaryIntent);
    });

    it("does not expose Nourish context for 'I\\'m tired.' even after a dinner turn", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("I'm tired.", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
    });

    it("does not expose Nourish context for cycle-only question ('What\\'s my cycle day?')", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("What's my cycle day?", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeCycle).toBe(true);
      expect(plan.shiftedTopic).toBe("cycle");
    });

    it("does not expose Nourish context for hydration-only question ('How much water did I drink?')", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much water did I drink?", [], activeCtx);
      expect(plan.includeNourish).toBe(false);
      expect(plan.includeTodayHydration).toBe(true);
      expect(plan.shiftedTopic).toBe("hydration");
    });
  });

  /* =========================================================================
   * 8. CROSS-DOMAIN PRESERVATION & RED-FLAG SYMPTOM SAFETY
   * ========================================================================= */
  describe("8. Cross-Domain Preservation & Safety", () => {
    it("preserves symptom + cycle safety boundary on 'My stomach feels weird and I\\'m on day 25'", () => {
      const plan = analyzeRelevance("My stomach feels weird and I'm on day 25.");
      expect(plan.includeNourish).toBe(false);

      const prompt = buildBloomSystemPrompt(sampleContext, plan);
      expect(prompt).toContain("SYMPTOM + CYCLE BOUNDARY");
      expect(prompt).toContain("You MUST NOT explain the symptom physiologically");
      expect(prompt).toContain("MUST NOT prescribe or suggest foods, drinks");
    });

    it("allows food information alongside cycle when user is explicitly hungry ('I\\'m hungry and my period is coming')", () => {
      const plan = analyzeRelevance("I'm hungry and my period is coming.");
      expect(plan.includeNourish).toBe(true);
      expect(plan.includeCycle).toBe(true);
    });
  });

  /* =========================================================================
   * 9. PRIVACY & BOUNDED PAYLOAD
   * ========================================================================= */
  describe("9. Privacy & Bounded Payload", () => {
    it("getCurrentSlotMeal excludes all private fields", () => {
      const rawSlot = {
        name: "Quinoa Bowl",
        calories: 450,
        proteinGrams: 15,
        allergens: ["peanuts", "dairy"],
        avoidedFoods: ["mushrooms"],
        likedFoods: ["avocado"],
        mealId: "internal-meal-999",
        catalogId: "catalog-888",
        ingredients: ["quinoa", "peanuts", "spinach"],
        notes: "Chef notes",
        userId: "uuid-1234",
      };

      const extracted = getCurrentSlotMeal("lunch", { lunch: rawSlot });
      expect(extracted).not.toBeNull();
      expect(extracted?.name).toBe("Quinoa Bowl");
      expect(extracted?.calories).toBe(450);
      expect(extracted?.proteinGrams).toBe(15);

      const keys = Object.keys(extracted ?? {});
      expect(keys).toEqual(["name", "calories", "proteinGrams"]);
      const extractedRecord = extracted as Record<string, unknown>;
      expect("allergens" in extractedRecord).toBe(false);
      expect("avoidedFoods" in extractedRecord).toBe(false);
      expect("likedFoods" in extractedRecord).toBe(false);
      expect("mealId" in extractedRecord).toBe(false);
      expect("catalogId" in extractedRecord).toBe(false);
      expect("ingredients" in extractedRecord).toBe(false);
      expect("notes" in extractedRecord).toBe(false);
      expect("userId" in extractedRecord).toBe(false);
    });

    it("CompanionContext.nourish strictly contains no private data", () => {
      const nourishCtx = sampleContext.nourish;
      expect(nourishCtx).not.toBeNull();
      const nourishRecord = nourishCtx as unknown as Record<string, unknown>;
      expect("allergies" in nourishRecord).toBe(false);
      expect("avoidedFoods" in nourishRecord).toBe(false);
      expect("likedFoods" in nourishRecord).toBe(false);

      const prompt = formatContextForPrompt(sampleContext);
      expect(prompt).not.toContain("allergens");
      expect(prompt).not.toContain("avoidedFoods");
      expect(prompt).not.toContain("catalogId");
      expect(prompt).not.toContain("internal-meal");
    });
  });

  /* =========================================================================
   * 10. MEAL SELECTION VS MEAL SWAP INTENT DISAMBIGUATION (REGRESSION SUITE)
   * ========================================================================= */
  describe("10. Meal Selection vs Meal Swap Intent Disambiguation", () => {
    it('1. "What can I eat?" → Nourish context, no swap handoff', () => {
      const plan = analyzeRelevance("What can I eat?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");

      expect(isSwapIntent("What can I eat?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "What can I eat?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('2. "What can I have?" → Nourish context, no swap handoff', () => {
      const plan = analyzeRelevance("What can I have?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");

      expect(isSwapIntent("What can I have?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "What can I have?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('3. "What can I have for dinner?" → dinner context, no swap handoff', () => {
      const plan = analyzeRelevance("What can I have for dinner?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
      expect(extractMealType("What can I have for dinner?")).toBe("dinner");

      expect(isSwapIntent("What can I have for dinner?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "What can I have for dinner?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('4. "What can I eat for dinner?" → dinner context, no swap handoff', () => {
      const plan = analyzeRelevance("What can I eat for dinner?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
      expect(extractMealType("What can I eat for dinner?")).toBe("dinner");

      expect(isSwapIntent("What can I eat for dinner?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "What can I eat for dinner?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('5. "What should I eat for dinner?" → dinner context, no swap handoff', () => {
      const plan = analyzeRelevance("What should I eat for dinner?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
      expect(extractMealType("What should I eat for dinner?")).toBe("dinner");

      expect(isSwapIntent("What should I eat for dinner?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "What should I eat for dinner?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('6. "I\'m feeling tired today. What can I eat?" → symptom + Nourish, no swap handoff', () => {
      const plan = analyzeRelevance("I'm feeling tired today. What can I eat?");
      expect(plan.includeNourish).toBe(true);
      expect(plan.matchedTopics).toContain("nourish");
      expect(plan.includeTodaySymptoms).toBe(true);

      expect(isSwapIntent("I'm feeling tired today. What can I eat?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "I'm feeling tired today. What can I eat?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('7. "Can I change my dinner?" → swap dinner', () => {
      expect(isSwapIntent("Can I change my dinner?")).toBe(true);
      const res = evaluateNourishSwapIntent({
        message: "Can I change my dinner?",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("dinner");
      }
    });

    it('8. "Replace my dinner" → swap dinner', () => {
      expect(isSwapIntent("Replace my dinner")).toBe(true);
      const res = evaluateNourishSwapIntent({
        message: "Replace my dinner",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("dinner");
      }
    });

    it('9. "Swap my dinner" → swap dinner', () => {
      expect(isSwapIntent("Swap my dinner")).toBe(true);
      const res = evaluateNourishSwapIntent({
        message: "Swap my dinner",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("dinner");
      }
    });

    it('10. "Give me another dinner" → swap dinner', () => {
      expect(isSwapIntent("Give me another dinner")).toBe(true);
      const res = evaluateNourishSwapIntent({
        message: "Give me another dinner",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("dinner");
      }
    });

    it('11. "Give me a different dinner" → swap dinner', () => {
      expect(isSwapIntent("Give me a different dinner")).toBe(true);
      const res = evaluateNourishSwapIntent({
        message: "Give me a different dinner",
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("dinner");
      }
    });

    it('12. "What about dinner?" → dinner slot switch, no swap', () => {
      const activeLunchCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("What about dinner?", [], activeLunchCtx);
      expect(plan.includeNourish).toBe(true);
      expect(extractMealType("What about dinner?")).toBe("dinner");

      expect(isSwapIntent("What about dinner?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "What about dinner?",
        activeContext: activeLunchCtx,
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });

    it('13. "How much protein?" after dinner → dinner follow-up, no swap', () => {
      const activeDinnerCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const plan = analyzeRelevance("How much protein?", [], activeDinnerCtx);
      expect(plan.includeNourish).toBe(true);

      expect(isSwapIntent("How much protein?")).toBe(false);
      const res = evaluateNourishSwapIntent({
        message: "How much protein?",
        activeContext: activeDinnerCtx,
        todayPlan: sampleTodayPlan,
      });
      expect(res.type).toBe("not_swap");
    });
  });
});
