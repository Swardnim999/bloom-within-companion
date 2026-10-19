/**
 * Move & Flow Deterministic Recommendation Engine
 *
 * Selects and scores appropriate activities from the curated local catalog based on:
 * 1. Safety and eligibility (hard exclusion)
 * 2. Active symptom context (canonical Bloom symptoms)
 * 3. Cycle context (menstrual, follicular, ovulation, luteal)
 * 4. Energy level and mood
 * 5. Fitness level
 * 6. Goals and equipment preferences
 * 7. Bounded duration and age personalization
 *
 * INVARIANTS:
 * - 100% DETERMINISTIC: Same context + same catalog = exact same recommendations and order.
 * - ZERO AI / GEMINI: Gemini is NEVER involved in selecting or generating activities.
 * - BOUNDED: Always returns 3 to 5 recommendations (or fewer if catalog is constrained).
 * - NON-CLINICAL: Generates clear, supportive reason tags without medical claims.
 */

import type {
  Activity,
  EquipmentItem,
  MoveCyclePhase,
  MoveRecommendationContext,
  RecommendedActivity,
} from "./activity-types";
import { MOVE_ACTIVITY_CATALOG } from "./activity-catalog";
import {
  evaluateActivitySafety,
  evaluateContextSafety,
  isActivityEquipmentCompatible,
} from "./safety";
import { normalizeSymptom } from "@/lib/symptom-catalog";

/**
 * Scoring weights for deterministic ranking.
 */
const WEIGHTS = {
  symptomMatch: 40,
  cycleDirectMatch: 35,
  cycleAnyMatch: 20,
  lowEnergyGentleMatch: 30,
  radiantEnergyActiveMatch: 20,
  goalMatch: 25,
  fitnessLevelMatch: 25,
  fitnessLevelMismatchPenalty: -20,
  durationMatch: 20,
  noEquipmentBonus: 10,
  agePersonalizationMatch: 10,
} as const;

/**
 * Maps raw or legacy cycle labels/kinds to canonical MoveCyclePhase.
 */
export function normalizeCyclePhaseToMove(rawPhase?: string | null): MoveCyclePhase | null {
  if (!rawPhase) return null;
  const p = rawPhase.trim().toLowerCase();

  if (p === "period" || p === "menstrual" || p.includes("menstrual") || p === "on your period") {
    return "menstrual";
  }
  if (p === "follicular" || p.includes("follicular")) {
    return "follicular";
  }
  if (p === "ovulation" || p === "fertile" || p.includes("ovulat") || p.includes("fertile")) {
    return "ovulation";
  }
  if (p === "luteal" || p.includes("luteal") || p === "predicted") {
    return "luteal";
  }
  return null;
}

/**
 * Calculates a deterministic match score and non-clinical match reason tags
 * for a single eligible activity.
 */
function scoreActivity(
  activity: Activity,
  context: MoveRecommendationContext,
): { score: number; matchReasons: string[] } {
  let score = 50; // baseline score for any eligible candidate
  const reasons: string[] = [];

  const rawSymptoms = context.symptoms || [];
  const normalizedUserSymptoms = rawSymptoms.map((s) =>
    normalizeSymptom(String(s).trim().toLowerCase()),
  );

  // 1. Symptom Context
  let matchedSymptomCount = 0;
  for (const symptom of activity.symptomContexts) {
    const norm = normalizeSymptom(symptom.toLowerCase());
    if (normalizedUserSymptoms.includes(norm)) {
      matchedSymptomCount++;
    }
  }
  if (matchedSymptomCount > 0) {
    score += matchedSymptomCount * WEIGHTS.symptomMatch;
    reasons.push("Symptom comfort");
  }

  // 2. Cycle Context
  const movePhase = normalizeCyclePhaseToMove(context.cyclePhase);
  if (movePhase) {
    if (activity.cycleContexts.includes(movePhase)) {
      score += WEIGHTS.cycleDirectMatch;
      if (movePhase === "menstrual") {
        reasons.push("Period supportive");
        if (activity.category === "period_supportive") {
          score += 25;
        }
      } else {
        reasons.push("Cycle phase match");
      }
    } else if (activity.cycleContexts.includes("any")) {
      score += WEIGHTS.cycleAnyMatch;
    }
  } else if (activity.cycleContexts.includes("any")) {
    score += 5;
  }

  // 3. Energy Level & Mood
  const isLowEnergy =
    context.energyLevel === "low" ||
    context.mood === "low" ||
    context.mood === "heavy" ||
    normalizedUserSymptoms.includes("fatigue");

  const isRadiantEnergy =
    context.energyLevel === "radiant" || context.mood === "radiant" || context.mood === "blooming";

  if (isLowEnergy) {
    if (activity.intensity === "gentle") {
      score += WEIGHTS.lowEnergyGentleMatch;
      reasons.push("Gentle option");
    } else if (activity.intensity === "low") {
      score += 15;
    }
  } else if (isRadiantEnergy) {
    if (activity.intensity === "moderate" || activity.intensity === "invigorating") {
      score += WEIGHTS.radiantEnergyActiveMatch;
      reasons.push("Energizing option");
    }
  } else if (activity.intensity === "gentle" || activity.intensity === "low") {
    // Default steady state slightly favors accessible pacing
    score += 10;
  }

  // 4. Fitness Level
  const userFitness = context.fitnessLevel || "beginner";
  if (activity.fitnessLevels.includes(userFitness)) {
    score += WEIGHTS.fitnessLevelMatch;
    if (userFitness === "beginner" && activity.difficulty === "beginner") {
      reasons.push("Beginner friendly");
    }
  } else {
    score += WEIGHTS.fitnessLevelMismatchPenalty;
  }

  // 5. Goals
  if (context.goals && context.goals.length > 0) {
    let matchedGoals = 0;
    for (const g of context.goals) {
      if (activity.goals.includes(g)) {
        matchedGoals++;
        if (g === "calm_mind" || g === "restful_recovery") {
          reasons.push("Calming unwind");
        } else if (g === "boost_energy") {
          reasons.push("Energizing flow");
        } else if (g === "release_tension") {
          reasons.push("Tension release");
        }
      }
    }
    if (matchedGoals > 0) {
      score += matchedGoals * WEIGHTS.goalMatch;
    }
  }

  // 6. Equipment Preference
  const canDoWithNoEquipment =
    (activity.equipment.length === 1 && activity.equipment[0] === "none") ||
    (activity.alternativeEquipment?.includes("none") ?? false) ||
    (activity.requiredEquipment?.length === 0 &&
      (!activity.alternativeEquipment || activity.alternativeEquipment.includes("none")));

  if (canDoWithNoEquipment) {
    score += WEIGHTS.noEquipmentBonus;
    reasons.push("No equipment");
  } else if (context.availableEquipment && context.availableEquipment.length > 0) {
    if (isActivityEquipmentCompatible(activity, context.availableEquipment)) {
      score += 15;
    }
  }

  // 7. Duration
  if (
    context.preferredDurationSeconds != null &&
    Number.isFinite(context.preferredDurationSeconds) &&
    context.preferredDurationSeconds > 0
  ) {
    const diff = Math.abs(activity.durationSeconds - context.preferredDurationSeconds);
    if (diff <= 180) {
      // Within 3 minutes of preferred time
      score += WEIGHTS.durationMatch;
    } else if (activity.durationSeconds > context.preferredDurationSeconds + 300) {
      // Over 5 minutes longer than preferred
      score -= 15;
    }
  }

  if (activity.durationSeconds <= 360) {
    reasons.push("Short session");
  }

  // 8. Age Group (Personalization input, never sole determinant)
  if (context.ageGroup) {
    if (activity.ageGroups.includes("all_ages") || activity.ageGroups.includes(context.ageGroup)) {
      score += WEIGHTS.agePersonalizationMatch;
    }
  }

  // Deduplicate and bound reasons cleanly
  const uniqueReasons = Array.from(new Set(reasons)).slice(0, 3);
  if (uniqueReasons.length === 0) {
    uniqueReasons.push("Mindful movement");
  }

  return { score, matchReasons: uniqueReasons };
}

/**
 * Pure, deterministic recommendation function.
 *
 * @param context User's current cycle, symptoms, energy, and preference context
 * @param catalog Optional catalog override (defaults to MOVE_ACTIVITY_CATALOG)
 * @param limit Maximum number of activities to return (default 5, clamped between 1 and 5)
 * @returns Array of 3 to 5 ranked, safety-checked recommendations
 */
export function recommendActivities(
  context: MoveRecommendationContext,
  catalog: readonly Activity[] = MOVE_ACTIVITY_CATALOG,
  limit = 5,
): RecommendedActivity[] {
  const boundedLimit = Math.max(1, Math.min(limit, 5));

  // 1. Check global context safety
  const contextSafety = evaluateContextSafety(context);
  if (!contextSafety.canRecommend) {
    return [];
  }

  // 2. Filter through safety layer
  const eligibleActivities: Array<{ activity: Activity; score: number; matchReasons: string[] }> =
    [];

  for (const activity of catalog) {
    const safetyResult = evaluateActivitySafety(activity, context);
    if (!safetyResult.isEligible) {
      continue;
    }

    const { score, matchReasons } = scoreActivity(activity, context);
    eligibleActivities.push({ activity, score, matchReasons });
  }

  // 3. Deterministic sorting:
  // Primary: highest score first
  // Secondary: tie-breaker by activity id alphabetically (strict determinism)
  eligibleActivities.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return a.activity.id.localeCompare(b.activity.id);
  });

  return eligibleActivities.slice(0, boundedLimit);
}
