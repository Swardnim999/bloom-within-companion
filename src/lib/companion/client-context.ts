import { useEffect, useState } from "react";
import {
  type CompanionContext,
  type RawCompanionSources,
  type CompanionPhaseInsight,
  buildCompanionContext,
  getMovementHistoryWindow,
  normalizeDateKeyToISO,
} from "./context";
import { deriveHistoricalContext, type DailyRecordInput } from "./historical-context";
import { readProfile, derive, type DerivedProfile } from "@/lib/profile-store";
import { todayKey, getMoodFor } from "@/lib/mood-store";
import { getSymptomsFor } from "@/lib/symptoms-store";
import { getWaterFor, getOnPeriodFor, computeHydrationStats } from "@/lib/daily-log-store";
import { computeRestfulDays } from "@/lib/restful-days";
import { computePhaseInsights, type PhaseName } from "@/lib/emotional-patterns";
import { kindFor } from "@/lib/cycle";
import {
  getPreferences as getNourishPreferences,
  getTodayPlan as getNourishTodayPlan,
  getMealSwaps as getNourishMealSwaps,
  NOURISH_EVENT,
} from "@/lib/nourish/nourish-store";
import {
  getCompletedMoveSessions,
  readAllMoveSessions,
  MOVE_SESSIONS_EVENT,
} from "@/lib/move/move-session-store";
import { getCachedUserId } from "@/lib/session";

const WATER_KEY = "bloom.water.byDay.v1";

const STORE_EVENTS = [
  "bloom-profile-updated",
  "bloom-mood-change",
  "bloom-symptoms-change",
  "bloom-water-change",
  "bloom-period-change",
  "bloom-journal-change",
  MOVE_SESSIONS_EVENT,
  NOURISH_EVENT,
] as const;

function readWaterAll(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(WATER_KEY) || "{}");
  } catch {
    return {};
  }
}

function phaseNameFor(kind: string): PhaseName | null {
  switch (kind) {
    case "period":
    case "predicted":
      return "Menstrual";
    case "ovulation":
    case "fertile":
      return "Ovulation";
    case "follicular":
      return "Follicular";
    case "luteal":
      return "Luteal";
    default:
      return null;
  }
}

/**
 * Reads all relevant Bloom client stores and returns a sanitized CompanionContext.
 * Gracefully handles SSR environments by returning safe defaults.
 */
export function readCurrentCompanionContext(options?: {
  date?: Date;
  userId?: string | null;
}): CompanionContext {
  const targetDate = options?.date ? new Date(options.date) : new Date();

  if (typeof window === "undefined") {
    return buildCompanionContext({ todayDate: targetDate });
  }

  const dateKey = todayKey(targetDate);
  const effectiveUserId =
    options?.userId !== undefined
      ? options.userId && options.userId.trim()
        ? options.userId.trim()
        : null
      : getCachedUserId();

  const profile = readProfile();
  const derived: DerivedProfile = derive(profile);

  const mood = getMoodFor(dateKey);
  const symptoms = getSymptomsFor(dateKey);
  const waterGlasses = getWaterFor(dateKey);

  const allWater = readWaterAll();
  const hydrationStats = computeHydrationStats(allWater);

  const restfulDays = computeRestfulDays(30);
  const targetDayStart = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
  ).getTime();
  const isRestfulDay = restfulDays.some((r) => r.dayStart === targetDayStart);

  let phaseInsight = null;
  let allPhaseInsights: Record<string, CompanionPhaseInsight> | null = null;
  if (derived.lastPeriod) {
    const kind = kindFor(targetDate, derived);
    const pName = phaseNameFor(kind);
    const insights = computePhaseInsights(derived);
    if (pName && insights[pName]) {
      phaseInsight = insights[pName];
    }
    allPhaseInsights = {
      Follicular: {
        phase: insights.Follicular.phase,
        daysLogged: insights.Follicular.daysLogged,
        cardNote: insights.Follicular.cardNote,
        reflection: insights.Follicular.reflection,
        gentleInsight: insights.Follicular.gentleInsight,
        topMoods: (insights.Follicular.moods ?? []).map((m) => m.label),
        topSymptoms: (insights.Follicular.symptoms ?? []).map((s) => s.label),
        topWellness: (insights.Follicular.wellness ?? []).map((w) => w.label),
      },
      Ovulation: {
        phase: insights.Ovulation.phase,
        daysLogged: insights.Ovulation.daysLogged,
        cardNote: insights.Ovulation.cardNote,
        reflection: insights.Ovulation.reflection,
        gentleInsight: insights.Ovulation.gentleInsight,
        topMoods: (insights.Ovulation.moods ?? []).map((m) => m.label),
        topSymptoms: (insights.Ovulation.symptoms ?? []).map((s) => s.label),
        topWellness: (insights.Ovulation.wellness ?? []).map((w) => w.label),
      },
      Luteal: {
        phase: insights.Luteal.phase,
        daysLogged: insights.Luteal.daysLogged,
        cardNote: insights.Luteal.cardNote,
        reflection: insights.Luteal.reflection,
        gentleInsight: insights.Luteal.gentleInsight,
        topMoods: (insights.Luteal.moods ?? []).map((m) => m.label),
        topSymptoms: (insights.Luteal.symptoms ?? []).map((s) => s.label),
        topWellness: (insights.Luteal.wellness ?? []).map((w) => w.label),
      },
      Menstrual: {
        phase: insights.Menstrual.phase,
        daysLogged: insights.Menstrual.daysLogged,
        cardNote: insights.Menstrual.cardNote,
        reflection: insights.Menstrual.reflection,
        gentleInsight: insights.Menstrual.gentleInsight,
        topMoods: (insights.Menstrual.moods ?? []).map((m) => m.label),
        topSymptoms: (insights.Menstrual.symptoms ?? []).map((s) => s.label),
        topWellness: (insights.Menstrual.wellness ?? []).map((w) => w.label),
      },
    };
  }

  // Derive historical context from local 30-day window
  const allWaters = readWaterAll();
  const localDailyRecords: DailyRecordInput[] = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(targetDate);
    d.setDate(targetDate.getDate() - i);
    const k = todayKey(d);
    const m = getMoodFor(k);
    const s = getSymptomsFor(k);
    const rawWater = allWaters[k];
    const hasWaterLogged = typeof rawWater === "number" && !isNaN(rawWater) && rawWater >= 0;
    const w = hasWaterLogged ? rawWater : null;
    const onPeriod = getOnPeriodFor(k);
    if (m || s.length > 0 || hasWaterLogged || onPeriod) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      localDailyRecords.push({
        date: iso,
        mood: m,
        symptoms: s,
        waterGlasses: w,
        onPeriod,
      });
    }
  }
  const historical = deriveHistoricalContext(localDailyRecords, {
    periodDays: 30,
    today: targetDate,
    profile: derived,
  });

  const nourishPreferences = getNourishPreferences(effectiveUserId);
  const nourishPlan = getNourishTodayPlan(dateKey, effectiveUserId);
  const nourishSwaps = getNourishMealSwaps(dateKey, effectiveUserId);

  const moveSessions = getCompletedMoveSessions(dateKey);
  const completedCount = moveSessions.length;
  const totalDurationMinutes = moveSessions.reduce((acc, s) => {
    return acc + Math.max(1, Math.round(s.durationSeconds / 60));
  }, 0);
  const sessionSummaries = moveSessions.slice(0, 3).map((s) => ({
    activityId: s.activityId,
    activityName: s.activityName,
    category: s.category,
    durationMinutes: Math.max(1, Math.round(s.durationSeconds / 60)),
    completedAt: s.completedAt,
    dateKey: s.dateKey,
  }));

  const allMoveSessions = readAllMoveSessions();
  const { startDateISO: moveWindowStart, endDateISO: moveWindowEnd } =
    getMovementHistoryWindow(targetDate);
  const boundedMoveSessions = allMoveSessions.filter((s) => {
    const sISO = normalizeDateKeyToISO(s.dateKey);
    return Boolean(sISO && sISO >= moveWindowStart && sISO <= moveWindowEnd);
  });

  const sources: RawCompanionSources = {
    profile: derived,
    todayDate: targetDate,
    todayMood: mood,
    todaySymptoms: symptoms,
    todayWaterGlasses: waterGlasses,
    hydrationStreak: hydrationStats.streak,
    hydrationWeeklyAverage: hydrationStats.hasData ? hydrationStats.weeklyAverage : null,
    isRestfulDay,
    restfulDaysCountPastMonth: restfulDays.length,
    todayMovement: {
      completedCount,
      totalDurationMinutes,
      sessions: sessionSummaries,
    },
    movementHistory: boundedMoveSessions,
    phaseInsight,
    allPhaseInsights,
    historical,
    nourish: {
      preferences: nourishPreferences,
      todayPlan: nourishPlan,
      swapCountToday: nourishSwaps.length,
    },
  };

  return buildCompanionContext(sources);
}

/**
 * React hook that returns the active CompanionContext and updates in real time
 * whenever local stores (profile, mood, symptoms, hydration, etc.) change.
 */
export function useCompanionContext(options?: {
  date?: Date;
  userId?: string | null;
}): CompanionContext {
  const [context, setContext] = useState<CompanionContext>(() =>
    readCurrentCompanionContext(options),
  );

  const targetDate = options?.date;
  const targetUserId = options?.userId;

  useEffect(() => {
    const refresh = () =>
      setContext(readCurrentCompanionContext({ date: targetDate, userId: targetUserId }));
    refresh();

    STORE_EVENTS.forEach((evt) => window.addEventListener(evt, refresh));
    window.addEventListener("storage", refresh);

    return () => {
      STORE_EVENTS.forEach((evt) => window.removeEventListener(evt, refresh));
      window.removeEventListener("storage", refresh);
    };
  }, [targetDate, targetUserId]);

  return context;
}

/**
 * Optional development-only inspection helper.
 *
 * Safely logs the sanitized CompanionContext to the browser console.
 * Strictly avoids exposing any private tokens, raw DB records, or journal text.
 * No-op in production.
 */
export function inspectCompanionContext(ctx: CompanionContext): void {
  if (typeof window === "undefined" || !import.meta.env.DEV) return;
  console.groupCollapsed("[Bloom Companion Context] Sanitized Personalization Context");
  console.log("User:", ctx.user);
  console.log("Cycle:", ctx.cycle);
  console.log("Today:", ctx.today);
  console.log("Patterns:", ctx.patterns);
  if (ctx.nourish) {
    console.log("Nourish:", ctx.nourish);
  }
  console.groupEnd();
}
