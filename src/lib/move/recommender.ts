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
  primarySymptomMatch: 50,
  secondarySymptomMatch: 30,
  menstrualCycleDirectMatch: 35,
  menstrualPeriodSupportiveBonus: 25,
  cycleDirectMatch: 25,
  cycleAnyMatch: 15,
  lowEnergyGentleMatch: 30,
  lowEnergyLowMatch: 15,
  radiantEnergyModerateMatch: 35,
  radiantEnergyLowActiveMatch: 25,
  steadyAccessibleMatch: 10,
  goalMatch: 25,
  fitnessLevelMatch: 25,
  fitnessLevelMismatchPenalty: -20,
  durationMatch: 20,
  noEquipmentBonus: 10,
  equipmentMatchBonus: 15,
  agePersonalizationMatch: 10,
  mostRecentActivityPenalty: -15,
  recentActivityPenalty: -8,
} as const;

/**
 * Deterministic 32-bit FNV-1a hash for date-seeded tie-breaking among equal scores.
 */
function hashTieBreakerKey(seed: string | number, activityId: string): number {
  const input = `${String(seed).trim()}::${activityId}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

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
  recentRankByActivityId?: ReadonlyMap<string, number>,
): { score: number; matchReasons: string[] } {
  let score = 50; // baseline score for any eligible candidate
  const reasons: string[] = [];

  const rawSymptoms = context.symptoms || [];
  const normalizedUserSymptoms = Array.from(
    new Set(rawSymptoms.map((s) => normalizeSymptom(String(s).trim().toLowerCase())).filter(Boolean)),
  );

  // 1. Symptom Context (Explicit primary vs secondary relevance)
  const primarySet = new Set(
    (activity.primarySymptomContexts || [])
      .map((s) => normalizeSymptom(s.toLowerCase()))
      .filter(Boolean),
  );
  const secondarySet = new Set(
    activity.symptomContexts
      .map((s) => normalizeSymptom(s.toLowerCase()))
      .filter((s) => Boolean(s) && !primarySet.has(s)),
  );

  let primaryMatches = 0;
  let secondaryMatches = 0;
  for (const userSym of normalizedUserSymptoms) {
    if (primarySet.has(userSym)) {
      primaryMatches++;
    } else if (secondarySet.has(userSym)) {
      secondaryMatches++;
    }
  }
  if (primaryMatches > 0 || secondaryMatches > 0) {
    score +=
      primaryMatches * WEIGHTS.primarySymptomMatch +
      secondaryMatches * WEIGHTS.secondarySymptomMatch;
    reasons.push("Symptom comfort");
  }

  // 2. Cycle Context
  const movePhase = normalizeCyclePhaseToMove(context.cyclePhase);
  if (movePhase) {
    if (activity.cycleContexts.includes(movePhase)) {
      if (movePhase === "menstrual") {
        score += WEIGHTS.menstrualCycleDirectMatch;
        reasons.push("Period supportive");
        if (activity.category === "period_supportive") {
          score += WEIGHTS.menstrualPeriodSupportiveBonus;
        }
      } else {
        score += WEIGHTS.cycleDirectMatch;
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
      score += WEIGHTS.lowEnergyLowMatch;
    }
  } else if (isRadiantEnergy) {
    if (activity.intensity === "moderate" || activity.intensity === "invigorating") {
      score += WEIGHTS.radiantEnergyModerateMatch;
      reasons.push("Energizing option");
    } else if (
      activity.intensity === "low" &&
      (activity.category === "mobility" ||
        activity.category === "strength" ||
        activity.category === "yoga")
    ) {
      score += WEIGHTS.radiantEnergyLowActiveMatch;
      reasons.push("Energizing option");
    }
  } else if (activity.intensity === "gentle" || activity.intensity === "low") {
    // Default steady state slightly favors accessible pacing
    score += WEIGHTS.steadyAccessibleMatch;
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

  // 6. Equipment Preference (Only scored when availableEquipment is explicitly provided)
  if (Array.isArray(context.availableEquipment)) {
    const canDoWithNoEquipment =
      (activity.equipment.length === 1 && activity.equipment[0] === "none") ||
      (activity.alternativeEquipment?.includes("none") ?? false) ||
      (activity.requiredEquipment?.length === 0 &&
        (!activity.alternativeEquipment || activity.alternativeEquipment.includes("none")));

    const isExplicitlyEmpty = context.availableEquipment.length === 0;
    const isExplicitlyNoneOnly =
      context.availableEquipment.length === 1 && context.availableEquipment[0] === "none";

    if (isExplicitlyEmpty || isExplicitlyNoneOnly) {
      if (canDoWithNoEquipment) {
        score += WEIGHTS.noEquipmentBonus;
        reasons.push("No equipment");
      }
    } else if (isActivityEquipmentCompatible(activity, context.availableEquipment)) {
      score += WEIGHTS.equipmentMatchBonus;
      if (canDoWithNoEquipment && context.availableEquipment.includes("none")) {
        reasons.push("No equipment");
      }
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

  // 9. Lightweight Recent-Activity Variety Cooldown (never overrides safety or symptom suitability)
  if (recentRankByActivityId) {
    const rank = recentRankByActivityId.get(activity.id);
    if (rank === 0) {
      score += WEIGHTS.mostRecentActivityPenalty;
    } else if (rank !== undefined && rank > 0) {
      score += WEIGHTS.recentActivityPenalty;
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

  const recentRankByActivityId = new Map<string, number>();
  if (Array.isArray(context.recentActivityIds)) {
    let idx = 0;
    for (const rawId of context.recentActivityIds) {
      if (typeof rawId !== "string") continue;
      const cleanId = rawId.trim();
      if (!cleanId || recentRankByActivityId.has(cleanId)) continue;
      recentRankByActivityId.set(cleanId, idx++);
      if (idx >= 3) break;
    }
  }

  // 2. Filter through safety layer
  const eligibleActivities: Array<{ activity: Activity; score: number; matchReasons: string[] }> =
    [];

  for (const activity of catalog) {
    const safetyResult = evaluateActivitySafety(activity, context);
    if (!safetyResult.isEligible) {
      continue;
    }

    const { score, matchReasons } = scoreActivity(activity, context, recentRankByActivityId);
    eligibleActivities.push({ activity, score, matchReasons });
  }

  const hasRotationSeed =
    context.rotationSeed !== undefined &&
    context.rotationSeed !== null &&
    String(context.rotationSeed).trim() !== "";

  // 3. Deterministic sorting:
  // Primary: highest score first
  // Secondary: deterministic date-seeded hash when rotationSeed is supplied,
  //            falling back to activity id alphabetically for strict determinism.
  eligibleActivities.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (hasRotationSeed) {
      const hashA = hashTieBreakerKey(context.rotationSeed!, a.activity.id);
      const hashB = hashTieBreakerKey(context.rotationSeed!, b.activity.id);
      if (hashA !== hashB) {
        return hashA - hashB;
      }
    }
    return a.activity.id.localeCompare(b.activity.id);
  });

  return eligibleActivities.slice(0, boundedLimit);
}
