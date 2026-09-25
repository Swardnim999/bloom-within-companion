/**
 * Milestone N7B — Companion -> Nourish Direct Handoff
 *
 * Lightweight, deterministic, privacy-safe handoff contract and intent evaluator
 * for meal swapping between Bloom Companion and Nourish.
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Pure intent matching and slot resolution without Gemini / AI calls.
 * 2. ZERO GEMINI CANDIDATE SELECTION: Gemini must NEVER invent, recommend, or choose replacement meals.
 * 3. NOURISH IS AUTHORITATIVE: Nourish handles all allergy, dietary, and candidate filtering.
 * 4. STRICT PRIVACY: Handoff contains ONLY { action: "swap", mealType }. Zero allergies, avoided foods,
 *    liked foods, meal IDs, ingredients, tokens, or personal identifiers.
 * 5. STATE FRESHNESS: Current Nourish plan strictly determines whether a meal slot is swappable.
 *    Stale conversation turns never resurrect a meal that is null in the current plan.
 * 6. NO COMPANION MUTATION: Companion NEVER mutates the meal plan; plan mutation occurs solely
 *    through the existing Nourish swap flow upon user selection.
 */

import type { CompanionHistoryMessage } from "./provider";
import type { ActiveConversationContext } from "./conversation-context";
import type { CompanionTodayPlanContext } from "./context";
import type { TodayNourishPlan, MealType } from "@/lib/nourish/nourish-store";

/* ─── 1. Canonical Types & Contract ─────────────────────────────────────── */

export type NourishMealType = "breakfast" | "lunch" | "snack" | "dinner";

export const NOURISH_MEAL_TYPES: readonly NourishMealType[] = [
  "breakfast",
  "lunch",
  "snack",
  "dinner",
] as const;

export type NourishHandoff = {
  action: "swap";
  mealType: NourishMealType;
};

export type NourishSwapEvaluation =
  | {
      type: "swap_handoff";
      handoff: NourishHandoff;
      mealType: NourishMealType;
      reply: string;
    }
  | {
      type: "empty_slot";
      mealType: NourishMealType;
      reply: string;
    }
  | {
      type: "ambiguous_slot";
      reply: string;
    }
  | {
      type: "not_swap";
    };

/* ─── 2. Ephemeral In-Memory Handoff Store ──────────────────────────────── */

let activeNourishHandoff: NourishHandoff | null = null;

/**
 * Sets the active ephemeral Nourish handoff in-memory.
 */
export function setNourishHandoff(handoff: unknown): void {
  if (!handoff || typeof handoff !== "object") return;
  const h = handoff as Record<string, unknown>;
  if (h.action !== "swap") return;
  if (
    typeof h.mealType !== "string" ||
    !NOURISH_MEAL_TYPES.includes(h.mealType as NourishMealType)
  ) {
    return;
  }

  // Strict property allowlist: ONLY action and mealType
  activeNourishHandoff = Object.freeze({
    action: "swap",
    mealType: h.mealType as NourishMealType,
  });
}

/**
 * Consumes the active ephemeral handoff. Single-use: cleared immediately upon retrieval.
 */
export function consumeNourishHandoff(): NourishHandoff | null {
  const current = activeNourishHandoff;
  activeNourishHandoff = null;
  return current;
}

/**
 * Inspects current handoff without consuming it (useful in tests and inspection).
 */
export function peekNourishHandoff(): NourishHandoff | null {
  return activeNourishHandoff;
}

/**
 * Clears any pending Nourish handoff.
 */
export function clearNourishHandoff(): void {
  activeNourishHandoff = null;
}

/* ─── 3. Deterministic Intent Patterns ─────────────────────────────────── */

const MEAL_SLOT_REGEXES: Record<NourishMealType, RegExp> = {
  breakfast: /\bbreakfast\b/i,
  lunch: /\blunch\b/i,
  snack: /\bsnacks?\b/i,
  dinner: /\bdinner\b/i,
};

/**
 * Extracts a single unambiguous meal slot from text.
 * Returns null if 0 or >1 meal slots are mentioned.
 */
export function extractMealType(text: string): NourishMealType | null {
  const matches: NourishMealType[] = [];
  for (const slot of NOURISH_MEAL_TYPES) {
    if (MEAL_SLOT_REGEXES[slot].test(text)) {
      matches.push(slot);
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

// Phrases that explicitly signal swap / replacement intent
const SWAP_TRIGGERS = [
  /\b(?:swap|swapping|swapped)\b/i,
  /\b(?:replace|replacing|replacement)\b/i,
  /\b(?:substitute|substituting|substitution)\b/i,
  /\b(?:switch|switching)\b/i,
  /\b(?:change|changing)\b/i,
  /\b(?:another|different|alternative)\b/i,
  /\bsomething\s+else\b/i,
  /\b(?:give\s+me|find|get|show\s+me|choose|need|want)\s+(?:another|a\s+different|an\s+alternative)\b/i,
];

// Pure informational patterns that must NOT be treated as swap requests
const FACTUAL_INQUIRY_STARTS = [
  /^what(?:'s|\s+is)\s+(?:for|in)\s+/i,
  /^what\s+did\s+i\s+(?:have|eat|plan)\b/i,
  /^what\s+do\s+i\s+have\b/i,
  /^what\s+(?:should|can)\s+i\s+(?:eat|have)\b/i,
  /^what\s+about\s+(?:breakfast|lunch|snack|dinner)\b/i,
  /^how\s+much\s+protein\b/i,
  /^how\s+many\s+calories\b/i,
  /^is\s+(?:my\s+)?(?:breakfast|lunch|snack|dinner)\s+safe\b/i,
  /^what(?:'s|\s+is)\s+safe\s+for\s+me\s+to\s+eat\b/i,
  /^tell\s+me\s+about\s+(?:my\s+)?(?:breakfast|lunch|snack|dinner|meals)\b/i,
];

/**
 * Checks whether user message expresses swap/replacement intent.
 */
export function isSwapIntent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  // 1. Explicit swap/change words must be present to even consider swap intent
  const hasSwapWord =
    /\b(?:swap|swapping|swapped|replace|replacing|replacement|substitute|substituting|substitution|switch|switching|change|changing|another|different|alternative|something\s+else)\b/i.test(
      trimmed,
    );

  if (!hasSwapWord) {
    return false;
  }

  // 2. Pure factual/informational inquiries that may mention a swap word in non-actionable way
  for (const pattern of FACTUAL_INQUIRY_STARTS) {
    if (pattern.test(trimmed)) {
      const hasActionableSwapRequest =
        /\b(?:can\s+i|please|let's|lets|want\s+to|like\s+to|give\s+me|need\s+to)\s+(?:swap|replace|change|switch|substitute)\b/i.test(
          trimmed,
        ) ||
        /\b(?:another|different|new)\s+(?:one|meal|option|breakfast|lunch|snack|dinner)\b/i.test(
          trimmed,
        );
      if (!hasActionableSwapRequest) {
        return false;
      }
    }
  }

  // 3. Check for explicit swap triggers
  return SWAP_TRIGGERS.some((regex) => regex.test(trimmed));
}

/**
 * Detects generic, ambiguous meal replacement requests that must NEVER
 * inherit an antecedent meal slot from prior turns or history.
 *
 * Examples:
 * - "Give me another meal."
 * - "I want another meal."
 * - "Give me something different."
 * - "I want something different."
 * - "Can I have another meal?"
 * - "Something else" / "Something different"
 * - "Change the meal" / "Change a meal"
 */
export function isGenericAmbiguousSwapPhrase(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  // 1. Generic meal/food/dish/option nouns (e.g. "another meal", "a different meal", "the meal", "another dish")
  if (
    /\b(?:another|different|alternative|a|the|some|any|new)\s+(?:meal|dish|food|option)s?\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // 2. Generic meal nouns with swap verbs (e.g. "replace meal", "change meal", "swap meals")
  if (
    /\b(?:swap|swapping|replace|replacing|change|changing|switch|switching)\s+(?:a|the|any)?\s*(?:meal|food|dish|option)s?\b/i.test(
      trimmed,
    )
  ) {
    return true;
  }

  // 3. Generic "something different", "something else", "anything different", "anything else"
  if (/\b(?:something|anything)\s+(?:different|else)\b/i.test(trimmed)) {
    return true;
  }

  // 4. Standalone generic phrases like "another meal", "different meal", "a meal", "the meal"
  if (/^(?:another|different|a|the)\s+meal\.?$/i.test(trimmed)) {
    return true;
  }

  return false;
}

/* ─── 4. Intent Evaluator ───────────────────────────────────────────────── */

export interface EvaluateSwapOptions {
  message: string;
  history?: CompanionHistoryMessage[];
  activeContext?: ActiveConversationContext | null;
  todayPlan?: CompanionTodayPlanContext | TodayNourishPlan | Record<string, unknown> | null;
}

/**
 * Deterministically evaluates user message for Nourish meal swap intent.
 *
 * Returns one of:
 * - { type: "swap_handoff", mealType, handoff, reply } -> valid slot, meal is planned
 * - { type: "empty_slot", mealType, reply } -> valid slot, but meal slot is empty today
 * - { type: "ambiguous_slot", reply } -> swap intent detected, but meal slot cannot be resolved
 * - { type: "not_swap" } -> normal conversational or factual food query
 */
export function evaluateNourishSwapIntent(options: EvaluateSwapOptions): NourishSwapEvaluation {
  const { message, history = [], activeContext = null, todayPlan = null } = options;
  const trimmed = message.trim();
  if (!trimmed) {
    return { type: "not_swap" };
  }

  // 1. Check if the message has swap intent
  if (!isSwapIntent(trimmed)) {
    return { type: "not_swap" };
  }

  // 2. Try to extract explicit meal slot directly from current message
  let resolvedMealType: NourishMealType | null = extractMealType(trimmed);

  // 3. If no explicit slot, check for pronoun or follow-up antecedent
  if (!resolvedMealType) {
    const isGenericAmbiguous = isGenericAmbiguousSwapPhrase(trimmed);

    // CRITICAL: Generic ambiguous meal phrases ("Give me another meal", "I want something different")
    // must NEVER inherit an antecedent meal slot from prior turns or history.
    if (!isGenericAmbiguous) {
      const hasFollowUpPronoun =
        /\b(it|this|that)\b/i.test(trimmed) ||
        /\b(?:another|different|new)\s+one\b/i.test(trimmed) ||
        /\b(?:peanut-free|allergy-free|gluten-free|nut-free|dairy-free)\s+alternative\b/i.test(
          trimmed,
        );

      if (hasFollowUpPronoun) {
        // Check activeContext mealSlot first
        if (activeContext?.mealSlot && NOURISH_MEAL_TYPES.includes(activeContext.mealSlot)) {
          resolvedMealType = activeContext.mealSlot;
        } else {
          // Fall back to bounded history: inspect previous user turn
          const userTurns = history.filter((h) => h.role === "user");
          if (userTurns.length > 0) {
            const lastUserTurn = userTurns[userTurns.length - 1];
            const historicalSlot = extractMealType(lastUserTurn.content);
            if (historicalSlot) {
              resolvedMealType = historicalSlot;
            }
          }
        }
      }
    }
  }

  // 4. Ambiguous Slot Handling: Do not guess meal slot
  if (!resolvedMealType) {
    return {
      type: "ambiguous_slot",
      reply: "Sure 🌸 Which meal would you like to change — breakfast, lunch, snack, or dinner?",
    };
  }

  // 5. State Freshness & Empty-Plan Verification against current Nourish state
  // Authoritative check: does the current todayPlan have a populated item for this slot?
  const isPopulated = Boolean(
    todayPlan &&
    typeof todayPlan === "object" &&
    resolvedMealType in todayPlan &&
    (todayPlan as Record<string, unknown>)[resolvedMealType] != null,
  );

  if (!isPopulated) {
    return {
      type: "empty_slot",
      mealType: resolvedMealType,
      reply: `You don’t have a ${resolvedMealType} planned yet, so there isn’t anything to swap. You can set up ${resolvedMealType} in Nourish. 🌸`,
    };
  }

  // 6. Valid Swap Handoff
  const handoff: NourishHandoff = Object.freeze({
    action: "swap",
    mealType: resolvedMealType,
  });

  return {
    type: "swap_handoff",
    mealType: resolvedMealType,
    handoff,
    reply: `Absolutely 🌸 Let’s find another ${resolvedMealType} for you.`,
  };
}

/* ─── 5. Current Slot State Extractor (N7C) ────────────────────────────── */

export type CurrentSlotMealInfo = {
  name: string;
  calories?: number;
  proteinGrams?: number;
};

/**
 * Milestone N7C — Deterministic current slot meal extractor.
 *
 * Extracts the bounded, privacy-safe meal representation ({ name, calories?, proteinGrams? })
 * for a specific meal slot from the current Nourish plan snapshot.
 *
 * Guaranteed invariants:
 * - 100% deterministic (no AI calls)
 * - Returns null if the slot is unpopulated or empty
 * - Never returns allergies, avoidedFoods, likedFoods, catalog IDs, internal meal IDs, raw ingredients, or notes
 */
export function getCurrentSlotMeal(
  slot: NourishMealType,
  todayPlan: CompanionTodayPlanContext | TodayNourishPlan | Record<string, unknown> | null,
): CurrentSlotMealInfo | null {
  if (!todayPlan || typeof todayPlan !== "object") return null;

  const rawSlot = (todayPlan as Record<string, unknown>)[slot];
  if (!rawSlot || typeof rawSlot !== "object") return null;

  const s = rawSlot as Record<string, unknown>;
  const name = typeof s.name === "string" ? s.name.trim() : "";
  if (!name) return null;

  const result: CurrentSlotMealInfo = { name };

  // Check top-level nutrition (CompanionTodayPlanContext) or nested nutrition (MealPlanItem)
  if (typeof s.calories === "number" && Number.isFinite(s.calories) && s.calories >= 0) {
    result.calories = Math.round(s.calories);
  } else if (
    s.nutrition &&
    typeof s.nutrition === "object" &&
    typeof (s.nutrition as Record<string, unknown>).calories === "number"
  ) {
    const c = (s.nutrition as Record<string, unknown>).calories as number;
    if (Number.isFinite(c) && c >= 0) {
      result.calories = Math.round(c);
    }
  }

  if (
    typeof s.proteinGrams === "number" &&
    Number.isFinite(s.proteinGrams) &&
    s.proteinGrams >= 0
  ) {
    result.proteinGrams = Math.round(s.proteinGrams);
  } else if (
    s.nutrition &&
    typeof s.nutrition === "object" &&
    typeof (s.nutrition as Record<string, unknown>).proteinGrams === "number"
  ) {
    const p = (s.nutrition as Record<string, unknown>).proteinGrams as number;
    if (Number.isFinite(p) && p >= 0) {
      result.proteinGrams = Math.round(p);
    }
  }

  return result;
}
