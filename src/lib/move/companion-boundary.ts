/**
 * Move & Flow Companion Integration Boundary
 *
 * Provides a clean, strongly typed, deterministic service boundary for Bloom Companion.
 * Companion can consume authoritative, curated movement recommendations without Gemini
 * ever inventing or recommending arbitrary physical exercises.
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Zero AI / Gemini inference involved in recommendation selection.
 * 2. STRUCTURED CANDIDATES ONLY: Recommends exclusively from the curated local catalog.
 * 3. STRICT PRIVACY: Zero persistence, zero telemetry, zero health data sent over network.
 * 4. PURE SERVICE: Synchronous, safe, side-effect free.
 */

import type {
  ActivityCategory,
  MoveCompanionSummary,
  MoveRecommendationContext,
  RecommendedActivitySummary,
} from "./activity-types";
import { MOVE_ACTIVITY_CATALOG } from "./activity-catalog";
import { recommendActivities } from "./recommender";
import { evaluateContextSafety } from "./safety";

/**
 * Returns structured movement recommendations ready for Companion to reference safely.
 *
 * @param context User's current cycle, symptom, energy, and preference context
 * @param limit Maximum number of activity summaries to return (default 3)
 * @param category Optional category constraint (e.g. yoga, stretching, gentle_movement)
 */
export function getMoveRecommendations(
  context: MoveRecommendationContext,
  limit = 3,
  category?: ActivityCategory,
): MoveCompanionSummary {
  // Check context safety first
  const contextSafety = evaluateContextSafety(context);
  if (!contextSafety.canRecommend) {
    return {
      recommendations: [],
      contextSummary: {
        cyclePhase: context.cyclePhase || undefined,
        energyLevel: context.energyLevel || undefined,
        topSymptoms: (context.symptoms || []).slice(0, 3),
      },
      safetyNotice: contextSafety.notice,
    };
  }

  const boundedLimit = Math.max(1, Math.min(limit, 5));
  const candidateCatalog = category
    ? MOVE_ACTIVITY_CATALOG.filter((a) => a.category === category)
    : MOVE_ACTIVITY_CATALOG;
  const rawRecommendations = recommendActivities(context, candidateCatalog, boundedLimit);

  const recommendations: RecommendedActivitySummary[] = rawRecommendations.map((r) => ({
    id: r.activity.id,
    name: r.activity.name,
    category: r.activity.category,
    durationMinutes: Math.round(r.activity.durationSeconds / 60),
    intensity: r.activity.intensity,
    equipment: r.activity.equipment,
    matchReasons: r.matchReasons,
    description: r.activity.description,
    instructions: r.activity.instructions,
    safetyNotes: r.activity.safetyNotes,
  }));

  return {
    recommendations,
    contextSummary: {
      cyclePhase: context.cyclePhase || undefined,
      energyLevel: context.energyLevel || undefined,
      topSymptoms: (context.symptoms || []).slice(0, 3),
    },
  };
}
