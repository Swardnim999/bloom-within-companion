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
  ActivityGoal,
  AgeGroup,
  EnergyLevel,
  EquipmentItem,
  FitnessLevel,
  MoveRecommendationContext,
} from "./activity-types";
import type { DerivedProfile } from "@/lib/profile-store";
import type { CompanionContext } from "@/lib/companion/context";
import { cycleDayFor, kindFor, phaseLabel } from "@/lib/cycle";
import { ALL_SYMPTOMS, normalizeSymptom } from "@/lib/symptom-catalog";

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
  readonly recentActivityIds?: readonly string[];
  readonly rotationSeed?: string | number | null;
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
    recentActivityIds: params.recentActivityIds,
    rotationSeed: params.rotationSeed,
  };
}

/* ─── Companion Context Bridge ─────────────────────────────────────────── */

const ACUTE_HEALTH_FLAGS = Object.freeze([
  "chest pain",
  "fainting",
  "fever",
  "acute injury",
  "severe pain",
  "shortness of breath",
]);

/**
 * Extracts recognized symptoms and acute health red-flags from freeform user message text.
 */
function extractSymptomsFromMessage(message?: string): string[] {
  if (!message) return [];
  const extracted: string[] = [];
  const lower = ` ${message.toLowerCase().replace(/[^\w\s]/g, " ")} `;

  // 1. Acute red-flag detection (overrides normal exercise)
  for (const flag of ACUTE_HEALTH_FLAGS) {
    if (lower.includes(flag)) {
      extracted.push(flag);
    }
  }

  // 2. Canonical symptoms catalog
  for (const symptom of ALL_SYMPTOMS) {
    const sLower = symptom.toLowerCase();
    if (lower.includes(` ${sLower} `) || lower.includes(` ${sLower}s `)) {
      extracted.push(sLower);
    }
  }

  if (lower.includes(" headaches ")) extracted.push("headache");
  if (lower.includes(" cramps ")) extracted.push("cramps");

  return extracted;
}

/**
 * Extracts requested exercise duration in seconds from user query text.
 */
function extractDurationSecondsFromMessage(message?: string): number | null {
  if (!message) return null;
  const match = message.match(/\b(\d{1,2})[-\s]*(?:min|mins|minute|minutes?)\b/i);
  if (match) {
    const mins = parseInt(match[1], 10);
    if (!isNaN(mins) && mins > 0 && mins <= 120) {
      return mins * 60;
    }
  }
  return null;
}

export interface BuildMoveContextFromCompanionParams {
  readonly userMessage?: string;
  readonly payload?: {
    readonly category?: string;
    readonly symptom?: string;
    readonly durationMinutes?: number;
  };
}

/**
 * Converts available CompanionContext into MoveRecommendationContext without inventing
 * missing user data, cycle state, fitness level, or medical limitations.
 */
export function buildMoveContextFromCompanionContext(
  context: CompanionContext,
  params: BuildMoveContextFromCompanionParams = {},
): MoveRecommendationContext {
  const { cycle, today, user } = context;

  // 1. Cycle state (truthful mapping, zero fabrication)
  const cyclePhase = cycle.hasCycleData ? (cycle.phase ?? cycle.phaseLabel ?? null) : null;
  const cycleDay = cycle.hasCycleData ? (cycle.cycleDay ?? null) : null;

  // 2. Symptoms collection: logged today + request payload + user message
  const symptomSet = new Set<string>();
  for (const s of today.symptoms.all || []) {
    const norm = normalizeSymptom(String(s).trim().toLowerCase());
    if (norm) symptomSet.add(norm);
  }

  if (params.payload?.symptom) {
    const norm = normalizeSymptom(String(params.payload.symptom).trim().toLowerCase());
    if (norm) symptomSet.add(norm);
  }

  if (params.userMessage) {
    const fromMsg = extractSymptomsFromMessage(params.userMessage);
    for (const s of fromMsg) {
      symptomSet.add(s);
    }
  }

  const symptoms = Array.from(symptomSet);

  // 3. Mood & Energy derivation
  const mood = today.mood?.key?.toLowerCase() ?? null;
  const energyLevel = deriveEnergyLevel(mood, symptoms);

  // 4. Preferred duration in seconds
  let preferredDurationSeconds: number | null = null;
  if (
    params.payload?.durationMinutes != null &&
    Number.isFinite(params.payload.durationMinutes) &&
    params.payload.durationMinutes > 0
  ) {
    preferredDurationSeconds = Math.round(params.payload.durationMinutes * 60);
  } else if (params.userMessage) {
    preferredDurationSeconds = extractDurationSecondsFromMessage(params.userMessage);
  }

  // 5. Goals mapping (only if matching known ActivityGoal, zero fabrication)
  const validGoals: ActivityGoal[] = [];
  const knownGoals: readonly ActivityGoal[] = [
    "ease_discomfort",
    "release_tension",
    "boost_energy",
    "calm_mind",
    "build_mobility",
    "gentle_strength",
    "restful_recovery",
  ];
  for (const g of user.goals || []) {
    const gKey = g.toLowerCase().replace(/\s+/g, "_") as ActivityGoal;
    if (knownGoals.includes(gKey)) {
      validGoals.push(gKey);
    }
  }

  // Map focus areas or time-of-day in the user query to canonical goals
  if (params.userMessage) {
    const msgLower = params.userMessage.toLowerCase();
    if (/\b(?:neck|shoulder|shoulders|desk|posture|tension|tightness)\b/.test(msgLower)) {
      if (!validGoals.includes("release_tension")) {
        validGoals.push("release_tension");
      }
    }
    if (/\b(?:evening|bedtime|night|sleep|unwind|calm|relax)\b/.test(msgLower)) {
      if (!validGoals.includes("calm_mind")) {
        validGoals.push("calm_mind");
      }
      if (!validGoals.includes("restful_recovery")) {
        validGoals.push("restful_recovery");
      }
    }
    if (/\b(?:morning|wake\s+up|energiz(?:e|ing))\b/.test(msgLower)) {
      if (!validGoals.includes("boost_energy")) {
        validGoals.push("boost_energy");
      }
    }
  }

  return {
    cyclePhase,
    cycleDay,
    symptoms,
    energyLevel,
    mood,
    fitnessLevel: null,
    goals: validGoals.length > 0 ? validGoals : undefined,
    availableEquipment: undefined,
    preferredDurationSeconds,
    ageGroup: null,
    userAge: null,
    limitations: undefined,
  };
}
