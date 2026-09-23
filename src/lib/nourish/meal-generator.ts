import {
  todayKey,
  type MealPlanItem,
  type MealType,
  type NourishPreferences,
  type TodayNourishPlan,
} from "./nourish-store";
import { NOURISH_MEAL_CATALOG, type NourishMealCandidate } from "./meal-catalog";
import { isCandidateSafe, normalizeToken, wordsMatch } from "./meal-safety";

/**
 * Milestone N4: Deterministic Meal Generator & Preference Scoring Engine
 *
 * Architecture:
 * 1. Safe Candidate Filtering (Hard Constraints Gate: Diet + Allergies)
 * 2. Deterministic Scoring Function (Cuisine, Liked/Avoided Foods, Time, Wellness, Variety)
 * 3. Best Meal Selection per slot (Breakfast, Lunch, Snack, Dinner)
 * 4. Assembles and returns TodayNourishPlan
 *
 * Invariants:
 * - Deterministic, local-first, fast, synchronous, zero-AI.
 * - If no safe candidate exists for a slot, that slot is set to null.
 * - Allergies are NEVER treated as scores — they are hard exclusions.
 */

/* ─── Centralized Scoring Weights ────────────────────────────────────────── */

/**
 * Centralized scoring weights for tuning preference signals.
 *
 * Rationale:
 * - avoidedFoodPenalty (-40): Avoided foods are strong negative signals without being hard exclusions.
 * - cuisineMatch (+30): Preferred cuisines provide a decisive boost for cultural/flavor alignment.
 * - cookingTimeMatch (+25): Respects user's rhythm (quick/normal/unhurried).
 * - likedFoodMatch (+20): User's favorite ingredients earn positive placement.
 * - varietyBonus (+15): Rewards meals with novel ingredients compared to earlier slots today.
 * - wellnessGoalMatch (+15): Gentle boost for meals aligned with user's peaceful wellness orientation.
 */
export const SCORING_WEIGHTS = {
  avoidedFoodPenalty: 40,
  cuisineMatch: 30,
  cookingTimeMatch: 25,
  likedFoodMatch: 20,
  varietyBonus: 15,
  wellnessGoalMatch: 15,
} as const;

/* ─── Matching Helpers for Soft Preferences ─── */

function matchesTextList(candidate: NourishMealCandidate, queryList: readonly string[]): number {
  if (!queryList || queryList.length === 0) return 0;

  let matchCount = 0;
  const nameNorm = normalizeToken(candidate.name);
  const ingredientNorms = candidate.ingredients.map(normalizeToken);

  for (const query of queryList) {
    const normQuery = normalizeToken(query);
    if (!normQuery) continue;

    // Check meal name
    if (wordsMatch(nameNorm, normQuery) || nameNorm.includes(normQuery)) {
      matchCount++;
      continue;
    }

    // Check ingredients
    const matchesIngredient = ingredientNorms.some(
      (ing) =>
        wordsMatch(ing, normQuery) ||
        ing.includes(normQuery) ||
        ing.split(" ").some((w) => wordsMatch(w, normQuery)),
    );

    if (matchesIngredient) {
      matchCount++;
    }
  }

  return matchCount;
}

/* ─── Cooking Time Scoring ─── */

export function calculateCookingTimeScore(
  preparationTimeMinutes: number,
  preference: NourishPreferences["cookingTime"],
): number {
  if (!preference) return 0;

  switch (preference) {
    case "quick": {
      // Quick: under 15 minutes
      if (preparationTimeMinutes <= 15) return SCORING_WEIGHTS.cookingTimeMatch;
      if (preparationTimeMinutes <= 25) {
        // Slightly outside range (16-25 min): still eligible with lower score
        return Math.round(SCORING_WEIGHTS.cookingTimeMatch * 0.4);
      }
      return 0;
    }
    case "normal": {
      // Normal: 15–30 minutes
      if (preparationTimeMinutes >= 15 && preparationTimeMinutes <= 30) {
        return SCORING_WEIGHTS.cookingTimeMatch;
      }
      if (preparationTimeMinutes < 15) {
        // Quick meals are also convenient for normal cooking pace
        return Math.round(SCORING_WEIGHTS.cookingTimeMatch * 0.6);
      }
      if (preparationTimeMinutes <= 40) {
        // Slightly outside range (31-40 min)
        return Math.round(SCORING_WEIGHTS.cookingTimeMatch * 0.4);
      }
      return 0;
    }
    case "unhurried": {
      // Unhurried: 30+ minutes
      if (preparationTimeMinutes >= 30) return SCORING_WEIGHTS.cookingTimeMatch;
      if (preparationTimeMinutes >= 20) {
        // Slightly outside range (20-29 min)
        return Math.round(SCORING_WEIGHTS.cookingTimeMatch * 0.5);
      }
      return 0;
    }
    default:
      return 0;
  }
}

/* ─── Wellness Goal Scoring (Non-Clinical, Gentle) ─── */

export function calculateWellnessGoalScore(
  tags: readonly string[],
  goal: NourishPreferences["wellnessGoal"],
): number {
  if (!goal) return 0;

  const normTags = tags.map(normalizeToken);

  switch (goal) {
    case "balanced_eating":
      return normTags.some((t) => ["balanced", "wholesome", "nourishing"].includes(t))
        ? SCORING_WEIGHTS.wellnessGoalMatch
        : 0;
    case "more_energy":
      return normTags.some((t) => ["energy", "fiber rich", "protein", "nourishing"].includes(t))
        ? SCORING_WEIGHTS.wellnessGoalMatch
        : 0;
    case "fitness_support":
      return normTags.some((t) => ["protein", "hearty", "substantial"].includes(t))
        ? SCORING_WEIGHTS.wellnessGoalMatch
        : 0;
    case "regular_meals":
      return normTags.some((t) => ["simple", "comforting", "quick"].includes(t))
        ? SCORING_WEIGHTS.wellnessGoalMatch
        : 0;
    case "healthier_choices":
      return normTags.some((t) => ["fresh", "plant powered", "wholesome"].includes(t))
        ? SCORING_WEIGHTS.wellnessGoalMatch
        : 0;
    case "general_wellness":
      // Neutral gentle bonus for all wholesome meals
      return 10;
    default:
      return 0;
  }
}

/* ─── Variety Scoring ─── */

export function calculateVarietyScore(
  candidate: NourishMealCandidate,
  selectedIngredientsSoFar: ReadonlySet<string>,
): number {
  if (selectedIngredientsSoFar.size === 0) {
    return SCORING_WEIGHTS.varietyBonus;
  }

  const candidateNormIngredients = candidate.ingredients.map(normalizeToken);
  let overlapCount = 0;

  for (const ing of candidateNormIngredients) {
    if (selectedIngredientsSoFar.has(ing)) {
      overlapCount++;
    }
  }

  // Bonus awarded when candidate brings novel ingredients (overlap <= 1)
  if (overlapCount <= 1) {
    return SCORING_WEIGHTS.varietyBonus;
  }

  return 0;
}

/* ─── Composite Candidate Scoring Function ─── */

export interface CandidateScoreBreakdown {
  totalScore: number;
  cuisineScore: number;
  likedFoodScore: number;
  avoidedFoodScore: number;
  cookingTimeScore: number;
  wellnessGoalScore: number;
  varietyScore: number;
}

export function scoreCandidate(
  candidate: NourishMealCandidate,
  preferences: NourishPreferences,
  selectedIngredientsSoFar: ReadonlySet<string> = new Set(),
): CandidateScoreBreakdown {
  // 1. Cuisine Preference Score
  let cuisineScore = 0;
  if (preferences.cuisines && preferences.cuisines.length > 0) {
    const hasMatchingCuisine = candidate.cuisines.some((c) => preferences.cuisines.includes(c));
    if (hasMatchingCuisine) {
      cuisineScore = SCORING_WEIGHTS.cuisineMatch;
    }
  }

  // 2. Liked Foods Match
  const likedMatches = matchesTextList(candidate, preferences.likedFoods);
  const likedFoodScore = likedMatches * SCORING_WEIGHTS.likedFoodMatch;

  // 3. Avoided Foods Penalty (Strong negative penalty, NOT hard exclusion)
  const avoidedMatches = matchesTextList(candidate, preferences.avoidedFoods);
  const avoidedFoodScore = -(avoidedMatches * SCORING_WEIGHTS.avoidedFoodPenalty);

  // 4. Cooking Time Score
  const cookingTimeScore = calculateCookingTimeScore(
    candidate.preparationTimeMinutes,
    preferences.cookingTime,
  );

  // 5. Wellness Goal Score
  const wellnessGoalScore = calculateWellnessGoalScore(candidate.tags, preferences.wellnessGoal);

  // 6. Variety Score
  const varietyScore = calculateVarietyScore(candidate, selectedIngredientsSoFar);

  const totalScore =
    cuisineScore +
    likedFoodScore +
    avoidedFoodScore +
    cookingTimeScore +
    wellnessGoalScore +
    varietyScore;

  return {
    totalScore,
    cuisineScore,
    likedFoodScore,
    avoidedFoodScore,
    cookingTimeScore,
    wellnessGoalScore,
    varietyScore,
  };
}

/* ─── Filter Safe Candidates ─── */

export function filterSafeCandidates(
  candidates: readonly NourishMealCandidate[],
  preferences: NourishPreferences,
): NourishMealCandidate[] {
  return candidates.filter((c) => isCandidateSafe(c, preferences).isSafe);
}

/* ─── Transform Candidate to MealPlanItem ─── */

export function candidateToMealPlanItem(
  candidate: NourishMealCandidate,
  dateKey: string,
): MealPlanItem {
  return {
    id: `plan-${dateKey}-${candidate.mealType}-${candidate.id}`,
    mealType: candidate.mealType,
    name: candidate.name,
    description: candidate.description,
    ingredients: [...candidate.ingredients],
    preparationTimeMinutes: candidate.preparationTimeMinutes,
    tags: [...candidate.tags],
    nutrition: candidate.nutrition ? { ...candidate.nutrition } : undefined,
    createdAt: `${dateKey}T00:00:00.000Z`,
  };
}

/* ─── Plan Generator ─── */

const MEAL_SLOT_SEQUENCE: readonly MealType[] = ["breakfast", "lunch", "snack", "dinner"] as const;

/**
 * Generates TodayNourishPlan deterministically from user preferences.
 *
 * Pipeline:
 * 1. Filter candidates by mealType for each slot.
 * 2. Apply hard safety constraints (Dietary preference + Allergies).
 * 3. Exclude any candidate ID already selected in an earlier slot today.
 * 4. Score eligible candidates deterministically.
 * 5. Select highest scoring candidate (tie-broken by candidate ID).
 * 6. If no safe candidate is available, that slot remains null.
 */
export function generateTodayNourishPlan(
  preferences: NourishPreferences,
  dateKey: string = todayKey(),
  catalog: readonly NourishMealCandidate[] = NOURISH_MEAL_CATALOG,
): TodayNourishPlan {
  const selectedCandidateIds = new Set<string>();
  const selectedIngredientsSoFar = new Set<string>();

  const plan: TodayNourishPlan = {
    date: dateKey,
    breakfast: null,
    lunch: null,
    snack: null,
    dinner: null,
  };

  for (const slot of MEAL_SLOT_SEQUENCE) {
    // 1. Filter by mealType
    const slotCandidates = catalog.filter((c) => c.mealType === slot);

    // 2. Filter safe candidates (dietary & allergy hard gate)
    const safeCandidates = filterSafeCandidates(slotCandidates, preferences);

    // 3. Prevent duplicate meals within the same day
    const eligibleCandidates = safeCandidates.filter((c) => !selectedCandidateIds.has(c.id));

    if (eligibleCandidates.length === 0) {
      // No safe candidate exists for this slot -> return null for this slot
      plan[slot] = null;
      continue;
    }

    // 4. Score remaining eligible candidates
    const scoredCandidates = eligibleCandidates.map((candidate) => ({
      candidate,
      score: scoreCandidate(candidate, preferences, selectedIngredientsSoFar).totalScore,
    }));

    // 5. Deterministic sorting: highest score first, then candidate id ascending for pure tie-breaking
    scoredCandidates.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.candidate.id.localeCompare(b.candidate.id);
    });

    const chosenCandidate = scoredCandidates[0].candidate;

    // 6. Record chosen candidate
    selectedCandidateIds.add(chosenCandidate.id);
    for (const ing of chosenCandidate.ingredients) {
      selectedIngredientsSoFar.add(normalizeToken(ing));
    }

    plan[slot] = candidateToMealPlanItem(chosenCandidate, dateKey);
  }

  return plan;
}
