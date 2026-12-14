import { categorizeSymptom, type SymptomCategory } from "@/lib/symptom-catalog";
import { RESTFUL_MOODS, GENTLE_WELLNESS } from "@/lib/restful-days";
import { type DayKind, cycleDayFor, kindFor, phaseLabel, currentPeriodStart } from "@/lib/cycle";
import { type DerivedProfile, type Profile, derive } from "@/lib/profile-store";
import type {
  CompanionHistoricalContext,
  CompanionHistoricalMoodFrequency,
  CompanionHistoricalSymptomFrequency,
  CompanionTodayMovementContext,
} from "./context";

export type DailyRecordInput = {
  date: string; // ISO date YYYY-MM-DD
  mood?: string | null;
  symptoms?: string[] | null;
  waterGlasses?: number | null;
  onPeriod?: boolean | null;
};

export type HistoricalDerivationOptions = {
  periodDays?: number; // default 30
  today?: Date;
  profile?: Profile | DerivedProfile | null;
};

function titleCase(s: string): string {
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function formatDateToISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseISODate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setHours(0, 0, 0, 0);
  return date;
}

function isDerivedProfile(p: Profile | DerivedProfile): p is DerivedProfile {
  return "cycleDay" in p && "cycleLengthDays" in p && "nextPeriodDate" in p;
}

/**
 * Merges server-authoritative daily_logs with client check-in data.
 *
 * Precedence Rules:
 * 1. Server records are authoritative for all historical dates (< todayISO).
 * 2. Client data is accepted ONLY for todayISO to bridge an unsynced local check-in.
 * 3. Never allows client localStorage to overwrite or fabricate past dates.
 * 4. Deduplicates dates deterministically into a single sorted list.
 */
export function mergeDailyRecords(options: {
  serverRecords: DailyRecordInput[];
  clientCheckIn?: {
    todayMood?: string | null;
    todaySymptoms?: string[];
    todayWaterGlasses?: number;
    onPeriod?: boolean;
  };
  todayISO: string;
}): DailyRecordInput[] {
  const { serverRecords, clientCheckIn, todayISO } = options;
  const map = new Map<string, DailyRecordInput>();

  // 1. Server records are authoritative
  for (const rec of serverRecords) {
    if (!rec.date) continue;
    // Normalize date to YYYY-MM-DD
    const isoDate = rec.date.includes("T") ? rec.date.split("T")[0] : rec.date;
    map.set(isoDate, {
      ...rec,
      date: isoDate,
    });
  }

  // 2. Client check-in bridges ONLY today's date if provided
  if (clientCheckIn) {
    const existingToday = map.get(todayISO);
    map.set(todayISO, {
      date: todayISO,
      mood:
        clientCheckIn.todayMood !== undefined
          ? clientCheckIn.todayMood
          : (existingToday?.mood ?? null),
      symptoms:
        clientCheckIn.todaySymptoms !== undefined
          ? clientCheckIn.todaySymptoms
          : (existingToday?.symptoms ?? []),
      waterGlasses:
        clientCheckIn.todayWaterGlasses !== undefined
          ? clientCheckIn.todayWaterGlasses
          : (existingToday?.waterGlasses ?? null),
      onPeriod:
        clientCheckIn.onPeriod !== undefined
          ? clientCheckIn.onPeriod
          : (existingToday?.onPeriod ?? false),
    });
  }

  // Sort descending by date (newest first)
  return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
}

export interface MergedMovementSession {
  id: string;
  activityId: string;
  activityName: string;
  category?: string;
  durationSeconds: number;
  completedAt: number;
  dateKey: string;
}

/**
 * Deterministically merges server-fetched movement sessions with client check-in movement.
 *
 * Precedence Rules:
 * 1. Server records are authoritative for all historical dates (< todayISO).
 * 2. Client records are accepted ONLY for todayISO to bridge unsynced or in-flight sessions.
 * 3. Client historical records (< todayISO) are never accepted to prevent tampering or stale data.
 * 4. Deduplicates today's sessions by client_session_id (or same activityId within 60s).
 * 5. Returns sorted sessions (newest first).
 */
export function mergeMovementSessions(
  serverSessionsOrOptions:
    | {
        serverSessions: MergedMovementSession[] | null;
        clientTodayMovement?: {
          completedCount?: number;
          totalDurationMinutes?: number;
          sessions?: Array<{
            activityId: string;
            activityName: string;
            category?: string;
            durationMinutes?: number;
            completedAt?: number;
            dateKey?: string;
          }>;
        } | null;
        clientMovementHistory?: unknown[] | Record<string, unknown> | null;
        todayISO: string;
      }
    | MergedMovementSession[]
    | null
    | undefined,
  clientSessionsPositional?: unknown[] | null,
  todayISOPositional?: string,
): MergedMovementSession[] | null {
  let serverSessions: MergedMovementSession[] | null | undefined;
  let clientTodayMovement: any;
  let clientMovementHistory: any;
  let todayISO: string;

  if (
    serverSessionsOrOptions &&
    typeof serverSessionsOrOptions === "object" &&
    !Array.isArray(serverSessionsOrOptions) &&
    "todayISO" in serverSessionsOrOptions
  ) {
    serverSessions = serverSessionsOrOptions.serverSessions;
    clientTodayMovement = serverSessionsOrOptions.clientTodayMovement;
    clientMovementHistory = serverSessionsOrOptions.clientMovementHistory;
    todayISO = serverSessionsOrOptions.todayISO;
  } else {
    serverSessions = serverSessionsOrOptions as MergedMovementSession[] | null | undefined;
    clientMovementHistory = clientSessionsPositional;
    todayISO = todayISOPositional || "";
  }

  // If serverSessions is explicitly null (e.g. database query failed), return null to indicate error
  if (serverSessions === null) {
    return null;
  }

  const sessionList: MergedMovementSession[] = serverSessions ? [...serverSessions] : [];

  // Helper to check if a session is duplicate against existing today sessions
  const isDuplicateOfToday = (activityId: string, completedAt: number, id?: string) => {
    return sessionList.some((s) => {
      const sISO = s.dateKey.includes("T") ? s.dateKey.split("T")[0] : s.dateKey;
      if (sISO !== todayISO) return false;
      if (id && s.id === id) return true;
      if (s.activityId === activityId && Math.abs(s.completedAt - completedAt) < 60_000) return true;
      return false;
    });
  };

  // Inspect client's todayMovement sessions
  if (clientTodayMovement?.sessions && Array.isArray(clientTodayMovement.sessions)) {
    for (const raw of clientTodayMovement.sessions) {
      if (!raw || typeof raw !== "object") continue;
      const activityId = typeof raw.activityId === "string" ? raw.activityId.trim() : "";
      const activityName = typeof raw.activityName === "string" ? raw.activityName.trim() : "";
      if (!activityId || !activityName) continue;
      const completedAt =
        typeof raw.completedAt === "number" && raw.completedAt > 0 ? raw.completedAt : Date.now();
      const durationSeconds =
        typeof raw.durationMinutes === "number" && raw.durationMinutes > 0
          ? Math.round(raw.durationMinutes * 60)
          : 300;
      const clientSessionId = `client-${activityId}-${completedAt}`;

      if (!isDuplicateOfToday(activityId, completedAt, clientSessionId)) {
        sessionList.push({
          id: clientSessionId,
          activityId,
          activityName,
          category: typeof raw.category === "string" ? raw.category.trim() : undefined,
          durationSeconds,
          completedAt,
          dateKey: todayISO,
        });
      }
    }
  }

  // Also check if clientMovementHistory has any today sessions that were not in todayMovement
  if (Array.isArray(clientMovementHistory)) {
    for (const item of clientMovementHistory) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const rawDateKey = typeof rec.dateKey === "string" ? rec.dateKey : "";
      const dateISO = rawDateKey.includes("T") ? rawDateKey.split("T")[0] : rawDateKey;
      // ACCEPT ONLY TODAY'S SESSIONS FROM CLIENT
      if (dateISO !== todayISO) continue;

      const activityId = typeof rec.activityId === "string" ? rec.activityId.trim() : "";
      const activityName = typeof rec.activityName === "string" ? rec.activityName.trim() : "";
      if (!activityId || !activityName) continue;
      const completedAt =
        typeof rec.completedAt === "number" && rec.completedAt > 0 ? rec.completedAt : Date.now();
      const rawDuration =
        rec.durationSeconds ??
        (typeof rec.durationMinutes === "number" ? rec.durationMinutes * 60 : 300);
      const durationSeconds =
        typeof rawDuration === "number" && rawDuration > 0 ? Math.round(rawDuration) : 300;
      const id =
        typeof rec.id === "string" && rec.id.trim()
          ? rec.id.trim()
          : `client-${activityId}-${completedAt}`;

      if (!isDuplicateOfToday(activityId, completedAt, id)) {
        sessionList.push({
          id,
          activityId,
          activityName,
          category: typeof rec.category === "string" ? rec.category.trim() : undefined,
          durationSeconds,
          completedAt,
          dateKey: todayISO,
        });
      }
    }
  }

  // Sort newest first
  return sessionList.sort((a, b) => b.completedAt - a.completedAt);
}

/**
 * Derives the CompanionTodayMovementContext snapshot for todayISO from merged sessions.
 */
export function deriveTodayMovement(
  sessions: MergedMovementSession[] | null,
  todayISO: string,
): CompanionTodayMovementContext {
  if (!sessions) {
    return {
      completedCount: 0,
      totalDurationMinutes: 0,
      sessions: [],
    };
  }

  const todaySessions = sessions.filter((s) => {
    const sISO = s.dateKey.includes("T") ? s.dateKey.split("T")[0] : s.dateKey;
    return sISO === todayISO;
  });

  const completedCount = todaySessions.length;
  const totalDurationMinutes = todaySessions.reduce(
    (acc, s) => acc + Math.max(1, Math.round(s.durationSeconds / 60)),
    0,
  );
  const sessionSummaries = todaySessions.slice(0, 3).map((s) => ({
    activityId: s.activityId,
    activityName: s.activityName,
    category: s.category,
    durationMinutes: Math.max(1, Math.round(s.durationSeconds / 60)),
    completedAt: s.completedAt,
    dateKey: s.dateKey,
  }));

  return {
    completedCount,
    totalDurationMinutes,
    sessions: sessionSummaries,
  };
}

/**
 * Pure, deterministic derivation of recent historical patterns.
 *
 * Calculates:
 * - Mood frequencies, dominant mood, recent sequence
 * - Symptom frequencies and categorization (physical, emotional, wellness)
 * - Hydration averages (30-day and 7-day) and consecutive streak
 * - Wellness activities and restful-day counts
 * - Cycle history indicators (without duplicating src/lib/cycle.ts math)
 *
 * Enforces strict data minimization:
 * - Zero notes, zero journal text
 * - Zero sensitive identity fields
 */
export function deriveHistoricalContext(
  records: DailyRecordInput[],
  options: HistoricalDerivationOptions = {},
): CompanionHistoricalContext {
  const periodDays = options.periodDays && options.periodDays > 0 ? options.periodDays : 30;
  const today = options.today ? new Date(options.today) : new Date();
  today.setHours(0, 0, 0, 0);
  const todayISO = formatDateToISO(today);

  const startDate = new Date(today);
  startDate.setDate(today.getDate() - (periodDays - 1));
  const startDateISO = formatDateToISO(startDate);

  // Filter records within the window [startDateISO .. todayISO]
  const windowRecords = records.filter(
    (r) => r.date && r.date >= startDateISO && r.date <= todayISO,
  );

  // Group by date to prevent duplicate calculations
  const dateMap = new Map<string, DailyRecordInput>();
  for (const r of windowRecords) {
    const d = r.date.includes("T") ? r.date.split("T")[0] : r.date;
    dateMap.set(d, r);
  }
  const uniqueRecords = Array.from(dateMap.values());

  // Count total days with any check-in data
  const loggedDateSet = new Set<string>();
  for (const r of uniqueRecords) {
    const hasMood = Boolean(r.mood && r.mood.trim().length > 0);
    const hasSymptoms = Array.isArray(r.symptoms) && r.symptoms.length > 0;
    const hasWater =
      typeof r.waterGlasses === "number" && !isNaN(r.waterGlasses) && r.waterGlasses >= 0;
    const hasPeriod = Boolean(r.onPeriod);
    if (hasMood || hasSymptoms || hasWater || hasPeriod) {
      loggedDateSet.add(r.date);
    }
  }
  const totalDaysWithLogs = loggedDateSet.size;

  /* ── 1. Mood Patterns ── */
  const moodCounts = new Map<string, number>();
  const moodRecordsByDate: Array<{ date: string; key: string }> = [];

  for (const r of uniqueRecords) {
    if (r.mood && r.mood.trim().length > 0) {
      const key = r.mood.trim().toLowerCase();
      moodCounts.set(key, (moodCounts.get(key) ?? 0) + 1);
      moodRecordsByDate.push({ date: r.date, key });
    }
  }

  let moodContext: CompanionHistoricalContext["mood"] = null;
  if (moodCounts.size > 0) {
    const frequencies: CompanionHistoricalMoodFrequency[] = Array.from(moodCounts.entries())
      .map(([key, count]) => ({
        key,
        label: titleCase(key),
        daysLogged: count,
      }))
      .sort((a, b) => b.daysLogged - a.daysLogged);

    // Sort chronologically for sequence
    moodRecordsByDate.sort((a, b) => a.date.localeCompare(b.date));
    const recentSequence = moodRecordsByDate.slice(-7).map((m) => m.key);

    const dominantMood = frequencies.length > 0 ? frequencies[0] : null;

    moodContext = {
      loggedDays: moodRecordsByDate.length,
      dominantMood,
      frequencies,
      recentSequence,
    };
  }

  /* ── 2. Symptom Patterns ── */
  const symptomCounts = new Map<string, number>();
  let symptomDaysCount = 0;
  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 6);
  const sevenDaysAgoISO = formatDateToISO(sevenDaysAgo);
  const recentSymptomsSet = new Set<string>();

  for (const r of uniqueRecords) {
    if (Array.isArray(r.symptoms) && r.symptoms.length > 0) {
      const dayUnique = Array.from(
        new Set(
          r.symptoms
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .map((s) => s.trim().toLowerCase()),
        ),
      );

      if (dayUnique.length > 0) {
        symptomDaysCount++;
        for (const s of dayUnique) {
          symptomCounts.set(s, (symptomCounts.get(s) ?? 0) + 1);
          if (r.date >= sevenDaysAgoISO) {
            recentSymptomsSet.add(s);
          }
        }
      }
    }
  }

  let symptomContext: CompanionHistoricalContext["symptoms"] = null;
  if (symptomCounts.size > 0) {
    const frequent: CompanionHistoricalSymptomFrequency[] = Array.from(symptomCounts.entries())
      .map(([key, count]) => ({
        key,
        label: titleCase(key),
        daysLogged: count,
        category: categorizeSymptom(key),
      }))
      .sort((a, b) => b.daysLogged - a.daysLogged);

    symptomContext = {
      loggedDays: symptomDaysCount,
      frequent,
      recentSymptoms: Array.from(recentSymptomsSet),
    };
  }

  /* ── 3. Hydration Patterns ── */
  let totalGlasses = 0;
  let waterDaysCount = 0;
  const waterMap = new Map<string, number>();

  for (const r of uniqueRecords) {
    if (typeof r.waterGlasses === "number" && !isNaN(r.waterGlasses) && r.waterGlasses >= 0) {
      const g = Math.floor(r.waterGlasses);
      totalGlasses += g;
      waterDaysCount++;
      waterMap.set(r.date, g);
    }
  }

  let hydrationContext: CompanionHistoricalContext["hydration"] = null;
  if (waterDaysCount > 0) {
    const averageGlasses = Math.round((totalGlasses / waterDaysCount) * 10) / 10;

    // Past 7 calendar days: compute average ONLY over days with actual hydration logs.
    // Unlogged days must NEVER be treated as zero consumption.
    let recentSum = 0;
    let recentLoggedDays = 0;
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = formatDateToISO(d);
      if (waterMap.has(iso)) {
        recentSum += waterMap.get(iso)!;
        recentLoggedDays++;
      }
    }
    const recentAverageGlasses =
      recentLoggedDays > 0 ? Math.round((recentSum / recentLoggedDays) * 10) / 10 : null;

    // Streak: consecutive days with > 0 glasses counting back from today (or yesterday if today has no intake logged yet)
    const todayGlasses = waterMap.get(todayISO);
    const todayHasIntake = typeof todayGlasses === "number" && todayGlasses > 0;
    let streak = 0;
    const startOffset = todayHasIntake ? 0 : 1;
    for (let i = startOffset; i < periodDays; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = formatDateToISO(d);
      const g = waterMap.get(iso);
      if (typeof g === "number" && g > 0) {
        streak++;
      } else {
        break;
      }
    }

    hydrationContext = {
      loggedDays: waterDaysCount,
      averageGlasses,
      recentLoggedDays,
      recentAverageGlasses,
      streak,
    };
  }

  /* ── 4. Wellness / Restful Days Patterns ── */
  const wellnessCounts = new Map<string, number>();
  let wellnessLoggedDays = 0;
  let restfulDaysCount = 0;

  for (const r of uniqueRecords) {
    const mood = r.mood ? r.mood.trim().toLowerCase() : null;
    const daySymptoms = Array.isArray(r.symptoms)
      ? r.symptoms.map((s) => (typeof s === "string" ? s.trim().toLowerCase() : ""))
      : [];
    const glasses = typeof r.waterGlasses === "number" ? r.waterGlasses : 0;

    const wellnessActivities = daySymptoms.filter((s) => categorizeSymptom(s) === "wellness");
    if (wellnessActivities.length > 0) {
      wellnessLoggedDays++;
      for (const w of wellnessActivities) {
        wellnessCounts.set(w, (wellnessCounts.get(w) ?? 0) + 1);
      }
    }

    // Restful day criteria from restful-days.ts (without journal text):
    // check-in exists AND at least two of:
    // - mood is in RESTFUL_MOODS
    // - one or more gentle wellness activities
    // - water is 6+ glasses
    const hasCheckIn =
      Boolean(mood) || daySymptoms.length > 0 || glasses > 0 || Boolean(r.onPeriod);
    if (hasCheckIn) {
      const restfulMood = mood ? RESTFUL_MOODS.includes(mood) : false;
      const gentle = daySymptoms.filter((s) => GENTLE_WELLNESS.includes(s));
      const hydrated = glasses >= 6;

      const score = (restfulMood ? 1 : 0) + (gentle.length > 0 ? 1 : 0) + (hydrated ? 1 : 0);
      if (score >= 2) {
        restfulDaysCount++;
      }
    }
  }

  let wellnessContext: CompanionHistoricalContext["wellness"] = null;
  if (wellnessLoggedDays > 0 || restfulDaysCount > 0) {
    const frequentActivities = Array.from(wellnessCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([act]) => titleCase(act));

    wellnessContext = {
      loggedDays: wellnessLoggedDays,
      frequentActivities,
      restfulDaysCount,
    };
  }

  /* ── 5. Cycle History / Context ── */
  let cycleContext: CompanionHistoricalContext["cycle"] = null;
  const rawProfile = options.profile ?? null;
  if (rawProfile?.lastPeriod) {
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
    const kind: DayKind = kindFor(today, derived, today);
    const label = phaseLabel(kind, cd, derived.cycleLengthDays);

    // Count period days in window from onPeriod flags or period phase
    let recentPeriodDaysCount = 0;
    for (const r of uniqueRecords) {
      if (r.onPeriod) {
        recentPeriodDaysCount++;
      }
    }

    const anchor = currentPeriodStart(derived, today);
    const anchorISO = anchor ? formatDateToISO(anchor) : null;
    let currentCyclePeriodDaysCount = 0;
    let currentCycleDaysLogged = 0;
    const cycleSymptomCounts = new Map<string, number>();
    const cycleMoodCounts = new Map<string, number>();

    if (anchorISO) {
      for (const r of uniqueRecords) {
        if (r.date >= anchorISO && r.date <= todayISO) {
          const hasAny = Boolean(
            r.mood ||
            (r.symptoms && r.symptoms.length > 0) ||
            r.onPeriod ||
            (typeof r.waterGlasses === "number" && r.waterGlasses > 0),
          );
          if (hasAny) {
            currentCycleDaysLogged++;
          }
          if (r.onPeriod) {
            currentCyclePeriodDaysCount++;
          }
          if (r.mood) {
            const mKey = r.mood.trim().toLowerCase();
            cycleMoodCounts.set(mKey, (cycleMoodCounts.get(mKey) ?? 0) + 1);
          }
          if (Array.isArray(r.symptoms)) {
            for (const s of r.symptoms) {
              if (typeof s === "string" && s.trim().length > 0) {
                const sKey = s.trim().toLowerCase();
                cycleSymptomCounts.set(sKey, (cycleSymptomCounts.get(sKey) ?? 0) + 1);
              }
            }
          }
        }
      }
    }

    const currentCycleSymptoms = Array.from(cycleSymptomCounts.entries())
      .map(([key, daysLogged]) => ({
        key,
        label: titleCase(key),
        daysLogged,
      }))
      .sort((a, b) => b.daysLogged - a.daysLogged);

    const currentCycleMoods = Array.from(cycleMoodCounts.entries())
      .map(([key, daysLogged]) => ({
        key,
        label: titleCase(key),
        daysLogged,
      }))
      .sort((a, b) => b.daysLogged - a.daysLogged);

    cycleContext = {
      hasCycleData: true,
      cycleDay: cd,
      phase: kind,
      phaseLabel: label,
      cycleLengthDays: derived.cycleLengthDays,
      periodLengthDays: derived.periodLengthDays,
      daysToNextPeriod: derived.daysToNextPeriod,
      recentPeriodDaysCount,
      currentCyclePeriodDaysCount,
      currentCycleDaysLogged,
      currentCycleSymptoms,
      currentCycleMoods,
    };
  } else {
    cycleContext = {
      hasCycleData: false,
      cycleDay: null,
      phase: null,
      phaseLabel: null,
      cycleLengthDays: null,
      periodLengthDays: null,
      daysToNextPeriod: null,
      recentPeriodDaysCount: 0,
      currentCyclePeriodDaysCount: 0,
      currentCycleDaysLogged: 0,
      currentCycleSymptoms: [],
      currentCycleMoods: [],
    };
  }

  return {
    periodDays,
    totalDaysWithLogs,
    mood: moodContext,
    symptoms: symptomContext,
    hydration: hydrationContext,
    wellness: wellnessContext,
    cycle: cycleContext,
  };
}

export type ServerNourishPreferences = {
  dietaryPreference?: string | null;
  cuisines?: string[] | null;
  cookingTime?: string | null;
  wellnessGoal?: string | null;
  allergies?: string[] | null;
  avoidedFoods?: string[] | null;
  likedFoods?: string[] | null;
} | null;

export type ServerNourishPlan = {
  breakfast?: unknown | null;
  lunch?: unknown | null;
  snack?: unknown | null;
  dinner?: unknown | null;
  swaps?: unknown[] | null;
} | null;

/**
 * Merges server-authoritative Nourish records with client check-in context.
 *
 * Precedence Rules:
 * 1. Server preferences from Supabase are strictly authoritative when available.
 * 2. Client preferences are accepted ONLY as a fallback when server record is missing (offline / newly created).
 * 3. Client cannot forge dietary preferences or override server preferences.
 * 4. Allergies are checked strictly for preferencesConfigured existence flag and NEVER leaked to LLM context.
 * 5. Server today plan is authoritative when present; unsynced client plan is accepted as fallback.
 */
export function mergeNourishContext(options: {
  serverPreferences: ServerNourishPreferences;
  serverPlan: ServerNourishPlan;
  clientNourish?: {
    preferencesConfigured?: boolean;
    dietaryPreference?: string | null;
    cuisines?: string[];
    cookingTime?: string | null;
    wellnessGoal?: string | null;
    todayPlan?: unknown;
    swapCountToday?: number;
  } | null;
}): {
  preferences: {
    dietaryPreference: string | null;
    cuisines: string[];
    cookingTime: string | null;
    wellnessGoal: string | null;
  } | null;
  preferencesConfigured: boolean;
  todayPlan: Record<string, unknown> | null;
  swapCountToday: number;
} | null {
  const { serverPreferences, serverPlan, clientNourish } = options;

  // 1. Authoritative preferences resolution
  let preferencesConfigured = false;
  let dietaryPreference: string | null = null;
  let cuisines: string[] = [];
  let cookingTime: string | null = null;
  let wellnessGoal: string | null = null;

  if (serverPreferences) {
    // Server preferences are strictly authoritative
    dietaryPreference = serverPreferences.dietaryPreference ?? null;
    cuisines = Array.isArray(serverPreferences.cuisines) ? serverPreferences.cuisines : [];
    cookingTime = serverPreferences.cookingTime ?? null;
    wellnessGoal = serverPreferences.wellnessGoal ?? null;

    const hasOtherConfiguredField =
      (Array.isArray(serverPreferences.allergies) && serverPreferences.allergies.length > 0) ||
      (Array.isArray(serverPreferences.avoidedFoods) && serverPreferences.avoidedFoods.length > 0) ||
      (Array.isArray(serverPreferences.likedFoods) && serverPreferences.likedFoods.length > 0);

    preferencesConfigured = Boolean(
      dietaryPreference ||
      cuisines.length > 0 ||
      cookingTime ||
      wellnessGoal ||
      hasOtherConfiguredField,
    );
  } else if (clientNourish) {
    // Fallback to client preferences only when server record is absent (offline or newly created)
    dietaryPreference = clientNourish.dietaryPreference ?? null;
    cuisines = Array.isArray(clientNourish.cuisines) ? clientNourish.cuisines : [];
    cookingTime = clientNourish.cookingTime ?? null;
    wellnessGoal = clientNourish.wellnessGoal ?? null;
    preferencesConfigured = Boolean(
      clientNourish.preferencesConfigured ||
      dietaryPreference ||
      cuisines.length > 0 ||
      cookingTime ||
      wellnessGoal,
    );
  }

  // 2. Authoritative plan resolution
  let todayPlan: Record<string, unknown> | null = null;
  let swapCountToday = 0;

  if (serverPlan) {
    todayPlan = {
      breakfast: serverPlan.breakfast ?? null,
      lunch: serverPlan.lunch ?? null,
      snack: serverPlan.snack ?? null,
      dinner: serverPlan.dinner ?? null,
    };
    swapCountToday = Array.isArray(serverPlan.swaps) ? serverPlan.swaps.length : 0;
  } else if (clientNourish?.todayPlan && typeof clientNourish.todayPlan === "object") {
    // Fallback to client todayPlan when server record is absent (unsynced today's plan)
    todayPlan = clientNourish.todayPlan as Record<string, unknown>;
    swapCountToday = typeof clientNourish.swapCountToday === "number" ? clientNourish.swapCountToday : 0;
  }

  if (!preferencesConfigured && !todayPlan && cuisines.length === 0 && !clientNourish) {
    return null;
  }

  return {
    preferences: {
      dietaryPreference,
      cuisines,
      cookingTime,
      wellnessGoal,
    },
    preferencesConfigured,
    todayPlan,
    swapCountToday,
  };
}
