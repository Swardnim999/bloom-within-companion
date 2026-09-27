import { createFileRoute, useNavigate, Outlet, useChildMatches } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion, AnimatePresence } from "motion/react";
import React, { useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  Clock,
  Flame,
  Heart,
  Moon,
  Salad,
  SlidersHorizontal,
  Sparkles,
  Sun,
  UtensilsCrossed,
  RotateCcw,
  X,
} from "lucide-react";
import {
  useTodayNourishPlan,
  useNourishPreferences,
  getPreferences,
  clearTodayPlan,
  recordMealSwap,
  todayKey,
  type MealType,
  type MealPlanItem,
  type MealNutrition,
  type NourishPreferences,
  type DietaryPreference,
  type CuisinePreference,
  type CookingTimePreference,
  type NourishWellnessGoal,
  type TodayNourishPlan,
} from "@/lib/nourish/nourish-store";
import { generateTodayNourishPlan, getSwapCandidates } from "@/lib/nourish/meal-generator";
import { consumeNourishHandoff, peekNourishHandoff } from "@/lib/companion/nourish-handoff";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/nourish")({
  component: NourishScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="nourish" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — Today's Nourish Plan" },
      {
        name: "description",
        content:
          "A gentle plan for today. Peaceful, whole-body nourishment tailored to your rhythm.",
      },
    ],
  }),
});

const fadeUp = {
  hidden: { opacity: 0, y: 12 },
  show: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: 0.04 * i, duration: 0.5, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

/* ─── Local Date Formatting ──────────────────────────────────────────────── */

export const formatLocalPlanDate = (key: string): string => {
  const parts = key.split("-").map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    const [year, month, day] = parts;
    const localDate = new Date(year, month - 1, day);
    return localDate.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  }
  return new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
};

/* ─── Meal Slots Metadata ────────────────────────────────────────────────── */

export interface MealSlotDefinition {
  type: MealType;
  label: string;
  emptyTitle: string;
  emptySubtitle: string;
  icon: React.ReactNode;
}

export const MEAL_SLOT_DEFINITIONS: ReadonlyArray<MealSlotDefinition> = [
  {
    type: "breakfast",
    label: "Breakfast",
    emptyTitle: "Your morning meal will appear here.",
    emptySubtitle: "Your plan is ready to be created when you're ready.",
    icon: <Sun className="h-4 w-4 text-petal" strokeWidth={1.8} />,
  },
  {
    type: "lunch",
    label: "Lunch",
    emptyTitle: "Your midday meal will appear here.",
    emptySubtitle: "A nourishing pause in the middle of your day.",
    icon: <Salad className="h-4 w-4 text-petal" strokeWidth={1.8} />,
  },
  {
    type: "snack",
    label: "Snack",
    emptyTitle: "Your mindful bite will appear here.",
    emptySubtitle: "A gentle pick-me-up whenever you need.",
    icon: <Sparkles className="h-4 w-4 text-petal" strokeWidth={1.8} />,
  },
  {
    type: "dinner",
    label: "Dinner",
    emptyTitle: "Your evening meal will appear here.",
    emptySubtitle: "A comforting close to your evening.",
    icon: <Moon className="h-4 w-4 text-petal" strokeWidth={1.8} />,
  },
] as const;

/* ─── Preferences Summary Formatter ──────────────────────────────────────── */

const DIET_TITLES: Record<DietaryPreference, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  eggetarian: "Eggetarian",
  non_vegetarian: "Non-vegetarian",
};

const CUISINE_TITLES: Record<CuisinePreference, string> = {
  indian: "Indian",
  south_indian: "South Indian",
  north_indian: "North Indian",
  continental: "Continental",
  asian: "Asian",
  other: "Other",
};

const COOKING_TITLES: Record<CookingTimePreference, string> = {
  quick: "Quick meals",
  normal: "15–30 min",
  unhurried: "30+ min",
};

const WELLNESS_TITLES: Record<NourishWellnessGoal, string> = {
  balanced_eating: "Balanced eating",
  more_energy: "More energy",
  fitness_support: "Support fitness",
  regular_meals: "Regular meals",
  healthier_choices: "Healthier choices",
  general_wellness: "General wellness",
};

export const getPreferencesSummary = (preferences: NourishPreferences): string[] => {
  const parts: string[] = [];

  if (preferences.dietaryPreference && DIET_TITLES[preferences.dietaryPreference]) {
    parts.push(DIET_TITLES[preferences.dietaryPreference]);
  }

  if (preferences.cuisines && preferences.cuisines.length > 0) {
    const cuisineNames = preferences.cuisines
      .map((c) => CUISINE_TITLES[c] || c)
      .slice(0, 3)
      .join(", ");
    parts.push(cuisineNames);
  }

  if (preferences.cookingTime && COOKING_TITLES[preferences.cookingTime]) {
    parts.push(COOKING_TITLES[preferences.cookingTime]);
  }

  if (preferences.wellnessGoal && WELLNESS_TITLES[preferences.wellnessGoal]) {
    parts.push(WELLNESS_TITLES[preferences.wellnessGoal]);
  }

  return parts;
};

/* ─── Populated & Empty Meal Card Component ──────────────────────────────── */

export function MealCard({
  slot,
  meal,
  onSwap,
}: {
  slot: MealSlotDefinition;
  meal: MealPlanItem | null;
  onSwap?: (mealType: MealType) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showNutritionDetails, setShowNutritionDetails] = useState(false);

  if (!meal) {
    return (
      <article
        aria-labelledby={`empty-slot-${slot.type}`}
        className="glass shadow-soft relative rounded-3xl border border-dashed border-white/50 p-5 transition-all dark:border-white/10"
      >
        <div className="flex items-center gap-2.5">
          <div className="glass flex h-7 w-7 items-center justify-center rounded-xl shadow-soft">
            {slot.icon}
          </div>
          <h3
            id={`empty-slot-${slot.type}`}
            className="font-display text-sm font-medium uppercase tracking-[0.18em] text-muted-foreground"
          >
            {slot.label}
          </h3>
        </div>
        <p className="mt-3 text-sm font-medium text-foreground/85">{slot.emptyTitle}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground/75">
          {slot.emptySubtitle}
        </p>
      </article>
    );
  }

  const ingredientsCount = meal.ingredients ? meal.ingredients.length : 0;
  const isLongList = ingredientsCount > 4;
  const visibleIngredients =
    isLongList && !expanded ? meal.ingredients.slice(0, 4) : meal.ingredients || [];

  return (
    <article
      aria-labelledby={`meal-slot-${slot.type}`}
      className="glass shadow-soft relative rounded-3xl border border-white/40 p-5 transition-all dark:border-white/10"
    >
      {/* Slot Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="glass flex h-7 w-7 items-center justify-center rounded-xl shadow-soft">
            {slot.icon}
          </div>
          <h3
            id={`meal-slot-${slot.type}`}
            className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-petal"
          >
            {slot.label}
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {/* Preparation Time (rendered only when provided) */}
          {typeof meal.preparationTimeMinutes === "number" && meal.preparationTimeMinutes > 0 && (
            <div
              className="glass flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-xs"
              aria-label={`Preparation time: ${meal.preparationTimeMinutes} minutes`}
            >
              <Clock className="h-3 w-3 text-petal" strokeWidth={1.8} />
              <span>{meal.preparationTimeMinutes} min</span>
            </div>
          )}

          {/* Swap meal action */}
          {onSwap && (
            <button
              type="button"
              onClick={() => onSwap(slot.type)}
              className="glass flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition hover:text-foreground hover:bg-white/60 active:scale-95 dark:hover:bg-white/10"
              aria-label={`Swap ${slot.label.toLowerCase()}`}
            >
              <RotateCcw className="h-3 w-3 text-petal" strokeWidth={1.8} />
              <span>Swap</span>
            </button>
          )}
        </div>
      </div>

      {/* Meal Name & Description */}
      <div className="mt-3.5">
        <h4 className="font-display text-lg font-medium leading-snug text-foreground">
          {meal.name}
        </h4>
        {meal.description && (
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{meal.description}</p>
        )}
      </div>

      {/* Compact Nutrition Summary & Expandable Details */}
      {meal.nutrition && (
        <div className="mt-3 rounded-2xl bg-white/40 p-2.5 dark:bg-white/5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-foreground/85">
              <span className="inline-flex items-center gap-1 text-peach">
                <Flame className="h-3.5 w-3.5 text-peach" strokeWidth={1.8} aria-hidden="true" />
                <span>{meal.nutrition.calories} kcal</span>
              </span>
              <span className="text-muted-foreground/40" aria-hidden="true">
                ·
              </span>
              <span className="text-muted-foreground">{meal.nutrition.proteinGrams}g protein</span>
            </div>
            <button
              type="button"
              onClick={() => setShowNutritionDetails(!showNutritionDetails)}
              className="flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground/80 transition hover:text-foreground active:scale-95"
              aria-expanded={showNutritionDetails}
              aria-label={`${showNutritionDetails ? "Hide" : "Show"} nutrition details for ${meal.name}`}
            >
              <span>{showNutritionDetails ? "Less" : "Details"}</span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform duration-200",
                  showNutritionDetails && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>
          </div>

          {showNutritionDetails && (
            <div className="mt-2 border-t border-border/30 pt-2 text-[11px]">
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-muted-foreground sm:grid-cols-4">
                <div>
                  <span className="text-muted-foreground/70">Protein: </span>
                  <span className="font-medium text-foreground/90">
                    {meal.nutrition.proteinGrams}g
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground/70">Carbs: </span>
                  <span className="font-medium text-foreground/90">
                    {meal.nutrition.carbohydratesGrams}g
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground/70">Fat: </span>
                  <span className="font-medium text-foreground/90">{meal.nutrition.fatGrams}g</span>
                </div>
                <div>
                  <span className="text-muted-foreground/70">Fiber: </span>
                  <span className="font-medium text-foreground/90">
                    {meal.nutrition.fiberGrams}g
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ingredients */}
      {ingredientsCount > 0 && (
        <div className="mt-3.5 rounded-2xl bg-white/30 p-3 dark:bg-white/5">
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
            Ingredients
          </span>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground/85">
            {visibleIngredients.map((item, idx) => (
              <span key={`${item}-${idx}`} className="inline-flex items-center">
                <span>{item}</span>
                {idx < visibleIngredients.length - 1 && (
                  <span className="ml-2 text-muted-foreground/40">·</span>
                )}
              </span>
            ))}

            {isLongList && (
              <button
                type="button"
                onClick={() => setExpanded(!expanded)}
                className="ml-1 text-[11px] font-medium text-petal transition hover:underline active:scale-95"
                aria-expanded={expanded}
              >
                {expanded ? "Show less" : `+${ingredientsCount - 4} more`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tags (rendered only when provided) */}
      {Array.isArray(meal.tags) && meal.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Meal tags">
          {meal.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-petal/10 px-2.5 py-0.5 text-[10px] font-medium text-petal dark:bg-petal/15"
            >
              {tag}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}

/* ─── Preferences Connection Banner ──────────────────────────────────────── */

export function PreferencesBanner({
  preferences,
  onNavigatePreferences,
}: {
  preferences: NourishPreferences;
  onNavigatePreferences?: () => void;
}) {
  const summaryParts = getPreferencesSummary(preferences);
  const hasPreferences = summaryParts.length > 0;

  return (
    <section
      aria-label="Your Nourish preferences"
      className="glass shadow-soft rounded-3xl border border-white/40 p-4 transition-all dark:border-white/10 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Heart className="h-3.5 w-3.5 text-petal" strokeWidth={1.8} />
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-foreground/90">
              {hasPreferences ? "Your Nourish preferences" : "Personalize your nourishment"}
            </h2>
          </div>

          <p className="mt-1.5 truncate text-xs text-muted-foreground">
            {hasPreferences
              ? summaryParts.join(" · ")
              : "Set your dietary rhythm, favorite cuisines, and cooking pace."}
          </p>
        </div>

        <button
          type="button"
          onClick={onNavigatePreferences}
          className="glass flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-petal shadow-xs transition hover:text-foreground active:scale-95"
          aria-label={hasPreferences ? "Edit Nourish preferences" : "Set Nourish preferences"}
        >
          <span>{hasPreferences ? "Edit" : "Set"}</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}

/* ─── Daily Nutrition Summary Calculation & Component ────────────────────── */

export function calculateDailyNutrition(plan: TodayNourishPlan | null): {
  calories: number;
  proteinGrams: number;
  carbohydratesGrams: number;
  fatGrams: number;
  fiberGrams: number;
  populatedCount: number;
} | null {
  if (!plan) return null;
  const meals = [plan.breakfast, plan.lunch, plan.snack, plan.dinner].filter(
    (m): m is NonNullable<typeof m> => m !== null,
  );
  if (meals.length === 0) return null;

  const mealsWithNutrition = meals.filter((m) => m.nutrition !== undefined);
  if (mealsWithNutrition.length === 0) return null;

  return mealsWithNutrition.reduce(
    (acc, m) => {
      if (m.nutrition) {
        acc.calories += m.nutrition.calories;
        acc.proteinGrams += m.nutrition.proteinGrams;
        acc.carbohydratesGrams += m.nutrition.carbohydratesGrams;
        acc.fatGrams += m.nutrition.fatGrams;
        acc.fiberGrams += m.nutrition.fiberGrams;
        acc.populatedCount += 1;
      }
      return acc;
    },
    {
      calories: 0,
      proteinGrams: 0,
      carbohydratesGrams: 0,
      fatGrams: 0,
      fiberGrams: 0,
      populatedCount: 0,
    },
  );
}

export function DailyNutritionSummary({ plan }: { plan: TodayNourishPlan | null }) {
  const summary = calculateDailyNutrition(plan);
  if (!summary || summary.populatedCount === 0) return null;

  return (
    <section
      aria-label="Today's nourishment summary"
      className="glass shadow-soft mt-3 rounded-3xl border border-white/40 p-4 transition-all dark:border-white/10"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Salad className="h-4 w-4 text-petal" strokeWidth={1.8} aria-hidden="true" />
          <h3 className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-foreground/90">
            Today's nourishment
          </h3>
        </div>
        <div className="text-right">
          <span className="text-sm font-medium text-foreground">~{summary.calories} kcal</span>
          <span className="ml-1.5 text-xs text-muted-foreground">
            · {summary.proteinGrams}g protein
          </span>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground/75">
        Nutrition values are estimates and may vary with ingredients and portion sizes.
      </p>
    </section>
  );
}

/* ─── Milestone N5: Meal Swap Sheet Component ────────────────────────────── */

export function MealSwapSheet({
  isOpen,
  mealType,
  currentPlan,
  preferences,
  onSelectCandidate,
  onClose,
}: {
  isOpen: boolean;
  mealType: MealType | null;
  currentPlan: TodayNourishPlan | null;
  preferences: NourishPreferences;
  onSelectCandidate: (candidate: MealPlanItem) => void;
  onClose: () => void;
}) {
  if (!isOpen || !mealType) return null;

  const candidates = getSwapCandidates(mealType, currentPlan, preferences);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-swap-sheet-title"
      aria-describedby="meal-swap-sheet-subtitle"
      className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/20 px-3 pb-3 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass shadow-float relative flex max-h-[85vh] w-full max-w-md flex-col rounded-3xl border border-white/50 p-5 backdrop-blur-xl dark:border-white/10 sm:p-6"
      >
        {/* Header */}
        <div className="flex items-start justify-between pb-3 border-b border-border/20">
          <div>
            <h3
              id="meal-swap-sheet-title"
              className="font-display text-lg font-medium capitalize text-foreground"
            >
              Swap your {mealType}
            </h3>
            <p id="meal-swap-sheet-subtitle" className="mt-0.5 text-xs text-muted-foreground">
              Choose something that feels right today.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="glass flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground active:scale-95"
            aria-label="Close meal swap"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        {/* Candidate Alternatives List */}
        <div className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1">
          {candidates.length > 0 ? (
            candidates.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                onClick={() => onSelectCandidate(candidate)}
                className="glass shadow-soft group w-full rounded-2xl border border-white/50 p-3.5 text-left transition-all hover:border-petal/40 hover:bg-white/60 active:scale-[0.99] dark:border-white/10 dark:hover:bg-white/10"
                aria-label={`Select ${candidate.name} as replacement`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-display text-sm font-medium text-foreground transition group-hover:text-petal">
                    {candidate.name}
                  </h4>
                  {candidate.nutrition && (
                    <span className="shrink-0 text-xs font-medium text-peach">
                      ~{candidate.nutrition.calories} kcal
                    </span>
                  )}
                </div>

                {candidate.description && (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground line-clamp-2">
                    {candidate.description}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 text-muted-foreground/80">
                    {typeof candidate.preparationTimeMinutes === "number" && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-petal" strokeWidth={1.8} />
                        <span>{candidate.preparationTimeMinutes} min</span>
                      </span>
                    )}
                    {candidate.nutrition && (
                      <>
                        <span className="text-muted-foreground/40">·</span>
                        <span>{candidate.nutrition.proteinGrams}g protein</span>
                      </>
                    )}
                  </div>

                  {Array.isArray(candidate.tags) && candidate.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {candidate.tags.slice(0, 2).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-petal/10 px-2 py-0.5 text-[9px] font-medium text-petal dark:bg-petal/15"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            ))
          ) : (
            <div className="py-8 text-center" role="status">
              <Salad className="mx-auto h-8 w-8 text-petal/60" strokeWidth={1.5} />
              <p className="mt-3 text-sm font-medium text-foreground/85">
                No other safe options are available for this meal right now.
              </p>
              <p className="mt-1 text-xs text-muted-foreground/75">
                Your dietary preferences or configured allergens gently limit alternative choices.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Main Nourish View Component ────────────────────────────────────────── */

export interface NourishViewProps {
  userId?: string | null;
  dateKey?: string;
  initialSwapSlot?: MealType | null;
  onNavigateBack?: () => void;
  onNavigatePreferences?: () => void;
  onCreatePlan?: () => void;
  onResetPlan?: () => void;
  onSwapMeal?: (mealType: MealType, candidate: MealPlanItem) => void;
}

export function NourishView({
  userId = null,
  dateKey: dateKeyProp,
  initialSwapSlot = null,
  onNavigateBack,
  onNavigatePreferences,
  onCreatePlan,
  onResetPlan,
  onSwapMeal,
}: NourishViewProps) {
  const effectiveDateKey = dateKeyProp ?? todayKey();
  const [plan, { setPlan, clearPlan }] = useTodayNourishPlan(effectiveDateKey, userId);
  const [preferences] = useNourishPreferences(userId);
  const displayDate = formatLocalPlanDate(effectiveDateKey);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [activeSwapSlot, setActiveSwapSlot] = useState<MealType | null>(() => {
    if (initialSwapSlot) return initialSwapSlot;
    const peeked = peekNourishHandoff();
    if (peeked && peeked.action === "swap" && peeked.mealType) {
      if (plan && plan[peeked.mealType]) {
        consumeNourishHandoff();
        return peeked.mealType;
      }
    }
    return null;
  });

  React.useEffect(() => {
    const peeked = peekNourishHandoff();
    if (peeked && peeked.action === "swap" && peeked.mealType) {
      if (plan && plan[peeked.mealType]) {
        consumeNourishHandoff();
        setActiveSwapSlot(peeked.mealType);
      }
    }
  }, [plan]);

  const isPlanEmpty = !plan || (!plan.breakfast && !plan.lunch && !plan.snack && !plan.dinner);

  const handleCreatePlan = () => {
    if (onCreatePlan) {
      onCreatePlan();
    } else {
      const currentPrefs = getPreferences(userId);
      const newPlan = generateTodayNourishPlan(currentPrefs, effectiveDateKey);
      setPlan(newPlan);
    }
  };

  const handleConfirmReset = () => {
    setIsResetConfirmOpen(false);
    if (onResetPlan) {
      onResetPlan();
    } else {
      clearPlan();
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden pb-32">
      {/* Ambient glowing backdrops matching Bloom Within design language */}
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-60 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-12">
        {/* Navigation & Header */}
        <motion.header
          variants={fadeUp}
          initial="hidden"
          animate="show"
          className="flex items-center justify-between"
        >
          <button
            type="button"
            onClick={onNavigateBack}
            className="glass shadow-soft flex h-10 w-10 items-center justify-center rounded-full text-foreground/80 transition hover:text-foreground active:scale-95"
            aria-label="Back to Me"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.8} />
          </button>

          <div className="text-center">
            <p className="text-[10px] font-medium uppercase tracking-[0.28em] text-muted-foreground">
              {displayDate}
            </p>
            <h1 className="mt-0.5 font-display text-2xl font-medium tracking-tight text-foreground">
              <span className="bg-gradient-to-r from-petal via-primary to-lavender bg-clip-text text-transparent">
                Nourish
              </span>
            </h1>
          </div>

          <button
            type="button"
            onClick={onNavigatePreferences}
            className="glass shadow-soft flex h-10 w-10 items-center justify-center rounded-full text-foreground/80 transition hover:text-foreground active:scale-95"
            aria-label="Nourish preferences"
          >
            <SlidersHorizontal className="h-4 w-4 text-petal" strokeWidth={1.8} />
          </button>
        </motion.header>

        {/* Calm supporting whisper line */}
        <motion.p
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="mt-3 text-center text-xs italic leading-relaxed text-muted-foreground"
        >
          A little nourishment for your day.
        </motion.p>

        {/* Preferences Connection Banner */}
        <motion.div variants={fadeUp} initial="hidden" animate="show" custom={2} className="mt-6">
          <PreferencesBanner
            preferences={preferences}
            onNavigatePreferences={onNavigatePreferences}
          />
        </motion.div>

        {/* Reset today's plan action (rendered only when plan exists) */}
        {!isPlanEmpty && (
          <motion.div
            variants={fadeUp}
            initial="hidden"
            animate="show"
            custom={2.2}
            className="mt-2.5 flex justify-end px-1"
          >
            {isResetConfirmOpen ? (
              <div
                role="alertdialog"
                aria-label="Confirm reset today's plan"
                className="glass shadow-soft flex items-center gap-2 rounded-2xl border border-white/50 px-3.5 py-1.5 backdrop-blur-md dark:border-white/10"
              >
                <span className="text-[11px] font-medium text-foreground/80">
                  Reset today's plan?
                </span>
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="text-[11px] font-semibold text-rose-500 transition hover:underline active:scale-95"
                  aria-label="Confirm reset today's plan"
                >
                  Yes, reset
                </button>
                <span className="text-muted-foreground/40" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setIsResetConfirmOpen(false)}
                  className="text-[11px] font-medium text-muted-foreground transition hover:text-foreground active:scale-95"
                  aria-label="Cancel reset"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/75 transition hover:text-foreground active:scale-95"
                aria-label="Reset today's plan"
              >
                <RotateCcw className="h-3 w-3 text-muted-foreground/60" />
                <span>Reset today's plan</span>
              </button>
            )}
          </motion.div>
        )}

        {/* Daily Nutrition Summary (rendered only when plan has meals) */}
        {!isPlanEmpty && (
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={2.3}>
            <DailyNutritionSummary plan={plan} />
          </motion.div>
        )}

        {/* Create Today's Plan Action (rendered only when plan is empty) */}
        {isPlanEmpty && (
          <motion.div
            variants={fadeUp}
            initial="hidden"
            animate="show"
            custom={2.5}
            className="mt-6 flex flex-col items-center justify-center text-center"
          >
            <button
              type="button"
              onClick={handleCreatePlan}
              className="bg-gradient-hero shadow-soft flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-primary-foreground transition-all hover:opacity-95 active:scale-95"
              aria-label="Create today's plan"
            >
              <Sparkles className="h-4 w-4" strokeWidth={1.8} />
              <span>Create today's plan</span>
            </button>
          </motion.div>
        )}

        {/* Meal Sections in Fixed Order: Breakfast, Lunch, Snack, Dinner */}
        <section aria-label="Today's meal plan" className="mt-6 space-y-4">
          {MEAL_SLOT_DEFINITIONS.map((slot, index) => {
            const mealItem = plan ? plan[slot.type] : null;

            return (
              <motion.div
                key={slot.type}
                variants={fadeUp}
                initial="hidden"
                animate="show"
                custom={index + 3}
              >
                <MealCard slot={slot} meal={mealItem} onSwap={() => setActiveSwapSlot(slot.type)} />
              </motion.div>
            );
          })}
        </section>

        {/* Milestone N5: Meal Swap Picker Sheet */}
        <MealSwapSheet
          isOpen={activeSwapSlot !== null}
          mealType={activeSwapSlot}
          currentPlan={plan}
          preferences={preferences}
          onSelectCandidate={(candidate) => {
            if (!activeSwapSlot || !plan) return;
            if (onSwapMeal) {
              onSwapMeal(activeSwapSlot, candidate);
            } else {
              const originalMeal = plan[activeSwapSlot];
              recordMealSwap(
                {
                  date: effectiveDateKey,
                  mealType: activeSwapSlot,
                  originalMeal,
                  replacedWith: candidate,
                },
                userId,
              );
            }
            setActiveSwapSlot(null);
          }}
          onClose={() => setActiveSwapSlot(null)}
        />
      </main>
    </div>
  );
}

/* ─── Route Component ────────────────────────────────────────────────────── */

function NourishHomeScreen() {
  const navigate = useNavigate();
  const routeContext = Route.useRouteContext() as { userId?: string | null } | undefined;
  const userId = routeContext?.userId ?? null;

  return (
    <NourishView
      userId={userId}
      onNavigateBack={() => navigate({ to: "/me" })}
      onNavigatePreferences={() => navigate({ to: "/nourish/preferences" })}
    />
  );
}

export function NourishScreen() {
  const childMatches = useChildMatches();
  if (childMatches && childMatches.length > 0) {
    return <Outlet />;
  }

  return <NourishHomeScreen />;
}
