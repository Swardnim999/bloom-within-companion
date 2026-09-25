import {
  type DayKind,
  cycleDayFor,
  kindFor,
  phaseLabel,
  periodStatusFor,
  heroFor,
  fertileWindow,
  currentPeriodStart,
} from "@/lib/cycle";
import { categorizeSymptom, type SymptomCategory } from "@/lib/symptom-catalog";
import { type DerivedProfile, type Profile, derive } from "@/lib/profile-store";
import {
  type DietaryPreference,
  type CuisinePreference,
  type CookingTimePreference,
  type NourishWellnessGoal,
  type NourishPreferences,
  type TodayNourishPlan,
  isDietaryPreference,
  isCuisinePreference,
  isCookingTimePreference,
  isNourishWellnessGoal,
} from "@/lib/nourish/nourish-store";

/* ─── Types ──────────────────────────────────────────────────────────── */

export type CompanionUserContext = {
  firstName: string | null;
  goals: string[];
};

export type CompanionCycleContext = {
  hasCycleData: boolean;
  cycleDay: number | null;
  phase: DayKind | null;
  phaseLabel: string | null;
  status: string;
  isFertile: boolean;
  isOvulation: boolean;
  daysToNextPeriod: number | null;
  nextPeriodDate: string | null;
  fertileWindow: { start: string; end: string } | null;
  ovulationDate: string | null;
  cycleLengthDays: number | null;
  periodLengthDays: number | null;
  lastPeriodDate: string | null;
  currentCycleStartDate: string | null;
  hero: {
    title: string;
    subtitle: string;
  };
};

export type CompanionTodayContext = {
  date: string;
  mood: {
    key: string;
    label: string;
  } | null;
  symptoms: {
    all: string[];
    physical: string[];
    emotional: string[];
    wellness: string[];
  };
  hydration: {
    glasses: number;
    hasLoggedToday: boolean;
    streak: number;
    weeklyAverage: number | null;
  };
  selfCare: {
    wellnessActivitiesLogged: string[];
    isRestfulDay: boolean;
  };
};

export type CompanionPhaseInsight = {
  phase: string;
  daysLogged: number;
  cardNote: string;
  reflection: string;
  gentleInsight: string | null;
  topMoods: string[];
  topSymptoms: string[];
  topWellness: string[];
};

export type CompanionPatternsContext = {
  currentPhaseInsight: CompanionPhaseInsight | null;
  allPhaseInsights?: Record<string, CompanionPhaseInsight> | null;
  restfulDaysCountPastMonth: number;
};

export type CompanionHistoricalMoodFrequency = {
  key: string;
  label: string;
  daysLogged: number;
};

export type CompanionHistoricalSymptomFrequency = {
  key: string;
  label: string;
  daysLogged: number;
  category: SymptomCategory;
};

export type CompanionHistoricalContext = {
  periodDays: number;
  totalDaysWithLogs: number;
  mood: {
    loggedDays: number;
    dominantMood: {
      key: string;
      label: string;
      daysLogged: number;
    } | null;
    frequencies: CompanionHistoricalMoodFrequency[];
    recentSequence: string[];
  } | null;
  symptoms: {
    loggedDays: number;
    frequent: CompanionHistoricalSymptomFrequency[];
    recentSymptoms: string[];
  } | null;
  hydration: {
    loggedDays: number;
    averageGlasses: number | null;
    recentLoggedDays: number;
    recentAverageGlasses: number | null;
    streak: number;
  } | null;
  wellness: {
    loggedDays: number;
    frequentActivities: string[];
    restfulDaysCount: number;
  } | null;
  cycle: {
    hasCycleData: boolean;
    cycleDay: number | null;
    phase: DayKind | null;
    phaseLabel: string | null;
    cycleLengthDays: number | null;
    periodLengthDays: number | null;
    daysToNextPeriod: number | null;
    recentPeriodDaysCount: number;
    currentCyclePeriodDaysCount?: number;
    currentCycleDaysLogged?: number;
    currentCycleSymptoms?: Array<{ key: string; label: string; daysLogged: number }>;
    currentCycleMoods?: Array<{ key: string; label: string; daysLogged: number }>;
  } | null;
};

export type CompanionMealItemContext = {
  name: string;
  calories?: number;
  proteinGrams?: number;
};

export type CompanionTodayPlanContext = {
  isPartiallyPopulated: boolean;
  populatedCount: number;
  breakfast?: CompanionMealItemContext | null;
  lunch?: CompanionMealItemContext | null;
  snack?: CompanionMealItemContext | null;
  dinner?: CompanionMealItemContext | null;
};

export type CompanionNourishContext = {
  preferencesConfigured: boolean;
  dietaryPreference: DietaryPreference | null;
  cuisines: CuisinePreference[];
  cookingTime: CookingTimePreference | null;
  wellnessGoal: NourishWellnessGoal | null;
  todayPlan: CompanionTodayPlanContext | null;
  swapCountToday: number;
};

export type CompanionContext = {
  user: CompanionUserContext;
  cycle: CompanionCycleContext;
  today: CompanionTodayContext;
  patterns: CompanionPatternsContext;
  historical?: CompanionHistoricalContext | null;
  nourish?: CompanionNourishContext | null;
};

export type RawNourishSource = {
  preferences?: NourishPreferences | Record<string, unknown> | null;
  todayPlan?: TodayNourishPlan | Record<string, unknown> | null;
  swapCountToday?: number | null;
  preferencesConfigured?: boolean;
};

export type RawCompanionSources = {
  profile?: Profile | DerivedProfile | null;
  todayDate?: Date;
  todayMood?: string | null;
  todaySymptoms?: string[];
  todayWaterGlasses?: number;
  hydrationStreak?: number;
  hydrationWeeklyAverage?: number | null;
  isRestfulDay?: boolean;
  restfulDaysCountPastMonth?: number;
  phaseInsight?: {
    phase: string;
    daysLogged: number;
    hasData: boolean;
    cardNote: string;
    reflection: string;
    gentleInsight: string | null;
    moods?: Array<{ label: string; count: number }>;
    symptoms?: Array<{ label: string; count: number }>;
    wellness?: Array<{ label: string; count: number }>;
  } | null;
  allPhaseInsights?: Record<string, CompanionPhaseInsight> | null;
  historical?: CompanionHistoricalContext | null;
  nourish?: RawNourishSource | null;
};

/* ─── Helpers ────────────────────────────────────────────────────────── */

/**
 * Extracts first name only, stripping extra names or whitespace.
 * Returns null if no valid name is present.
 */
export function extractFirstName(fullName?: string | null): string | null {
  if (!fullName) return null;
  const trimmed = fullName.trim();
  if (!trimmed) return null;
  const first = trimmed.split(/\s+/)[0];
  return first.length > 0 ? first : null;
}

function formatDateToISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function titleCase(s: string): string {
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isDerivedProfile(p: Profile | DerivedProfile): p is DerivedProfile {
  return "cycleDay" in p && "cycleLengthDays" in p && "nextPeriodDate" in p;
}

/* ─── Pure Context Builder ───────────────────────────────────────────── */

/**
 * Pure, server-safe context transformation.
 *
 * Enforces strict sanitization and privacy boundaries:
 * - NO user ID / UUID
 * - NO email address
 * - NO passwords or auth tokens
 * - NO Supabase session objects
 * - NO Date of Birth (DOB) or age bracket (minimum-necessary principle)
 * - NO journal text or journal entries
 * - NO freeform daily-log notes
 *
 * Centralizes cycle logic via `src/lib/cycle.ts`.
 * Treats missing data with honest neutral/null values without guessing.
 */
export function buildCompanionContext(sources: RawCompanionSources = {}): CompanionContext {
  const today = sources.todayDate ? new Date(sources.todayDate) : new Date();
  today.setHours(0, 0, 0, 0);

  /* 1. User & Goals */
  const rawProfile = sources.profile ?? null;
  const firstName = extractFirstName(rawProfile?.name);
  const goals = Array.isArray(rawProfile?.goals)
    ? rawProfile.goals.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
    : [];

  const user: CompanionUserContext = {
    firstName,
    goals,
  };

  /* 2. Cycle (centralized via src/lib/cycle.ts) */
  let cycle: CompanionCycleContext;
  if (!rawProfile?.lastPeriod) {
    cycle = {
      hasCycleData: false,
      cycleDay: null,
      phase: null,
      phaseLabel: null,
      status: "No cycle data",
      isFertile: false,
      isOvulation: false,
      daysToNextPeriod: null,
      nextPeriodDate: null,
      fertileWindow: null,
      ovulationDate: null,
      cycleLengthDays: null,
      periodLengthDays: null,
      lastPeriodDate: null,
      currentCycleStartDate: null,
      hero: {
        title: "Your cycle awaits",
        subtitle: "Add your last period to begin.",
      },
    };
  } else {
    const derived: DerivedProfile = isDerivedProfile(rawProfile) ? rawProfile : derive(rawProfile);

    const cd = cycleDayFor(today, derived);
    const kind = kindFor(today, derived);
    const label = phaseLabel(kind, cd);
    const status = periodStatusFor(kind);
    const hero = heroFor(derived);
    const fw = fertileWindow(derived);
    const anchor = currentPeriodStart(derived);
    const ovulationOffset = derived.cycleLengthDays - 14;
    let ovulationDate: string | null = null;
    if (anchor) {
      const ovDate = new Date(anchor);
      ovDate.setDate(anchor.getDate() + ovulationOffset);
      ovulationDate = ovDate.toLocaleDateString("en-US", { month: "long", day: "numeric" });
    }

    const lastPeriodDate = rawProfile.lastPeriod
      ? new Date(rawProfile.lastPeriod).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
        })
      : null;
    const currentCycleStartDate = anchor
      ? anchor.toLocaleDateString("en-US", { month: "long", day: "numeric" })
      : null;

    cycle = {
      hasCycleData: true,
      cycleDay: cd,
      phase: kind,
      phaseLabel: label,
      status,
      isFertile: kind === "fertile" || kind === "ovulation",
      isOvulation: kind === "ovulation",
      daysToNextPeriod: derived.daysToNextPeriod,
      nextPeriodDate: derived.nextPeriodDate
        ? derived.nextPeriodDate.toLocaleDateString("en-US", { month: "long", day: "numeric" })
        : null,
      fertileWindow: fw
        ? {
            start: fw.start.toLocaleDateString("en-US", { month: "long", day: "numeric" }),
            end: fw.end.toLocaleDateString("en-US", { month: "long", day: "numeric" }),
          }
        : null,
      ovulationDate,
      cycleLengthDays: derived.cycleLengthDays,
      periodLengthDays: derived.periodLengthDays,
      lastPeriodDate,
      currentCycleStartDate,
      hero: {
        title: hero.title,
        subtitle: hero.subtitle,
      },
    };
  }

  /* 3. Today's Check-in */
  const rawMood = typeof sources.todayMood === "string" ? sources.todayMood.trim() : null;
  const mood =
    rawMood && rawMood.length > 0
      ? {
          key: rawMood.toLowerCase(),
          label: titleCase(rawMood),
        }
      : null;

  const rawSymptoms = Array.isArray(sources.todaySymptoms) ? sources.todaySymptoms : [];
  const normalizedSymptoms = Array.from(
    new Set(
      rawSymptoms
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .map((s) => s.trim().toLowerCase()),
    ),
  );

  const physicalSymptoms = normalizedSymptoms.filter((s) => categorizeSymptom(s) === "physical");
  const emotionalSymptoms = normalizedSymptoms.filter((s) => categorizeSymptom(s) === "emotional");
  const wellnessSymptoms = normalizedSymptoms.filter((s) => categorizeSymptom(s) === "wellness");

  const rawGlasses = sources.todayWaterGlasses;
  const glasses =
    typeof rawGlasses === "number" && !isNaN(rawGlasses) && rawGlasses > 0
      ? Math.floor(rawGlasses)
      : 0;

  const rawStreak = sources.hydrationStreak;
  const streak =
    typeof rawStreak === "number" && !isNaN(rawStreak) && rawStreak > 0 ? Math.floor(rawStreak) : 0;

  const rawAverage = sources.hydrationWeeklyAverage;
  const weeklyAverage =
    typeof rawAverage === "number" && !isNaN(rawAverage) && rawAverage >= 0
      ? Math.round(rawAverage * 10) / 10
      : null;

  const todayContext: CompanionTodayContext = {
    date: formatDateToISO(today),
    mood,
    symptoms: {
      all: normalizedSymptoms,
      physical: physicalSymptoms,
      emotional: emotionalSymptoms,
      wellness: wellnessSymptoms,
    },
    hydration: {
      glasses,
      hasLoggedToday:
        typeof sources.todayWaterGlasses === "number" &&
        !isNaN(sources.todayWaterGlasses) &&
        sources.todayWaterGlasses >= 0,
      streak,
      weeklyAverage,
    },
    selfCare: {
      wellnessActivitiesLogged: wellnessSymptoms,
      isRestfulDay: Boolean(sources.isRestfulDay),
    },
  };

  /* 4. Patterns & Insights */
  let currentPhaseInsight: CompanionPhaseInsight | null = null;
  if (sources.phaseInsight && sources.phaseInsight.hasData) {
    const pi = sources.phaseInsight;
    currentPhaseInsight = {
      phase: pi.phase,
      daysLogged: pi.daysLogged,
      cardNote: pi.cardNote,
      reflection: pi.reflection,
      gentleInsight: pi.gentleInsight,
      topMoods: (pi.moods ?? []).map((m) => m.label),
      topSymptoms: (pi.symptoms ?? []).map((s) => s.label),
      topWellness: (pi.wellness ?? []).map((w) => w.label),
    };
  }

  const rawRestfulDays = sources.restfulDaysCountPastMonth;
  const restfulDaysCountPastMonth =
    typeof rawRestfulDays === "number" && !isNaN(rawRestfulDays) && rawRestfulDays >= 0
      ? Math.floor(rawRestfulDays)
      : 0;

  const patterns: CompanionPatternsContext = {
    currentPhaseInsight,
    allPhaseInsights: sources.allPhaseInsights ?? null,
    restfulDaysCountPastMonth,
  };

  return {
    user,
    cycle,
    today: todayContext,
    patterns,
    historical: sources.historical ?? null,
    nourish: buildCompanionNourishContext(sources.nourish),
  };
}

function sanitizeMealItem(item: unknown): CompanionMealItemContext | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const record = item as Record<string, unknown>;
  if (typeof record.name !== "string" || !record.name.trim()) return null;

  const cleanItem: CompanionMealItemContext = {
    name: record.name.trim(),
  };

  const nutrition = record.nutrition;
  if (nutrition && typeof nutrition === "object" && !Array.isArray(nutrition)) {
    const n = nutrition as Record<string, unknown>;
    if (typeof n.calories === "number" && Number.isFinite(n.calories) && n.calories >= 0) {
      cleanItem.calories = Math.round(n.calories);
    }
    if (
      typeof n.proteinGrams === "number" &&
      Number.isFinite(n.proteinGrams) &&
      n.proteinGrams >= 0
    ) {
      cleanItem.proteinGrams = Math.round(n.proteinGrams);
    }
  } else {
    if (
      typeof record.calories === "number" &&
      Number.isFinite(record.calories) &&
      record.calories >= 0
    ) {
      cleanItem.calories = Math.round(record.calories);
    }
    if (
      typeof record.proteinGrams === "number" &&
      Number.isFinite(record.proteinGrams) &&
      record.proteinGrams >= 0
    ) {
      cleanItem.proteinGrams = Math.round(record.proteinGrams);
    }
  }

  return cleanItem;
}

export function buildCompanionNourishContext(
  raw?: RawNourishSource | null,
): CompanionNourishContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const rawPrefs = raw.preferences ?? (raw as Record<string, unknown>);
  let dietaryPreference: DietaryPreference | null = null;
  const cuisines: CuisinePreference[] = [];
  let cookingTime: CookingTimePreference | null = null;
  let wellnessGoal: NourishWellnessGoal | null = null;
  let hasOtherConfiguredField = false;

  if (rawPrefs && typeof rawPrefs === "object" && !Array.isArray(rawPrefs)) {
    const p = rawPrefs as Record<string, unknown>;
    if (isDietaryPreference(p.dietaryPreference)) {
      dietaryPreference = p.dietaryPreference;
    }
    if (Array.isArray(p.cuisines)) {
      for (const c of p.cuisines) {
        if (isCuisinePreference(c) && !cuisines.includes(c)) {
          cuisines.push(c);
        }
      }
    }
    if (isCookingTimePreference(p.cookingTime)) {
      cookingTime = p.cookingTime;
    }
    if (isNourishWellnessGoal(p.wellnessGoal)) {
      wellnessGoal = p.wellnessGoal;
    }
    if (
      (Array.isArray(p.allergies) && p.allergies.length > 0) ||
      (Array.isArray(p.likedFoods) && p.likedFoods.length > 0) ||
      (Array.isArray(p.avoidedFoods) && p.avoidedFoods.length > 0)
    ) {
      hasOtherConfiguredField = true;
    }
  }

  const preferencesConfigured =
    typeof raw.preferencesConfigured === "boolean"
      ? raw.preferencesConfigured
      : Boolean(
          dietaryPreference !== null ||
          cuisines.length > 0 ||
          cookingTime !== null ||
          wellnessGoal !== null ||
          hasOtherConfiguredField,
        );

  let todayPlan: CompanionTodayPlanContext | null = null;
  if (raw.todayPlan && typeof raw.todayPlan === "object" && !Array.isArray(raw.todayPlan)) {
    const plan = raw.todayPlan as Record<string, unknown>;
    const breakfast = sanitizeMealItem(plan.breakfast);
    const lunch = sanitizeMealItem(plan.lunch);
    const snack = sanitizeMealItem(plan.snack);
    const dinner = sanitizeMealItem(plan.dinner);

    const populatedCount = [breakfast, lunch, snack, dinner].filter(Boolean).length;
    if (populatedCount > 0) {
      todayPlan = {
        isPartiallyPopulated: populatedCount < 4,
        populatedCount,
        breakfast: breakfast ?? null,
        lunch: lunch ?? null,
        snack: snack ?? null,
        dinner: dinner ?? null,
      };
    }
  }

  let swapCountToday = 0;
  if (
    typeof raw.swapCountToday === "number" &&
    Number.isFinite(raw.swapCountToday) &&
    raw.swapCountToday >= 0
  ) {
    swapCountToday = Math.floor(raw.swapCountToday);
  }

  return {
    preferencesConfigured,
    dietaryPreference,
    cuisines,
    cookingTime,
    wellnessGoal,
    todayPlan,
    swapCountToday,
  };
}
