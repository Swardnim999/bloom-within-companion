/**
 * Milestone N7C — Companion <-> Nourish Post-Swap State Synchronization Tests
 *
 * Validates that Companion strictly reflects the CURRENT authoritative Nourish state
 * after a meal is swapped, modified, or cleared.
 *
 * ARCHITECTURAL INVARIANTS TESTED:
 * 1. CURRENT NOURISH STATE IS AUTHORITATIVE: Current Nourish store/snapshot determines current meal.
 *    Conversation history is NEVER authoritative for current meals.
 * 2. NO STALE RESURRECTION: Replaced meals mentioned in earlier turns must NEVER be repeated.
 * 3. EMPTY STATE INTEGRITY: If a meal slot is null/unplanned, Companion reports no meal planned.
 *    It must never invent a meal or pull an old meal from conversation history.
 * 4. PARTIAL PLAN PRESERVATION: Changing one slot (e.g. Dinner) leaves other slots unaltered.
 * 5. SLOT ISOLATION: Each slot (breakfast, lunch, snack, dinner) is resolved independently.
 * 6. CONTINUITY: mealSlot continuity works ("What's for dinner?" -> "Can I change it?").
 * 7. SINGLE-USE HANDOFF: Handoff is consumed when opened and never reopens on revisit/refresh.
 * 8. PRIVACY SAFE: Zero leakage of allergies, avoidedFoods, likedFoods, meal IDs, ingredients, or tokens.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  setTodayPlan,
  getTodayPlan,
  clearTodayPlan,
  recordMealSwap,
  updateMeal,
  clearLocalNourish,
  todayKey,
  type TodayNourishPlan,
  type MealPlanItem,
} from "@/lib/nourish/nourish-store";
import {
  evaluateNourishSwapIntent,
  getCurrentSlotMeal,
  setNourishHandoff,
  consumeNourishHandoff,
  peekNourishHandoff,
  clearNourishHandoff,
} from "./nourish-handoff";
import {
  buildCompanionContext,
  buildCompanionNourishContext,
  type CompanionContext,
  type CompanionNourishContext,
} from "./context";
import {
  BLOOM_CORE_PERSONA,
  buildBloomSystemPrompt,
  formatContextForPrompt,
  formatIntentGuidance,
} from "./persona";
import { analyzeRelevance } from "./context-relevance";
import { readCurrentCompanionContext } from "./client-context";
import {
  type CompanionProvider,
  type CompanionProviderInput,
  setCompanionProvider,
  getCompanionProvider,
} from "./provider";
import type { ActiveConversationContext } from "./conversation-context";

/* ─── Mock Realistic Grounded Provider for Testing ───────────────────────── */

class GroundedNourishProvider implements CompanionProvider {
  public lastInput: CompanionProviderInput | null = null;

  async generateReply(input: CompanionProviderInput): Promise<string> {
    this.lastInput = input;
    const plan = input.context.nourish?.todayPlan;
    const msg = input.message.toLowerCase();

    // Grounded deterministic response based on current context snapshot
    if (msg.includes("dinner")) {
      const dinner = getCurrentSlotMeal("dinner", plan ?? null);
      if (dinner) {
        return `Tonight's dinner is ${dinner.name}. 🌸`;
      }
      return "You don't have dinner planned for today yet. You can set it up in Nourish. 🌸";
    }

    if (msg.includes("lunch")) {
      const lunch = getCurrentSlotMeal("lunch", plan ?? null);
      if (lunch) {
        return `For lunch, you have ${lunch.name}. 🌸`;
      }
      return "You don't have lunch planned for today yet. 🌸";
    }

    if (msg.includes("breakfast")) {
      const breakfast = getCurrentSlotMeal("breakfast", plan ?? null);
      if (breakfast) {
        return `For breakfast, you have ${breakfast.name}. 🌸`;
      }
      return "You don't have breakfast planned for today yet. 🌸";
    }

    if (msg.includes("snack")) {
      const snack = getCurrentSlotMeal("snack", plan ?? null);
      if (snack) {
        return `Your snack for today is ${snack.name}. 🌸`;
      }
      return "No snack is currently planned for today. 🌸";
    }

    return "I'm here with you. What would you like to explore? 🌸";
  }
}

describe("Milestone N7C — Companion <-> Nourish Post-Swap State Synchronization", () => {
  const testUserId = "n7c-test-user";
  let groundedProvider: GroundedNourishProvider;
  let origWindow: typeof globalThis.window;
  let storage: Record<string, string> = {};

  beforeEach(() => {
    origWindow = globalThis.window;
    storage = {};
    globalThis.window = {
      localStorage: {
        getItem: (k: string) => storage[k] ?? null,
        setItem: (k: string, v: string) => {
          storage[k] = v;
        },
        removeItem: (k: string) => {
          delete storage[k];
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
    clearNourishHandoff();
    groundedProvider = new GroundedNourishProvider();
    setCompanionProvider(groundedProvider);
  });

  afterEach(() => {
    setCompanionProvider(null);
    clearLocalNourish(testUserId);
    clearNourishHandoff();
    globalThis.window = origWindow;
  });

  const mealDinnerA: MealPlanItem = {
    id: "dinner-a-minestrone",
    mealType: "dinner",
    name: "Minestrone Vegetable Soup + Garlic Bread",
    description: "Hearty Italian vegetable soup with toasted garlic bread.",
    ingredients: ["carrots", "celery", "tomatoes", "beans", "bread", "garlic"],
    preparationTimeMinutes: 30,
    tags: ["vegetarian", "comfort"],
    nutrition: {
      calories: 420,
      proteinGrams: 14,
      carbohydratesGrams: 62,
      fatGrams: 12,
      fiberGrams: 9,
    },
    createdAt: "2026-09-25T10:00:00.000Z",
  };

  const mealDinnerB: MealPlanItem = {
    id: "dinner-b-paneer",
    mealType: "dinner",
    name: "Paneer Tikka Masala + Whole Wheat Roti",
    description: "Marinated cottage cheese curry served with whole wheat flatbread.",
    ingredients: ["paneer", "spices", "whole wheat flour"],
    preparationTimeMinutes: 35,
    tags: ["vegetarian", "indian"],
    nutrition: {
      calories: 580,
      proteinGrams: 24,
      carbohydratesGrams: 55,
      fatGrams: 28,
      fiberGrams: 7,
    },
    createdAt: "2026-09-25T11:00:00.000Z",
  };

  const mealLunch: MealPlanItem = {
    id: "lunch-quinoa-salad",
    mealType: "lunch",
    name: "Mediterranean Quinoa Salad",
    description: "Crisp cucumber, cherry tomatoes, olives, and quinoa.",
    ingredients: ["quinoa", "cucumber", "tomatoes", "olives"],
    preparationTimeMinutes: 15,
    tags: ["vegetarian", "quick"],
    nutrition: {
      calories: 390,
      proteinGrams: 12,
      carbohydratesGrams: 52,
      fatGrams: 15,
      fiberGrams: 8,
    },
    createdAt: "2026-09-25T09:00:00.000Z",
  };

  const mealBreakfast: MealPlanItem = {
    id: "breakfast-oatmeal",
    mealType: "breakfast",
    name: "Steel Cut Oats with Blueberries",
    description: "Warm oats topped with fresh berries and chia seeds.",
    ingredients: ["oats", "blueberries", "chia seeds"],
    preparationTimeMinutes: 10,
    tags: ["vegan", "energy"],
    nutrition: {
      calories: 320,
      proteinGrams: 10,
      carbohydratesGrams: 58,
      fatGrams: 6,
      fiberGrams: 9,
    },
    createdAt: "2026-09-25T08:00:00.000Z",
  };

  const mealSnack: MealPlanItem = {
    id: "snack-almonds",
    mealType: "snack",
    name: "Roasted Almonds and Dark Chocolate",
    description: "Handful of roasted almonds with dark chocolate nibs.",
    ingredients: ["almonds", "dark chocolate"],
    preparationTimeMinutes: 2,
    tags: ["vegan", "snack"],
    nutrition: {
      calories: 190,
      proteinGrams: 6,
      carbohydratesGrams: 14,
      fatGrams: 14,
      fiberGrams: 3,
    },
    createdAt: "2026-09-25T08:30:00.000Z",
  };

  /* =========================================================================
   * 1. STATE REFRESH: SWAP UPDATES AUTHORITATIVE STATE & PREVENTS STALE RESURRECTION
   * ========================================================================= */
  describe("1. State Refresh: Swap Updates Authoritative State", () => {
    it("reports Dinner B after swap and NEVER resurrects Dinner A", async () => {
      const today = todayKey();

      // 1. Initial State: Today's plan has Dinner A
      const initialPlan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: null,
        dinner: mealDinnerA,
      };
      setTodayPlan(initialPlan, testUserId);

      // Verify initial snapshot
      const ctxBefore = readCurrentCompanionContext({ userId: testUserId });
      expect(ctxBefore.nourish?.todayPlan?.dinner?.name).toBe(
        "Minestrone Vegetable Soup + Garlic Bread",
      );

      // Companion answers initial factual query
      const provider = await getCompanionProvider();
      const initialReply = await provider.generateReply({
        message: "What's for dinner?",
        history: [],
        context: ctxBefore,
      });
      expect(initialReply).toContain("Minestrone Vegetable Soup + Garlic Bread");

      // 2. User swaps dinner in Nourish: Dinner A -> Dinner B
      recordMealSwap(
        {
          date: today,
          mealType: "dinner",
          originalMeal: mealDinnerA,
          replacedWith: mealDinnerB,
        },
        testUserId,
      );

      // Verify that Nourish store was updated
      const updatedStorePlan = getTodayPlan(today, testUserId);
      expect(updatedStorePlan?.dinner?.name).toBe("Paneer Tikka Masala + Whole Wheat Roti");

      // 3. User returns to Companion and asks "What's for dinner?"
      // Fresh Companion context is read from store
      const ctxAfter = readCurrentCompanionContext({ userId: testUserId });
      expect(ctxAfter.nourish?.todayPlan?.dinner?.name).toBe(
        "Paneer Tikka Masala + Whole Wheat Roti",
      );

      // Stale history contains turn 1 where Dinner A was stated
      const staleHistory = [
        { role: "user" as const, content: "What's for dinner?" },
        {
          role: "companion" as const,
          content: "Tonight's dinner is Minestrone Vegetable Soup + Garlic Bread. 🌸",
        },
        { role: "user" as const, content: "Can I change dinner?" },
        {
          role: "companion" as const,
          content: "Absolutely 🌸 Let's find another dinner for you.",
        },
      ];

      // Build system prompt and verify authoritative post-swap directives
      const relevancePlan = analyzeRelevance("What's for dinner?");
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 2,
      };
      const systemPrompt = buildBloomSystemPrompt(ctxAfter, relevancePlan, activeCtx);

      // Prompt MUST contain the new dinner
      expect(systemPrompt).toContain("Paneer Tikka Masala + Whole Wheat Roti");
      // Prompt must NOT contain old dinner in the plan
      expect(systemPrompt).not.toContain("Minestrone Vegetable Soup");
      // Prompt must explicitly forbid resurrecting replaced meals from history
      expect(systemPrompt).toContain("CURRENT NOURISH STATE IS AUTHORITATIVE");
      expect(systemPrompt.toLowerCase()).toContain(
        "never repeat, resurrect, or assume replaced meals",
      );

      // Provider generates reply using fresh context and stale history
      const postSwapReply = await provider.generateReply({
        message: "What's for dinner?",
        history: staleHistory,
        context: ctxAfter,
      });

      // Bloom reports Dinner B
      expect(postSwapReply).toContain("Paneer Tikka Masala + Whole Wheat Roti");
      // Bloom NEVER resurrects Dinner A
      expect(postSwapReply).not.toContain("Minestrone Vegetable Soup");
    });

    it("stale conversation meal name does not override getCurrentSlotMeal", () => {
      const today = todayKey();
      const plan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: null,
        dinner: mealDinnerB,
      };

      const extracted = getCurrentSlotMeal("dinner", plan);
      expect(extracted).not.toBeNull();
      expect(extracted?.name).toBe("Paneer Tikka Masala + Whole Wheat Roti");
      expect(extracted?.calories).toBe(580);
      expect(extracted?.proteinGrams).toBe(24);
    });
  });

  /* =========================================================================
   * 2. EMPTY STATE AFTER SWAP / REMOVAL
   * ========================================================================= */
  describe("2. Empty State After Swap / Removal", () => {
    it("reports no dinner planned when dinner is null, even if conversation had dinner A", async () => {
      const today = todayKey();

      // Today's plan has NO dinner (dinner = null)
      const planWithNoDinner: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: null,
        dinner: null,
      };
      setTodayPlan(planWithNoDinner, testUserId);

      const ctx = readCurrentCompanionContext({ userId: testUserId });
      expect(ctx.nourish?.todayPlan?.dinner).toBeNull();

      // Previous conversation history claimed Dinner A
      const staleHistory = [
        { role: "user" as const, content: "What's for dinner?" },
        {
          role: "companion" as const,
          content: "Tonight's dinner is Minestrone Vegetable Soup + Garlic Bread. 🌸",
        },
      ];

      const provider = await getCompanionProvider();
      const reply = await provider.generateReply({
        message: "What's for dinner?",
        history: staleHistory,
        context: ctx,
      });

      // Must state no dinner planned
      expect(reply).toContain("don't have dinner planned for today yet");
      // Must NOT answer Dinner A from conversation history
      expect(reply).not.toContain("Minestrone Vegetable Soup");
    });

    it("evaluates swap intent as empty_slot when current slot is null", () => {
      const today = todayKey();
      const planWithNoDinner: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: null,
        dinner: null,
      };

      const evalRes = evaluateNourishSwapIntent({
        message: "Can I swap dinner?",
        todayPlan: planWithNoDinner,
      });

      expect(evalRes.type).toBe("empty_slot");
      if (evalRes.type === "empty_slot") {
        expect(evalRes.mealType).toBe("dinner");
        expect(evalRes.reply).toContain("don’t have a dinner planned yet");
      }
    });

    it("getCurrentSlotMeal returns null for empty slot", () => {
      const today = todayKey();
      const plan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: null,
        snack: null,
        dinner: null,
      };

      expect(getCurrentSlotMeal("dinner", plan)).toBeNull();
      expect(getCurrentSlotMeal("lunch", plan)).toBeNull();
      expect(getCurrentSlotMeal("snack", plan)).toBeNull();
      expect(getCurrentSlotMeal("breakfast", plan)?.name).toBe("Steel Cut Oats with Blueberries");
    });
  });

  /* =========================================================================
   * 3. PARTIAL PLAN: CHANGING ONE SLOT PRESERVES ALL OTHER SLOTS
   * ========================================================================= */
  describe("3. Partial Plan: Slot Isolation on Swap", () => {
    it("changing dinner does not alter breakfast, lunch, or snack", () => {
      const today = todayKey();
      const fullPlan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: mealSnack,
        dinner: mealDinnerA,
      };
      setTodayPlan(fullPlan, testUserId);

      // Swap dinner only
      recordMealSwap(
        {
          date: today,
          mealType: "dinner",
          originalMeal: mealDinnerA,
          replacedWith: mealDinnerB,
        },
        testUserId,
      );

      const updated = getTodayPlan(today, testUserId);
      expect(updated).not.toBeNull();
      // Breakfast untouched
      expect(updated?.breakfast?.name).toBe("Steel Cut Oats with Blueberries");
      // Lunch untouched
      expect(updated?.lunch?.name).toBe("Mediterranean Quinoa Salad");
      // Snack untouched
      expect(updated?.snack?.name).toBe("Roasted Almonds and Dark Chocolate");
      // Dinner updated
      expect(updated?.dinner?.name).toBe("Paneer Tikka Masala + Whole Wheat Roti");
    });
  });

  /* =========================================================================
   * 4. SLOT ISOLATION FOR FACTUAL INQUIRIES
   * ========================================================================= */
  describe("4. Slot Isolation for Factual Inquiries", () => {
    it("each slot query retrieves that slot's meal independently", () => {
      const today = todayKey();
      const fullPlan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: mealSnack,
        dinner: mealDinnerB,
      };

      expect(getCurrentSlotMeal("breakfast", fullPlan)?.name).toBe(
        "Steel Cut Oats with Blueberries",
      );
      expect(getCurrentSlotMeal("lunch", fullPlan)?.name).toBe("Mediterranean Quinoa Salad");
      expect(getCurrentSlotMeal("snack", fullPlan)?.name).toBe(
        "Roasted Almonds and Dark Chocolate",
      );
      expect(getCurrentSlotMeal("dinner", fullPlan)?.name).toBe(
        "Paneer Tikka Masala + Whole Wheat Roti",
      );
    });
  });

  /* =========================================================================
   * 5. CONTINUITY: MEAL SLOT CONTINUITY WORKS ACROSS TURNS
   * ========================================================================= */
  describe("5. Continuity: Meal Slot Continuity Works Across Turns", () => {
    it("resolves 'Can I change it?' to dinner when activeContext is dinner", () => {
      const today = todayKey();
      const plan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: null,
        dinner: mealDinnerB,
      };

      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const evalRes = evaluateNourishSwapIntent({
        message: "Can I change it?",
        activeContext: activeCtx,
        todayPlan: plan,
      });

      expect(evalRes.type).toBe("swap_handoff");
      if (evalRes.type === "swap_handoff") {
        expect(evalRes.mealType).toBe("dinner");
        expect(evalRes.handoff.action).toBe("swap");
        expect(evalRes.handoff.mealType).toBe("dinner");
        expect(evalRes.reply).toBe("Absolutely 🌸 Let’s find another dinner for you.");
      }
    });

    it("ambiguity guard: 'Give me another meal' after lunch context asks for clarification", () => {
      const activeCtx: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const evalRes = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        activeContext: activeCtx,
      });

      expect(evalRes.type).toBe("ambiguous_slot");
      if (evalRes.type === "ambiguous_slot") {
        expect(evalRes.reply).toContain("Which meal would you like to change");
      }
    });
  });

  /* =========================================================================
   * 6. HANDOFF CONSUMPTION: SINGLE-USE BEHAVIOR
   * ========================================================================= */
  describe("6. Handoff Consumption: Single-Use Guarantee", () => {
    it("consumes handoff immediately and does not reopen on revisit", () => {
      setNourishHandoff({ action: "swap", mealType: "dinner" });

      // First peek: visible
      expect(peekNourishHandoff()).toEqual({ action: "swap", mealType: "dinner" });

      // Consumed when Nourish opens
      const consumed = consumeNourishHandoff();
      expect(consumed).toEqual({ action: "swap", mealType: "dinner" });

      // Subsequent peek: null
      expect(peekNourishHandoff()).toBeNull();

      // Subsequent consume: null
      expect(consumeNourishHandoff()).toBeNull();
    });
  });

  /* =========================================================================
   * 7. ROUTE REMOUNT & REFRESH RECOVERY
   * ========================================================================= */
  describe("7. Route Remount & Refresh Recovery", () => {
    it("Companion reads fresh store state after route remount without page refresh", () => {
      const today = todayKey();
      const plan: TodayNourishPlan = {
        date: today,
        breakfast: mealBreakfast,
        lunch: mealLunch,
        snack: null,
        dinner: mealDinnerA,
      };
      setTodayPlan(plan, testUserId);

      // Mount 1
      const ctx1 = readCurrentCompanionContext({ userId: testUserId });
      expect(ctx1.nourish?.todayPlan?.dinner?.name).toBe(
        "Minestrone Vegetable Soup + Garlic Bread",
      );

      // Swap in Nourish
      recordMealSwap(
        {
          date: today,
          mealType: "dinner",
          originalMeal: mealDinnerA,
          replacedWith: mealDinnerB,
        },
        testUserId,
      );

      // Mount 2 (navigated back to Companion)
      const ctx2 = readCurrentCompanionContext({ userId: testUserId });
      expect(ctx2.nourish?.todayPlan?.dinner?.name).toBe("Paneer Tikka Masala + Whole Wheat Roti");
    });
  });

  /* =========================================================================
   * 8. PRIVACY BOUNDARIES
   * ========================================================================= */
  describe("8. Privacy Boundaries: Zero Private Leakage", () => {
    it("getCurrentSlotMeal excludes all private fields", () => {
      const mealWithPrivateData = {
        ...mealDinnerB,
        allergies: ["peanuts"],
        avoidedFoods: ["dairy"],
        likedFoods: ["pasta"],
        catalogId: "internal-catalog-123",
        notes: "private user note",
        userId: "secret-uuid",
      };

      const extracted = getCurrentSlotMeal("dinner", {
        dinner: mealWithPrivateData,
      } as unknown as TodayNourishPlan);

      expect(extracted).not.toBeNull();
      expect(Object.keys(extracted!)).toEqual(["name", "calories", "proteinGrams"]);
      expect((extracted as Record<string, unknown>).allergies).toBeUndefined();
      expect((extracted as Record<string, unknown>).avoidedFoods).toBeUndefined();
      expect((extracted as Record<string, unknown>).likedFoods).toBeUndefined();
      expect((extracted as Record<string, unknown>).catalogId).toBeUndefined();
      expect((extracted as Record<string, unknown>).notes).toBeUndefined();
      expect((extracted as Record<string, unknown>).userId).toBeUndefined();
    });

    it("sanitizedContext.nourish strictly excludes private fields", () => {
      const rawNourishSource = {
        preferences: {
          dietaryPreference: "vegetarian" as const,
          cuisines: ["indian" as const],
          allergies: ["peanuts", "shellfish"],
          avoidedFoods: ["cilantro"],
          likedFoods: ["tofu"],
          cookingTime: "quick" as const,
          wellnessGoal: "more_energy" as const,
        },
        todayPlan: {
          dinner: mealDinnerB,
        },
        swapCountToday: 1,
      };

      const nourishCtx = buildCompanionNourishContext(rawNourishSource);
      expect(nourishCtx).not.toBeNull();
      const serialized = JSON.stringify(nourishCtx);

      expect(serialized).not.toContain("peanuts");
      expect(serialized).not.toContain("shellfish");
      expect(serialized).not.toContain("cilantro");
      expect(serialized).not.toContain("tofu");
      expect(serialized).not.toContain("dinner-b-paneer");
      expect(serialized).not.toContain("ingredients");
    });
  });

  /* =========================================================================
   * 9. PERSONA & PROMPT INTEGRATION
   * ========================================================================= */
  describe("9. Persona & Prompt Post-Swap Grounding", () => {
    it("BLOOM_CORE_PERSONA includes AUTHORITATIVE CURRENT NOURISH STATE section", () => {
      expect(BLOOM_CORE_PERSONA).toContain(
        "AUTHORITATIVE CURRENT NOURISH STATE (POST-SWAP SYNCHRONIZATION)",
      );
      expect(BLOOM_CORE_PERSONA).toContain("STRICTLY AUTHORITATIVE for today's meals");
      expect(BLOOM_CORE_PERSONA).toContain("NEVER resurrect, repeat, or mention replaced meals");
    });

    it("formatIntentGuidance includes authoritative post-swap rule when nourish is included", () => {
      const plan = analyzeRelevance("What's for dinner?");
      const guidance = formatIntentGuidance(plan);
      expect(guidance).toContain("NOURISH STATE SYNCHRONIZATION (AUTHORITATIVE)");
      expect(guidance).toContain(
        "Past conversation history is NOT authoritative and must never override current Nourish state",
      );
    });
  });
});
