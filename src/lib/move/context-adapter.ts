/**
 * Move & Flow Context Adapter
 *
 * Integrates Bloom Within's existing state stores (profile, cycle, symptoms, mood)
 * into a strongly typed MoveRecommendationContext without duplicating calculation
 * or normalization logic.
 *
 * REUSED APIS:
 * - Cycle: kindFor, cycleDayFor, phaseLabel from @/lib/cycle
 * - Symptoms: normalizeSymptom from @/lib/symptom-catalog
 * - Mood: labelToMood from @/lib/mood-store
 */

import type {
  AgeGroup,
  EnergyLevel,
  EquipmentItem,
  FitnessLevel,
  MoveRecommendationContext,
} from "./activity-types";
import type { DerivedProfile } from "@/lib/profile-store";
import { cycleDayFor, kindFor, phaseLabel } from "@/lib/cycle";
import { normalizeSymptom } from "@/lib/symptom-catalog";

/**
 * Parameters for building MoveRecommendationContext from existing Bloom Within state.
 * All properties are optional to support partial or offline state.
 */
export interface BuildMoveContextParams {
  readonly profile?: DerivedProfile | null;
  readonly date?: Date;
  readonly symptoms?: readonly string[];
  readonly mood?: string | null;
  readonly isOnPeriod?: boolean;
  readonly fitnessLevel?: FitnessLevel | null;
  readonly availableEquipment?: readonly EquipmentItem[];
  readonly preferredDurationSeconds?: number | null;
  readonly limitations?: readonly string[];
}

/**
 * Derives an AgeGroup bracket from a Date of Birth without clinical inferences.
 */
export function deriveAgeGroup(
  dob?: Date | null,
  referenceDate: Date = new Date(),
): {
  age: number | null;
  group: AgeGroup | null;
} {
  if (!dob || !(dob instanceof Date) || isNaN(dob.getTime())) {
    return { age: null, group: null };
  }

  let age = referenceDate.getFullYear() - dob.getFullYear();
  const m = referenceDate.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && referenceDate.getDate() < dob.getDate())) {
    age--;
  }

  if (age < 0 || age > 125) {
    return { age: null, group: null };
  }

  let group: AgeGroup = "all_ages";
  if (age < 20) {
    group = "teens";
  } else if (age < 40) {
    group = "twenties_thirties";
  } else if (age < 60) {
    group = "fourties_fifties";
  } else {
    group = "sixties_plus";
  }

  return { age, group };
}

/**
 * Derives energy level from mood key and symptoms.
 * Heavy, low, or tender moods indicate gentle capacity, while radiant or blooming
 * moods suggest active openness. Fatigue symptom always indicates low energy.
 */
export function deriveEnergyLevel(mood?: string | null, symptoms?: readonly string[]): EnergyLevel {
  const normSymptoms = (symptoms || []).map((s) => normalizeSymptom(s.toLowerCase()));
  if (normSymptoms.includes("fatigue")) {
    return "low";
  }

  if (!mood) return "steady";
  const m = mood.trim().toLowerCase();

  switch (m) {
    case "heavy":
    case "low":
    case "tender":
      return "low";
    case "radiant":
    case "blooming":
      return "radiant";
    case "calm":
    case "reflective":
    default:
      return "steady";
  }
}

/**
 * Builds a clean MoveRecommendationContext by translating existing app state.
 */
export function buildMoveContext(params: BuildMoveContextParams = {}): MoveRecommendationContext {
  const targetDate = params.date || new Date();
  const profile = params.profile || null;

  // 1. Cycle state derivation via existing cycle.ts
  let cyclePhase: string | null = null;
  let cycleDay: number | null = null;

  if (params.isOnPeriod) {
    cyclePhase = "period";
  }

  if (profile) {
    const cd = cycleDayFor(targetDate, profile);
    cycleDay = cd;
    if (!cyclePhase) {
      const kind = kindFor(targetDate, profile);
      cyclePhase = phaseLabel(kind, cd);
    }
  }

  // 2. Canonical symptom normalization via existing symptom-catalog.ts
  const rawSymptoms = params.symptoms || [];
  const normalizedSymptoms = rawSymptoms
    .map((s) => normalizeSymptom(String(s).trim()))
    .filter(Boolean);

  // 3. Energy level & Mood
  const mood = params.mood ? params.mood.trim().toLowerCase() : null;
  const energyLevel = deriveEnergyLevel(mood, normalizedSymptoms);

  // 4. Age personalization from profile DOB
  const { age, group } = deriveAgeGroup(profile?.dob, targetDate);

  return {
    cyclePhase,
    cycleDay,
    symptoms: normalizedSymptoms,
    energyLevel,
    mood,
    fitnessLevel: params.fitnessLevel || "beginner",
    availableEquipment: params.availableEquipment,
    preferredDurationSeconds: params.preferredDurationSeconds,
    ageGroup: group,
    userAge: age,
    limitations: params.limitations,
  };
}
