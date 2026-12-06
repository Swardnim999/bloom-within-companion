import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion, AnimatePresence } from "motion/react";
import { useState, useId, useCallback } from "react";
import {
  ChevronLeft,
  Check,
  Sparkles,
  Heart,
  Clock,
  Globe,
  UtensilsCrossed,
  ShieldAlert,
  Plus,
  X,
  RotateCcw,
  Salad,
  ThumbsDown,
} from "lucide-react";
import {
  useNourishPreferences,
  resetPreferences as resetNourishPreferences,
  type DietaryPreference,
  type CuisinePreference,
  type CookingTimePreference,
  type NourishWellnessGoal,
  DIETARY_PREFERENCES,
  CUISINE_PREFERENCES,
  COOKING_TIMES,
  WELLNESS_GOALS,
} from "@/lib/nourish/nourish-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/nourish/preferences")({
  component: NourishPreferencesScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="nourish" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — Nourish Preferences" },
      {
        name: "description",
        content:
          "Tell Bloom how you like to eat. Gentle, peaceful dietary preferences tailored to your rhythm.",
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

/* ─── Display Labels & Descriptions ─── */

const DIETARY_LABELS: Record<DietaryPreference, { title: string; subtitle: string }> = {
  vegetarian: {
    title: "Vegetarian",
    subtitle: "Plant foods, dairy, and honey; no meat or fish",
  },
  vegan: {
    title: "Vegan",
    subtitle: "Exclusively plant-based grains, produce, and legumes",
  },
  eggetarian: {
    title: "Eggetarian",
    subtitle: "Vegetarian with eggs gently included",
  },
  non_vegetarian: {
    title: "Non-vegetarian",
    subtitle: "Includes poultry, fish, seafood, or meats",
  },
};

const CUISINE_LABELS: Record<CuisinePreference, string> = {
  indian: "Indian",
  south_indian: "South Indian",
  north_indian: "North Indian",
  continental: "Continental",
  asian: "Asian",
  other: "Other",
};

const COOKING_TIME_LABELS: Record<
  CookingTimePreference,
  { label: string; time: string; hint: string }
> = {
  quick: {
    label: "Quick",
    time: "Under 15 min",
    hint: "Effortless, breezy assemblies",
  },
  normal: {
    label: "Normal",
    time: "15–30 min",
    hint: "Balanced, cozy home cooking",
  },
  unhurried: {
    label: "Unhurried",
    time: "30+ min",
    hint: "Mindful, slow-crafted preparation",
  },
};

const WELLNESS_GOAL_LABELS: Record<NourishWellnessGoal, { title: string; whisper: string }> = {
  balanced_eating: {
    title: "Balanced eating",
    whisper: "Harmony across fresh, colorful, and comforting food groups",
  },
  more_energy: {
    title: "More energy",
    whisper: "Vibrant fuel for steady, sustained vitality through your days",
  },
  fitness_support: {
    title: "Support my fitness",
    whisper: "Wholesome sustenance honoring your movement and strength",
  },
  regular_meals: {
    title: "Eat more regularly",
    whisper: "Consistent, peaceful meal rhythms that respect your schedule",
  },
  healthier_choices: {
    title: "Explore healthier meals",
    whisper: "Gentle culinary upgrades without restriction or guilt",
  },
  general_wellness: {
    title: "General wellness",
    whisper: "Soft, intuitive nourishment that holds space for your well-being",
  },
};

const LIKED_FOOD_SUGGESTIONS = [
  "Paneer",
  "Dosa",
  "Pasta",
  "Berries",
  "Quinoa",
  "Avocado",
  "Lentils",
];
const AVOIDED_FOOD_SUGGESTIONS = [
  "Coriander",
  "Bitter gourd",
  "Refined sugar",
  "Fried foods",
  "Eggplant",
];
const COMMON_ALLERGIES = ["Peanuts", "Tree nuts", "Gluten", "Dairy", "Shellfish", "Soy", "Eggs"];

/* ─── Helper Components ─── */

export function SectionHeader({
  id,
  icon,
  title,
  whisper,
}: {
  id?: string;
  icon: React.ReactNode;
  title: string;
  whisper: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <div className="glass flex h-7 w-7 items-center justify-center rounded-xl shadow-soft">
          {icon}
        </div>
        <h2 id={id} className="font-display text-base font-medium text-foreground">
          {title}
        </h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{whisper}</p>
    </div>
  );
}

/* ─── Main Component & View ─── */

export interface NourishPreferencesViewProps {
  userId?: string | null;
  onNavigateBack?: () => void;
}

export function NourishPreferencesView({
  userId = null,
  onNavigateBack,
}: NourishPreferencesViewProps) {
  const [preferences, updatePreferences] = useNourishPreferences(userId);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Chip input state
  const [likedInput, setLikedInput] = useState("");
  const [avoidedInput, setAvoidedInput] = useState("");
  const [allergyInput, setAllergyInput] = useState("");

  /* ── 1. Dietary Preference Handlers ── */
  const handleSelectDiet = (diet: DietaryPreference) => {
    const next = preferences.dietaryPreference === diet ? null : diet;
    updatePreferences({ dietaryPreference: next });
  };

  /* ── 2. Cuisine Handlers ── */
  const handleToggleCuisine = (cuisine: CuisinePreference) => {
    const current = preferences.cuisines;
    const next = current.includes(cuisine)
      ? current.filter((c) => c !== cuisine)
      : [...current, cuisine];
    updatePreferences({ cuisines: next });
  };

  /* ── 3. Liked Foods Handlers ── */
  const handleAddLikedFood = (foodToAdd: string) => {
    const clean = foodToAdd.trim();
    if (!clean) return;
    const exists = preferences.likedFoods.some((f) => f.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setLikedInput("");
      return;
    }
    updatePreferences({ likedFoods: [...preferences.likedFoods, clean] });
    setLikedInput("");
  };

  const handleRemoveLikedFood = (foodToRemove: string) => {
    updatePreferences({
      likedFoods: preferences.likedFoods.filter(
        (f) => f.toLowerCase() !== foodToRemove.toLowerCase(),
      ),
    });
  };

  /* ── 4. Avoided Foods Handlers ── */
  const handleAddAvoidedFood = (foodToAdd: string) => {
    const clean = foodToAdd.trim();
    if (!clean) return;
    const exists = preferences.avoidedFoods.some((f) => f.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setAvoidedInput("");
      return;
    }
    updatePreferences({ avoidedFoods: [...preferences.avoidedFoods, clean] });
    setAvoidedInput("");
  };

  const handleRemoveAvoidedFood = (foodToRemove: string) => {
    updatePreferences({
      avoidedFoods: preferences.avoidedFoods.filter(
        (f) => f.toLowerCase() !== foodToRemove.toLowerCase(),
      ),
    });
  };

  /* ── 5. Allergy Handlers (Strictly separate from avoidedFoods) ── */
  const handleAddAllergy = (allergyToAdd: string) => {
    const clean = allergyToAdd.trim();
    if (!clean) return;
    const exists = preferences.allergies.some((a) => a.toLowerCase() === clean.toLowerCase());
    if (exists) {
      setAllergyInput("");
      return;
    }
    updatePreferences({ allergies: [...preferences.allergies, clean] });
    setAllergyInput("");
  };

  const handleRemoveAllergy = (allergyToRemove: string) => {
    updatePreferences({
      allergies: preferences.allergies.filter(
        (a) => a.toLowerCase() !== allergyToRemove.toLowerCase(),
      ),
    });
  };

  /* ── 6. Cooking Time Handler ── */
  const handleSelectCookingTime = (time: CookingTimePreference) => {
    const next = preferences.cookingTime === time ? null : time;
    updatePreferences({ cookingTime: next });
  };

  /* ── 7. Wellness Goal Handler ── */
  const handleSelectWellnessGoal = (goal: NourishWellnessGoal) => {
    const next = preferences.wellnessGoal === goal ? null : goal;
    updatePreferences({ wellnessGoal: next });
  };

  /* ── 8. Reset Handler ── */
  const handleResetPreferences = () => {
    resetNourishPreferences(userId);
    setResetConfirmOpen(false);
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden pb-32">
      {/* Ambient glowing backdrops */}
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
            aria-label="Back to Nourish"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.8} />
          </button>

          <div className="text-center">
            <span className="text-[10px] font-medium uppercase tracking-[0.28em] text-muted-foreground">
              Nourish
            </span>
            <h1 className="mt-0.5 font-display text-xl font-medium tracking-tight text-foreground">
              <span className="bloom-heading-gradient">
                How you like to eat
              </span>
            </h1>
          </div>

          {/* Gentle Saved Pill */}
          <div
            className="glass flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-primary shadow-soft"
            title="Preferences are saved automatically on this device"
            aria-label="Preferences saved"
          >
            <Check className="h-3 w-3 text-primary" strokeWidth={2} />
            <span className="hidden sm:inline">Saved</span>
          </div>
        </motion.header>

        {/* Warm whisper intro */}
        <motion.p
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="mt-4 text-center text-xs italic leading-relaxed text-muted-foreground"
        >
          Tell me a little about what feels good for you. You can always change these later.
        </motion.p>

        {/* ── SECTION 1: Dietary Preference ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={2}
          className="glass shadow-soft mt-5 rounded-3xl p-5"
          aria-labelledby="dietary-pref-heading"
        >
          <SectionHeader
            id="dietary-pref-heading"
            icon={<Salad className="h-4 w-4 text-petal" strokeWidth={1.8} />}
            title="Dietary preference"
            whisper="Choose what feels true for your body right now."
          />

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {DIETARY_PREFERENCES.map((diet) => {
              const selected = preferences.dietaryPreference === diet;
              const info = DIETARY_LABELS[diet];
              return (
                <button
                  key={diet}
                  type="button"
                  onClick={() => handleSelectDiet(diet)}
                  className={cn(
                    "flex flex-col justify-between rounded-2xl p-3.5 text-left transition-all active:scale-[0.98]",
                    selected
                      ? "bg-gradient-hero text-primary-foreground shadow-soft"
                      : "border border-white/40 bg-white/40 text-foreground/90 hover:bg-white/60 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10",
                  )}
                  aria-pressed={selected}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium">{info.title}</span>
                    <span
                      className={cn(
                        "flex h-4 w-4 items-center justify-center rounded-full border transition-all",
                        selected
                          ? "border-primary-foreground/60 bg-white/45 dark:border-white/80 dark:bg-white/20"
                          : "border-muted-foreground/30 bg-transparent",
                      )}
                    >
                      {selected && <Check className="h-2.5 w-2.5 text-primary-foreground" strokeWidth={2.4} />}
                    </span>
                  </div>
                  <p
                    className={cn(
                      "mt-1 text-[11px] leading-tight",
                      selected ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    {info.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </motion.section>

        {/* ── SECTION 2: Cuisines ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={3}
          className="glass shadow-soft mt-5 rounded-3xl p-5"
          aria-labelledby="cuisines-heading"
        >
          <SectionHeader
            id="cuisines-heading"
            icon={<Globe className="h-4 w-4 text-petal" strokeWidth={1.8} />}
            title="Cuisines you enjoy"
            whisper="Select any culinary traditions that comfort and delight you."
          />

          <div className="mt-3.5 flex flex-wrap gap-2">
            {CUISINE_PREFERENCES.map((cuisine) => {
              const selected = preferences.cuisines.includes(cuisine);
              return (
                <button
                  key={cuisine}
                  type="button"
                  onClick={() => handleToggleCuisine(cuisine)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-all active:scale-95",
                    selected
                      ? "bg-primary text-primary-foreground shadow-soft"
                      : "border border-white/40 bg-white/40 text-foreground/80 hover:bg-white/60 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10",
                  )}
                  aria-pressed={selected}
                >
                  <span>{selected ? "✓" : "+"}</span>
                  <span>{CUISINE_LABELS[cuisine]}</span>
                </button>
              );
            })}
          </div>
        </motion.section>

        {/* ── SECTION 3: Foods I enjoy (Liked Foods) ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="glass shadow-soft mt-5 rounded-3xl p-5"
          aria-labelledby="liked-foods-heading"
        >
          <SectionHeader
            id="liked-foods-heading"
            icon={<Heart className="h-4 w-4 text-petal" strokeWidth={1.8} />}
            title="Foods you enjoy"
            whisper="Dishes, grains, or ingredients that make your heart smile."
          />

          <ChipInputForm
            value={likedInput}
            onChange={setLikedInput}
            onAdd={handleAddLikedFood}
            placeholder="Type a favorite food and press Enter..."
            inputLabel="Add food you enjoy"
          />

          {/* Quick Suggestions */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground/75">Gentle suggestions:</span>
            {LIKED_FOOD_SUGGESTIONS.map((item) => {
              const alreadyAdded = preferences.likedFoods.some(
                (f) => f.toLowerCase() === item.toLowerCase(),
              );
              if (alreadyAdded) return null;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => handleAddLikedFood(item)}
                  className="rounded-full bg-white/30 px-2 py-0.5 text-[11px] text-muted-foreground transition hover:bg-white/60 hover:text-foreground dark:bg-white/5"
                >
                  + {item}
                </button>
              );
            })}
          </div>

          {/* Removable Chips */}
          <div className="mt-3.5 flex flex-wrap gap-2 min-h-[32px]">
            {preferences.likedFoods.length === 0 ? (
              <p className="text-[11px] italic text-muted-foreground/70">
                No specific favorites added yet.
              </p>
            ) : (
              preferences.likedFoods.map((food) => (
                <RemovableChip
                  key={food}
                  label={food}
                  onRemove={() => handleRemoveLikedFood(food)}
                  colorClass="bg-white/60 text-foreground dark:bg-white/10"
                />
              ))
            )}
          </div>
        </motion.section>

        {/* ── SECTION 4: Foods I avoid ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="glass shadow-soft mt-5 rounded-3xl p-5"
          aria-labelledby="avoided-foods-heading"
        >
          <SectionHeader
            id="avoided-foods-heading"
            icon={<ThumbsDown className="h-4 w-4 text-petal" strokeWidth={1.8} />}
            title="Foods you avoid"
            whisper="Flavors, ingredients, or textures you simply prefer not to eat."
          />

          <ChipInputForm
            value={avoidedInput}
            onChange={setAvoidedInput}
            onAdd={handleAddAvoidedFood}
            placeholder="Type a food you avoid and press Enter..."
            inputLabel="Add food you avoid"
          />

          {/* Quick Suggestions */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground/75">Common dislikes:</span>
            {AVOIDED_FOOD_SUGGESTIONS.map((item) => {
              const alreadyAdded = preferences.avoidedFoods.some(
                (f) => f.toLowerCase() === item.toLowerCase(),
              );
              if (alreadyAdded) return null;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => handleAddAvoidedFood(item)}
                  className="rounded-full bg-white/30 px-2 py-0.5 text-[11px] text-muted-foreground transition hover:bg-white/60 hover:text-foreground dark:bg-white/5"
                >
                  + {item}
                </button>
              );
            })}
          </div>

          {/* Removable Chips */}
          <div className="mt-3.5 flex flex-wrap gap-2 min-h-[32px]">
            {preferences.avoidedFoods.length === 0 ? (
              <p className="text-[11px] italic text-muted-foreground/70">
                No avoided foods added yet.
              </p>
            ) : (
              preferences.avoidedFoods.map((food) => (
                <RemovableChip
                  key={food}
                  label={food}
                  onRemove={() => handleRemoveAvoidedFood(food)}
                  colorClass="bg-white/60 text-foreground dark:bg-white/10"
                />
              ))
            )}
          </div>
        </motion.section>

        {/* ── SECTION 5: Allergies & Intolerances (Hard Constraints) ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={6}
          className="glass shadow-soft mt-5 rounded-3xl border border-rose-300/40 bg-rose-50/20 p-5 dark:border-rose-900/40 dark:bg-rose-950/10"
          aria-labelledby="allergies-heading"
        >
          <SectionHeader
            id="allergies-heading"
            icon={<ShieldAlert className="h-4 w-4 text-rose-500" strokeWidth={1.8} />}
            title="Allergies & intolerances"
            whisper="Allergies are treated differently from food preferences and will be respected as a hard constraint."
          />

          <ChipInputForm
            value={allergyInput}
            onChange={setAllergyInput}
            onAdd={handleAddAllergy}
            placeholder="Type an allergy (e.g. Peanuts, Gluten) and press Enter..."
            inputLabel="Add an allergy or intolerance"
            highlightRose
          />

          {/* Common Allergy Pills */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground/75">Common:</span>
            {COMMON_ALLERGIES.map((item) => {
              const alreadyAdded = preferences.allergies.some(
                (a) => a.toLowerCase() === item.toLowerCase(),
              );
              if (alreadyAdded) return null;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => handleAddAllergy(item)}
                  className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-600 transition hover:bg-rose-500/20 dark:text-rose-400"
                >
                  + {item}
                </button>
              );
            })}
          </div>

          {/* Removable Chips */}
          <div className="mt-3.5 flex flex-wrap gap-2 min-h-[32px]">
            {preferences.allergies.length === 0 ? (
              <p className="text-[11px] italic text-muted-foreground/70">
                No allergies or intolerances specified.
              </p>
            ) : (
              preferences.allergies.map((allergy) => (
                <RemovableChip
                  key={allergy}
                  label={allergy}
                  onRemove={() => handleRemoveAllergy(allergy)}
                  colorClass="bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-medium"
                />
              ))
            )}
          </div>
        </motion.section>

        {/* ── SECTION 6: Cooking Time ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={7}
          className="glass shadow-soft mt-5 rounded-3xl p-5"
          aria-labelledby="cooking-time-heading"
        >
          <SectionHeader
            id="cooking-time-heading"
            icon={<Clock className="h-4 w-4 text-petal" strokeWidth={1.8} />}
            title="Cooking time"
            whisper="How much time do you comfortably like to spend in the kitchen?"
          />

          <div className="mt-3.5 flex flex-col gap-2">
            {COOKING_TIMES.map((time) => {
              const selected = preferences.cookingTime === time;
              const info = COOKING_TIME_LABELS[time];
              return (
                <button
                  key={time}
                  type="button"
                  onClick={() => handleSelectCookingTime(time)}
                  className={cn(
                    "flex items-center justify-between rounded-2xl px-4 py-3 text-left transition-all active:scale-[0.98]",
                    selected
                      ? "bg-gradient-hero text-primary-foreground shadow-soft"
                      : "border border-white/40 bg-white/40 text-foreground/90 hover:bg-white/60 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10",
                  )}
                  aria-pressed={selected}
                >
                  <div>
                    <span className="text-[13px] font-medium">{info.label}</span>
                    <span
                      className={cn(
                        "ml-2 text-xs",
                        selected ? "text-primary-foreground/80" : "text-muted-foreground",
                      )}
                    >
                      ({info.time})
                    </span>
                    <p
                      className={cn(
                        "mt-0.5 text-[11px]",
                        selected ? "text-primary-foreground/75" : "text-muted-foreground/70",
                      )}
                    >
                      {info.hint}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "flex h-4 w-4 items-center justify-center rounded-full border transition-all",
                      selected
                        ? "border-primary-foreground/60 bg-white/45 dark:border-white/80 dark:bg-white/20"
                        : "border-muted-foreground/30 bg-transparent",
                    )}
                  >
                    {selected && <Check className="h-2.5 w-2.5 text-primary-foreground" strokeWidth={2.4} />}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.section>

        {/* ── SECTION 7: Wellness Goal ── */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={8}
          className="glass shadow-soft mt-5 rounded-3xl p-5"
          aria-labelledby="wellness-goal-heading"
        >
          <SectionHeader
            id="wellness-goal-heading"
            icon={<Sparkles className="h-4 w-4 text-petal" strokeWidth={1.8} />}
            title="Gentle wellness intention"
            whisper="What gentle feeling would you like your meals to cultivate?"
          />

          <div className="mt-3.5 flex flex-col gap-2">
            {WELLNESS_GOALS.map((goal) => {
              const selected = preferences.wellnessGoal === goal;
              const info = WELLNESS_GOAL_LABELS[goal];
              return (
                <button
                  key={goal}
                  type="button"
                  onClick={() => handleSelectWellnessGoal(goal)}
                  className={cn(
                    "flex items-center justify-between rounded-2xl px-4 py-3 text-left transition-all active:scale-[0.98]",
                    selected
                      ? "bg-gradient-hero text-primary-foreground shadow-soft"
                      : "border border-white/40 bg-white/40 text-foreground/90 hover:bg-white/60 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10",
                  )}
                  aria-pressed={selected}
                >
                  <div className="pr-3">
                    <span className="text-[13px] font-medium">{info.title}</span>
                    <p
                      className={cn(
                        "mt-0.5 text-[11px] leading-snug",
                        selected ? "text-primary-foreground/80" : "text-muted-foreground",
                      )}
                    >
                      {info.whisper}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-all",
                      selected
                        ? "border-primary-foreground/60 bg-white/45 dark:border-white/80 dark:bg-white/20"
                        : "border-muted-foreground/30 bg-transparent",
                    )}
                  >
                    {selected && <Check className="h-2.5 w-2.5 text-primary-foreground" strokeWidth={2.4} />}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.section>

        {/* ── Footer / Reset Section ── */}
        <motion.div
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={9}
          className="mt-8 flex flex-col items-center text-center"
        >
          {resetConfirmOpen ? (
            <div className="glass shadow-soft flex flex-col items-center rounded-3xl p-4 w-full">
              <p className="text-xs text-foreground/90 font-medium">
                Reset all Nourish preferences to default?
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetPreferences}
                  className="rounded-full bg-destructive px-3.5 py-1.5 text-xs font-medium text-destructive-foreground transition active:scale-95"
                >
                  Yes, reset
                </button>
                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(false)}
                  className="glass rounded-full px-3.5 py-1.5 text-xs text-muted-foreground transition hover:text-foreground active:scale-95"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground/75 transition hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset preferences to default</span>
            </button>
          )}

          <p className="mt-4 text-[11px] italic text-muted-foreground/70 leading-normal max-w-xs">
            All preferences are kept private on this device. You can update them whenever your needs
            shift.
          </p>
        </motion.div>
      </main>
    </div>
  );
}

/* ─── Route Component ─── */

function RoutedNourishPreferencesScreen() {
  const navigate = useNavigate();
  const routeContext = Route.useRouteContext?.() as { userId?: string | null } | undefined;
  const userId = routeContext?.userId ?? null;

  return (
    <NourishPreferencesView userId={userId} onNavigateBack={() => navigate({ to: "/nourish" })} />
  );
}

export function NourishPreferencesScreen({
  navigate,
  userId = null,
}: {
  navigate?: (opts: { to: string }) => void;
  userId?: string | null;
} = {}) {
  if (navigate) {
    return (
      <NourishPreferencesView userId={userId} onNavigateBack={() => navigate({ to: "/nourish" })} />
    );
  }

  return <RoutedNourishPreferencesScreen />;
}

/* ─── Sub-Components ─── */

export function ChipInputForm({
  value,
  onChange,
  onAdd,
  placeholder,
  inputLabel,
  highlightRose = false,
}: {
  value: string;
  onChange: (val: string) => void;
  onAdd: (val: string) => void;
  placeholder: string;
  inputLabel: string;
  highlightRose?: boolean;
}) {
  const inputId = useId();

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onAdd(value);
    }
  };

  return (
    <div className="mt-3 flex items-center gap-2">
      <label htmlFor={inputId} className="sr-only">
        {inputLabel}
      </label>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={cn(
          "w-full rounded-2xl border px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground/60 shadow-xs outline-none transition focus:ring-2",
          highlightRose
            ? "border-rose-300/50 bg-white/50 focus:border-rose-400 focus:ring-rose-200 dark:border-rose-900/40 dark:bg-white/5"
            : "border-white/40 bg-white/40 focus:border-primary/40 focus:ring-primary/20 dark:border-white/10 dark:bg-white/5",
        )}
      />
      <button
        type="button"
        onClick={() => onAdd(value)}
        disabled={!value.trim()}
        className="bg-gradient-hero shadow-soft flex h-8 shrink-0 items-center justify-center gap-1 rounded-full px-3 text-xs font-medium text-primary-foreground transition-all active:scale-95 disabled:opacity-35"
        aria-label="Add"
      >
        <Plus className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Add</span>
      </button>
    </div>
  );
}

export function RemovableChip({
  label,
  onRemove,
  colorClass,
}: {
  label: string;
  onRemove: () => void;
  colorClass?: string;
}) {
  return (
    <motion.span
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.85 }}
      transition={{ duration: 0.2 }}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs shadow-xs",
        colorClass || "bg-white/50 text-foreground dark:bg-white/10",
      )}
    >
      <span>{label}</span>
      <button
        type="button"
        onClick={onRemove}
        className="rounded-full p-0.5 text-muted-foreground hover:bg-black/10 hover:text-foreground dark:hover:bg-white/10"
        aria-label={`Remove ${label}`}
      >
        <X className="h-3 w-3" strokeWidth={2} />
      </button>
    </motion.span>
  );
}
