import type { DietaryPreference, NourishPreferences } from "./nourish-store";
import type { NourishMealCandidate } from "./meal-catalog";

/**
 * Milestone N4: Deterministic Meal Safety & Hard Constraint Validation
 *
 * Core Safety Principles:
 * 1. ALLERGIES ARE HARD CONSTRAINTS: Unsafe meals are immediately rejected before scoring.
 * 2. EXPLICIT ALLERGEN ALIAS MAP: No generic substring guessing. Category-to-ingredient
 *    mappings are centralized and strictly audited.
 * 3. NO FALSE POSITIVES ON UNRELATED INGREDIENTS: Exceptions prevent plant-milks, seeds,
 *    and pseudocereals from being falsely classified as dairy, nuts, or gluten.
 * 4. DIETARY COMPATIBILITY IS A HARD CONSTRAINT: Explicit catalog metadata must match
 *    the user's dietary preference.
 */

/* ─── Centralized Documented Allergen Groups ─────────────────────────────── */

export const ALLERGEN_GROUPS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  peanut: Object.freeze([
    "peanut",
    "peanuts",
    "groundnut",
    "groundnuts",
    "peanut butter",
    "peanut oil",
  ]),
  tree_nuts: Object.freeze([
    "tree nut",
    "tree nuts",
    "treenut",
    "treenuts",
    "almond",
    "almonds",
    "almond milk",
    "cashew",
    "cashews",
    "walnut",
    "walnuts",
    "pistachio",
    "pistachios",
    "hazelnut",
    "hazelnuts",
    "pecan",
    "pecans",
  ]),
  soy: Object.freeze([
    "soy",
    "soya",
    "soybean",
    "soybeans",
    "tofu",
    "edamame",
    "soy sauce",
    "miso",
    "miso paste",
  ]),
  dairy: Object.freeze([
    "dairy",
    "milk",
    "paneer",
    "ghee",
    "butter",
    "yogurt",
    "yoghurt",
    "curd",
    "cream",
    "cheese",
    "greek yogurt",
    "cottage cheese",
  ]),
  gluten: Object.freeze([
    "gluten",
    "wheat",
    "wheat flour",
    "semolina",
    "sooji",
    "suji",
    "rava",
    "bread",
    "pasta",
    "sourdough bread",
    "multigrain bread",
    "whole wheat bread",
    "whole wheat flour",
    "whole wheat flatbread",
    "roti",
    "paratha",
  ]),
  egg: Object.freeze(["egg", "eggs", "boiled egg", "boiled eggs", "poached egg", "scrambled eggs"]),
  fish: Object.freeze(["fish", "salmon", "salmon fillet", "tuna", "cod", "tilapia", "trout"]),
  shellfish: Object.freeze(["shellfish", "shrimp", "prawn", "prawns", "crab", "lobster"]),
  sesame: Object.freeze(["sesame", "sesame seeds", "sesame oil", "tahini", "til"]),
  mustard: Object.freeze(["mustard", "mustard seeds", "mustard oil", "rai"]),
});

/**
 * Ingredients that superficially share words with allergens (e.g. "milk", "wheat", "nut")
 * but are biochemically distinct. These must NEVER be falsely classified as allergens.
 */
export const NON_ALLERGEN_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  dairy: Object.freeze([
    "almond milk",
    "oat milk",
    "coconut milk",
    "soy milk",
    "cashew milk",
    "rice milk",
    "coconut cream",
    "coconut yogurt",
    "peanut butter",
  ]),
  gluten: Object.freeze(["buckwheat", "buckwheat flour", "wheatgrass"]),
  tree_nuts: Object.freeze([
    "coconut",
    "coconut milk",
    "coconut water",
    "coconut oil",
    "coconut chutney",
    "nutmeg",
    "butternut squash",
    "water chestnut",
    "peanut",
    "peanuts",
    "groundnut",
    "groundnuts",
    "peanut butter",
  ]),
  peanut: Object.freeze(["tree nut", "tree nuts", "almond", "walnut", "cashew", "coconut"]),
});

/* ─── Normalization Helper ───────────────────────────────────────────────── */

export function normalizeToken(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[-_]/g, " ")
    .replace(/[^\w\s]/g, "")
    .replace(/\s+/g, " ");
}

/**
 * Robust word-level comparison handling plurals and common inflections (e.g. berry/berries, peanut/peanuts).
 */
export function wordsMatch(word: string, token: string): boolean {
  if (word === token) return true;
  if (`${word}s` === token || word === `${token}s`) return true;
  if (`${word}es` === token || word === `${token}es`) return true;
  if (word.endsWith("ies") && token.endsWith("y") && word.slice(0, -3) === token.slice(0, -1))
    return true;
  if (token.endsWith("ies") && word.endsWith("y") && token.slice(0, -3) === word.slice(0, -1))
    return true;
  return false;
}

/* ─── Group Resolution ───────────────────────────────────────────────────── */

/**
 * Find the allergen group identifier (if any) for a given allergen string.
 */
export function getAllergenGroupKey(normalizedAllergen: string): string | null {
  for (const [groupKey, members] of Object.entries(ALLERGEN_GROUPS)) {
    if (groupKey === normalizedAllergen || members.includes(normalizedAllergen)) {
      return groupKey;
    }
  }
  return null;
}

/**
 * Expands a user allergen input into the set of normalized tokens to check.
 */
export function expandAllergenTokens(userAllergen: string): {
  tokens: string[];
  groupKey: string | null;
} {
  const norm = normalizeToken(userAllergen);
  if (!norm) return { tokens: [], groupKey: null };

  const groupKey = getAllergenGroupKey(norm);
  if (groupKey && ALLERGEN_GROUPS[groupKey]) {
    // If user provided a broad category or an alias in a group, include all members of that group.
    return {
      tokens: Array.from(new Set([norm, ...ALLERGEN_GROUPS[groupKey]])),
      groupKey,
    };
  }

  // Standalone allergen not in predefined groups (e.g. "strawberries", "celery")
  const singular = norm.endsWith("ies")
    ? `${norm.slice(0, -3)}y`
    : norm.endsWith("s") && !norm.endsWith("ss")
      ? norm.slice(0, -1)
      : norm;
  const plural = singular.endsWith("y") ? `${singular.slice(0, -1)}ies` : `${singular}s`;
  return {
    tokens: Array.from(new Set([norm, singular, plural])),
    groupKey: null,
  };
}

/* ─── Ingredient vs Allergen Matcher ─────────────────────────────────────── */

/**
 * Check if a single normalized ingredient triggers an allergen match.
 */
export function ingredientMatchesAllergen(rawIngredient: string, userAllergen: string): boolean {
  const normIng = normalizeToken(rawIngredient);
  if (!normIng) return false;

  const { tokens, groupKey } = expandAllergenTokens(userAllergen);
  if (tokens.length === 0) return false;

  // 1. Check false-positive exceptions for this allergen group
  if (groupKey && NON_ALLERGEN_EXCEPTIONS[groupKey]) {
    for (const exception of NON_ALLERGEN_EXCEPTIONS[groupKey]) {
      const normExc = normalizeToken(exception);
      if (normIng === normExc || (normExc.includes(" ") && normIng.includes(normExc))) {
        return false;
      }
    }
  }

  // 2. Check exact and token-boundary matches against the allergen tokens
  const words = normIng.split(" ");

  for (const token of tokens) {
    const normToken = normalizeToken(token);
    if (!normToken) continue;

    // Exact ingredient match
    if (wordsMatch(normIng, normToken)) {
      return true;
    }

    // Word boundary token match: matches whole words inside the ingredient phrase
    // e.g. "roasted peanuts" matches token "peanuts" or "peanut"
    // Does NOT match substrings inside words (e.g. "nut" will not match "minute" or "nutmeg")
    if (words.some((w) => wordsMatch(w, normToken))) {
      return true;
    }

    // Multi-word token match (e.g. "peanut butter", "wheat flour", "sourdough bread")
    if (normToken.includes(" ") && normIng.includes(normToken)) {
      return true;
    }
  }

  return false;
}

/* ─── Dietary Compatibility Check ────────────────────────────────────────── */

/**
 * Validates if candidate satisfies user dietary preference.
 * Dietary preference is a hard constraint.
 */
export function isDietaryCompatible(
  candidate: NourishMealCandidate,
  dietaryPreference: DietaryPreference | null,
): boolean {
  if (!dietaryPreference) {
    // Unset dietary preference means any dietary profile is allowed
    return true;
  }
  return candidate.dietaryTypes.includes(dietaryPreference);
}

/* ─── Allergen Candidate Safety Check ────────────────────────────────────── */

/**
 * Returns true if the candidate contains ANY allergen specified by the user.
 */
export function candidateContainsAllergen(
  candidate: NourishMealCandidate,
  allergies: readonly string[],
): { safe: boolean; matchedAllergen?: string; matchedIngredient?: string } {
  if (!allergies || allergies.length === 0) {
    return { safe: true };
  }

  for (const allergy of allergies) {
    if (!allergy || !allergy.trim()) continue;

    for (const ingredient of candidate.ingredients) {
      if (ingredientMatchesAllergen(ingredient, allergy)) {
        return {
          safe: false,
          matchedAllergen: allergy.trim(),
          matchedIngredient: ingredient,
        };
      }
    }
  }

  return { safe: true };
}

/* ─── Overall Candidate Safety Gate ──────────────────────────────────────── */

export interface CandidateSafetyResult {
  isSafe: boolean;
  reason?: "dietary_incompatible" | "allergen_violation";
  detail?: string;
}

/**
 * Hard Safety Gate: Evaluates candidate before any scoring occurs.
 * Rejects if candidate fails dietary compatibility or contains any allergen.
 */
export function isCandidateSafe(
  candidate: NourishMealCandidate,
  preferences: NourishPreferences,
): CandidateSafetyResult {
  // 1. Dietary Compatibility Gate
  if (!isDietaryCompatible(candidate, preferences.dietaryPreference)) {
    return {
      isSafe: false,
      reason: "dietary_incompatible",
      detail: `Meal diet (${candidate.dietaryTypes.join(", ")}) incompatible with user preference (${preferences.dietaryPreference})`,
    };
  }

  // 2. Allergen Hard Exclusion Gate
  const allergenCheck = candidateContainsAllergen(candidate, preferences.allergies);
  if (!allergenCheck.safe) {
    return {
      isSafe: false,
      reason: "allergen_violation",
      detail: `Ingredient "${allergenCheck.matchedIngredient}" matches allergen "${allergenCheck.matchedAllergen}"`,
    };
  }

  return { isSafe: true };
}
