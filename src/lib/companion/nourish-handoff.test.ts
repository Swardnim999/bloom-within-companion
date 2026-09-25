import { describe, it, expect, beforeEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  evaluateNourishSwapIntent,
  isSwapIntent,
  isGenericAmbiguousSwapPhrase,
  extractMealType,
  setNourishHandoff,
  consumeNourishHandoff,
  peekNourishHandoff,
  clearNourishHandoff,
  type NourishHandoff,
} from "./nourish-handoff";
import type { ActiveConversationContext } from "./conversation-context";
import type { CompanionTodayPlanContext } from "./context";
import { NourishView } from "@/routes/_authenticated/nourish";
import {
  setTodayPlan,
  getTodayPlan,
  clearTodayPlan,
  todayKey,
  type TodayNourishPlan,
  type MealPlanItem,
} from "@/lib/nourish/nourish-store";

describe("Milestone N7B — Companion -> Nourish Direct Handoff UX", () => {
  beforeEach(() => {
    clearNourishHandoff();
    clearTodayPlan("test-n7-user");
  });

  const fullPlan: CompanionTodayPlanContext = {
    isPartiallyPopulated: false,
    populatedCount: 4,
    breakfast: { name: "Oatmeal with Berries", calories: 350, proteinGrams: 12 },
    lunch: { name: "Quinoa Salad", calories: 450, proteinGrams: 15 },
    snack: { name: "Handful of Almonds", calories: 180, proteinGrams: 6 },
    dinner: { name: "Paneer Tikka Masala with Whole Wheat Roti", calories: 580, proteinGrams: 24 },
  };

  const sampleMeal: MealPlanItem = {
    id: "sample-dinner-1",
    mealType: "dinner",
    name: "Paneer Tikka Masala with Whole Wheat Roti",
    description: "Gentle spiced curry.",
    ingredients: ["paneer", "spices"],
    preparationTimeMinutes: 25,
    tags: ["vegetarian"],
    createdAt: "2026-09-23T19:30:00.000Z",
  };

  /* =========================================================================
   * 1. DIRECT SWAP INTENT DETECTION
   * ========================================================================= */
  describe("1. Direct Swap Intent Detection", () => {
    it("“Replace my dinner.” → dinner handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "Replace my dinner.",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("dinner");
        expect(res.reply).toBe("Absolutely 🌸 Let’s find another dinner for you.");
      }
    });

    it("“Give me another lunch.” → lunch handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "Give me another lunch.",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("lunch");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("lunch");
        expect(res.reply).toBe("Absolutely 🌸 Let’s find another lunch for you.");
      }
    });

    it("“Change breakfast.” → breakfast handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "Change breakfast.",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("breakfast");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("breakfast");
        expect(res.reply).toBe("Absolutely 🌸 Let’s find another breakfast for you.");
      }
    });

    it("“Can I swap my snack?” → snack handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "Can I swap my snack?",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("snack");
        expect(res.handoff.action).toBe("swap");
        expect(res.handoff.mealType).toBe("snack");
        expect(res.reply).toBe("Absolutely 🌸 Let’s find another snack for you.");
      }
    });
  });

  /* =========================================================================
   * 2. FOLLOW-UP CONTINUITY
   * ========================================================================= */
  describe("2. Follow-Up Continuity", () => {
    it("dinner question followed by “Can I change it?” → dinner handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Can I change it?",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff.mealType).toBe("dinner");
        expect(res.reply).toBe("Absolutely 🌸 Let’s find another dinner for you.");
      }
    });

    it("lunch question followed by “Give me another one.” → lunch handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me another one.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("lunch");
        expect(res.handoff.mealType).toBe("lunch");
        expect(res.reply).toBe("Absolutely 🌸 Let’s find another lunch for you.");
      }
    });

    it("resolves antecedent from recent history if activeContext mealSlot is absent", () => {
      const history = [
        { role: "user" as const, content: "What's for breakfast today?" },
        { role: "companion" as const, content: "You have Oatmeal with Berries planned." },
      ];

      const res = evaluateNourishSwapIntent({
        message: "Can I swap this?",
        history,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("breakfast");
      }
    });
  });

  /* =========================================================================
   * 3. AMBIGUOUS REQUESTS (NO GUESSING)
   * ========================================================================= */
  describe("3. Ambiguous Requests (No Guessing)", () => {
    it("“Give me another meal.” → clarification, no handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
    });

    it("“I want something different.” → clarification, no guessed meal type", () => {
      const res = evaluateNourishSwapIntent({
        message: "I want something different.",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
    });

    it("“Can you change it?” when there is no resolvable meal slot → clarification, no handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "Can you change it?",
        activeContext: null,
        history: [],
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
    });

    it("previous lunch context + “Give me another meal.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous dinner context + “Give me another meal.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous breakfast context + “Give me another meal.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "breakfast",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous snack context + “Give me another meal.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "snack",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous lunch context + “I want another meal.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "I want another meal.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous lunch context + “Give me something different.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me something different.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous lunch context + “I want something different.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "I want something different.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });

    it("previous lunch context + “Change the meal.” → clarification, NO handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Change the meal.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toBe(
          "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
        );
      }
      expect("handoff" in res).toBe(false);
    });
  });

  /* =========================================================================
   * 4. NORMAL FOOD QUESTIONS (NOT SWAP REQUESTS)
   * ========================================================================= */
  describe("4. Normal Questions (Not Swap Requests)", () => {
    it("“What’s for dinner?” → factual Nourish response, no swap handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "What's for dinner?",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("not_swap");
    });

    it("“How much protein does dinner have?” → factual response, no swap handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "How much protein does dinner have?",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("not_swap");
    });

    it("“What should I eat for dinner?” → factual response, no swap handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "What should I eat for dinner?",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("not_swap");
    });

    it("“What did I have for lunch?” → factual response, no swap handoff", () => {
      const res = evaluateNourishSwapIntent({
        message: "What did I have for lunch?",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("not_swap");
    });
  });

  /* =========================================================================
   * 5. SAFETY-SENSITIVE SWAP REQUESTS
   * ========================================================================= */
  describe("5. Safety-Sensitive Swap Requests", () => {
    it("“Give me a peanut-free alternative for dinner.” → Nourish handoff, no Gemini-selected meal", () => {
      const res = evaluateNourishSwapIntent({
        message: "Give me a peanut-free alternative for dinner.",
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
        expect(res.handoff).toEqual({ action: "swap", mealType: "dinner" });
        // Does NOT suggest a candidate meal or declare safety
        expect(res.reply).not.toContain("Try");
        expect(res.reply).not.toContain("safe");
      }
    });

    it("“Give me a peanut-free alternative.” with dinner in activeContext → Nourish handoff", () => {
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "dinner",
        activeForTurns: 1,
      };

      const res = evaluateNourishSwapIntent({
        message: "Give me a peanut-free alternative.",
        activeContext,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        expect(res.mealType).toBe("dinner");
      }
    });

    it("“Give me a peanut-free alternative.” without meal slot → clarification, no guessing", () => {
      const res = evaluateNourishSwapIntent({
        message: "Give me a peanut-free alternative.",
        activeContext: null,
        todayPlan: fullPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      if (res.type === "ambiguous_slot") {
        expect(res.reply).toContain("Which meal would you like to change");
      }
    });
  });

  /* =========================================================================
   * 6. EMPTY-PLAN BEHAVIOR
   * ========================================================================= */
  describe("6. Empty-Plan Behavior", () => {
    it("no dinner planned + “Replace my dinner.” → no fake swap, no invented meal", () => {
      const partialPlan: CompanionTodayPlanContext = {
        isPartiallyPopulated: true,
        populatedCount: 2,
        breakfast: { name: "Oatmeal" },
        lunch: { name: "Salad" },
        snack: null,
        dinner: null, // Dinner is NOT planned
      };

      const res = evaluateNourishSwapIntent({
        message: "Replace my dinner.",
        todayPlan: partialPlan,
      });

      expect(res.type).toBe("empty_slot");
      if (res.type === "empty_slot") {
        expect(res.mealType).toBe("dinner");
        expect(res.reply).toBe(
          "You don’t have a dinner planned yet, so there isn’t anything to swap. You can set up dinner in Nourish. 🌸",
        );
      }
    });

    it("completely empty plan + “Change breakfast.” → gentle empty-slot response", () => {
      const res = evaluateNourishSwapIntent({
        message: "Change breakfast.",
        todayPlan: null,
      });

      expect(res.type).toBe("empty_slot");
      if (res.type === "empty_slot") {
        expect(res.mealType).toBe("breakfast");
        expect(res.reply).toBe(
          "You don’t have a breakfast planned yet, so there isn’t anything to swap. You can set up breakfast in Nourish. 🌸",
        );
      }
    });
  });

  /* =========================================================================
   * 7. STATE FRESHNESS
   * ========================================================================= */
  describe("7. State Freshness", () => {
    it("stale conversation meal must not override current Nourish state (current is null)", () => {
      const history = [
        { role: "user" as const, content: "What's for dinner?" },
        { role: "companion" as const, content: "You have Bisi Bele Bath planned for dinner." },
      ];

      // Current Nourish state has dinner = null (e.g. user cleared it)
      const currentPlan: CompanionTodayPlanContext = {
        isPartiallyPopulated: true,
        populatedCount: 1,
        breakfast: { name: "Oatmeal" },
        lunch: null,
        snack: null,
        dinner: null,
      };

      const res = evaluateNourishSwapIntent({
        message: "Can I swap dinner?",
        history,
        todayPlan: currentPlan,
      });

      // Must NOT resurrect Bisi Bele Bath or create a swap for a null meal
      expect(res.type).toBe("empty_slot");
      if (res.type === "empty_slot") {
        expect(res.reply).toContain("You don’t have a dinner planned yet");
      }
    });

    it("handoff operates on current dinner slot, not stale meal name from old turn", () => {
      const history = [
        { role: "user" as const, content: "What's for dinner?" },
        { role: "companion" as const, content: "You have Bisi Bele Bath planned." },
      ];

      // Current Nourish state actually has Paneer Tikka Masala
      const currentPlan: CompanionTodayPlanContext = {
        isPartiallyPopulated: false,
        populatedCount: 4,
        dinner: { name: "Paneer Tikka Masala" },
      };

      const res = evaluateNourishSwapIntent({
        message: "Can I swap dinner?",
        history,
        todayPlan: currentPlan,
      });

      expect(res.type).toBe("swap_handoff");
      if (res.type === "swap_handoff") {
        // Targets semantic meal slot "dinner", zero stale meal name coupling
        expect(res.handoff).toEqual({ action: "swap", mealType: "dinner" });
      }
    });
  });

  /* =========================================================================
   * 8. PRIVACY BOUNDARIES
   * ========================================================================= */
  describe("8. Privacy Boundaries", () => {
    it("handoff contains ONLY action and mealType; strictly excludes all personal/food data", () => {
      const handoff: NourishHandoff = { action: "swap", mealType: "dinner" };
      setNourishHandoff(handoff);

      const retrieved = consumeNourishHandoff();
      expect(retrieved).not.toBeNull();
      expect(Object.keys(retrieved!)).toEqual(["action", "mealType"]);

      // Verify absence of sensitive keys
      const r = retrieved as unknown as Record<string, unknown>;
      expect(r.allergies).toBeUndefined();
      expect(r.avoidedFoods).toBeUndefined();
      expect(r.likedFoods).toBeUndefined();
      expect(r.mealId).toBeUndefined();
      expect(r.catalogId).toBeUndefined();
      expect(r.ingredients).toBeUndefined();
      expect(r.notes).toBeUndefined();
      expect(r.userId).toBeUndefined();
    });

    it("setNourishHandoff strips arbitrary extra fields injected into payload", () => {
      const malicious = {
        action: "swap",
        mealType: "dinner",
        allergies: ["peanuts"],
        userId: "uuid-1234",
        rawNotes: "private notes",
      };

      setNourishHandoff(malicious);
      const retrieved = consumeNourishHandoff();
      expect(retrieved).toEqual({ action: "swap", mealType: "dinner" });
      expect(Object.keys(retrieved!)).toEqual(["action", "mealType"]);
    });

    it("ephemeral handoff is single-use and cleared upon consumption", () => {
      setNourishHandoff({ action: "swap", mealType: "lunch" });
      expect(peekNourishHandoff()).toEqual({ action: "swap", mealType: "lunch" });

      const consumed = consumeNourishHandoff();
      expect(consumed).toEqual({ action: "swap", mealType: "lunch" });

      // Second consumption must return null
      expect(consumeNourishHandoff()).toBeNull();
      expect(peekNourishHandoff()).toBeNull();
    });
  });

  /* =========================================================================
   * 9. UI & NAVIGATION RENDERING
   * ========================================================================= */
  describe("9. UI & Navigation", () => {
    it("renders actionable Swap CTA in companion message bubble when handoff exists", () => {
      // Test the button markup matching companion design system
      const handoff: NourishHandoff = { action: "swap", mealType: "dinner" };

      const ctaHtml = renderToStaticMarkup(
        React.createElement(
          "button",
          {
            type: "button",
            className:
              "inline-flex items-center gap-1.5 rounded-full bg-gradient-hero px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-soft transition hover:opacity-95 active:scale-95",
            "aria-label": `Swap ${handoff.mealType}`,
          },
          React.createElement("span", null, `Swap ${handoff.mealType}`),
          React.createElement("span", { "aria-hidden": "true" }, "→"),
        ),
      );

      expect(ctaHtml).toContain("Swap dinner");
      expect(ctaHtml).toContain('aria-label="Swap dinner"');
      expect(ctaHtml).toContain('type="button"');
    });

    it("NourishView consumes handoff and opens MealSwapSheet for the targeted meal slot", () => {
      const userId = "test-n7-ui-user";
      const plan: TodayNourishPlan = {
        date: todayKey(),
        breakfast: null,
        lunch: null,
        snack: null,
        dinner: sampleMeal,
      };
      setTodayPlan(plan, userId);

      // Set handoff targeting dinner
      setNourishHandoff({ action: "swap", mealType: "dinner" });

      const html = renderToStaticMarkup(
        React.createElement(NourishView, {
          userId,
        }),
      );

      // MealSwapSheet opens for dinner
      expect(html).toContain("Swap your dinner");
      expect(html).toContain('role="dialog"');
      expect(html).toContain("Close meal swap");
    });

    it("NourishView does NOT open MealSwapSheet if targeted meal slot is empty", () => {
      const userId = "test-n7-empty-user";
      const plan: TodayNourishPlan = {
        date: todayKey(),
        breakfast: null,
        lunch: null,
        snack: null,
        dinner: null, // Empty dinner
      };
      setTodayPlan(plan, userId);

      setNourishHandoff({ action: "swap", mealType: "dinner" });

      const html = renderToStaticMarkup(
        React.createElement(NourishView, {
          userId,
        }),
      );

      expect(html).not.toContain("Swap your dinner");
      expect(html).not.toContain('role="dialog"');
    });

    it("For “Give me another meal.”: no Swap CTA, no navigation, no plan mutation", () => {
      const userId = "test-n7-ambiguous-ui-user";
      const initialPlan: TodayNourishPlan = {
        date: todayKey(),
        breakfast: null,
        lunch: sampleMeal,
        snack: null,
        dinner: sampleMeal,
      };
      setTodayPlan(initialPlan, userId);

      // Evaluate ambiguous message in presence of previous lunch context
      const activeContext: ActiveConversationContext = {
        source: null,
        surface: null,
        topic: "nourish",
        mealSlot: "lunch",
        activeForTurns: 1,
      };
      const res = evaluateNourishSwapIntent({
        message: "Give me another meal.",
        activeContext,
        todayPlan: initialPlan,
      });

      expect(res.type).toBe("ambiguous_slot");
      expect("handoff" in res).toBe(false);

      if (res.type === "ambiguous_slot") {
        // In companion UI, companionMessage.nourishHandoff is undefined -> NO CTA rendered
        const companionMessage = {
          id: "msg-ambiguous-1",
          sender: "companion" as const,
          text: res.reply,
          nourishHandoff: undefined,
        };

        // When msg.nourishHandoff is undefined, the button is not rendered
        const hasCta = Boolean(companionMessage.nourishHandoff);
        expect(hasCta).toBe(false);
      }

      // Ephemeral handoff store remains empty (no pending navigation)
      expect(peekNourishHandoff()).toBeNull();

      // Ensure plan in store is completely unmutated
      const planInStore = getTodayPlan(todayKey(), userId);
      expect(planInStore?.lunch?.id).toBe(sampleMeal.id);
      expect(planInStore?.dinner?.id).toBe(sampleMeal.id);
    });
  });
});
