/**
 * Move & Flow Domain Types
 *
 * Core domain concepts for Bloom Within's "Move & Flow" feature.
 * Designed to support gentle movement, yoga, stretching, mobility,
 * period-supportive movement, and general workouts tailored to cycle context,
 * symptoms, energy, fitness level, and personal goals.
 *
 * Core principle: "Move with your body, not against it."
 */

export type ActivityCategory =
  | "gentle_movement"
  | "yoga"
  | "stretching"
  | "mobility"
  | "period_supportive"
  | "strength";

export type ActivityType = "flow" | "pose" | "stretch" | "walk" | "bodyweight" | "breath_movement";

export type Difficulty = "beginner" | "intermediate" | "advanced";

export type Intensity = "gentle" | "low" | "moderate" | "invigorating";

export type EquipmentItem = "none" | "mat" | "chair" | "cushion" | "wall" | "light_weights";

export type MoveCyclePhase = "menstrual" | "follicular" | "ovulation" | "luteal" | "any";

export type ActivityGoal =
  | "ease_discomfort"
  | "release_tension"
  | "boost_energy"
  | "calm_mind"
  | "build_mobility"
  | "gentle_strength"
  | "restful_recovery";

export type AgeGroup =
  | "teens"
  | "twenties_thirties"
  | "fourties_fifties"
  | "sixties_plus"
  | "all_ages";

export type FitnessLevel = "beginner" | "intermediate" | "advanced";

export type EnergyLevel = "low" | "steady" | "radiant";

export * from "./media-types";
import type { ActivityMedia, MoveMediaAsset } from "./media-types";

export interface SafetyMetadata {
  readonly contraindications?: readonly string[];
  readonly cautionSymptoms?: readonly string[];
  readonly postureAdjustments?: readonly string[];
  readonly maxRecommendedIntensity?: Intensity;
}

export interface Activity {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: ActivityCategory;
  readonly type: ActivityType;
  readonly difficulty: Difficulty;
  readonly intensity: Intensity;
  readonly durationSeconds: number;
  readonly equipment: readonly EquipmentItem[];
  readonly requiredEquipment?: readonly EquipmentItem[];
  readonly alternativeEquipment?: readonly EquipmentItem[];
  readonly optionalEquipment?: readonly EquipmentItem[];
  readonly goals: readonly ActivityGoal[];
  readonly cycleContexts: readonly MoveCyclePhase[];
  /**
   * Explicit primary symptoms this activity is primarily intended to comfort (+50).
   * Remaining entries in `symptomContexts` not listed here are treated as secondary (+30).
   */
  readonly primarySymptomContexts?: readonly string[];
  readonly symptomContexts: readonly string[];
  readonly ageGroups: readonly AgeGroup[];
  readonly fitnessLevels: readonly FitnessLevel[];
  readonly media: ActivityMedia;
  readonly mediaAssets?: readonly MoveMediaAsset[];
  readonly instructions: readonly string[];
  readonly safetyNotes: readonly string[];
  readonly safetyMetadata?: SafetyMetadata;
}

/**
 * Context provided to the Move & Flow recommendation engine.
 * Completely optional fields to allow graceful degradation when data is partial.
 */
export interface MoveRecommendationContext {
  readonly cyclePhase?: string | null;
  readonly cycleDay?: number | null;
  readonly symptoms?: readonly string[];
  readonly energyLevel?: EnergyLevel | null;
  readonly mood?: string | null;
  readonly fitnessLevel?: FitnessLevel | null;
  readonly goals?: readonly ActivityGoal[];
  readonly availableEquipment?: readonly EquipmentItem[];
  readonly preferredDurationSeconds?: number | null;
  readonly ageGroup?: AgeGroup | null;
  readonly userAge?: number | null;
  readonly limitations?: readonly string[];
  /** Deduplicated recent activity IDs completed by the active user (most recent first). */
  readonly recentActivityIds?: readonly string[];
  /** Deterministic seed (e.g. local calendar date key) for rotating equally ranked ties. */
  readonly rotationSeed?: string | number | null;
}

export interface RecommendedActivity {
  readonly activity: Activity;
  readonly score: number;
  readonly matchReasons: readonly string[];
}

export interface SafetyEvaluationResult {
  readonly isEligible: boolean;
  readonly rejectionReason?: string;
  readonly notes?: readonly string[];
}

export interface ContextSafetyEvaluation {
  readonly canRecommend: boolean;
  readonly reason?: string;
  readonly notice?: string;
}

export interface RecommendedActivitySummary {
  readonly id: string;
  readonly name: string;
  readonly category: ActivityCategory;
  readonly durationMinutes: number;
  readonly intensity: Intensity;
  readonly equipment: readonly EquipmentItem[];
  readonly matchReasons: readonly string[];
  readonly description?: string;
  readonly instructions?: readonly string[];
  readonly safetyNotes?: readonly string[];
}

export interface MoveCompanionSummary {
  readonly recommendations: readonly RecommendedActivitySummary[];
  readonly contextSummary: {
    readonly cyclePhase?: string;
    readonly energyLevel?: string;
    readonly topSymptoms: readonly string[];
  };
  readonly safetyNotice?: string;
}
