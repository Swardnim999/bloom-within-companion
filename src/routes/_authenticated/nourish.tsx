import { createFileRoute, useNavigate, Outlet, useChildMatches } from "@tanstack/react-router";
import { motion } from "motion/react";
import React, { useState } from "react";
import {
  ChevronLeft,
  Clock,
  Heart,
  Moon,
  Salad,
  SlidersHorizontal,
  Sparkles,
  Sun,
  UtensilsCrossed,
} from "lucide-react";
import {
  useTodayNourishPlan,
  useNourishPreferences,
  todayKey,
  type MealType,
  type MealPlanItem,
  type NourishPreferences,
  type DietaryPreference,
  type CuisinePreference,
  type CookingTimePreference,
  type NourishWellnessGoal,
} from "@/lib/nourish/nourish-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/nourish")({
  component: NourishScreen,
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

export function MealCard({ slot, meal }: { slot: MealSlotDefinition; meal: MealPlanItem | null }) {
  const [expanded, setExpanded] = useState(false);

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

/* ─── Main Nourish View Component ────────────────────────────────────────── */

export interface NourishViewProps {
  userId?: string | null;
  dateKey?: string;
  onNavigateBack?: () => void;
  onNavigatePreferences?: () => void;
}

export function NourishView({
  userId = null,
  dateKey: dateKeyProp,
  onNavigateBack,
  onNavigatePreferences,
}: NourishViewProps) {
  const effectiveDateKey = dateKeyProp ?? todayKey();
  const [plan] = useTodayNourishPlan(effectiveDateKey, userId);
  const [preferences] = useNourishPreferences(userId);
  const displayDate = formatLocalPlanDate(effectiveDateKey);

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
                <MealCard slot={slot} meal={mealItem} />
              </motion.div>
            );
          })}
        </section>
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
