/**
 * Milestone 1F-F — Contextual Bloom Actions
 *
 * Canonical, single-source-of-truth mapping layer for contextual actions
 * attached to Ambient Bloom moments.
 *
 * ARCHITECTURAL PRINCIPLES:
 * 1. 100% DETERMINISTIC: Pure function mapping category/event metadata to typed actions.
 * 2. ZERO AI CALLS: Zero Gemini, zero LLM, zero network calls.
 * 3. ZERO PERSISTENCE: Pure in-memory types and logic.
 * 4. CANONICAL TRUTH: All action IDs and labels are defined here; callers must not hardcode them.
 * 5. HYDRATION SILENCE: Hydration milestones have NO conversational action (return null).
 */

import type { BloomEvent } from "./events";
import {
  ACTIVE_PHYSICAL_SYMPTOMS,
  ACTIVE_EMOTIONAL_SYMPTOMS,
  POSITIVE_EMOTIONAL_SYMPTOMS,
  POSITIVE_MOODS,
  SILENT_MOODS,
  VULNERABLE_MOODS,
  type BloomInterventionDecision,
} from "./intervention";
import type { AmbientAggregation } from "./aggregation";

export type ContextualBloomActionId =
  | "talk_it_through"
  | "reflect_with_bloom"
  | "explore_phase"
  | "stay_with_it";

export interface ContextualBloomAction {
  id: ContextualBloomActionId;
  label: string;
}

export const CONTEXTUAL_ACTION_MAP: Record<ContextualBloomActionId, ContextualBloomAction> = {
  talk_it_through: {
    id: "talk_it_through",
    label: "Talk it through with Bloom",
  },
  reflect_with_bloom: {
    id: "reflect_with_bloom",
    label: "Reflect with Bloom",
  },
  explore_phase: {
    id: "explore_phase",
    label: "Explore this phase",
  },
  stay_with_it: {
    id: "stay_with_it",
    label: "Stay with it",
  },
};

/**
 * Returns the contextual action for a single Bloom intervention decision / event.
 *
 * Rules:
 * - symptom_logged / symptom_support → talk_it_through ("Talk it through with Bloom")
 * - journal_saved / journal_reflection → reflect_with_bloom ("Reflect with Bloom")
 * - period_started / cycle_transition → explore_phase ("Explore this phase")
 * - mood_logged / mood_presence → stay_with_it ("Stay with it")
 * - hydration_logged / wellness_milestone → null (strictly no conversational action)
 * - other events (period_ended, restful_day_logged, self_care_logged) → null
 */
export function getContextualActionForEvent(
  decision: BloomInterventionDecision,
  _event?: BloomEvent,
): ContextualBloomAction | null {
  if (!decision.shouldIntervene || decision.level === "none") {
    return null;
  }

  // Positive states have NO Companion action requirement
  if (
    decision.category === "positive_acknowledgment" ||
    decision.action === null ||
    decision.metadata?.action === null
  ) {
    return null;
  }

  // Explicit decision action takes precedence
  if (decision.action && CONTEXTUAL_ACTION_MAP[decision.action]) {
    return CONTEXTUAL_ACTION_MAP[decision.action];
  }

  switch (decision.eventType) {
    case "symptom_logged":
      return CONTEXTUAL_ACTION_MAP.talk_it_through;

    case "journal_saved":
      return CONTEXTUAL_ACTION_MAP.reflect_with_bloom;

    case "period_started":
      return CONTEXTUAL_ACTION_MAP.explore_phase;

    case "mood_logged":
      return CONTEXTUAL_ACTION_MAP.stay_with_it;

    case "hydration_logged":
    case "period_ended":
    case "restful_day_logged":
    case "self_care_logged":
    default:
      return null;
  }
}

/**
 * Returns the contextual action for an aggregated Ambient Bloom moment.
 *
 * Derives action from the aggregate's meaningful categories and accumulated metadata:
 * - symptoms present (alone or mixed with mood/hydration) → talk_it_through
 * - vulnerable mood present (alone or mixed with hydration) → stay_with_it
 * - journal saved present → reflect_with_bloom
 * - period started present → explore_phase
 * - hydration alone → null (strictly no conversational action)
 */
export function getContextualActionForAggregation(
  aggregation: AmbientAggregation,
): ContextualBloomAction | null {
  // 1. Check for active physical or vulnerable emotional symptoms -> talk_it_through
  const hasVulnerableSymptom =
    aggregation.symptoms.some((s) => {
      const norm = s.toLowerCase().trim();
      return ACTIVE_PHYSICAL_SYMPTOMS.has(norm) || ACTIVE_EMOTIONAL_SYMPTOMS.has(norm);
    }) || aggregation.decisions.some((d) => d.action === "talk_it_through");

  const isPurelyPositiveSymptoms =
    aggregation.symptoms.length > 0 &&
    aggregation.symptoms.every((s) => POSITIVE_EMOTIONAL_SYMPTOMS.has(s.toLowerCase().trim()));

  if (
    (hasVulnerableSymptom || aggregation.category === "symptom_support") &&
    !isPurelyPositiveSymptoms
  ) {
    return CONTEXTUAL_ACTION_MAP.talk_it_through;
  }

  // 2. Vulnerable mood presence -> stay_with_it
  const isPositiveMood = Boolean(
    aggregation.mood && POSITIVE_MOODS.has(aggregation.mood.toLowerCase().trim()),
  );
  const isSilentMood = Boolean(
    aggregation.mood && SILENT_MOODS.has(aggregation.mood.toLowerCase().trim()),
  );

  const isVulnerableMood =
    Boolean(aggregation.mood && !isPositiveMood && !isSilentMood) ||
    aggregation.decisions.some((d) => d.action === "stay_with_it") ||
    aggregation.category === "mood_presence";

  if (isVulnerableMood) {
    return CONTEXTUAL_ACTION_MAP.stay_with_it;
  }

  // 3. Cycle transition (e.g. period started)
  if (
    aggregation.category === "cycle_transition" ||
    aggregation.events.some((e) => e.type === "period_started")
  ) {
    return CONTEXTUAL_ACTION_MAP.explore_phase;
  }

  // 4. Journal reflection
  if (
    aggregation.category === "journal_reflection" ||
    aggregation.events.some((e) => e.type === "journal_saved")
  ) {
    return CONTEXTUAL_ACTION_MAP.reflect_with_bloom;
  }

  // 5. Positive states (joyful, grateful, radiant, blooming), hydration alone, or non-conversational milestones -> NO CTA
  return null;
}
