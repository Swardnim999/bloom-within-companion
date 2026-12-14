/**
 * Milestone 1J-D — Closed Write Action Executor
 *
 * Controlled client-side executor for confirmed Companion write actions.
 * Dispatches strictly via a closed switch statement to canonical application stores:
 * - `log_today_mood` -> `setMoodFor` from `@/lib/mood-store`
 * - `log_today_symptom` -> `setSymptomsFor` from `@/lib/symptoms-store`
 * - `log_hydration_glass` -> `setWaterFor` from `@/lib/daily-log-store`
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. CLOSED SWITCH: Explicit switch; zero dynamic store lookup or eval.
 * 2. SINGLE AUTHORITATIVE MUTATION: Reuses canonical stores. No duplicate writes or queries.
 * 3. TODAY ONLY: Writes strictly against todayKey(new Date()).
 * 4. EVENT PRESERVATION: Ambient Bloom events are emitted naturally by the canonical stores.
 * 5. DUPLICATE PROTECTION: In-memory single-flight lock prevents concurrent duplicate execution.
 * 6. TRUTHFUL RESULTS: Never claims success if the mutation fails.
 */

import {
  type CompanionActionProposal,
  type CompanionActionResult,
  type CompanionWriteAction,
  COMPANION_WRITE_ACTIONS,
  validateCompanionActionProposal,
} from "./actions";
import { setMoodFor, todayKey as moodTodayKey, moodToLabel } from "@/lib/mood-store";
import { getSymptomsFor, setSymptomsFor, todayKey as symptomsTodayKey } from "@/lib/symptoms-store";
import {
  getWaterFor,
  setWaterFor,
  setOnPeriodFor,
  todayKey as dailyLogTodayKey,
} from "@/lib/daily-log-store";
import { readProfile, saveProfile, derive } from "@/lib/profile-store";
import { kindFor } from "@/lib/cycle";
import { isSameCalendarDate } from "@/lib/cycle-day-sheet";

/* ─── 1. Execution Lock (Single-Flight Guard) ───────────────────────────── */

let isExecutionInFlight = false;

/* ─── 2. Canonical Helpers ─────────────────────────────────────────────── */

function capitalize(text: string): string {
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* ─── 3. Closed Write Executor ─────────────────────────────────────────── */

export type WriteActionExecutionResult =
  | {
      action: CompanionWriteAction;
      status: "success";
      message: string;
      data?: unknown;
    }
  | {
      action: CompanionWriteAction;
      status: "error";
      error: string;
    }
  | {
      action: CompanionWriteAction;
      status: "cancelled";
      reason?: string;
    };

/**
 * Executes an authorized, confirmed write action through the canonical application stores.
 *
 * Guaranteed to execute strictly for today's date, reuse canonical sync behavior,
 * and protect against concurrent double execution.
 */
export async function executeCompanionWriteAction(
  proposal: CompanionActionProposal,
): Promise<WriteActionExecutionResult> {
  // 1. Validate proposal structure
  const validation = validateCompanionActionProposal(proposal);
  if (!validation.success) {
    return {
      action: proposal.action as CompanionWriteAction,
      status: "error",
      error: `Invalid proposal: ${validation.error}`,
    };
  }

  // 2. Ensure action is strictly one of the 3 approved write actions
  if (!(COMPANION_WRITE_ACTIONS as readonly string[]).includes(proposal.action)) {
    return {
      action: proposal.action as CompanionWriteAction,
      status: "error",
      error: `Action '${proposal.action}' is not an approved write action.`,
    };
  }

  // 3. Single-flight guard against duplicate execution
  if (isExecutionInFlight) {
    return {
      action: proposal.action as CompanionWriteAction,
      status: "error",
      error: "A write action is already in progress. Please wait a moment.",
    };
  }

  isExecutionInFlight = true;

  try {
    const today = new Date();

    switch (proposal.action) {
      case "log_today_mood": {
        const dateKey = moodTodayKey(today);
        const { mood } = proposal.payload;

        // Canonical write-through mutation
        setMoodFor(dateKey, mood);

        const label = moodToLabel(mood);
        return {
          action: "log_today_mood",
          status: "success",
          message: `Logged. I'll keep that with today's check-in. 🌸`,
          data: { mood, dateKey },
        };
      }

      case "log_today_symptom": {
        const dateKey = symptomsTodayKey(today);
        const { symptom } = proposal.payload;
        const currentSymptoms = getSymptomsFor(dateKey);

        // Add symptom if not already present
        const normalizedSymptom = symptom.trim().toLowerCase();
        const alreadyHasSymptom = currentSymptoms.some(
          (s) => s.trim().toLowerCase() === normalizedSymptom,
        );
        const nextSymptoms = alreadyHasSymptom
          ? currentSymptoms
          : [...currentSymptoms, normalizedSymptom];

        // Canonical write-through mutation
        setSymptomsFor(dateKey, nextSymptoms);

        return {
          action: "log_today_symptom",
          status: "success",
          message: `Added to today's check-in. 🌸`,
          data: { symptom: normalizedSymptom, dateKey },
        };
      }

      case "log_hydration_glass": {
        const dateKey = dailyLogTodayKey(today); // dateKey format is standard "YYYY-M-D"
        const currentGlasses = getWaterFor(dateKey);
        const increment = proposal.payload.glasses ?? 1;
        const nextGlasses = currentGlasses + increment;

        // Canonical write-through mutation
        setWaterFor(dateKey, nextGlasses);

        return {
          action: "log_hydration_glass",
          status: "success",
          message: `Added one glass of water to today's total. 💧`,
          data: { glasses: nextGlasses, dateKey },
        };
      }

      case "log_period_start": {
        const dateKey = dailyLogTodayKey(today);

        // 1. Set onPeriod flag in daily log store (emits emitPeriodStarted naturally)
        setOnPeriodFor(dateKey, true);

        // 2. Update profiles.last_period_date through canonical profile store
        const currentProfile = readProfile();
        await saveProfile({
          ...currentProfile,
          lastPeriod: today,
        });

        return {
          action: "log_period_start",
          status: "success",
          message:
            "I've logged that your period started today. Take extra gentle care of yourself. 🌸",
          data: {
            onPeriod: true,
            phase: "period",
            cycleDay: 1,
            dateKey,
          },
        };
      }

      case "log_period_end": {
        const dateKey = dailyLogTodayKey(today);
        const currentProfile = readProfile();

        if (isSameCalendarDate(today, currentProfile.lastPeriod)) {
          return {
            action: "log_period_end",
            status: "error",
            error:
              "Today is your current cycle start date, so I can't mark it as not on your period. Keep this start date or update your cycle start date in Cycle or Profile first.",
          };
        }

        // 1. Clear onPeriod flag in daily log store (emits emitPeriodEnded naturally)
        setOnPeriodFor(dateKey, false);

        // 2. Canonical cycle engine derivation: do NOT hard-code phase: "follicular"!
        let derivedPhase: string | null = null;
        let derivedCycleDay: number | null = null;
        if (currentProfile.lastPeriod) {
          const derived = derive(currentProfile);
          const kind = kindFor(today, derived);
          derivedPhase = kind === "none" ? null : kind;
          derivedCycleDay = derived.cycleDay ?? null;
        }

        return {
          action: "log_period_end",
          status: "success",
          message: "I've logged that your period ended today. Wishing you gentle rising energy. 🌸",
          data: {
            onPeriod: false,
            phase: derivedPhase,
            cycleDay: derivedCycleDay,
            dateKey,
          },
        };
      }

      default: {
        return {
          action: proposal.action as CompanionWriteAction,
          status: "error",
          error: `Unhandled write action branch: '${proposal.action}'`,
        };
      }
    }
  } catch (error) {
    return {
      action: proposal.action as CompanionWriteAction,
      status: "error",
      error: "I couldn't save that just now. Your check-in hasn't been changed.",
    };
  } finally {
    isExecutionInFlight = false;
  }
}
