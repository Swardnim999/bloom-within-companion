/**
 * Milestone 1J-C — Read-Only Action Executor & Canonical Formatter
 *
 * Controlled server-side executor for validated Companion read actions.
 * Dispatches strictly via a closed switch statement to canonical application logic.
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. CLOSED DISPATCH: Explicit switch statement; zero dynamic function lookup or eval.
 * 2. ZERO WRITE OPERATIONS: Pure read-only execution over sanitized context.
 * 3. AUTHORITATIVE DATA: Operates strictly over server-authenticated CompanionContext.
 * 4. TRUTHFUL MISSING-DATA SEMANTICS:
 *    - Unlogged water ≠ 0 glasses consumed ("You haven't logged any water today yet").
 *    - Missing cycle data ≠ invented phase ("I don't have enough cycle information yet").
 *    - Missing mood/symptoms ≠ invented state.
 * 5. PRIVACY PRESERVATION: Never queries or exposes journal text, private notes, or credentials.
 * 6. CANONICAL PERSONA FORMATTING: Formats responses naturally in Bloom's voice.
 */

import type { DayKind } from "@/lib/cycle";
import {
  type CompanionContext,
  type CompanionTodayMovementContext,
  normalizeDateKeyToISO,
  getMovementHistoryWindow,
} from "./context";
import {
  type CompanionActionResult,
  type CompanionReadAction,
  type GetPhasePatternsPayload,
  type GetCycleHistoryPayload,
  type GetWellnessSummaryPayload,
  type GetMoveRecommendationsPayload,
  COMPANION_READ_ACTIONS,
} from "./actions";
import {
  buildMoveContextFromCompanionContext,
  getMoveRecommendations,
  type ActivityCategory,
  type RecommendedActivitySummary,
} from "@/lib/move";
import { getCompletedMoveSessions, getLastMoveStorageError } from "@/lib/move/move-session-store";
import {
  detectCyclePredictionSubtype,
  detectRecentPatternsSubtype,
  detectSpecificSymptom,
  extractTargetPhase,
  detectCycleHistorySubtype,
  detectWellnessSubtype,
  detectRequestedDurationMinutes,
  extractMovementQueryDate,
  type CyclePredictionSubtype,
  type RecentPatternsSubtype,
  type CycleHistorySubtype,
  type WellnessSubtype,
} from "./read-actions";
import { type PhaseName, NOT_ENOUGH_YET } from "@/lib/emotional-patterns";
import { RESTFUL_MOODS } from "@/lib/restful-days";

function titleCase(s: string): string {
  if (!s) return "";
  return s
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/* ─── 1. Sanitized Data Structures ─────────────────────────────────────── */

export type TodaySummaryReadData = {
  date: string;
  hasAnyLog: boolean;
  mood: { key: string; label: string } | null;
  symptoms: string[];
  hydration: {
    hasLoggedToday: boolean;
    glasses: number;
    streak: number;
    weeklyAverage: number | null;
  };
  onPeriod: boolean;
  isRestfulDay: boolean;
};

export type CyclePhaseReadData = {
  hasCycleData: boolean;
  cycleDay: number | null;
  phase: DayKind | null;
  phaseLabel: string | null;
  status: string;
  daysToNextPeriod: number | null;
  isFertile: boolean;
  isOvulation: boolean;
};

export type HydrationStatusReadData = {
  hasLoggedToday: boolean;
  glasses: number;
  streak: number;
  weeklyAverage: number | null;
};

export type CyclePredictionsReadData = {
  hasCycleData: boolean;
  cycleDay: number | null;
  phase: DayKind | null;
  subtype: CyclePredictionSubtype;
  nextPeriodDate: string | null;
  daysToNextPeriod: number | null;
  fertileWindow: { start: string; end: string } | null;
  ovulationDate: string | null;
};

export type RecentPatternsReadData = {
  hasHistoricalData: boolean;
  periodDays: number;
  totalDaysWithLogs: number;
  subtype: RecentPatternsSubtype;
  specificSymptom?: {
    key: string;
    label: string;
    daysLogged: number;
  } | null;
  restfulDaysCount: number;
  frequentActivities: string[];
  topSymptoms: Array<{ key: string; label: string; daysLogged: number; category: string }>;
  dominantMood: { key: string; label: string; daysLogged: number } | null;
  topMoods: Array<{ key: string; label: string; daysLogged: number }>;
  hydration: {
    loggedDays: number;
    averageGlasses: number | null;
    recentLoggedDays: number;
    recentAverageGlasses: number | null;
    streak: number;
  } | null;
};

export type PhasePatternsReadData = {
  hasCycleData: boolean;
  requestedPhase?: "follicular" | "ovulation" | "luteal" | "menstrual";
  resolvedPhase: "Follicular" | "Ovulation" | "Luteal" | "Menstrual" | null;
  hasData: boolean;
  daysLogged: number;
  cardNote: string;
  reflection: string;
  gentleInsight: string | null;
  topMoods: string[];
  topSymptoms: string[];
  topWellness: string[];
};

export type CycleHistoryReadData = {
  hasCycleData: boolean;
  subtype: CycleHistorySubtype;
  lastPeriodDate: string | null;
  currentCycleStartDate: string | null;
  cycleDay: number | null;
  cycleLengthDays: number | null;
  periodLengthDays: number | null;
  periodDaysLogged: number;
  daysLoggedThisCycle: number;
  cycleSymptoms: Array<{ key: string; label: string; daysLogged: number }>;
  cycleMoods: Array<{ key: string; label: string; daysLogged: number }>;
  dominantMood: { key: string; label: string; daysLogged: number } | null;
};

export type WellnessSummaryReadData = {
  isRestfulDay: boolean;
  subtype: WellnessSubtype;
  wellnessActivities: string[];
  movement?: CompanionTodayMovementContext;
  qualifyingFactors: {
    hasRestfulMood: boolean;
    moodLabel: string | null;
    hasWellnessActivities: boolean;
    activityCount: number;
    hasRestfulHydration: boolean;
    waterGlasses: number | null;
    hasJournalEntry: boolean;
  };
  restfulDaysPastMonth: number;
  targetDate?: string;
  targetDateISO?: string | null;
  isSpecificDurationQuery?: boolean;
  isInvalidDate?: boolean;
  isOutsideHistoryWindow?: boolean;
  storageError?: string | null;
};

export type CompanionReadActionDataMap = {
  get_today_summary: TodaySummaryReadData;
  get_cycle_phase: CyclePhaseReadData;
  get_hydration_status: HydrationStatusReadData;
  get_cycle_predictions: CyclePredictionsReadData;
  get_recent_patterns: RecentPatternsReadData;
  get_phase_patterns: PhasePatternsReadData;
  get_cycle_history: CycleHistoryReadData;
  get_wellness_summary: WellnessSummaryReadData;
};

/* ─── 2. Canonical Readers ─────────────────────────────────────────────── */

function readTodaySummary(context: CompanionContext): TodaySummaryReadData {
  const { today, cycle } = context;
  const onPeriod = cycle.phase === "period" || cycle.phase === "predicted";
  const hasAnyLog = Boolean(
    today.mood ||
    today.symptoms.all.length > 0 ||
    today.hydration.hasLoggedToday ||
    onPeriod ||
    today.selfCare.isRestfulDay,
  );

  return {
    date: today.date,
    hasAnyLog,
    mood: today.mood,
    symptoms: today.symptoms.all,
    hydration: {
      hasLoggedToday: today.hydration.hasLoggedToday,
      glasses: today.hydration.glasses,
      streak: today.hydration.streak,
      weeklyAverage: today.hydration.weeklyAverage,
    },
    onPeriod,
    isRestfulDay: today.selfCare.isRestfulDay,
  };
}

function readCyclePhase(context: CompanionContext): CyclePhaseReadData {
  const { cycle } = context;
  return {
    hasCycleData: cycle.hasCycleData,
    cycleDay: cycle.cycleDay,
    phase: cycle.phase,
    phaseLabel: cycle.phaseLabel,
    status: cycle.status,
    daysToNextPeriod: cycle.daysToNextPeriod,
    isFertile: cycle.isFertile,
    isOvulation: cycle.isOvulation,
  };
}

function readHydrationStatus(context: CompanionContext): HydrationStatusReadData {
  const { hydration } = context.today;
  return {
    hasLoggedToday: hydration.hasLoggedToday,
    glasses: hydration.glasses,
    streak: hydration.streak,
    weeklyAverage: hydration.weeklyAverage,
  };
}

function readCyclePredictions(
  context: CompanionContext,
  userMessage?: string,
): CyclePredictionsReadData {
  const { cycle } = context;
  const subtype = userMessage ? detectCyclePredictionSubtype(userMessage) : "next_period";

  return {
    hasCycleData: cycle.hasCycleData,
    cycleDay: cycle.cycleDay,
    phase: cycle.phase,
    subtype,
    nextPeriodDate: cycle.nextPeriodDate,
    daysToNextPeriod: cycle.daysToNextPeriod,
    fertileWindow: cycle.fertileWindow,
    ovulationDate: cycle.ovulationDate,
  };
}

function readRecentPatterns(
  context: CompanionContext,
  userMessage?: string,
): RecentPatternsReadData {
  const hist = context.historical;
  const subtype = userMessage ? detectRecentPatternsSubtype(userMessage) : "general";
  const periodDays = hist?.periodDays ?? 30;
  const totalDaysWithLogs = hist?.totalDaysWithLogs ?? 0;
  const hasHistoricalData = Boolean(hist && totalDaysWithLogs > 0);

  let specificSymptomData: RecentPatternsReadData["specificSymptom"] = null;
  if (userMessage && subtype === "symptoms") {
    const specific = detectSpecificSymptom(userMessage);
    if (specific) {
      const match = hist?.symptoms?.frequent.find(
        (f) => f.key.toLowerCase() === specific.toLowerCase(),
      );
      specificSymptomData = {
        key: specific,
        label: match?.label ?? specific.charAt(0).toUpperCase() + specific.slice(1),
        daysLogged: match?.daysLogged ?? 0,
      };
    }
  }

  const restfulDaysCount = hist?.wellness?.restfulDaysCount ?? 0;
  const frequentActivities = hist?.wellness?.frequentActivities ?? [];

  const topSymptoms = (hist?.symptoms?.frequent ?? []).slice(0, 5).map((s) => ({
    key: s.key,
    label: s.label,
    daysLogged: s.daysLogged,
    category: s.category,
  }));

  const dominantMood = hist?.mood?.dominantMood ?? null;
  const topMoods = (hist?.mood?.frequencies ?? []).slice(0, 5).map((m) => ({
    key: m.key,
    label: m.label,
    daysLogged: m.daysLogged,
  }));

  const hydration = hist?.hydration ?? null;

  return {
    hasHistoricalData,
    periodDays,
    totalDaysWithLogs,
    subtype,
    specificSymptom: specificSymptomData,
    restfulDaysCount,
    frequentActivities,
    topSymptoms,
    dominantMood,
    topMoods,
    hydration,
  };
}

function mapKindToPhaseName(kind: DayKind | null | undefined): PhaseName | null {
  if (!kind) return null;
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

function mapPayloadPhaseToPhaseName(phase?: string): PhaseName | null {
  if (!phase) return null;
  switch (phase.toLowerCase()) {
    case "follicular":
      return "Follicular";
    case "ovulation":
      return "Ovulation";
    case "luteal":
      return "Luteal";
    case "menstrual":
      return "Menstrual";
    default:
      return null;
  }
}

function readPhasePatterns(
  context: CompanionContext,
  payload?: unknown,
  userMessage?: string,
): PhasePatternsReadData {
  const typedPayload = payload as GetPhasePatternsPayload | undefined;
  const requestedPhase =
    typedPayload?.phase ?? (userMessage ? extractTargetPhase(userMessage) : undefined);

  let resolvedPhase: PhaseName | null = null;
  if (requestedPhase) {
    resolvedPhase = mapPayloadPhaseToPhaseName(requestedPhase);
  } else {
    // When user says "this phase" / "current phase", resolve from authoritative context.cycle.phase
    resolvedPhase = mapKindToPhaseName(context.cycle.phase);
  }

  if (!resolvedPhase) {
    return {
      hasCycleData: false,
      requestedPhase,
      resolvedPhase: null,
      hasData: false,
      daysLogged: 0,
      cardNote: NOT_ENOUGH_YET,
      reflection: NOT_ENOUGH_YET,
      gentleInsight: null,
      topMoods: [],
      topSymptoms: [],
      topWellness: [],
    };
  }

  // Look up insight for resolvedPhase
  const allInsights = context.patterns.allPhaseInsights;
  let insight = allInsights?.[resolvedPhase];
  if (!insight && context.patterns.currentPhaseInsight) {
    if (context.patterns.currentPhaseInsight.phase.toLowerCase() === resolvedPhase.toLowerCase()) {
      insight = context.patterns.currentPhaseInsight;
    }
  }

  if (insight) {
    return {
      hasCycleData: true,
      requestedPhase,
      resolvedPhase,
      hasData: insight.daysLogged > 0,
      daysLogged: insight.daysLogged,
      cardNote: insight.cardNote,
      reflection: insight.reflection,
      gentleInsight: insight.gentleInsight,
      topMoods: insight.topMoods ?? [],
      topSymptoms: insight.topSymptoms ?? [],
      topWellness: insight.topWellness ?? [],
    };
  }

  return {
    hasCycleData: true,
    requestedPhase,
    resolvedPhase,
    hasData: false,
    daysLogged: 0,
    cardNote: NOT_ENOUGH_YET,
    reflection: NOT_ENOUGH_YET,
    gentleInsight: null,
    topMoods: [],
    topSymptoms: [],
    topWellness: [],
  };
}

function readCycleHistory(
  context: CompanionContext,
  payload?: unknown,
  userMessage?: string,
): CycleHistoryReadData {
  const { cycle, historical, today } = context;
  const typedPayload = payload as GetCycleHistoryPayload | undefined;
  const subtype: CycleHistorySubtype =
    typedPayload?.subtype ?? (userMessage ? detectCycleHistorySubtype(userMessage) : "general");

  const hasCycleData = cycle.hasCycleData;
  const lastPeriodDate = cycle.lastPeriodDate ?? null;
  const currentCycleStartDate = cycle.currentCycleStartDate ?? null;
  const cycleDay = cycle.cycleDay ?? null;
  const cycleLengthDays = cycle.cycleLengthDays ?? null;
  const periodLengthDays = cycle.periodLengthDays ?? null;

  // Derive period days logged this cycle from historical cycle observations if available
  let periodDaysLogged = historical?.cycle?.currentCyclePeriodDaysCount ?? 0;
  const todayIsPeriod = cycle.phase === "period" || cycle.phase === "predicted";
  if (periodDaysLogged === 0 && todayIsPeriod) {
    periodDaysLogged = 1;
  }

  const daysLoggedThisCycle =
    historical?.cycle?.currentCycleDaysLogged ??
    (todayIsPeriod || today.mood || today.symptoms.all.length > 0 ? 1 : 0);

  // Symptoms and moods from current cycle
  const cycleSymptoms = (historical?.cycle?.currentCycleSymptoms ?? []).slice();
  for (const s of today.symptoms.all) {
    const sLower = s.toLowerCase();
    if (!cycleSymptoms.some((item) => item.key.toLowerCase() === sLower)) {
      cycleSymptoms.push({
        key: sLower,
        label: s.charAt(0).toUpperCase() + s.slice(1),
        daysLogged: 1,
      });
    }
  }

  const cycleMoods = (historical?.cycle?.currentCycleMoods ?? []).slice();
  if (today.mood) {
    const mKey = today.mood.key.toLowerCase();
    if (!cycleMoods.some((item) => item.key.toLowerCase() === mKey)) {
      cycleMoods.push({
        key: mKey,
        label: today.mood.label,
        daysLogged: 1,
      });
    }
  }

  const dominantMood = cycleMoods.length > 0 ? cycleMoods[0] : null;

  return {
    hasCycleData,
    subtype,
    lastPeriodDate,
    currentCycleStartDate,
    cycleDay,
    cycleLengthDays,
    periodLengthDays,
    periodDaysLogged,
    daysLoggedThisCycle,
    cycleSymptoms,
    cycleMoods,
    dominantMood,
  };
}

function resolveTargetMovementDate(
  context: CompanionContext,
  rawDateKey?: string | null,
): { targetDate: string; targetDateISO: string | null; isInvalidDate: boolean } {
  if (!rawDateKey || rawDateKey === "today") {
    return {
      targetDate: "today",
      targetDateISO: context.today.date ?? null,
      isInvalidDate: false,
    };
  }

  if (rawDateKey === "yesterday") {
    if (context.today.date) {
      const parts = context.today.date.split("-").map(Number);
      if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        const [y, m, d] = parts;
        const dObj = new Date(y, m - 1, d - 1, 12, 0, 0);
        const yISO = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, "0")}-${String(dObj.getDate()).padStart(2, "0")}`;
        return {
          targetDate: "yesterday",
          targetDateISO: yISO,
          isInvalidDate: false,
        };
      }
    }
    const now = new Date();
    const dObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0);
    const yISO = `${dObj.getFullYear()}-${String(dObj.getMonth() + 1).padStart(2, "0")}-${String(dObj.getDate()).padStart(2, "0")}`;
    return {
      targetDate: "yesterday",
      targetDateISO: yISO,
      isInvalidDate: false,
    };
  }

  // Explicit calendar date
  const normalized = normalizeDateKeyToISO(rawDateKey);
  if (!normalized) {
    return {
      targetDate: rawDateKey,
      targetDateISO: null,
      isInvalidDate: true,
    };
  }

  return {
    targetDate: rawDateKey,
    targetDateISO: normalized,
    isInvalidDate: false,
  };
}

function readWellnessSummary(
  context: CompanionContext,
  payload?: unknown,
  userMessage?: string,
): WellnessSummaryReadData {
  const { today } = context;
  const typedPayload = payload as
    | (GetWellnessSummaryPayload & { dateKey?: string; date?: string })
    | undefined;
  const subtype =
    typedPayload?.subtype ?? (userMessage ? detectWellnessSubtype(userMessage) : "general");

  const rawDateKey =
    typedPayload?.dateKey ??
    typedPayload?.date ??
    (userMessage ? extractMovementQueryDate(userMessage) : undefined);

  const { targetDate, targetDateISO, isInvalidDate } = resolveTargetMovementDate(
    context,
    rawDateKey,
  );

  const isSpecificDurationQuery = Boolean(
    userMessage &&
    /\b(?:how\s+many\s+minutes|duration|how\s+long|how\s+much\s+time)\b/i.test(userMessage),
  );

  let movement: CompanionTodayMovementContext | undefined;
  let storageError: string | null = context.movementStorageError ?? null;
  let isOutsideHistoryWindow = false;

  let windowStartISO = "";
  let windowEndISO = "";
  if (context.today.date) {
    const parts = context.today.date.split("-").map(Number);
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      const todayObj = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
      const w = getMovementHistoryWindow(todayObj);
      windowStartISO = w.startDateISO;
      windowEndISO = w.endDateISO;
    }
  }
  if (!windowStartISO || !windowEndISO) {
    const w = getMovementHistoryWindow(new Date());
    windowStartISO = w.startDateISO;
    windowEndISO = w.endDateISO;
  }

  if (isInvalidDate) {
    movement = {
      completedCount: 0,
      totalDurationMinutes: 0,
      sessions: [],
    };
  } else if (targetDateISO) {
    if (targetDateISO < windowStartISO || targetDateISO > windowEndISO) {
      isOutsideHistoryWindow = true;
      movement = {
        completedCount: 0,
        totalDurationMinutes: 0,
        sessions: [],
      };
    } else {
      // 1. Check authoritative sanitized context
      if (targetDateISO === context.today.date && context.today.movement) {
        movement = context.today.movement;
      } else if (context.movementHistory?.[targetDateISO]) {
        movement = context.movementHistory[targetDateISO];
      }

      // 2. Query store directly if not present in context (client-side execution or test environment)
      if (!movement) {
        try {
          const localSessions = getCompletedMoveSessions(targetDateISO);
          if (!storageError) {
            storageError = getLastMoveStorageError();
          }
          if (localSessions.length > 0) {
            const completedCount = localSessions.length;
            const totalDurationMinutes = localSessions.reduce(
              (acc, s) => acc + Math.max(1, Math.round(s.durationSeconds / 60)),
              0,
            );
            const sessions = localSessions.slice(0, 3).map((s) => ({
              activityId: s.activityId,
              activityName: s.activityName,
              category: s.category,
              durationMinutes: Math.max(1, Math.round(s.durationSeconds / 60)),
              completedAt: s.completedAt,
              dateKey: s.dateKey,
            }));
            movement = {
              completedCount,
              totalDurationMinutes,
              sessions,
            };
          } else {
            movement = {
              completedCount: 0,
              totalDurationMinutes: 0,
              sessions: [],
            };
          }
        } catch {
          storageError = "storage_access_error";
          movement = {
            completedCount: 0,
            totalDurationMinutes: 0,
            sessions: [],
          };
        }
      }
    }
  } else {
    movement = context.today.movement;
  }

  const isRestfulDay = Boolean(today.selfCare.isRestfulDay);
  const rawActivities = today.selfCare.wellnessActivitiesLogged ?? today.symptoms.wellness ?? [];
  const wellnessActivities = Array.from(new Set(rawActivities));

  const moodKey = today.mood?.key?.toLowerCase();
  const hasRestfulMood = Boolean(moodKey && (RESTFUL_MOODS as readonly string[]).includes(moodKey));
  const moodLabel = today.mood ? today.mood.label : null;

  const hasWellnessActivities = wellnessActivities.length > 0;
  const activityCount = wellnessActivities.length;

  const hasLoggedWater = today.hydration.hasLoggedToday;
  const waterGlasses = hasLoggedWater ? today.hydration.glasses : null;
  const hasRestfulHydration = Boolean(waterGlasses != null && waterGlasses >= 6);

  const localScore =
    (hasRestfulMood ? 1 : 0) + (hasWellnessActivities ? 1 : 0) + (hasRestfulHydration ? 1 : 0);
  const hasJournalEntry = isRestfulDay && localScore < 2;

  const restfulDaysPastMonth =
    context.patterns?.restfulDaysCountPastMonth ??
    context.historical?.wellness?.restfulDaysCount ??
    0;

  return {
    isRestfulDay,
    subtype,
    wellnessActivities,
    movement,
    qualifyingFactors: {
      hasRestfulMood,
      moodLabel,
      hasWellnessActivities,
      activityCount,
      hasRestfulHydration,
      waterGlasses,
      hasJournalEntry,
    },
    restfulDaysPastMonth,
    targetDate,
    targetDateISO,
    isSpecificDurationQuery,
    isInvalidDate,
    isOutsideHistoryWindow,
    storageError,
  };
}

export type MoveRecommendationsReadData = {
  hasSafetyPause: boolean;
  safetyNotice: string | null;
  hasRecommendations: boolean;
  requestedDurationMinutes?: number;
  recommendations: RecommendedActivitySummary[];
  contextSummary: {
    cyclePhase?: string;
    energyLevel?: string;
    topSymptoms: string[];
  };
};

function readMoveRecommendations(
  context: CompanionContext,
  payload?: unknown,
  userMessage?: string,
): MoveRecommendationsReadData {
  const typedPayload = payload as GetMoveRecommendationsPayload | undefined;

  // 1. Convert available CompanionContext to MoveRecommendationContext
  const moveContext = buildMoveContextFromCompanionContext(context, {
    userMessage,
    payload: typedPayload,
  });

  // 2. Fetch authoritative recommendations through pure Move boundary
  const category = typedPayload?.category as ActivityCategory | undefined;
  const summary = getMoveRecommendations(moveContext, 4, category);

  const hasSafetyPause = Boolean(summary.safetyNotice);
  const safetyNotice = summary.safetyNotice ?? null;
  const hasRecommendations = summary.recommendations.length > 0;

  const requestedDurationMinutes =
    typedPayload?.durationMinutes ??
    (userMessage ? detectRequestedDurationMinutes(userMessage) : undefined);

  const recommendations = summary.recommendations.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    durationMinutes: r.durationMinutes,
    intensity: r.intensity,
    equipment: [...r.equipment],
    matchReasons: [...r.matchReasons],
    description: r.description ?? "",
    instructions: r.instructions ? [...r.instructions] : [],
    safetyNotes: r.safetyNotes ? [...r.safetyNotes] : [],
  }));

  return {
    hasSafetyPause,
    safetyNotice,
    hasRecommendations,
    ...(requestedDurationMinutes ? { requestedDurationMinutes } : {}),
    recommendations,
    contextSummary: {
      cyclePhase: summary.contextSummary.cyclePhase,
      energyLevel: summary.contextSummary.energyLevel,
      topSymptoms: [...summary.contextSummary.topSymptoms],
    },
  };
}

export type ReadActionExecutionResult =
  | {
      action: "get_today_summary";
      status: "success";
      data: TodaySummaryReadData;
      message?: string;
    }
  | {
      action: "get_cycle_phase";
      status: "success";
      data: CyclePhaseReadData;
      message?: string;
    }
  | {
      action: "get_hydration_status";
      status: "success";
      data: HydrationStatusReadData;
      message?: string;
    }
  | {
      action: "get_cycle_predictions";
      status: "success";
      data: CyclePredictionsReadData;
      message?: string;
    }
  | {
      action: "get_recent_patterns";
      status: "success";
      data: RecentPatternsReadData;
      message?: string;
    }
  | {
      action: "get_phase_patterns";
      status: "success";
      data: PhasePatternsReadData;
      message?: string;
    }
  | {
      action: "get_cycle_history";
      status: "success";
      data: CycleHistoryReadData;
      message?: string;
    }
  | {
      action: "get_wellness_summary";
      status: "success";
      data: WellnessSummaryReadData;
      message?: string;
    }
  | {
      action: "get_move_recommendations";
      status: "success";
      data: MoveRecommendationsReadData;
      message?: string;
    }
  | {
      action: CompanionReadAction;
      status: "error";
      error: string;
    };

/* ─── 3. Closed Action Executor ────────────────────────────────────────── */

/**
 * Executes an authorized read action against the authoritative CompanionContext.
 * Guaranteed to produce a strictly validated 1J-A CompanionActionResult.
 */
export function executeCompanionReadAction(
  action: CompanionReadAction,
  context: CompanionContext,
  options?: { userMessage?: string; payload?: unknown },
): ReadActionExecutionResult {
  if (!COMPANION_READ_ACTIONS.includes(action)) {
    return {
      action,
      status: "error",
      error: `Unsupported read action: '${String(action)}'`,
    };
  }

  switch (action) {
    case "get_today_summary": {
      const data = readTodaySummary(context);
      return {
        action: "get_today_summary",
        status: "success",
        data,
      };
    }

    case "get_cycle_phase": {
      const data = readCyclePhase(context);
      return {
        action: "get_cycle_phase",
        status: "success",
        data,
      };
    }

    case "get_hydration_status": {
      const data = readHydrationStatus(context);
      return {
        action: "get_hydration_status",
        status: "success",
        data,
      };
    }

    case "get_cycle_predictions": {
      const data = readCyclePredictions(context, options?.userMessage);
      return {
        action: "get_cycle_predictions",
        status: "success",
        data,
      };
    }

    case "get_recent_patterns": {
      const data = readRecentPatterns(context, options?.userMessage);
      return {
        action: "get_recent_patterns",
        status: "success",
        data,
      };
    }

    case "get_phase_patterns": {
      const data = readPhasePatterns(context, options?.payload, options?.userMessage);
      return {
        action: "get_phase_patterns",
        status: "success",
        data,
      };
    }

    case "get_cycle_history": {
      const data = readCycleHistory(context, options?.payload, options?.userMessage);
      return {
        action: "get_cycle_history",
        status: "success",
        data,
      };
    }

    case "get_wellness_summary": {
      const data = readWellnessSummary(context, options?.payload, options?.userMessage);
      return {
        action: "get_wellness_summary",
        status: "success",
        data,
      };
    }

    case "get_move_recommendations": {
      const data = readMoveRecommendations(context, options?.payload, options?.userMessage);
      return {
        action: "get_move_recommendations",
        status: "success",
        data,
      };
    }

    default: {
      const exhaustiveCheck: never = action;
      return {
        action: exhaustiveCheck,
        status: "error",
        error: `Unhandled action branch: '${String(action)}'`,
      };
    }
  }
}

/* ─── 4. Canonical Persona Response Formatter ──────────────────────────── */

/**
 * Translates structured read-action data into natural, warm Bloom language.
 * Used for deterministic response generation or as grounding fallback for the AI provider.
 */
export function formatReadActionResponse(
  action: CompanionReadAction,
  data: unknown,
  options?: { userMessage?: string },
): string {
  const msgLower = (options?.userMessage ?? "").toLowerCase();

  switch (action) {
    case "get_cycle_phase": {
      const cycle = data as CyclePhaseReadData;
      if (!cycle || !cycle.hasCycleData || cycle.cycleDay == null) {
        return "I don't have enough cycle information yet to determine your current phase. You can add your last period in your cycle calendar whenever you're ready. 🌸";
      }

      if (cycle.phase === "period") {
        return `You're on Day ${cycle.cycleDay} of your cycle, in your menstrual phase. 🌸`;
      }
      if (cycle.phase === "ovulation") {
        return `You're on Day ${cycle.cycleDay} of your cycle, ovulating today. 🌸`;
      }
      if (cycle.phase === "fertile") {
        return `You're on Day ${cycle.cycleDay} of your cycle, in your fertile window. 🌸`;
      }
      if (cycle.phase === "follicular") {
        return `You're on Day ${cycle.cycleDay} of your cycle, in your follicular phase. 🌸`;
      }
      if (cycle.phase === "luteal") {
        return `You're on Day ${cycle.cycleDay} of your cycle, in your luteal phase. 🌸`;
      }

      const label = cycle.phaseLabel ? cycle.phaseLabel.toLowerCase() : "current phase";
      return `You're on Day ${cycle.cycleDay} of your cycle, in your ${label}. 🌸`;
    }

    case "get_hydration_status": {
      const hyd = data as HydrationStatusReadData;
      if (!hyd || !hyd.hasLoggedToday) {
        return "You haven't logged any water today yet. 💧";
      }

      if (hyd.glasses === 0) {
        return "You've recorded 0 glasses of water for today. 💧";
      }

      const glassWord = hyd.glasses === 1 ? "glass" : "glasses";
      const streakText = hyd.streak > 1 ? ` You're on a ${hyd.streak}-day streak! 💧` : " 💧";
      return `You've logged ${hyd.glasses} ${glassWord} today.${streakText}`;
    }

    case "get_today_summary": {
      const summary = data as TodaySummaryReadData;
      if (!summary) {
        return "You haven't checked in with any logs today yet. 🌸";
      }

      // Check if user specifically asked about their mood
      if (msgLower.includes("mood")) {
        if (summary.mood) {
          return `You checked in today feeling ${summary.mood.label.toLowerCase()}. 🌸`;
        }
        return "You haven't logged a mood for today yet. 🌸";
      }

      // Check if user specifically asked about symptoms
      if (msgLower.includes("symptom")) {
        if (summary.symptoms.length > 0) {
          return `You've noted ${summary.symptoms.join(", ")} in your check-in today. 🌸`;
        }
        return "You haven't logged any symptoms for today yet. 🌸";
      }

      // General check-in summary
      if (!summary.hasAnyLog) {
        return "You haven't checked in with any mood, symptoms, or water today yet. I'm right here whenever you'd like to reflect. 🌸";
      }

      const parts: string[] = [];
      if (summary.mood) {
        parts.push(`feeling ${summary.mood.label.toLowerCase()}`);
      }
      if (summary.symptoms.length > 0) {
        parts.push(`noted ${summary.symptoms.join(", ")}`);
      }
      if (summary.hydration.hasLoggedToday) {
        const glassWord = summary.hydration.glasses === 1 ? "glass" : "glasses";
        parts.push(`logged ${summary.hydration.glasses} ${glassWord} of water`);
      }
      if (summary.onPeriod) {
        parts.push("marked today as a period day");
      }

      if (parts.length === 1) {
        return `Here is what you've logged today: you're ${parts[0]}. 🌸`;
      }
      if (parts.length === 2) {
        return `Here is what you've logged today: you checked in ${parts[0]}, and ${parts[1]}. 🌸`;
      }
      const last = parts.pop();
      return `Here is what you've logged today: you checked in ${parts.join(", ")}, and ${last}. 🌸`;
    }

    case "get_cycle_predictions": {
      const pred = data as CyclePredictionsReadData;
      const subtype = options?.userMessage
        ? detectCyclePredictionSubtype(options.userMessage)
        : (pred?.subtype ?? "next_period");

      if (!pred || !pred.hasCycleData) {
        if (subtype === "fertile_window") {
          return "I don't have enough cycle information yet to estimate your fertile window. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
        }
        if (subtype === "ovulation") {
          return "I don't have enough cycle information yet to estimate ovulation. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
        }
        return "I don't have enough cycle information yet to estimate your next period. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
      }

      if (subtype === "fertile_window") {
        if (!pred.fertileWindow) {
          return "I don't have enough cycle information yet to estimate your fertile window. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
        }
        return `Your next fertile window is estimated from ${pred.fertileWindow.start} to ${pred.fertileWindow.end}. 🌸`;
      }

      if (subtype === "ovulation") {
        if (!pred.ovulationDate) {
          return "I don't have enough cycle information yet to estimate ovulation. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
        }
        return `Ovulation is estimated around ${pred.ovulationDate}. 🌸`;
      }

      if (subtype === "days_to_period") {
        if (pred.daysToNextPeriod == null || !pred.nextPeriodDate) {
          return "I don't have enough cycle information yet to estimate your next period. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
        }
        if (pred.daysToNextPeriod === 0) {
          return `Your next period is estimated around today, ${pred.nextPeriodDate}. 🌸`;
        }
        const dayWord = pred.daysToNextPeriod === 1 ? "1 day" : `${pred.daysToNextPeriod} days`;
        return `Your next period is estimated in about ${dayWord}, around ${pred.nextPeriodDate}. 🌸`;
      }

      // Default: "next_period"
      if (!pred.nextPeriodDate) {
        return "I don't have enough cycle information yet to estimate your next period. Once you log your period start or add your last period in your cycle calendar, I'll be able to estimate it for you. 🌸";
      }
      if (pred.daysToNextPeriod != null) {
        if (pred.daysToNextPeriod === 0) {
          return `Your next period is estimated around today, ${pred.nextPeriodDate}. 🌸`;
        }
        const dayWord = pred.daysToNextPeriod === 1 ? "1 day" : `${pred.daysToNextPeriod} days`;
        return `Your next period is estimated around ${pred.nextPeriodDate}, in about ${dayWord}. 🌸`;
      }
      return `Your next period is estimated around ${pred.nextPeriodDate}. 🌸`;
    }

    case "get_recent_patterns": {
      const p = data as RecentPatternsReadData;
      const subtype = options?.userMessage
        ? detectRecentPatternsSubtype(options.userMessage)
        : (p?.subtype ?? "general");

      if (!p || !p.hasHistoricalData || p.totalDaysWithLogs === 0) {
        if (subtype === "restful_days") {
          return "You haven't logged any restful days in the past month yet. I'm right here whenever you need a soft moment to pause. 🌸";
        }
        if (subtype === "hydration") {
          return "You haven't logged any water intake in the past 30 days. 💧";
        }
        if (subtype === "mood") {
          return "You haven't logged any moods in the past 30 days. 🌸";
        }
        if (subtype === "symptoms") {
          if (p?.specificSymptom) {
            return `You haven't logged ${p.specificSymptom.label.toLowerCase()} on any recorded days in the past 30 days. 🌸`;
          }
          return "You haven't logged any symptoms in the past 30 days. 🌸";
        }
        return "I don't have enough check-in history from the past 30 days to observe recent patterns yet. As you check in with your mood, symptoms, or water, I'll be able to reflect your rhythm back to you. 🌸";
      }

      if (subtype === "restful_days") {
        if (p.restfulDaysCount === 0) {
          return "You haven't logged any restful days in the past month yet. I'm right here whenever you need a soft moment to pause. 🌸";
        }
        const dayWord =
          p.restfulDaysCount === 1 ? "1 restful day" : `${p.restfulDaysCount} restful days`;
        let acts = "";
        if (p.frequentActivities.length > 0) {
          acts = ` Your self-care included ${p.frequentActivities
            .slice(0, 3)
            .map((a) => a.toLowerCase())
            .join(", ")}.`;
        }
        return `You've logged ${dayWord} in the past month.${acts} 🌸`;
      }

      if (subtype === "symptoms") {
        if (p.specificSymptom) {
          if (p.specificSymptom.daysLogged === 0) {
            return `You haven't logged ${p.specificSymptom.label.toLowerCase()} on any recorded days in the past 30 days. 🌸`;
          }
          const dayWord =
            p.specificSymptom.daysLogged === 1 ? "1 day" : `${p.specificSymptom.daysLogged} days`;
          return `You've logged ${p.specificSymptom.label.toLowerCase()} on ${dayWord} in the past 30 days (out of ${p.totalDaysWithLogs} recorded check-in days). 🌸`;
        }

        if (p.topSymptoms.length === 0) {
          return "You haven't logged any symptoms in the past 30 days. 🌸";
        }
        if (p.topSymptoms.length === 1 && p.topSymptoms[0].daysLogged === 1) {
          return `Over the past 30 days, you noted ${p.topSymptoms[0].label.toLowerCase()} on 1 recorded day. (This is a single entry rather than a recurring pattern.) 🌸`;
        }
        const symList = p.topSymptoms
          .slice(0, 3)
          .map(
            (s) =>
              `${s.label.toLowerCase()} (${s.daysLogged} ${s.daysLogged === 1 ? "day" : "days"})`,
          )
          .join(", ");
        return `Over the past 30 days, your most frequently noted sensations were ${symList}. 🌸`;
      }

      if (subtype === "mood") {
        if (!p.dominantMood || p.topMoods.length === 0) {
          return "You haven't logged any moods in the past 30 days. 🌸";
        }
        if (p.topMoods.length === 1 && p.topMoods[0].daysLogged === 1) {
          return `Over the past 30 days, you recorded your mood on 1 day, feeling ${p.dominantMood.label.toLowerCase()}. (This is a single entry rather than a recurring pattern.) 🌸`;
        }
        const dayWord =
          p.dominantMood.daysLogged === 1 ? "1 day" : `${p.dominantMood.daysLogged} days`;
        return `Over the past 30 days, your most frequent mood has been ${p.dominantMood.label.toLowerCase()}, logged on ${dayWord}. 🌸`;
      }

      if (subtype === "hydration") {
        if (!p.hydration || p.hydration.loggedDays === 0) {
          return "You haven't logged any water intake in the past 30 days. 💧";
        }
        const dayWord = p.hydration.loggedDays === 1 ? "1 day" : `${p.hydration.loggedDays} days`;
        const avg = p.hydration.averageGlasses ?? 0;
        const streakText =
          p.hydration.streak > 1 ? ` You're currently on a ${p.hydration.streak}-day streak!` : "";
        return `Across the ${dayWord} you logged water in the past 30 days, you averaged about ${avg} glasses per day.${streakText} 💧`;
      }

      // General recent pattern overview
      const parts: string[] = [];
      parts.push(`You've checked in on ${p.totalDaysWithLogs} of the past ${p.periodDays} days`);
      if (p.dominantMood) {
        parts.push(`feeling mostly ${p.dominantMood.label.toLowerCase()}`);
      }
      if (p.topSymptoms.length > 0) {
        parts.push(`with ${p.topSymptoms[0].label.toLowerCase()} as your most common sensation`);
      }
      if (p.restfulDaysCount > 0) {
        parts.push(
          `and ${p.restfulDaysCount} restful ${p.restfulDaysCount === 1 ? "day" : "days"}`,
        );
      }
      return `Here is a look at your recent rhythm: ${parts.join(", ")}. 🌸`;
    }

    case "get_phase_patterns": {
      const p = data as PhasePatternsReadData;
      if (!p.hasCycleData || !p.resolvedPhase) {
        return "I don't have enough cycle information yet to know which phase you're in. Once you log your period start or add your last period in your cycle calendar, I'll be able to show your patterns for this phase. 🌸";
      }

      if (!p.hasData || p.daysLogged === 0) {
        return `You haven't logged any check-ins during your ${p.resolvedPhase.toLowerCase()} phase yet. As you check in, Bloom will gently learn your unique patterns. 🌸`;
      }

      const parts: string[] = [p.reflection];
      if (p.gentleInsight && !p.reflection.includes(p.gentleInsight)) {
        parts.push(p.gentleInsight);
      }
      return `${parts.join(" ")} 🌸`;
    }

    case "get_cycle_history": {
      const d = data as CycleHistoryReadData;
      if (!d || !d.hasCycleData) {
        return "I don't have enough cycle data yet to look at your cycle history. You can add your last period in your cycle calendar whenever you're ready. 🌸";
      }

      const subtype =
        d.subtype ??
        (options?.userMessage ? detectCycleHistorySubtype(options.userMessage) : "general");

      if (subtype === "last_period_date") {
        if (
          msgLower.includes("current cycle start") ||
          msgLower.includes("this cycle start") ||
          msgLower.includes("current cycle begin")
        ) {
          if (d.currentCycleStartDate) {
            return `Your current cycle started on ${d.currentCycleStartDate}${d.cycleDay != null ? ` (you're currently on Day ${d.cycleDay})` : ""}. 🌸`;
          }
        }
        if (!d.lastPeriodDate) {
          return "I don't have a recorded start date for your last period yet. You can add your last period in your cycle calendar whenever you're ready. 🌸";
        }
        return `Your last recorded period started on ${d.lastPeriodDate}${d.cycleDay != null ? ` (you're currently on Day ${d.cycleDay} of your cycle)` : ""}. 🌸`;
      }

      if (subtype === "cycle_parameters") {
        if (d.cycleLengthDays == null && d.periodLengthDays == null) {
          return "I don't have your cycle parameters configured yet. You can set your typical cycle and period lengths in your profile. 🌸";
        }

        const isCycleLengthOnly =
          msgLower.includes("cycle length") || msgLower.includes("how long is my cycle");
        const isPeriodLengthOnly =
          msgLower.includes("period length") ||
          msgLower.includes("how long is my period usually") ||
          msgLower.includes("how long is my period");

        if (isCycleLengthOnly && !isPeriodLengthOnly && d.cycleLengthDays != null) {
          return `Your typical cycle length is set to ${d.cycleLengthDays} days. 🌸`;
        }
        if (isPeriodLengthOnly && !isCycleLengthOnly && d.periodLengthDays != null) {
          return `Your typical period length is set to ${d.periodLengthDays} days. 🌸`;
        }

        return `Your cycle is set to a typical length of ${d.cycleLengthDays ?? 28} days, with a usual period length of ${d.periodLengthDays ?? 5} days. 🌸`;
      }

      if (subtype === "period_duration") {
        if (d.periodDaysLogged === 0) {
          return `You haven't logged any bleeding days so far this cycle.${d.periodLengthDays != null ? ` (Your usual period length is about ${d.periodLengthDays} days.)` : ""} 🌸`;
        }
        const dayWord =
          d.periodDaysLogged === 1 ? "1 bleeding day" : `${d.periodDaysLogged} bleeding days`;
        return `You've logged ${dayWord} so far this cycle.${d.periodLengthDays != null ? ` (Your usual period length is about ${d.periodLengthDays} days.)` : ""} 🌸`;
      }

      if (subtype === "cycle_observations") {
        if (
          d.daysLoggedThisCycle === 0 &&
          d.periodDaysLogged === 0 &&
          d.cycleSymptoms.length === 0 &&
          !d.dominantMood
        ) {
          return `You're on Day ${d.cycleDay} of your cycle, and you haven't logged any check-ins so far this cycle. 🌸`;
        }

        const isSymptomsOnly = msgLower.includes("symptom") || msgLower.includes("sensations");
        if (isSymptomsOnly) {
          if (d.cycleSymptoms.length === 0) {
            return `You haven't logged any symptoms so far this cycle (Day ${d.cycleDay}). 🌸`;
          }
          const symList = d.cycleSymptoms
            .slice(0, 3)
            .map(
              (s) =>
                `${s.label.toLowerCase()} (${s.daysLogged} ${s.daysLogged === 1 ? "day" : "days"})`,
            )
            .join(", ");
          return `So far this cycle (Day ${d.cycleDay}), you've logged: ${symList}. 🌸`;
        }

        const parts: string[] = [`You're on Day ${d.cycleDay} of your cycle`];
        if (d.periodDaysLogged > 0) {
          parts.push(
            `${d.periodDaysLogged} bleeding ${d.periodDaysLogged === 1 ? "day" : "days"} logged`,
          );
        }
        if (d.dominantMood) {
          parts.push(`feeling mostly ${d.dominantMood.label.toLowerCase()}`);
        }
        if (d.cycleSymptoms.length > 0) {
          parts.push(
            `noting ${d.cycleSymptoms[0].label.toLowerCase()} as your most frequent sensation`,
          );
        }
        return `Here is a look at your cycle so far: ${parts.join(", ")}. 🌸`;
      }

      // General cycle history
      const parts: string[] = [];
      if (d.lastPeriodDate) {
        parts.push(`Your last recorded period began on ${d.lastPeriodDate}`);
      }
      if (d.cycleDay != null) {
        parts.push(`you're currently on Day ${d.cycleDay}`);
      }
      if (d.cycleLengthDays != null) {
        parts.push(`your typical cycle length is ${d.cycleLengthDays} days`);
      }
      if (d.periodDaysLogged > 0) {
        parts.push(
          `you've logged ${d.periodDaysLogged} bleeding ${d.periodDaysLogged === 1 ? "day" : "days"} this cycle`,
        );
      }
      return `Here is your cycle overview: ${parts.join(", ")}. 🌸`;
    }

    case "get_wellness_summary": {
      const w = data as WellnessSummaryReadData;
      if (!w) {
        return "I don't have enough wellness information logged for today yet. 🌿";
      }

      const subtype =
        w.subtype ??
        (options?.userMessage ? detectWellnessSubtype(options.userMessage) : "general");

      // 0. Completed movement query: "What movement did I complete today?", "Have I done any gentle movement today?"
      if (subtype === "completed_movement") {
        if (w.isInvalidDate) {
          return "I couldn't recognize a valid calendar date in that request. Please share the date as YYYY-MM-DD so I can check your recorded movement. 🌿";
        }

        if (w.storageError) {
          if (w.storageError === "cloud_query_error") {
            return "I ran into an issue retrieving your movement records from the cloud. Your history may be unavailable right now. 🌿";
          }
          return "I ran into an issue reading your saved movement records from local storage. Your history may be unavailable right now. 🌿";
        }

        if (w.isOutsideHistoryWindow) {
          const dateLabel = w.targetDateISO ?? w.targetDate;
          return `I only have access to movement records from the past 30 days, so I can't check recorded movement for ${dateLabel}. 🌿`;
        }

        const mov = w.movement;
        const isTargetYesterday = w.targetDate === "yesterday";
        const isTargetExplicitDate = Boolean(
          w.targetDate && w.targetDate !== "today" && w.targetDate !== "yesterday",
        );

        if (!mov || mov.completedCount === 0 || mov.sessions.length === 0) {
          if (isTargetYesterday) {
            if (w.isSpecificDurationQuery) {
              return "No completed movement was recorded for yesterday (0 minutes). Take things gently! 🌿";
            }
            return "No completed Move & Flow sessions were recorded for yesterday. Take things gently and move whenever you feel ready. 🌿";
          }
          if (isTargetExplicitDate) {
            const dateLabel = w.targetDateISO ?? w.targetDate;
            if (w.isSpecificDurationQuery) {
              return `No completed movement was recorded for ${dateLabel} (0 minutes). Take things gently! 🌿`;
            }
            return `No completed Move & Flow sessions were recorded for ${dateLabel}. Take things gently and move whenever you feel ready. 🌿`;
          }

          const hasGentleMovementTag = w.wellnessActivities.some((act) =>
            act.toLowerCase().includes("movement"),
          );
          if (hasGentleMovementTag) {
            return "No completed Move & Flow sessions are recorded for today. While you noted gentle movement in your daily check-in, no guided Move & Flow activities have been completed. 🌿";
          }
          return "No completed Move & Flow sessions are recorded for today. Take things gently and move whenever you feel ready. 🌿";
        }

        if (mov.completedCount === 1) {
          const s = mov.sessions[0];
          const durWord = s.durationMinutes === 1 ? "1 minute" : `${s.durationMinutes} minutes`;
          if (isTargetYesterday) {
            if (w.isSpecificDurationQuery) {
              return `Yesterday you completed ${durWord} of movement (${s.activityName}). 🌸`;
            }
            return `Yesterday you completed ${s.activityName} (${durWord}). A little intentional care goes a long way. 🌸`;
          }
          if (isTargetExplicitDate) {
            const dateLabel = w.targetDateISO ?? w.targetDate;
            if (w.isSpecificDurationQuery) {
              return `On ${dateLabel}, you completed ${durWord} of movement (${s.activityName}). 🌸`;
            }
            return `On ${dateLabel}, you completed ${s.activityName} (${durWord}). A little intentional care goes a long way. 🌸`;
          }
          if (w.isSpecificDurationQuery) {
            return `Today you completed ${durWord} of movement (${s.activityName}). 🌸`;
          }
          return `Today you completed ${s.activityName} (${durWord}). A little intentional care goes a long way. 🌸`;
        }

        const sessionLines = mov.sessions.slice(0, 3).map((s) => {
          const durWord = s.durationMinutes === 1 ? "1 minute" : `${s.durationMinutes} minutes`;
          return `• ${s.activityName} (${durWord})`;
        });
        const countWord = `${mov.completedCount} movement sessions`;
        const totalDurWord =
          mov.totalDurationMinutes === 1 ? "1 minute" : `${mov.totalDurationMinutes} minutes`;

        if (isTargetYesterday) {
          return `Yesterday you completed ${countWord} (${totalDurWord} total):\n${sessionLines.join("\n")}\n\nA wonderful way to care for your rhythm. 🌸`;
        }
        if (isTargetExplicitDate) {
          const dateLabel = w.targetDateISO ?? w.targetDate;
          return `On ${dateLabel}, you completed ${countWord} (${totalDurWord} total):\n${sessionLines.join("\n")}\n\nA wonderful way to care for your rhythm. 🌸`;
        }
        return `Today you've completed ${countWord} (${totalDurWord} total):\n${sessionLines.join("\n")}\n\nA wonderful way to care for your rhythm today. 🌸`;
      }

      // 1. Specific self-care query: "What self-care did I log today?", "Did I log any self-care today?"
      if (subtype === "self_care") {
        if (w.wellnessActivities.length === 0) {
          return "I don't see any self-care check-ins logged for today yet. 🌿";
        }
        const bulletList = w.wellnessActivities.map((act) => `• ${titleCase(act)}`).join("\n");
        return `Today you've logged:\n${bulletList}\n\nA little care goes a long way. 🌸`;
      }

      // 2. Criteria query: "What made today a restful day?", "Why is today considered restful?"
      if (subtype === "criteria") {
        if (w.isRestfulDay) {
          const factors: string[] = [];
          if (w.qualifyingFactors.hasRestfulMood && w.qualifyingFactors.moodLabel) {
            factors.push(`a ${w.qualifyingFactors.moodLabel.toLowerCase()} mood`);
          }
          if (w.qualifyingFactors.hasWellnessActivities && w.wellnessActivities.length > 0) {
            factors.push(`gentle wellness (${w.wellnessActivities.map(titleCase).join(", ")})`);
          }
          if (w.qualifyingFactors.hasRestfulHydration && w.qualifyingFactors.waterGlasses != null) {
            factors.push(
              `nourishing hydration (${w.qualifyingFactors.waterGlasses} glasses of water)`,
            );
          }
          if (w.qualifyingFactors.hasJournalEntry) {
            factors.push("a quiet journal reflection");
          }

          if (factors.length === 0) {
            return "Today qualifies as a Restful Day through your intentional check-in habits and care. 🌸";
          }
          if (factors.length === 1) {
            return `Today qualifies as a Restful Day through your intentional care with ${factors[0]}. 🌸`;
          }
          if (factors.length === 2) {
            return `Today qualifies as a Restful Day because you've nurtured yourself with ${factors[0]} and ${factors[1]}. 🌸`;
          }
          const lastFactor = factors.pop();
          return `Today qualifies as a Restful Day because you've nurtured yourself with ${factors.join(", ")}, and ${lastFactor}. 🌸`;
        }

        return "Today hasn't met the Restful Day criteria yet. In Bloom, a Restful Day comes together when you check in and have at least two gentle practices — like a calm or tender mood, a gentle wellness activity, 6 or more glasses of water, or a journal reflection. 🌿";
      }

      // 3. Restful day status or general query: "Is today a restful day?", "Did I have a restful day today?"
      if (w.isRestfulDay) {
        const factors: string[] = [];
        if (w.qualifyingFactors.hasRestfulMood && w.qualifyingFactors.moodLabel) {
          factors.push(`a ${w.qualifyingFactors.moodLabel.toLowerCase()} mood`);
        }
        if (w.qualifyingFactors.hasWellnessActivities && w.wellnessActivities.length > 0) {
          factors.push(w.wellnessActivities.map(titleCase).join(" and "));
        }
        if (w.qualifyingFactors.hasRestfulHydration && w.qualifyingFactors.waterGlasses != null) {
          factors.push(`${w.qualifyingFactors.waterGlasses} glasses of water`);
        }
        if (w.qualifyingFactors.hasJournalEntry) {
          factors.push("journal reflection");
        }

        const factorPhrase = factors.length > 0 ? ` with ${factors.join(" and ")}` : "";
        return `Yes, today is a restful day. You've given yourself some room for care${factorPhrase}. 🌸`;
      }

      return "Not quite yet — today hasn't met the Restful Day markers I can see so far. You still have plenty of room for the day to unfold gently. 🌿";
    }

    case "get_move_recommendations": {
      const moveData = data as MoveRecommendationsReadData;
      if (!moveData) {
        return "I don't have a movement recommendation that feels like a safe match right now. Please take things gently and rest today. 🌸";
      }

      // 1. Acute warning symptoms or context safety pause (medical assessment guidance, complete rest)
      if (moveData.hasSafetyPause || moveData.safetyNotice) {
        return (
          "Your safety comes first. When you're experiencing severe or acute symptoms like that, physical movement should be paused. " +
          "Your body may need complete rest right now. Please listen to your signals and consult a healthcare professional for guidance. 🌸"
        );
      }

      // 2. Safe fallback when no catalog activity is suitable (non-clinical, warm)
      if (!moveData.hasRecommendations || moveData.recommendations.length === 0) {
        return (
          "I don't have a movement recommendation that feels like a safe and comfortable match right now. " +
          "Please take things gently and give your body the rest it needs today. 🌸"
        );
      }

      const requestedDuration =
        moveData.requestedDurationMinutes ??
        (options?.userMessage ? detectRequestedDurationMinutes(options.userMessage) : undefined);

      const topRec = moveData.recommendations[0];

      // 3. Multi-activity combination when requested duration exceeds single activity duration
      // Check if a combination of two distinct, safe catalog activities can meet the requested duration.
      if (
        requestedDuration &&
        requestedDuration >= 7 &&
        topRec.durationMinutes <= requestedDuration - 2 &&
        moveData.recommendations.length >= 2
      ) {
        let bestPair: [typeof topRec, typeof topRec] | null = null;
        let bestDiff = Infinity;

        for (let i = 0; i < moveData.recommendations.length; i++) {
          for (let j = i + 1; j < moveData.recommendations.length; j++) {
            const a = moveData.recommendations[i];
            const b = moveData.recommendations[j];
            const combined = a.durationMinutes + b.durationMinutes;
            const diff = Math.abs(combined - requestedDuration);
            // Allow a close match (within 2 minutes of requested duration)
            if (diff <= 2 && diff < bestDiff) {
              bestDiff = diff;
              bestPair = [a, b];
            }
          }
        }

        if (bestPair) {
          const [first, second] = bestPair;
          const totalDuration = first.durationMinutes + second.durationMinutes;

          const firstStart =
            first.instructions && first.instructions.length > 0
              ? `\n   - **How to begin**: ${first.instructions[0]}`
              : "";
          const firstSafety =
            first.safetyNotes && first.safetyNotes.length > 0
              ? `\n   - **Safety note**: ${first.safetyNotes[0]}`
              : "";

          const secondStart =
            second.instructions && second.instructions.length > 0
              ? `\n   - **How to begin**: ${second.instructions[0]}`
              : "";
          const secondSafety =
            second.safetyNotes && second.safetyNotes.length > 0
              ? `\n   - **Safety note**: ${second.safetyNotes[0]}`
              : "";

          return (
            `To fulfill your ${requestedDuration}-minute movement gently, here is a safe combination of two catalog-grounded activities (~${totalDuration} mins total):\n\n` +
            `1. 🌸 **${first.name}** (~${first.durationMinutes} mins • ${first.intensity})\n` +
            `   ${first.description}` +
            `${firstStart}` +
            `${firstSafety}\n\n` +
            `2. 🌸 **${second.name}** (~${second.durationMinutes} mins • ${second.intensity})\n` +
            `   ${second.description}` +
            `${secondStart}` +
            `${secondSafety}\n\n` +
            `Move gently, take your time between movements, and rest whenever you need to. 🌸`
          );
        }
      }

      // 4. Honest duration framing when no combination meets the requested duration
      const durationMismatchIntro =
        requestedDuration && topRec.durationMinutes <= requestedDuration - 3
          ? `You requested a ${requestedDuration}-minute session, but our closest safe catalog option is shorter (~${topRec.durationMinutes} mins). Here is a gentle, catalog-grounded movement that matches your rhythm:\n\n`
          : `Here is a gentle, catalog-grounded movement that matches your current rhythm:\n\n`;

      // 5. Standard catalog-grounded recommendation presentation
      const matchReasonsText =
        topRec.matchReasons.length > 0 ? topRec.matchReasons.join(", ") : "Mindful movement";

      const startInstruction =
        topRec.instructions && topRec.instructions.length > 0
          ? `\n- **How to begin**: ${topRec.instructions[0]}`
          : "";

      const safetyNoteText =
        topRec.safetyNotes && topRec.safetyNotes.length > 0
          ? `\n- **Safety note**: ${topRec.safetyNotes[0]}`
          : "";

      let formatted =
        `${durationMismatchIntro}` +
        `🌸 **${topRec.name}** (~${topRec.durationMinutes} mins • ${topRec.intensity})\n` +
        `${topRec.description}\n` +
        `- **Why it matches**: ${matchReasonsText}` +
        `${startInstruction}` +
        `${safetyNoteText}\n\n`;

      if (moveData.recommendations.length > 1) {
        const altRec = moveData.recommendations[1];
        formatted += `Also available: **${altRec.name}** (~${altRec.durationMinutes} mins • ${altRec.intensity})\n\n`;
      }

      formatted += "Move gently, listen to your body, and rest whenever you need to. 🌸";
      return formatted;
    }

    default:
      return "I've reviewed your check-in records for today. 🌸";
  }
}

/**
 * Resolves the curated activity recommendations matching the textual presentation.
 * Returns:
 * - Empty array if safety pause is active or recommendations are empty.
 * - The 2 combined activities if multi-activity combination was chosen for duration.
 * - The primary recommendation (and optional alternative) if standard presentation was chosen.
 */
export function resolveCuratedMoveRecommendations(
  moveData: MoveRecommendationsReadData | null | undefined,
  userMessage?: string,
): Array<MoveRecommendationsReadData["recommendations"][number]> {
  if (
    !moveData ||
    moveData.hasSafetyPause ||
    Boolean(moveData.safetyNotice) ||
    !moveData.hasRecommendations ||
    moveData.recommendations.length === 0
  ) {
    return [];
  }

  const requestedDuration =
    moveData.requestedDurationMinutes ??
    (userMessage ? detectRequestedDurationMinutes(userMessage) : undefined);

  const topRec = moveData.recommendations[0];

  if (
    requestedDuration &&
    requestedDuration >= 7 &&
    topRec.durationMinutes <= requestedDuration - 2 &&
    moveData.recommendations.length >= 2
  ) {
    let bestPair: [typeof topRec, typeof topRec] | null = null;
    let bestDiff = Infinity;

    for (let i = 0; i < moveData.recommendations.length; i++) {
      for (let j = i + 1; j < moveData.recommendations.length; j++) {
        const a = moveData.recommendations[i];
        const b = moveData.recommendations[j];
        const combined = a.durationMinutes + b.durationMinutes;
        const diff = Math.abs(combined - requestedDuration);
        if (diff <= 2 && diff < bestDiff) {
          bestDiff = diff;
          bestPair = [a, b];
        }
      }
    }

    if (bestPair) {
      return [bestPair[0], bestPair[1]];
    }
  }

  return moveData.recommendations.slice(0, Math.min(2, moveData.recommendations.length));
}
