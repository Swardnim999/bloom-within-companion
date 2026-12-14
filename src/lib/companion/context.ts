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

export type CompanionCompletedSessionSummary = {
  activityId: string;
  activityName: string;
  category?: string;
  durationMinutes: number;
  completedAt: number;
};

export type CompanionTodayMovementContext = {
  completedCount: number;
  totalDurationMinutes: number;
  sessions: CompanionCompletedSessionSummary[];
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
  movement: CompanionTodayMovementContext;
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
  movementHistory?: Record<string, CompanionTodayMovementContext> | null;
  movementStorageError?: string | null;
};

export type RawNourishSource = {
  preferences?: NourishPreferences | Record<string, unknown> | null;
  todayPlan?: TodayNourishPlan | Record<string, unknown> | null;
  swapCountToday?: number | null;
  preferencesConfigured?: boolean;
};

export type RawMovementSource =
  | {
      completedCount?: unknown;
      totalDurationMinutes?: unknown;
      sessions?: unknown[];
    }
  | unknown[]
  | null;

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
  todayMovement?: RawMovementSource;
  movementHistory?: Record<string, unknown> | unknown[] | null;
  movementStorageError?: string | null;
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

export function formatDateToISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Resolves the authoritative reference date for Companion check-ins.
 * Accepts a canonical YYYY-MM-DD client date, avoiding midnight or timezone boundary shifts.
 * Falls back safely to serverDate (or new Date()) when clientDate is absent or invalid.
 */
export function resolveCompanionReferenceDate(
  clientDate?: string | null,
  serverDate: Date = new Date(),
): { referenceDate: Date; referenceDateISO: string } {
  if (clientDate) {
    const normalized = normalizeDateKeyToISO(clientDate);
    if (normalized) {
      const parts = normalized.split("-").map(Number);
      if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        // Construct local noon to ensure immunity to DST transitions
        const ref = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
        return { referenceDate: ref, referenceDateISO: normalized };
      }
    }
  }

  const sISO = formatDateToISO(serverDate);
  const sParts = sISO.split("-").map(Number);
  const fallbackRef = new Date(sParts[0], sParts[1] - 1, sParts[2], 12, 0, 0);
  return { referenceDate: fallbackRef, referenceDateISO: sISO };
}

/**
 * Normalizes a local calendar date key (e.g. 'YYYY-M-D' or 'YYYY-MM-DD') into canonical 'YYYY-MM-DD'.
 * Validates real calendar dates (rejects invalid leap days, nonexistent months/days, etc.)
 * Returns null if the input is not a valid date key string.
 */
export function normalizeDateKeyToISO(key: unknown): string | null {
  if (typeof key !== "string") return null;
  const trimmed = key.trim();
  const match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);

  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  // Validate local calendar date without timezone offset drift (noon avoids DST transitions)
  const d = new Date(year, month - 1, day, 12, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }

  const mStr = String(month).padStart(2, "0");
  const dStr = String(day).padStart(2, "0");
  return `${year}-${mStr}-${dStr}`;
}

export const COMPANION_MOVEMENT_WINDOW_DAYS = 30;

/**
 * Computes the canonical local-calendar 30-day window for Companion movement history.
 * [today - 29 days, today] (inclusive), matching the 30-day window convention used for
 * mood, symptoms, hydration, and restful days.
 */
export function getMovementHistoryWindow(referenceDate: Date = new Date()): {
  startDateISO: string;
  endDateISO: string;
} {
  const ref = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    12,
    0,
    0,
  );
  const endISO = formatDateToISO(ref);

  const start = new Date(
    ref.getFullYear(),
    ref.getMonth(),
    ref.getDate() - (COMPANION_MOVEMENT_WINDOW_DAYS - 1),
    12,
    0,
    0,
  );
  const startISO = formatDateToISO(start);

  return { startDateISO: startISO, endDateISO: endISO };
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
    const recomputed = isDerivedProfile(rawProfile)
      ? derive(
          {
            ...rawProfile,
            cycleLength: rawProfile.cycleLength ?? String(rawProfile.cycleLengthDays),
          },
          today,
        )
      : derive(rawProfile, today);
    const derived: DerivedProfile =
      isDerivedProfile(rawProfile) && !rawProfile.periodLength
        ? { ...recomputed, periodLengthDays: rawProfile.periodLengthDays }
        : recomputed;

    const cd = cycleDayFor(today, derived, today);
    const kind = kindFor(today, derived, today);
    const label = phaseLabel(kind, cd, derived.cycleLengthDays);
    const status = periodStatusFor(kind);
    const hero = heroFor(derived, today);
    const fw = fertileWindow(derived, today);
    const anchor = currentPeriodStart(derived, today);
    const ovulationOffset = derived.cycleLengthDays - 14;
    let ovulationDate: string | null = null;
    if (anchor) {
      const ovDate = new Date(
        anchor.getFullYear(),
        anchor.getMonth(),
        anchor.getDate() + ovulationOffset,
      );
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

  /* 3b. Completed Movement Sanitization (Today + History) */
  let sanitizedMovement: CompanionTodayMovementContext = {
    completedCount: 0,
    totalDurationMinutes: 0,
    sessions: [],
  };

  const todayISO = formatDateToISO(today);

  const rawMovement = sources.todayMovement;
  if (rawMovement && typeof rawMovement === "object") {
    const rawSessionsList = Array.isArray(rawMovement)
      ? rawMovement
      : Array.isArray(rawMovement.sessions)
        ? rawMovement.sessions
        : [];

    const validSessions: CompanionCompletedSessionSummary[] = [];
    for (const item of rawSessionsList) {
      if (item && typeof item === "object") {
        const raw = item as Record<string, unknown>;
        const activityId = typeof raw.activityId === "string" ? raw.activityId.trim() : "";
        const activityName = typeof raw.activityName === "string" ? raw.activityName.trim() : "";
        if (!activityId || !activityName) continue;

        // If dateKey is specified, validate and ensure it matches today's local date
        if (raw.dateKey !== undefined && raw.dateKey !== null) {
          const normalizedDateKey = normalizeDateKeyToISO(raw.dateKey);
          if (!normalizedDateKey || normalizedDateKey !== todayISO) {
            continue;
          }
        } else if (
          typeof raw.completedAt === "number" &&
          Number.isFinite(raw.completedAt) &&
          raw.completedAt > 0
        ) {
          const completedDate = new Date(raw.completedAt);
          if (formatDateToISO(completedDate) !== todayISO) {
            continue;
          }
        }

        const category =
          typeof raw.category === "string" && raw.category.trim().length > 0
            ? raw.category.trim()
            : undefined;

        let durationMinutes = 5;
        if (
          typeof raw.durationMinutes === "number" &&
          Number.isFinite(raw.durationMinutes) &&
          raw.durationMinutes > 0
        ) {
          durationMinutes = Math.min(180, Math.max(1, Math.round(raw.durationMinutes)));
        } else if (
          typeof raw.durationSeconds === "number" &&
          Number.isFinite(raw.durationSeconds) &&
          raw.durationSeconds > 0
        ) {
          durationMinutes = Math.min(180, Math.max(1, Math.round(raw.durationSeconds / 60)));
        }

        const completedAt =
          typeof raw.completedAt === "number" &&
          Number.isFinite(raw.completedAt) &&
          raw.completedAt > 0
            ? raw.completedAt
            : Date.now();

        validSessions.push({
          activityId: activityId.slice(0, 100),
          activityName: activityName.slice(0, 150),
          ...(category ? { category: category.slice(0, 50) } : {}),
          durationMinutes,
          completedAt,
        });
      }
    }

    // Up to three session summaries
    const cappedSessions = validSessions.slice(0, 3);
    const sumMinutes = validSessions.reduce((acc, s) => acc + s.durationMinutes, 0);

    let completedCount = validSessions.length;
    if (
      !Array.isArray(rawMovement) &&
      typeof rawMovement.completedCount === "number" &&
      Number.isFinite(rawMovement.completedCount) &&
      rawMovement.completedCount >= 0
    ) {
      completedCount = Math.max(validSessions.length, Math.floor(rawMovement.completedCount));
    }

    let totalDurationMinutes = sumMinutes;
    if (
      !Array.isArray(rawMovement) &&
      typeof rawMovement.totalDurationMinutes === "number" &&
      Number.isFinite(rawMovement.totalDurationMinutes) &&
      rawMovement.totalDurationMinutes >= 0
    ) {
      totalDurationMinutes = Math.max(sumMinutes, Math.floor(rawMovement.totalDurationMinutes));
    }

    sanitizedMovement = {
      completedCount,
      totalDurationMinutes,
      sessions: cappedSessions,
    };
  }

  // 3c. Historical Movement Sanitization (Multi-day grouping bounded to 30-day window)
  const movementHistoryByDate: Record<string, CompanionTodayMovementContext> = {};
  const { startDateISO: moveWindowStart, endDateISO: moveWindowEnd } =
    getMovementHistoryWindow(today);

  if (sources.movementHistory && typeof sources.movementHistory === "object") {
    if (Array.isArray(sources.movementHistory)) {
      const groupedByDate: Record<string, unknown[]> = {};
      for (const s of sources.movementHistory) {
        if (s && typeof s === "object") {
          const rec = s as Record<string, unknown>;
          let dateISO: string | null = null;
          if (rec.dateKey !== undefined && rec.dateKey !== null) {
            dateISO = normalizeDateKeyToISO(rec.dateKey);
          } else if (
            typeof rec.completedAt === "number" &&
            Number.isFinite(rec.completedAt) &&
            rec.completedAt > 0
          ) {
            dateISO = formatDateToISO(new Date(rec.completedAt));
          }
          if (dateISO && dateISO >= moveWindowStart && dateISO <= moveWindowEnd) {
            if (!groupedByDate[dateISO]) groupedByDate[dateISO] = [];
            groupedByDate[dateISO].push(s);
          }
        }
      }
      for (const [dKey, sList] of Object.entries(groupedByDate)) {
        const valids: CompanionCompletedSessionSummary[] = [];
        for (const item of sList) {
          if (item && typeof item === "object") {
            const raw = item as Record<string, unknown>;
            const activityId = typeof raw.activityId === "string" ? raw.activityId.trim() : "";
            const activityName =
              typeof raw.activityName === "string" ? raw.activityName.trim() : "";
            if (!activityId || !activityName) continue;

            const category =
              typeof raw.category === "string" && raw.category.trim().length > 0
                ? raw.category.trim()
                : undefined;

            let durationMinutes = 5;
            if (
              typeof raw.durationMinutes === "number" &&
              Number.isFinite(raw.durationMinutes) &&
              raw.durationMinutes > 0
            ) {
              durationMinutes = Math.min(180, Math.max(1, Math.round(raw.durationMinutes)));
            } else if (
              typeof raw.durationSeconds === "number" &&
              Number.isFinite(raw.durationSeconds) &&
              raw.durationSeconds > 0
            ) {
              durationMinutes = Math.min(180, Math.max(1, Math.round(raw.durationSeconds / 60)));
            }

            const completedAt =
              typeof raw.completedAt === "number" &&
              Number.isFinite(raw.completedAt) &&
              raw.completedAt > 0
                ? raw.completedAt
                : Date.now();

            valids.push({
              activityId: activityId.slice(0, 100),
              activityName: activityName.slice(0, 150),
              ...(category ? { category: category.slice(0, 50) } : {}),
              durationMinutes,
              completedAt,
            });
          }
        }
        const sumM = valids.reduce((acc, s) => acc + s.durationMinutes, 0);
        movementHistoryByDate[dKey] = {
          completedCount: valids.length,
          totalDurationMinutes: sumM,
          sessions: valids.slice(0, 3),
        };
      }
    } else {
      for (const [rawDateKey, val] of Object.entries(sources.movementHistory)) {
        const normKey = normalizeDateKeyToISO(rawDateKey);
        if (
          normKey &&
          normKey >= moveWindowStart &&
          normKey <= moveWindowEnd &&
          val &&
          typeof val === "object"
        ) {
          const sessionsList = Array.isArray(val)
            ? val
            : Array.isArray((val as { sessions?: unknown[] }).sessions)
              ? (val as { sessions?: unknown[] }).sessions!
              : [];
          const valids: CompanionCompletedSessionSummary[] = [];
          for (const item of sessionsList) {
            if (item && typeof item === "object") {
              const raw = item as Record<string, unknown>;
              const activityId = typeof raw.activityId === "string" ? raw.activityId.trim() : "";
              const activityName =
                typeof raw.activityName === "string" ? raw.activityName.trim() : "";
              if (!activityId || !activityName) continue;

              const category =
                typeof raw.category === "string" && raw.category.trim().length > 0
                  ? raw.category.trim()
                  : undefined;

              let durationMinutes = 5;
              if (
                typeof raw.durationMinutes === "number" &&
                Number.isFinite(raw.durationMinutes) &&
                raw.durationMinutes > 0
              ) {
                durationMinutes = Math.min(180, Math.max(1, Math.round(raw.durationMinutes)));
              } else if (
                typeof raw.durationSeconds === "number" &&
                Number.isFinite(raw.durationSeconds) &&
                raw.durationSeconds > 0
              ) {
                durationMinutes = Math.min(180, Math.max(1, Math.round(raw.durationSeconds / 60)));
              }

              const completedAt =
                typeof raw.completedAt === "number" &&
                Number.isFinite(raw.completedAt) &&
                raw.completedAt > 0
                  ? raw.completedAt
                  : Date.now();

              valids.push({
                activityId: activityId.slice(0, 100),
                activityName: activityName.slice(0, 150),
                ...(category ? { category: category.slice(0, 50) } : {}),
                durationMinutes,
                completedAt,
              });
            }
          }
          const sumM = valids.reduce((acc, s) => acc + s.durationMinutes, 0);
          movementHistoryByDate[normKey] = {
            completedCount: valids.length,
            totalDurationMinutes: sumM,
            sessions: valids.slice(0, 3),
          };
        }
      }
    }
  }

  // Ensure today's sanitized movement is mirrored into movementHistory for consistent date lookups
  if (sanitizedMovement.completedCount > 0 || !movementHistoryByDate[todayISO]) {
    movementHistoryByDate[todayISO] = sanitizedMovement;
  }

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
    movement: sanitizedMovement,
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
    movementHistory: movementHistoryByDate,
    movementStorageError: sources.movementStorageError ?? null,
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
