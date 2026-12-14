import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  getCurrentUserId,
  getCachedUserId,
  getLastKnownUserId,
  isNetworkError,
} from "@/lib/session";
import { reportSaveFailure, saveFailed, saveOk, type SaveResult } from "@/lib/save-feedback";
import { emitTelemetry, bucketSupabaseLatency, classifySupabaseFailure } from "@/lib/telemetry";
import { normalizeDateKeyToISO } from "@/lib/companion/context";
import type { Json } from "@/integrations/supabase/types";

/**
 * Milestone N1 & N10: Foundational Local-First Nourish Store with Cloud Persistence
 *
 * Core Principles:
 * 1. LOCAL-FIRST: Operates completely offline via localStorage with versioned schema ("bloom.nourish.v1").
 * 2. CLOUD SYNCHRONIZED: Backed by authenticated Supabase tables `nourish_preferences` and `nourish_plans`.
 * 3. PRIVACY-FIRST: Zero analytics, zero Gemini calls, zero auth tokens stored.
 * 4. HARD CONSTRAINT ISOLATION: Allergies are hard safety constraints strictly kept separate from avoided/disliked foods.
 * 5. SAFE DEFAULTS: No assumed dietary preference, no assumed cuisine, no generated plan until user requests.
 * 6. RESILIENT: Gracefully parses and recovers from corrupted or malformed localStorage data.
 * 7. NON-BLOCKING: All mutations return synchronously to the UI; cloud sync occurs in the background.
 * 8. UNSYNCED INTEGRITY: In-flight local changes are protected and never overwritten by stale cloud reads.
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

let isHydrating = false;
let pendingPreferenceSync = false;
const pendingPlanSyncs = new Set<string>();

export const PENDING_NOURISH_KEY = (userId: string) => `bloom.nourish.pending_sync.${userId}.v1`;

export type PendingNourishRecord = {
  preferences?: NourishPreferences;
  preferencesUpdatedAt?: number;
  plansByDate?: Record<string, TodayNourishPlan>;
  plansUpdatedAt?: Record<string, number>;
  updatedAt: number;
};

export function getPendingNourishRecord(userId: string): PendingNourishRecord | null {
  if (!userId) return null;
  let raw: string | null = null;
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      raw = window.localStorage.getItem(PENDING_NOURISH_KEY(userId));
    } catch {
      raw = inMemoryFallback[PENDING_NOURISH_KEY(userId)] ?? null;
    }
  } else {
    raw = inMemoryFallback[PENDING_NOURISH_KEY(userId)] ?? null;
  }
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingNourishRecord;
  } catch {
    return null;
  }
}

export function setPendingNourishRecord(userId: string, record: PendingNourishRecord): boolean {
  if (!userId) return false;
  const key = PENDING_NOURISH_KEY(userId);
  const serialized = JSON.stringify(record);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(key, serialized);
      inMemoryFallback[key] = serialized;
      return true;
    } catch (err) {
      console.error("Failed to persist pending nourish record to localStorage:", err);
      return false;
    }
  } else {
    inMemoryFallback[key] = serialized;
    return true;
  }
}

export function clearPendingNourish(userId: string): void {
  if (!userId) return;
  const key = PENDING_NOURISH_KEY(userId);
  delete inMemoryFallback[key];
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
    } catch {}
  }
}

export function recordPendingNourishPreferences(
  userId: string,
  prefs: NourishPreferences,
  timestamp = Date.now(),
): boolean {
  const current = getPendingNourishRecord(userId) ?? { updatedAt: timestamp };
  current.preferences = prefs;
  current.preferencesUpdatedAt = timestamp;
  current.updatedAt = timestamp;
  return setPendingNourishRecord(userId, current);
}

export function clearPendingNourishPreferences(userId: string, maxTimestamp?: number): void {
  const current = getPendingNourishRecord(userId);
  if (!current) return;
  if (
    maxTimestamp !== undefined &&
    current.preferencesUpdatedAt &&
    current.preferencesUpdatedAt > maxTimestamp
  ) {
    // A newer preference edit occurred while save was in flight — keep it pending!
    return;
  }
  delete current.preferences;
  delete current.preferencesUpdatedAt;
  if (!current.plansByDate || Object.keys(current.plansByDate).length === 0) {
    clearPendingNourish(userId);
  } else {
    current.updatedAt = Date.now();
    setPendingNourishRecord(userId, current);
  }
}

export function hasPendingNourishPreferences(userId: string): boolean {
  const rec = getPendingNourishRecord(userId);
  return Boolean(rec?.preferences);
}

export function recordPendingNourishPlan(
  userId: string,
  dateISO: string,
  plan: TodayNourishPlan,
  timestamp = Date.now(),
): boolean {
  const current = getPendingNourishRecord(userId) ?? { updatedAt: timestamp };
  if (!current.plansByDate) current.plansByDate = {};
  if (!current.plansUpdatedAt) current.plansUpdatedAt = {};
  current.plansByDate[dateISO] = plan;
  current.plansUpdatedAt[dateISO] = timestamp;
  current.updatedAt = timestamp;
  return setPendingNourishRecord(userId, current);
}

export function clearPendingNourishPlan(
  userId: string,
  dateISO: string,
  maxTimestamp?: number,
): void {
  const current = getPendingNourishRecord(userId);
  if (!current || !current.plansByDate) return;
  if (
    maxTimestamp !== undefined &&
    current.plansUpdatedAt?.[dateISO] &&
    current.plansUpdatedAt[dateISO] > maxTimestamp
  ) {
    // A newer plan edit occurred while save was in flight — keep it pending!
    return;
  }
  delete current.plansByDate[dateISO];
  if (current.plansUpdatedAt) delete current.plansUpdatedAt[dateISO];
  if (!current.preferences && Object.keys(current.plansByDate).length === 0) {
    clearPendingNourish(userId);
  } else {
    current.updatedAt = Date.now();
    setPendingNourishRecord(userId, current);
  }
}

export function hasPendingNourishPlan(userId: string, dateISO: string): boolean {
  const rec = getPendingNourishRecord(userId);
  return Boolean(rec?.plansByDate?.[dateISO]);
}

export function isHydrationInProgress(): boolean {
  return isHydrating;
}

/**
 * Determines if an un-owned legacy Nourish cache (created before userId tracking)
 * can be safely attributed to the current authenticated user.
 */
export function canSafelyAttributeLegacyNourish(targetUserId: string): boolean {
  if (!targetUserId) return false;
  const lastKnown = getLastKnownUserId();
  return !lastKnown || lastKnown === targetUserId;
}

/* ─── LocalStorage Low-Level Read / Write ────────────────────────────────── */

function readStoreData(userId?: string | null): NourishStoreData {
  const key = getNourishStorageKey(userId);
  let raw: string | null = null;

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      raw = inMemoryFallback[key] ?? null;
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

function writeStoreData(data: NourishStoreData, userId?: string | null): boolean {
  const key = getNourishStorageKey(userId);
  const serialized = JSON.stringify(data);

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(key, serialized);
      inMemoryFallback[key] = serialized;
      window.dispatchEvent(new CustomEvent(NOURISH_EVENT, { detail: { key, userId } }));
      try {
        window.dispatchEvent(new StorageEvent("storage", { key }));
      } catch {
        /* ignore */
      }
    } catch (err) {
      console.error("Failed to write nourish data to localStorage:", err);
      return false;
    }
  } else {
    inMemoryFallback[key] = serialized;
  }

  for (const listener of memoryListeners) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
  return true;
}

/* ─── Preferences API ────────────────────────────────────────────────────── */

export function getPreferences(userId?: string | null): NourishPreferences {
  return readStoreData(userId).preferences;
}

export function setPreferences(
  preferences: NourishPreferences,
  userId?: string | null,
): NourishPreferences {
  const previousStore = readStoreData(userId);
  const previousPreferences = previousStore.preferences;
  const current = readStoreData(userId);
  const normalized = normalizeNourishPreferences(preferences);
  current.preferences = normalized;
  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed(
      "error",
      "Storage quota exceeded. Unable to save nourish preferences.",
    );
    reportSaveFailure("nourish preferences", failure);
    return previousPreferences;
  }
  const resolvedUserId = userId || getCachedUserId() || getLastKnownUserId();
  if (resolvedUserId) {
    const recorded = recordPendingNourishPreferences(resolvedUserId, normalized);
    if (!recorded) {
      writeStoreData(previousStore, userId);
      const failure = saveFailed(
        "error",
        "Storage quota exceeded. Unable to queue nourish preferences.",
      );
      reportSaveFailure("nourish preferences", failure);
      return previousPreferences;
    }
  }
  void upsertNourishPreferencesToCloud(normalized, userId);
  return normalized;
}

export function updatePreferences(
  partial: Partial<NourishPreferences>,
  userId?: string | null,
): NourishPreferences {
  const previousStore = readStoreData(userId);
  const previousPreferences = previousStore.preferences;
  const current = readStoreData(userId);
  const merged: NourishPreferences = {
    ...current.preferences,
    ...partial,
  };
  const normalized = normalizeNourishPreferences(merged);
  current.preferences = normalized;
  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed(
      "error",
      "Storage quota exceeded. Unable to save nourish preferences.",
    );
    reportSaveFailure("nourish preferences", failure);
    return previousPreferences;
  }
  const resolvedUserId = userId || getCachedUserId() || getLastKnownUserId();
  if (resolvedUserId) {
    const recorded = recordPendingNourishPreferences(resolvedUserId, normalized);
    if (!recorded) {
      writeStoreData(previousStore, userId);
      const failure = saveFailed(
        "error",
        "Storage quota exceeded. Unable to queue nourish preferences.",
      );
      reportSaveFailure("nourish preferences", failure);
      return previousPreferences;
    }
  }
  void upsertNourishPreferencesToCloud(normalized, userId);
  return normalized;
}

export function resetPreferences(userId?: string | null): void {
  const current = readStoreData(userId);
  current.preferences = { ...DEFAULT_NOURISH_PREFERENCES };
  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed(
      "error",
      "Storage quota exceeded. Unable to reset nourish preferences.",
    );
    reportSaveFailure("nourish preferences", failure);
    return;
  }
  const resolvedUserId = userId || getCachedUserId() || getLastKnownUserId();
  if (resolvedUserId) {
    recordPendingNourishPreferences(resolvedUserId, current.preferences);
  }
  void upsertNourishPreferencesToCloud(current.preferences, userId);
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
    const written = writeStoreData(current, userId);
    if (!written) {
      const failure = saveFailed("error", "Storage quota exceeded. Unable to clear nourish plan.");
      reportSaveFailure("nourish plan", failure);
      return;
    }
    void deleteNourishPlanFromCloud(today, userId);
  } else {
    const normalized = normalizeTodayPlan(plan, plan.date);
    if (normalized) {
      current.plansByDate[normalized.date] = normalized;
      const written = writeStoreData(current, userId);
      if (!written) {
        const failure = saveFailed("error", "Storage quota exceeded. Unable to save nourish plan.");
        reportSaveFailure("nourish plan", failure);
        return;
      }
      void upsertNourishPlanToCloud(
        normalized,
        current.swaps.filter((s) => s.date === normalized.date),
        userId,
      );
    } else {
      writeStoreData(current, userId);
    }
  }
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
  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed("error", "Storage quota exceeded. Unable to update meal.");
    reportSaveFailure("nourish meal", failure);
    return existingPlan;
  }
  void upsertNourishPlanToCloud(
    updatedPlan,
    current.swaps.filter((s) => s.date === dateKeyStr),
    userId,
  );
  return updatedPlan;
}

export function clearTodayPlan(dateKeyParam?: string, userId?: string | null): void {
  const dateKeyStr = dateKeyParam ?? todayKey();
  const current = readStoreData(userId);
  delete current.plansByDate[dateKeyStr];
  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed("error", "Storage quota exceeded. Unable to clear nourish plan.");
    reportSaveFailure("nourish plan", failure);
    return;
  }
  void deleteNourishPlanFromCloud(dateKeyStr, userId);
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

  const updatedPlan: TodayNourishPlan = {
    ...existingPlan,
    [normalizedSwap.mealType]: normalizedSwap.replacedWith,
  };
  current.plansByDate[dateKeyStr] = updatedPlan;

  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed("error", "Storage quota exceeded. Unable to record meal swap.");
    reportSaveFailure("meal swap", failure);
    throw new Error("Storage quota exceeded. Unable to record meal swap.");
  }
  void upsertNourishPlanToCloud(
    updatedPlan,
    current.swaps.filter((s) => s.date === dateKeyStr),
    userId,
  );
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
  const written = writeStoreData(current, userId);
  if (!written) {
    const failure = saveFailed("error", "Storage quota exceeded. Unable to clear meal swaps.");
    reportSaveFailure("meal swap", failure);
    return;
  }
  if (dateKeyParam && current.plansByDate[dateKeyParam]) {
    void upsertNourishPlanToCloud(
      current.plansByDate[dateKeyParam],
      current.swaps.filter((s) => s.date === dateKeyParam),
      userId,
    );
  }
}

/* ─── Export & Archival API ──────────────────────────────────────────────── */

export type NourishPlanExport = TodayNourishPlan & {
  swaps: MealSwap[];
};

export type NourishExportData = {
  preferences: NourishPreferences;
  plans: {
    byDate: Record<string, NourishPlanExport>;
    history: NourishPlanExport[];
    swaps: MealSwap[];
  };
  swaps: MealSwap[];
};

/**
 * Returns all stored meal plans keyed by date for the given user.
 */
export function getAllStoredPlans(userId?: string | null): Record<string, TodayNourishPlan> {
  const current = readStoreData(userId);
  return { ...current.plansByDate };
}

/**
 * Returns complete, structured Nourish export data including preferences,
 * all saved meal plans across dates, and complete swap history.
 */
export function getNourishExportData(userId?: string | null): NourishExportData {
  const current = readStoreData(userId);
  const swaps = [...current.swaps];
  const byDate: Record<string, NourishPlanExport> = {};
  const history: NourishPlanExport[] = [];

  for (const [date, plan] of Object.entries(current.plansByDate)) {
    const daySwaps = swaps.filter((s) => s.date === date);
    const enrichedPlan: NourishPlanExport = {
      ...plan,
      swaps: daySwaps,
    };
    byDate[date] = enrichedPlan;
    history.push(enrichedPlan);
  }

  // Sort history by date descending
  history.sort((a, b) => b.date.localeCompare(a.date));

  return {
    preferences: { ...current.preferences },
    plans: {
      byDate,
      history,
      swaps,
    },
    swaps,
  };
}

/**
 * Retrieves complete cloud + local/pending Nourish preferences, meal plans (across all dates),
 * and meal swaps using deterministic bounded pagination. Throws on failure or account switch.
 */
export async function fetchAllNourishForExport(userId: string): Promise<NourishExportData> {
  const PAGE_SIZE = 100;

  const verifyUser = async () => {
    const cached = getCachedUserId();
    if (cached && cached !== userId) {
      throw new Error("Active user session changed during export nourish retrieval.");
    }
    const active = await getCurrentUserId();
    if (active && active !== userId) {
      throw new Error("Active user session changed during export nourish retrieval.");
    }
  };

  await verifyUser();

  // 1. Fetch preferences
  let prefQuery = supabase
    .from("nourish_preferences")
    .select(
      "dietary_preference, cuisines, liked_foods, avoided_foods, allergies, cooking_time, wellness_goal",
    )
    .eq("user_id", userId);

  if (typeof (prefQuery as unknown as { order?: unknown }).order === "function") {
    prefQuery = (
      prefQuery as unknown as { order: (col: string, opts: { ascending: boolean }) => typeof prefQuery }
    ).order("user_id", { ascending: true });
  }

  const { data: prefRows, error: prefError } = await prefQuery.limit(1);
  if (prefError) {
    throw new Error(`Failed to retrieve cloud nourish preferences for export: ${prefError.message}`);
  }

  // 2. Paginate all plans
  let cursorDate: string | null = null;
  const cloudPlanRows: Array<Record<string, unknown>> = [];
  let hasMore = true;

  while (hasMore) {
    await verifyUser();

    let planQuery = supabase
      .from("nourish_plans")
      .select("plan_date, breakfast, lunch, snack, dinner, swaps")
      .eq("user_id", userId);

    if (cursorDate) {
      planQuery = planQuery.lt("plan_date", cursorDate);
    }

    const { data, error } = await planQuery.order("plan_date", { ascending: false }).limit(PAGE_SIZE);
    if (error) {
      throw new Error(`Failed to retrieve cloud nourish plans for export: ${error.message}`);
    }

    if (!data || data.length === 0) {
      hasMore = false;
      break;
    }

    const validPlans = (data as Array<Record<string, unknown>>).filter(
      (r) => typeof r.plan_date === "string" && /^\d{4}-\d{1,2}-\d{1,2}/.test(r.plan_date),
    );

    if (validPlans.length === 0) {
      hasMore = false;
      break;
    }

    for (const row of validPlans) {
      cloudPlanRows.push(row);
    }

    if (data.length < PAGE_SIZE) {
      hasMore = false;
    } else {
      const lastDate = String(validPlans[validPlans.length - 1]?.plan_date ?? "");
      if (!lastDate || lastDate === cursorDate) {
        hasMore = false;
      } else {
        cursorDate = lastDate;
      }
    }
  }

  await verifyUser();

  const localStore = readStoreData(userId);
  const pending = getPendingNourishRecord(userId);

  // Merge preferences: pending > cloud > local cache
  let resolvedPreferences = { ...localStore.preferences };
  const prefCandidates = Array.isArray(prefRows) ? (prefRows as Array<Record<string, unknown>>) : [];
  const validPrefRow = prefCandidates.find(
    (r) => r && ("dietary_preference" in r || "cuisines" in r || "allergies" in r),
  );
  if (validPrefRow) {
    resolvedPreferences = normalizeNourishPreferences({
      dietaryPreference: validPrefRow.dietary_preference,
      cuisines: validPrefRow.cuisines,
      likedFoods: validPrefRow.liked_foods,
      avoidedFoods: validPrefRow.avoided_foods,
      allergies: validPrefRow.allergies,
      cookingTime: validPrefRow.cooking_time,
      wellnessGoal: validPrefRow.wellness_goal,
    });
  }
  if (pending?.preferences) {
    resolvedPreferences = { ...pending.preferences };
  }

  // Merge plans & swaps without duplicates
  const mergedPlansByDate: Record<string, TodayNourishPlan> = { ...localStore.plansByDate };
  const swapById = new Map<string, MealSwap>();

  for (const s of localStore.swaps) {
    swapById.set(s.id, s);
  }

  for (const row of cloudPlanRows) {
    const rowDateISO = String(row.plan_date);
    const normalizedPlan = normalizeTodayPlan(
      {
        date: rowDateISO,
        breakfast: row.breakfast,
        lunch: row.lunch,
        snack: row.snack,
        dinner: row.dinner,
      },
      rowDateISO,
    );
    if (normalizedPlan) {
      mergedPlansByDate[rowDateISO] = normalizedPlan;
    }

    if (Array.isArray(row.swaps)) {
      for (const rawSwap of row.swaps) {
        const normalizedSwap = normalizeMealSwap(rawSwap);
        if (normalizedSwap && !swapById.has(normalizedSwap.id)) {
          swapById.set(normalizedSwap.id, normalizedSwap);
        }
      }
    }
  }

  // Pending plan updates take precedence over cloud/cached plans for that date
  if (pending?.plansByDate) {
    for (const [dateISO, pendingPlan] of Object.entries(pending.plansByDate)) {
      mergedPlansByDate[dateISO] = pendingPlan;
    }
  }

  const swaps = Array.from(swapById.values());
  const byDate: Record<string, NourishPlanExport> = {};
  const history: NourishPlanExport[] = [];

  for (const [date, plan] of Object.entries(mergedPlansByDate)) {
    const daySwaps = swaps.filter((s) => s.date === date);
    const enrichedPlan: NourishPlanExport = {
      ...plan,
      swaps: daySwaps,
    };
    byDate[date] = enrichedPlan;
    history.push(enrichedPlan);
  }

  history.sort((a, b) => b.date.localeCompare(a.date));

  return {
    preferences: resolvedPreferences,
    plans: {
      byDate,
      history,
      swaps,
    },
    swaps,
  };
}

/* ─── Cloud Persistence & Synchronization ────────────────────────────────── */

export async function upsertNourishPreferencesToCloud(
  preferences?: NourishPreferences,
  targetUserId?: string | null,
): Promise<SaveResult> {
  const activeUserId = (await getCurrentUserId()) || getCachedUserId();
  if (!activeUserId) {
    return saveFailed("auth", "Authentication required");
  }
  if (targetUserId && targetUserId !== activeUserId) {
    return saveFailed("auth", "User session changed during sync");
  }
  const userId = targetUserId || activeUserId;

  const prefs = preferences ? normalizeNourishPreferences(preferences) : getPreferences(userId);
  pendingPreferenceSync = true;
  const timestamp = Date.now();
  const recorded = recordPendingNourishPreferences(userId, prefs, timestamp);
  if (!recorded) {
    pendingPreferenceSync = false;
    return saveFailed("error", "Storage quota exceeded. Unable to save nourish preferences.");
  }
  const startTime = Date.now();

  try {
    const { error } = await supabase.from("nourish_preferences").upsert(
      {
        user_id: userId,
        dietary_preference: prefs.dietaryPreference,
        cuisines: prefs.cuisines,
        liked_foods: prefs.likedFoods,
        avoided_foods: prefs.avoidedFoods,
        allergies: prefs.allergies,
        cooking_time: prefs.cookingTime,
        wellness_goal: prefs.wellnessGoal,
      },
      { onConflict: "user_id" },
    );

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "nourish_preferences",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    clearPendingNourishPreferences(userId, timestamp);

    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_preferences",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (err) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(err);
    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_preferences",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(err),
    });
    return isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", err instanceof Error ? err.message : "Unknown error");
  } finally {
    pendingPreferenceSync = false;
  }
}

export async function upsertNourishPlanToCloud(
  plan: TodayNourishPlan,
  swaps: MealSwap[] = [],
  targetUserId?: string | null,
): Promise<SaveResult> {
  const activeUserId = (await getCurrentUserId()) || getCachedUserId();
  if (!activeUserId) {
    return saveFailed("auth", "Authentication required");
  }
  if (targetUserId && targetUserId !== activeUserId) {
    return saveFailed("auth", "User session changed during sync");
  }
  const userId = targetUserId || activeUserId;

  const normalizedPlan = normalizeTodayPlan(plan, plan.date);
  if (!normalizedPlan) {
    return saveFailed("error", "Invalid plan payload");
  }

  const dateISO = normalizeDateKeyToISO(normalizedPlan.date);
  if (!dateISO) {
    return saveFailed("error", "Invalid plan date");
  }
  pendingPlanSyncs.add(dateISO);
  const timestamp = Date.now();
  const recorded = recordPendingNourishPlan(userId, dateISO, normalizedPlan, timestamp);
  if (!recorded) {
    pendingPlanSyncs.delete(dateISO);
    return saveFailed("error", "Storage quota exceeded. Unable to save meal plan.");
  }
  const startTime = Date.now();

  try {
    const { error } = await supabase.from("nourish_plans").upsert(
      {
        user_id: userId,
        plan_date: dateISO,
        breakfast: (normalizedPlan.breakfast as unknown as Json) ?? null,
        lunch: (normalizedPlan.lunch as unknown as Json) ?? null,
        snack: (normalizedPlan.snack as unknown as Json) ?? null,
        dinner: (normalizedPlan.dinner as unknown as Json) ?? null,
        swaps: swaps.map((s) => normalizeMealSwap(s)).filter(Boolean) as unknown as Json,
      },
      { onConflict: "user_id,plan_date" },
    );

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "nourish_plans",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    clearPendingNourishPlan(userId, dateISO, timestamp);

    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_plans",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (err) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(err);
    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_plans",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(err),
    });
    return isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", err instanceof Error ? err.message : "Unknown error");
  } finally {
    pendingPlanSyncs.delete(dateISO);
  }
}

export async function deleteNourishPlanFromCloud(
  dateKeyParam?: string,
  targetUserId?: string | null,
): Promise<SaveResult> {
  const userId = targetUserId || (await getCurrentUserId()) || getCachedUserId();
  if (!userId) {
    return saveFailed("auth", "Authentication required");
  }

  const rawDate = dateKeyParam ?? todayKey();
  const dateISO = normalizeDateKeyToISO(rawDate);
  if (!dateISO) {
    return saveFailed("error", "Invalid plan date");
  }
  pendingPlanSyncs.add(dateISO);
  clearPendingNourishPlan(userId, dateISO);
  const startTime = Date.now();

  try {
    const { error } = await supabase
      .from("nourish_plans")
      .delete()
      .eq("user_id", userId)
      .eq("plan_date", dateISO);

    const durationMs = Date.now() - startTime;
    const latencyBucket = bucketSupabaseLatency(durationMs);

    if (error) {
      const isOfflineStatus = isNetworkError(error);
      emitTelemetry({
        event: "supabase_sync",
        operation: "nourish_plans",
        action: "write",
        status: isOfflineStatus ? "offline" : "failure",
        latencyBucket,
        failureCategory: classifySupabaseFailure(error),
      });
      return isOfflineStatus
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_plans",
      action: "write",
      status: "success",
      latencyBucket,
    });
    return saveOk;
  } catch (err) {
    const durationMs = Date.now() - startTime;
    const isOfflineStatus = isNetworkError(err);
    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_plans",
      action: "write",
      status: isOfflineStatus ? "offline" : "failure",
      latencyBucket: bucketSupabaseLatency(durationMs),
      failureCategory: classifySupabaseFailure(err),
    });
    return isOfflineStatus
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", err instanceof Error ? err.message : "Unknown error");
  } finally {
    pendingPlanSyncs.delete(dateISO);
  }
}

let isSyncingNourish = false;

/**
 * Asynchronously synchronizes any pending local Nourish preferences or plans to Supabase.
 * Single-flight protected and race-safe.
 */
export async function syncPendingNourishToCloud(targetUserId?: string): Promise<SaveResult> {
  if (isSyncingNourish) return saveOk;
  isSyncingNourish = true;
  try {
    const userId = targetUserId || (await getCurrentUserId()) || getCachedUserId();
    if (!userId) return saveOk;

    // In-flight race guard
    const activeId = await getCurrentUserId();
    if (activeId !== userId) return saveOk;

    const pending = getPendingNourishRecord(userId);
    if (!pending) return saveOk;

    let lastResult: SaveResult = saveOk;

    // Sync preferences
    if (pending.preferences) {
      lastResult = await upsertNourishPreferencesToCloud(pending.preferences, userId);
    }

    // Sync pending plans
    if (pending.plansByDate) {
      for (const [dateISO, plan] of Object.entries(pending.plansByDate)) {
        const currentActive = await getCurrentUserId();
        if (currentActive !== userId) break;

        const store = readStoreData(userId);
        const swapsForDate = store.swaps.filter((s) => s.date === dateISO);
        const planResult = await upsertNourishPlanToCloud(plan, swapsForDate, userId);
        if (!planResult.ok) {
          lastResult = planResult;
        }
      }
    }

    return lastResult;
  } finally {
    isSyncingNourish = false;
  }
}

export async function hydrateNourishFromCloud(): Promise<void> {
  const userId = await getCurrentUserId();
  if (!userId) return;
  if (isHydrating) return;
  isHydrating = true;
  const startTime = Date.now();

  try {
    // 1. Fetch preferences
    const { data: prefRow, error: prefError } = await supabase
      .from("nourish_preferences")
      .select(
        "dietary_preference, cuisines, liked_foods, avoided_foods, allergies, cooking_time, wellness_goal",
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (prefError) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "nourish_preferences",
        action: "read",
        status: isNetworkError(prefError) ? "offline" : "failure",
        latencyBucket: bucketSupabaseLatency(Date.now() - startTime),
        failureCategory: classifySupabaseFailure(prefError),
      });
      return;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_preferences",
      action: "read",
      status: "success",
      latencyBucket: bucketSupabaseLatency(Date.now() - startTime),
    });

    // 2. Fetch plans (recent 14 days)
    const now = new Date();
    const fourteenDaysAgo = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 14,
      12,
      0,
      0,
    );
    const fourteenDaysAgoISO = `${fourteenDaysAgo.getFullYear()}-${String(fourteenDaysAgo.getMonth() + 1).padStart(2, "0")}-${String(fourteenDaysAgo.getDate()).padStart(2, "0")}`;

    const { data: planRows, error: planError } = await supabase
      .from("nourish_plans")
      .select("plan_date, breakfast, lunch, snack, dinner, swaps")
      .eq("user_id", userId)
      .gte("plan_date", fourteenDaysAgoISO)
      .order("plan_date", { ascending: false });

    if (planError) {
      emitTelemetry({
        event: "supabase_sync",
        operation: "nourish_plans",
        action: "read",
        status: isNetworkError(planError) ? "offline" : "failure",
        latencyBucket: bucketSupabaseLatency(Date.now() - startTime),
        failureCategory: classifySupabaseFailure(planError),
      });
      return;
    }

    emitTelemetry({
      event: "supabase_sync",
      operation: "nourish_plans",
      action: "read",
      status: "success",
      latencyBucket: bucketSupabaseLatency(Date.now() - startTime),
    });

    // In-flight race guard: ensure current user still matches the fetched user
    const currentId = await getCurrentUserId();
    if (currentId !== userId) return;

    const currentStore = readStoreData(userId);

    // Merge preferences:
    const isPrefPending = pendingPreferenceSync || hasPendingNourishPreferences(userId);
    if (isPrefPending) {
      void syncPendingNourishToCloud(userId);
    } else if (prefRow) {
      currentStore.preferences = normalizeNourishPreferences({
        dietaryPreference: prefRow.dietary_preference,
        cuisines: prefRow.cuisines,
        likedFoods: prefRow.liked_foods,
        avoidedFoods: prefRow.avoided_foods,
        allergies: prefRow.allergies,
        cookingTime: prefRow.cooking_time,
        wellnessGoal: prefRow.wellness_goal,
      });
    }

    // Merge plans:
    if (planRows && Array.isArray(planRows)) {
      for (const row of planRows) {
        const rowDateISO = row.plan_date;
        if (pendingPlanSyncs.has(rowDateISO) || hasPendingNourishPlan(userId, rowDateISO)) {
          void syncPendingNourishToCloud(userId);
          continue;
        }

        const normalizedPlan = normalizeTodayPlan(
          {
            date: rowDateISO,
            breakfast: row.breakfast,
            lunch: row.lunch,
            snack: row.snack,
            dinner: row.dinner,
          },
          rowDateISO,
        );

        if (normalizedPlan) {
          currentStore.plansByDate[rowDateISO] = normalizedPlan;
        }

        if (Array.isArray(row.swaps)) {
          for (const s of row.swaps) {
            const normalizedSwap = normalizeMealSwap(s);
            if (
              normalizedSwap &&
              !currentStore.swaps.some((existing) => existing.id === normalizedSwap.id)
            ) {
              currentStore.swaps.push(normalizedSwap);
            }
          }
        }
      }
    }

    writeStoreData(currentStore, userId);
  } catch (err) {
    console.error("[Nourish] Failed cloud hydration:", err);
  } finally {
    isHydrating = false;
  }
}

/* ─── Clear All Local Nourish Store Data ─────────────────────────────────── */

export function clearLocalNourish(userId?: string | null): void {
  pendingPreferenceSync = false;
  pendingPlanSyncs.clear();
  // Note: Account-scoped pending outbox (bloom.nourish.pending_sync.*) is preserved
  // so unsynced preferences/plans synchronize when the user logs back in.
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
