/**
 * Move & Flow Safety Gating Layer
 *
 * Implements conservative, non-clinical eligibility boundaries for physical movement.
 * Rejects activities that conflict with user context or active physical state.
 *
 * PRINCIPLES:
 * 1. General wellness guidance, NOT medical diagnosis or prescription.
 * 2. Severe or acute symptom flags pause vigorous recommendations and suggest rest.
 * 3. Never diagnose conditions or infer pathology.
 * 4. Never use age as a medical risk classifier.
 * 5. Deterministic, side-effect free, synchronous.
 */

import type {
  Activity,
  ContextSafetyEvaluation,
  EquipmentItem,
  MoveRecommendationContext,
  SafetyEvaluationResult,
} from "./activity-types";
import { normalizeSymptom } from "@/lib/symptom-catalog";

/**
 * Keywords indicating acute discomfort or physical distress where active
 * workout recommendations should be deferred in favor of rest and gentle self-care.
 */
const ACUTE_HEALTH_FLAGS = Object.freeze([
  "chest pain",
  "fainting",
  "fever",
  "acute injury",
  "severe pain",
  "shortness of breath",
]);

/**
 * Normalizes symptom strings for safety evaluations.
 */
function normalizeSymptomList(symptoms?: readonly string[]): string[] {
  if (!symptoms || !Array.isArray(symptoms)) return [];
  return symptoms.map((s) => normalizeSymptom(String(s).trim().toLowerCase()));
}

/**
 * Evaluates whether the user's broader context allows general movement recommendations.
 * If severe/acute flags are present, recommendations are safely paused.
 */
export function evaluateContextSafety(context: MoveRecommendationContext): ContextSafetyEvaluation {
  if (!context) {
    return { canRecommend: true };
  }

  const symptoms = normalizeSymptomList(context.symptoms);
  const limitations = (context.limitations || []).map((l) => String(l).trim().toLowerCase());

  // Check for any acute red-flag inputs
  for (const flag of ACUTE_HEALTH_FLAGS) {
    if (symptoms.includes(flag) || limitations.some((l) => l.includes(flag))) {
      return {
        canRecommend: false,
        reason: `Acute symptom detected: ${flag}`,
        notice:
          "Your body may need complete rest right now. Please listen to your signals and consult a healthcare professional if you feel unwell or experience severe symptoms.",
      };
    }
  }

  return { canRecommend: true };
}

/**
 * Evaluates whether an activity's equipment requirements can be met
 * by the user's available equipment.
 *
 * Rules:
 * - If user provides no availableEquipment, all equipment is assumed accessible.
 * - requiredEquipment: all listed non-"none" items must be available.
 * - alternativeEquipment: user must have at least one of the listed items
 *   (if "none" is an alternative, no physical prop is strictly required).
 * - optionalEquipment: never causes an activity to be rejected.
 * - For activities where requiredEquipment and alternativeEquipment are not explicitly defined,
 *   falls back to checking activity.equipment (with "none" treated as permitting no equipment).
 */
export function isActivityEquipmentCompatible(
  activity: Activity,
  availableEquipment?: readonly EquipmentItem[],
): boolean {
  if (!availableEquipment || availableEquipment.length === 0) {
    return true;
  }

  const availableSet = new Set<EquipmentItem>(availableEquipment);

  // 1. Required equipment: all required non-"none" items must be present
  let required: readonly EquipmentItem[];
  if (activity.requiredEquipment !== undefined) {
    required = activity.requiredEquipment.filter((eq) => eq !== "none");
  } else if (activity.alternativeEquipment && activity.alternativeEquipment.length > 0) {
    required = [];
  } else if (activity.equipment.includes("none")) {
    required = [];
  } else {
    required = activity.equipment.filter((eq) => eq !== "none");
  }

  const missingRequired = required.some((eq) => !availableSet.has(eq));
  if (missingRequired) {
    return false;
  }

  // 2. Alternative equipment: at least one alternative must be available (or "none" allowed)
  if (activity.alternativeEquipment && activity.alternativeEquipment.length > 0) {
    const allowsNone = activity.alternativeEquipment.includes("none");
    if (!allowsNone) {
      const hasAtLeastOne = activity.alternativeEquipment.some((eq) => availableSet.has(eq));
      if (!hasAtLeastOne) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Evaluates whether a specific activity is safe and suitable for a given user context.
 */
export function evaluateActivitySafety(
  activity: Activity,
  context: MoveRecommendationContext,
): SafetyEvaluationResult {
  if (!activity) {
    return { isEligible: false, rejectionReason: "Missing activity definition" };
  }

  // 1. Check user-level context safety first
  const contextSafety = evaluateContextSafety(context);
  if (!contextSafety.canRecommend) {
    return {
      isEligible: false,
      rejectionReason: contextSafety.reason ?? "Context safety pause",
    };
  }

  const normalizedSymptoms = normalizeSymptomList(context.symptoms);
  const hasLowEnergy =
    context.energyLevel === "low" ||
    context.mood === "low" ||
    context.mood === "heavy" ||
    normalizedSymptoms.includes("fatigue");
  const hasPeriodDiscomfort =
    normalizedSymptoms.includes("cramps") ||
    context.cyclePhase === "period" ||
    context.cyclePhase === "menstrual";

  // 2. High or Moderate intensity restrictions for low energy or menstrual discomfort
  if (
    (hasLowEnergy || hasPeriodDiscomfort) &&
    (activity.intensity === "moderate" || activity.intensity === "invigorating")
  ) {
    return {
      isEligible: false,
      rejectionReason: "Activity intensity is too high for current low-energy or menstrual state.",
    };
  }

  // 3. Fitness level bounds
  if (context.fitnessLevel === "beginner" && activity.difficulty === "advanced") {
    return {
      isEligible: false,
      rejectionReason: "Activity difficulty exceeds beginner fitness level.",
    };
  }

  // 4. Equipment availability check
  if (context.availableEquipment && context.availableEquipment.length > 0) {
    if (!isActivityEquipmentCompatible(activity, context.availableEquipment)) {
      return {
        isEligible: false,
        rejectionReason: "Activity requires equipment that is not currently available.",
      };
    }
  }

  // 5. Explicit contraindications check (e.g. dizziness contraindicates inversions/elevated-leg postures)
  if (activity.safetyMetadata?.contraindications) {
    const contraindications = activity.safetyMetadata.contraindications.map((s) => s.toLowerCase());
    const matchedContraindication = normalizedSymptoms.find((s) => contraindications.includes(s));
    if (matchedContraindication) {
      return {
        isEligible: false,
        rejectionReason: `Contraindicated with active symptom: ${matchedContraindication}.`,
      };
    }
  }

  // 6. Caution symptoms check (e.g. activity cautions dizziness and user has dizziness)
  if (activity.safetyMetadata?.cautionSymptoms) {
    const cautionList = activity.safetyMetadata.cautionSymptoms.map((s) => s.toLowerCase());
    const matchedCaution = normalizedSymptoms.find((s) => cautionList.includes(s));
    if (matchedCaution) {
      // Inversions / elevated-leg positioning or balance poses are unsafe with active dizziness
      if (
        matchedCaution === "dizziness" &&
        (activity.id === "move-legs-up-the-wall" ||
          activity.safetyMetadata.contraindications?.includes("dizziness"))
      ) {
        return {
          isEligible: false,
          rejectionReason:
            "Inversion and elevated-leg postures are cautioned with active dizziness.",
        };
      }
      // If activity is moderate or involves balance/inversions while dizzy, reject
      if (activity.intensity !== "gentle" || activity.category === "strength") {
        return {
          isEligible: false,
          rejectionReason: `Caution with active symptom: ${matchedCaution}.`,
        };
      }
    }
  }

  // 6. Explicit user limitations
  if (context.limitations && context.limitations.length > 0) {
    const limList = context.limitations.map((l) => l.toLowerCase());
    if (limList.includes("knee pain") || limList.includes("knee injury")) {
      if (
        activity.id === "move-chair-sit-to-stand" ||
        activity.instructions.some((i) => i.toLowerCase().includes("squat"))
      ) {
        return {
          isEligible: false,
          rejectionReason:
            "Activity involves knee loading conflicting with reported knee limitation.",
        };
      }
    }
    if (limList.includes("wrist pain")) {
      if (activity.instructions.some((i) => i.toLowerCase().includes("wrists beneath shoulders"))) {
        return {
          isEligible: false,
          rejectionReason:
            "Activity involves wrist weight-bearing conflicting with reported wrist limitation.",
        };
      }
    }
  }

  return {
    isEligible: true,
    notes: activity.safetyNotes,
  };
}
