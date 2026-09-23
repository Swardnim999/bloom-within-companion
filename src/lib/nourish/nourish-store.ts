import { useEffect, useState, useCallback } from "react";

/**
 * Milestone N1: Foundational Local-First Nourish Store & TypeScript Data Model
 *
 * Core Principles:
 * 1. LOCAL-FIRST: Operates completely offline via localStorage with versioned schema ("bloom.nourish.v1").
 * 2. PRIVACY-FIRST: Zero analytics, zero Gemini calls, zero Supabase writes, zero auth tokens stored.
 * 3. HARD CONSTRAINT ISOLATION: Allergies are hard safety constraints strictly kept separate from avoided/disliked foods.
 * 4. SAFE DEFAULTS: No assumed dietary preference, no assumed cuisine, no generated plan until user requests.
 * 5. RESILIENT: Gracefully parses and recovers from corrupted or malformed localStorage data.
 */

/* ─── 1. Dietary Preference ──────────────────────────────────────────────── */

export const DIETARY_PREFERENCES = ["vegetarian", "vegan", "eggetarian", "non_vegetarian"] as const;

export type DietaryPreference = (typeof DIETARY_PREFERENCES)[number];

export function isDietaryPreference(val: unknown): val is DietaryPreference {
  return typeof val === "string" && (DIETARY_PREFERENCES as readonly string[]).includes(val);
}

/* ─── 2. Cuisine Preferences ─────────────────────────────────────────────── */

export const CUISINE_PREFERENCES = [
  "indian",
  "south_indian",
  "north_indian",
  "continental",
  "asian",
  "other",
] as const;

export type CuisinePreference = (typeof CUISINE_PREFERENCES)[number];

export function isCuisinePreference(val: unknown): val is CuisinePreference {
  return typeof val === "string" && (CUISINE_PREFERENCES as readonly string[]).includes(val);
}

/* ─── 3. Cooking Time ────────────────────────────────────────────────────── */

export const COOKING_TIMES = ["quick", "normal", "unhurried"] as const;

export type CookingTimePreference = (typeof COOKING_TIMES)[number];

export function isCookingTimePreference(val: unknown): val is CookingTimePreference {
  return typeof val === "string" && (COOKING_TIMES as readonly string[]).includes(val);
}

/* ─── 4. Wellness Goals ──────────────────────────────────────────────────── */

export const WELLNESS_GOALS = [
  "balanced_eating",
  "more_energy",
  "fitness_support",
  "regular_meals",
  "healthier_choices",
  "general_wellness",
] as const;

export type NourishWellnessGoal = (typeof WELLNESS_GOALS)[number];

export function isNourishWellnessGoal(val: unknown): val is NourishWellnessGoal {
  return typeof val === "string" && (WELLNESS_GOALS as readonly string[]).includes(val);
}

/* ─── 5. Nourish Preferences ─────────────────────────────────────────────── */

export type NourishPreferences = {
  dietaryPreference: DietaryPreference | null;
  cuisines: CuisinePreference[];
  likedFoods: string[];
  avoidedFoods: string[];
  allergies: string[];
  cookingTime: CookingTimePreference | null;
  wellnessGoal: NourishWellnessGoal | null;
};

export const DEFAULT_NOURISH_PREFERENCES: Readonly<NourishPreferences> = Object.freeze({
  dietaryPreference: null,
  cuisines: [],
  likedFoods: [],
  avoidedFoods: [],
  allergies: [],
  cookingTime: null,
  wellnessGoal: null,
});

/* ─── 6. Meal Types ──────────────────────────────────────────────────────── */

export const MEAL_TYPES = ["breakfast", "lunch", "snack", "dinner"] as const;

export type MealType = (typeof MEAL_TYPES)[number];

export function isMealType(val: unknown): val is MealType {
  return typeof val === "string" && (MEAL_TYPES as readonly string[]).includes(val);
}

/* ─── 7. Meal Nutrition & Plan Item ──────────────────────────────────────── */

/**
 * Estimated nutritional values per serving.
 *
 * NOTE: These are estimated values and may vary depending on ingredients,
 * preparation method, and portion size. They are informational only and
 * are NEVER used as safety constraints, health judgments, or scoring factors.
 */
export type MealNutrition = {
  calories: number;
  proteinGrams: number;
  carbohydratesGrams: number;
  fatGrams: number;
  fiberGrams: number;
};

export type MealPlanItem = {
  id: string;
  mealType: MealType;
  name: string;
  description: string;
  ingredients: string[];
  preparationTimeMinutes?: number;
  tags?: string[];
  nutrition?: MealNutrition;
  createdAt: string;
};

/* ─── 8. Today's Nourish Plan ────────────────────────────────────────────── */

export type TodayNourishPlan = {
  date: string;
  breakfast: MealPlanItem | null;
  lunch: MealPlanItem | null;
  snack: MealPlanItem | null;
  dinner: MealPlanItem | null;
};

/* ─── 9. User Meal Swaps ─────────────────────────────────────────────────── */

export type MealSwap = {
  id: string;
  date: string;
  mealType: MealType;
  originalMeal: MealPlanItem | null;
  replacedWith: MealPlanItem;
  reason?: string;
  swappedAt: string;
};

/* ─── Storage Schema & Keys ──────────────────────────────────────────────── */

export const NOURISH_STORAGE_VERSION = 1;
export const BASE_NOURISH_STORAGE_KEY = "bloom.nourish.v1";
export const NOURISH_EVENT = "bloom-nourish-change";

export type NourishStoreData = {
  version: typeof NOURISH_STORAGE_VERSION;
  preferences: NourishPreferences;
  plansByDate: Record<string, TodayNourishPlan>;
  swaps: MealSwap[];
};

export function getNourishStorageKey(userId?: string | null): string {
  if (userId && typeof userId === "string" && userId.trim()) {
    return `${BASE_NOURISH_STORAGE_KEY}.${userId.trim()}`;
  }
  return BASE_NOURISH_STORAGE_KEY;
}

export function todayKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/* ─── Validation & Recovery Helpers ──────────────────────────────────────── */

function sanitizeStringList(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const result: string[] = [];
  for (const item of val) {
    if (typeof item === "string" && item.trim()) {
      result.push(item.trim());
    }
  }
  return result;
}

export function normalizeNourishPreferences(raw: unknown): NourishPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_NOURISH_PREFERENCES };
  }

  const record = raw as Record<string, unknown>;

  const dietaryPreference = isDietaryPreference(record.dietaryPreference)
    ? record.dietaryPreference
    : null;

  const cuisines: CuisinePreference[] = [];
  if (Array.isArray(record.cuisines)) {
    for (const c of record.cuisines) {
      if (isCuisinePreference(c) && !cuisines.includes(c)) {
        cuisines.push(c);
      }
    }
  }

  // CRITICAL INVARIANT: Allergies are hard constraints and MUST remain separate from avoidedFoods.
  // Never merge or cross-contaminate allergies with avoidedFoods.
  const likedFoods = sanitizeStringList(record.likedFoods);
  const avoidedFoods = sanitizeStringList(record.avoidedFoods);
  const allergies = sanitizeStringList(record.allergies);

  const cookingTime = isCookingTimePreference(record.cookingTime) ? record.cookingTime : null;

  const wellnessGoal = isNourishWellnessGoal(record.wellnessGoal) ? record.wellnessGoal : null;

  return {
    dietaryPreference,
    cuisines,
    likedFoods,
    avoidedFoods,
    allergies,
    cookingTime,
    wellnessGoal,
  };
}

export function normalizeMealNutrition(raw: unknown): MealNutrition | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const n = raw as Record<string, unknown>;
  const isValidNonNeg = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= 0;

  if (
    isValidNonNeg(n.calories) &&
    isValidNonNeg(n.proteinGrams) &&
    isValidNonNeg(n.carbohydratesGrams) &&
    isValidNonNeg(n.fatGrams) &&
    isValidNonNeg(n.fiberGrams)
  ) {
    return {
      calories: Math.round(n.calories),
      proteinGrams: Math.round(n.proteinGrams),
      carbohydratesGrams: Math.round(n.carbohydratesGrams),
      fatGrams: Math.round(n.fatGrams),
      fiberGrams: Math.round(n.fiberGrams),
    };
  }
  return undefined;
}

export function normalizeMealPlanItem(raw: unknown): MealPlanItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  if (typeof record.id !== "string" || !record.id.trim()) return null;
  if (!isMealType(record.mealType)) return null;
  if (typeof record.name !== "string" || !record.name.trim()) return null;
  if (typeof record.description !== "string") return null;

  const ingredients = sanitizeStringList(record.ingredients);
  const item: MealPlanItem = {
    id: record.id.trim(),
    mealType: record.mealType,
    name: record.name.trim(),
    description: record.description.trim(),
    ingredients,
    createdAt:
      typeof record.createdAt === "string" && record.createdAt
        ? record.createdAt
        : new Date().toISOString(),
  };

  if (
    typeof record.preparationTimeMinutes === "number" &&
    Number.isFinite(record.preparationTimeMinutes) &&
    record.preparationTimeMinutes >= 0
  ) {
    item.preparationTimeMinutes = Math.floor(record.preparationTimeMinutes);
  }

  if (Array.isArray(record.tags)) {
    item.tags = sanitizeStringList(record.tags);
  }

  const nutrition = normalizeMealNutrition(record.nutrition);
  if (nutrition) {
    item.nutrition = nutrition;
  }

  return item;
}

export function normalizeTodayPlan(
  raw: unknown,
  defaultDate = todayKey(),
): TodayNourishPlan | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  const date =
    typeof record.date === "string" && record.date.trim() ? record.date.trim() : defaultDate;

  return {
    date,
    breakfast: normalizeMealPlanItem(record.breakfast),
    lunch: normalizeMealPlanItem(record.lunch),
    snack: normalizeMealPlanItem(record.snack),
    dinner: normalizeMealPlanItem(record.dinner),
  };
}

export function normalizeMealSwap(raw: unknown): MealSwap | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  if (typeof record.id !== "string" || !record.id.trim()) return null;
  if (typeof record.date !== "string" || !record.date.trim()) return null;
  if (!isMealType(record.mealType)) return null;

  const replacedWith = normalizeMealPlanItem(record.replacedWith);
  if (!replacedWith) return null;

  const originalMeal = normalizeMealPlanItem(record.originalMeal);

  const swap: MealSwap = {
    id: record.id.trim(),
    date: record.date.trim(),
    mealType: record.mealType,
    originalMeal,
    replacedWith,
    swappedAt:
      typeof record.swappedAt === "string" && record.swappedAt
        ? record.swappedAt
        : new Date().toISOString(),
  };

  if (typeof record.reason === "string" && record.reason.trim()) {
    swap.reason = record.reason.trim();
  }

  return swap;
}

function createDefaultStoreData(): NourishStoreData {
  return {
    version: NOURISH_STORAGE_VERSION,
    preferences: { ...DEFAULT_NOURISH_PREFERENCES },
    plansByDate: {},
    swaps: [],
  };
}

/* ─── In-Memory Cache & Fallback ─────────────────────────────────────────── */

const inMemoryFallback: Record<string, string> = {};
const memoryListeners = new Set<() => void>();

/* ─── LocalStorage Low-Level Read / Write ────────────────────────────────── */

function readStoreData(userId?: string | null): NourishStoreData {
  const key = getNourishStorageKey(userId);
  let raw: string | null = null;

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      raw = null;
    }
  } else {
    raw = inMemoryFallback[key] ?? null;
  }

  if (!raw) return createDefaultStoreData();

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return createDefaultStoreData();
    }

    const version = NOURISH_STORAGE_VERSION;
    const preferences = normalizeNourishPreferences(parsed.preferences);

    const plansByDate: Record<string, TodayNourishPlan> = {};
    if (
      parsed.plansByDate &&
      typeof parsed.plansByDate === "object" &&
      !Array.isArray(parsed.plansByDate)
    ) {
      for (const [d, planRaw] of Object.entries(parsed.plansByDate)) {
        const normalizedPlan = normalizeTodayPlan(planRaw, d);
        if (normalizedPlan) {
          plansByDate[d] = normalizedPlan;
        }
      }
    }

    const swaps: MealSwap[] = [];
    if (Array.isArray(parsed.swaps)) {
      for (const swapRaw of parsed.swaps) {
        const normalizedSwap = normalizeMealSwap(swapRaw);
        if (normalizedSwap) {
          swaps.push(normalizedSwap);
        }
      }
    }

    return {
      version,
      preferences,
      plansByDate,
      swaps,
    };
  } catch {
    // Malformed JSON -> gracefully recover to safe defaults
    return createDefaultStoreData();
  }
}

function writeStoreData(data: NourishStoreData, userId?: string | null): void {
  const key = getNourishStorageKey(userId);
  const serialized = JSON.stringify(data);
  inMemoryFallback[key] = serialized;

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(key, serialized);
      window.dispatchEvent(new CustomEvent(NOURISH_EVENT, { detail: { key, userId } }));
      try {
        window.dispatchEvent(new StorageEvent("storage", { key }));
      } catch {
        /* ignore */
      }
    } catch {
      /* ignore storage quota errors */
    }
  }

  for (const listener of memoryListeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

/* ─── Preferences API ────────────────────────────────────────────────────── */

export function getPreferences(userId?: string | null): NourishPreferences {
  return readStoreData(userId).preferences;
}

export function setPreferences(
  preferences: NourishPreferences,
  userId?: string | null,
): NourishPreferences {
  const current = readStoreData(userId);
  const normalized = normalizeNourishPreferences(preferences);
  current.preferences = normalized;
  writeStoreData(current, userId);
  return normalized;
}

export function updatePreferences(
  partial: Partial<NourishPreferences>,
  userId?: string | null,
): NourishPreferences {
  const current = readStoreData(userId);
  const merged: NourishPreferences = {
    ...current.preferences,
    ...partial,
  };
  const normalized = normalizeNourishPreferences(merged);
  current.preferences = normalized;
  writeStoreData(current, userId);
  return normalized;
}

export function resetPreferences(userId?: string | null): void {
  const current = readStoreData(userId);
  current.preferences = { ...DEFAULT_NOURISH_PREFERENCES };
  writeStoreData(current, userId);
}

/* ─── Today's Plan API ───────────────────────────────────────────────────── */

export function getTodayPlan(
  dateKeyParam?: string,
  userId?: string | null,
): TodayNourishPlan | null {
  const dateKeyStr = dateKeyParam ?? todayKey();
  const current = readStoreData(userId);
  return current.plansByDate[dateKeyStr] ?? null;
}

export function setTodayPlan(plan: TodayNourishPlan | null, userId?: string | null): void {
  const current = readStoreData(userId);
  if (!plan) {
    const today = todayKey();
    delete current.plansByDate[today];
  } else {
    const normalized = normalizeTodayPlan(plan, plan.date);
    if (normalized) {
      current.plansByDate[normalized.date] = normalized;
    }
  }
  writeStoreData(current, userId);
}

export function updateMeal(
  mealType: MealType,
  meal: MealPlanItem | null,
  dateKeyParam?: string,
  userId?: string | null,
): TodayNourishPlan {
  const dateKeyStr = dateKeyParam ?? todayKey();
  const current = readStoreData(userId);
  const existingPlan = current.plansByDate[dateKeyStr] ?? {
    date: dateKeyStr,
    breakfast: null,
    lunch: null,
    snack: null,
    dinner: null,
  };

  const normalizedMeal = meal ? normalizeMealPlanItem(meal) : null;
  const updatedPlan: TodayNourishPlan = {
    ...existingPlan,
    [mealType]: normalizedMeal,
  };

  current.plansByDate[dateKeyStr] = updatedPlan;
  writeStoreData(current, userId);
  return updatedPlan;
}

export function clearTodayPlan(dateKeyParam?: string, userId?: string | null): void {
  const dateKeyStr = dateKeyParam ?? todayKey();
  const current = readStoreData(userId);
  delete current.plansByDate[dateKeyStr];
  writeStoreData(current, userId);
}

/* ─── Meal Swaps API ─────────────────────────────────────────────────────── */

export function recordMealSwap(
  swapInput: Omit<MealSwap, "id" | "swappedAt"> & { id?: string; swappedAt?: string },
  userId?: string | null,
): MealSwap {
  const current = readStoreData(userId);
  const id = swapInput.id?.trim() || `swap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const swappedAt = swapInput.swappedAt || new Date().toISOString();

  const swapToNormalize = {
    ...swapInput,
    id,
    swappedAt,
  };

  const normalizedSwap = normalizeMealSwap(swapToNormalize);
  if (!normalizedSwap) {
    throw new Error("Invalid meal swap payload provided to recordMealSwap.");
  }

  // 1. Append swap record
  current.swaps.push(normalizedSwap);

  // 2. Automatically apply replacement to the meal slot for that date
  const dateKeyStr = normalizedSwap.date;
  const existingPlan = current.plansByDate[dateKeyStr] ?? {
    date: dateKeyStr,
    breakfast: null,
    lunch: null,
    snack: null,
    dinner: null,
  };

  current.plansByDate[dateKeyStr] = {
    ...existingPlan,
    [normalizedSwap.mealType]: normalizedSwap.replacedWith,
  };

  writeStoreData(current, userId);
  return normalizedSwap;
}

export function getMealSwaps(dateKeyParam?: string, userId?: string | null): MealSwap[] {
  const current = readStoreData(userId);
  if (dateKeyParam) {
    return current.swaps.filter((s) => s.date === dateKeyParam);
  }
  return [...current.swaps];
}

export function clearMealSwaps(dateKeyParam?: string, userId?: string | null): void {
  const current = readStoreData(userId);
  if (dateKeyParam) {
    current.swaps = current.swaps.filter((s) => s.date !== dateKeyParam);
  } else {
    current.swaps = [];
  }
  writeStoreData(current, userId);
}

/* ─── Clear All Local Nourish Store Data ─────────────────────────────────── */

export function clearLocalNourish(userId?: string | null): void {
  const key = getNourishStorageKey(userId);
  delete inMemoryFallback[key];

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
      window.dispatchEvent(
        new CustomEvent(NOURISH_EVENT, { detail: { key, userId, cleared: true } }),
      );
      try {
        window.dispatchEvent(new StorageEvent("storage", { key }));
      } catch {
        /* ignore */
      }
    } catch {
      /* ignore */
    }
  }

  for (const listener of memoryListeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

/* ─── React Subscription & Custom Hooks ──────────────────────────────────── */

export function subscribeNourishStore(listener: () => void, userId?: string | null): () => void {
  memoryListeners.add(listener);

  let removeDomListeners: (() => void) | null = null;
  if (typeof window !== "undefined" && window.addEventListener) {
    const expectedKey = getNourishStorageKey(userId);
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent).detail as { key?: string } | undefined;
      if (!detail?.key || detail.key === expectedKey) {
        listener();
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === expectedKey) {
        listener();
      }
    };
    window.addEventListener(NOURISH_EVENT, onCustom);
    window.addEventListener("storage", onStorage);
    removeDomListeners = () => {
      window.removeEventListener(NOURISH_EVENT, onCustom);
      window.removeEventListener("storage", onStorage);
    };
  }

  return () => {
    memoryListeners.delete(listener);
    if (removeDomListeners) {
      removeDomListeners();
    }
  };
}

export function useNourishPreferences(
  userId?: string | null,
): [
  NourishPreferences,
  (
    updater: Partial<NourishPreferences> | ((prev: NourishPreferences) => NourishPreferences),
  ) => void,
] {
  const [preferences, setPreferencesState] = useState<NourishPreferences>(() =>
    getPreferences(userId),
  );

  useEffect(() => {
    setPreferencesState(getPreferences(userId));
    return subscribeNourishStore(() => {
      setPreferencesState(getPreferences(userId));
    }, userId);
  }, [userId]);

  const update = useCallback(
    (updater: Partial<NourishPreferences> | ((prev: NourishPreferences) => NourishPreferences)) => {
      if (typeof updater === "function") {
        const next = updater(getPreferences(userId));
        setPreferences(next, userId);
      } else {
        updatePreferences(updater, userId);
      }
    },
    [userId],
  );

  return [preferences, update];
}

export function useTodayNourishPlan(
  dateKeyParam?: string,
  userId?: string | null,
): [
  TodayNourishPlan | null,
  {
    setPlan: (plan: TodayNourishPlan | null) => void;
    updateMeal: (mealType: MealType, meal: MealPlanItem | null) => void;
    clearPlan: () => void;
  },
] {
  const dateKeyStr = dateKeyParam ?? todayKey();
  const [plan, setPlanState] = useState<TodayNourishPlan | null>(() =>
    getTodayPlan(dateKeyStr, userId),
  );

  useEffect(() => {
    setPlanState(getTodayPlan(dateKeyStr, userId));
    return subscribeNourishStore(() => {
      setPlanState(getTodayPlan(dateKeyStr, userId));
    }, userId);
  }, [dateKeyStr, userId]);

  const setPlan = useCallback(
    (nextPlan: TodayNourishPlan | null) => {
      setTodayPlan(nextPlan, userId);
    },
    [userId],
  );

  const updateMealSlot = useCallback(
    (mealType: MealType, meal: MealPlanItem | null) => {
      updateMeal(mealType, meal, dateKeyStr, userId);
    },
    [dateKeyStr, userId],
  );

  const clearPlan = useCallback(() => {
    clearTodayPlan(dateKeyStr, userId);
  }, [dateKeyStr, userId]);

  return [plan, { setPlan, updateMeal: updateMealSlot, clearPlan }];
}

export function useMealSwaps(
  dateKeyParam?: string,
  userId?: string | null,
): [
  MealSwap[],
  (swap: Omit<MealSwap, "id" | "swappedAt"> & { id?: string; swappedAt?: string }) => MealSwap,
] {
  const [swaps, setSwapsState] = useState<MealSwap[]>(() => getMealSwaps(dateKeyParam, userId));

  useEffect(() => {
    setSwapsState(getMealSwaps(dateKeyParam, userId));
    return subscribeNourishStore(() => {
      setSwapsState(getMealSwaps(dateKeyParam, userId));
    }, userId);
  }, [dateKeyParam, userId]);

  const record = useCallback(
    (swapInput: Omit<MealSwap, "id" | "swappedAt"> & { id?: string; swappedAt?: string }) => {
      return recordMealSwap(swapInput, userId);
    },
    [userId],
  );

  return [swaps, record];
}
