/**
 * Milestone 1F-D — Ambient Bloom Contextual Micro-Responses
 *
 * Deterministic, non-AI copy layer that provides short, warm, supportive
 * responses for each supported Ambient Bloom intervention event.
 *
 * ARCHITECTURAL CONSTRAINTS:
 * 1. 100% DETERMINISTIC: Zero Math.random(), zero rotating arrays, zero timestamps in copy.
 * 2. ZERO AI / LLM CALLS: No Gemini, no prompts, pure deterministic string mapping.
 * 3. MEDICAL SAFETY: No diagnosis, no speculative causation, no medical certainty, no treatment instructions.
 * 4. STRICT PRIVACY: 100% content-blind. Zero journal text, zero notes, zero user identifiers.
 * 5. LEVEL SEPARATION:
 *    - micro: short 1-2 sentence passing moment.
 *    - nudge: title + message + action label.
 */

import type { BloomEvent } from "./events";
import type { BloomInterventionDecision } from "./intervention";
import { getContextualActionForEvent, type ContextualBloomActionId } from "./contextual-actions";
import { normalizeSymptom } from "@/lib/symptom-catalog";

/* ─── Types ─────────────────────────────────────────────────────────────── */

export interface AmbientBloomCopy {
  message: string;
  title?: string;
  actionLabel?: string;
  actionId?: ContextualBloomActionId;
}

/* ─── 1. Hydration Copy ─────────────────────────────────────────────────── */

/**
 * Deterministic, Bloom-native copy for hydration milestones.
 * Encouraging without making clinical or universal sufficiency claims.
 */
export function getHydrationCallerMessage(glasses: number): string {
  switch (glasses) {
    case 6:
      return "Six glasses today. Nice going. 💧";
    case 8:
      return "Eight glasses today 💧 A little more if you're up for it.";
    case 10:
      return "Ten glasses today. Nice work staying on top of your water. 💧";
    default:
      return `${glasses} glasses today. Nice going. 💧`;
  }
}

/* ─── 2. Mood Copy ──────────────────────────────────────────────────────── */

/**
 * Deterministic copy for vulnerable moods that pass 1F-B's silence policy.
 * Acknowledging and supportive without diagnosing or prescribing rest/tea.
 */
export function getMoodCallerMessage(mood: string): string {
  const normalized = mood.toLowerCase().trim();
  switch (normalized) {
    case "low":
      return "Looks like today feels a little heavy. I'm here if you want some company. 🌸";
    case "tender":
      return "A tender kind of day? Be kind to yourself. 🌸";
    case "anxious":
      return "Your mind may be carrying a little more today. You don't have to sort it all out at once. 🌸";
    case "overwhelmed":
      return "That's a lot to be carrying. You can take this one moment at a time. 🌸";
    case "heavy":
      return "Some days feel heavier than others. I'm here if you'd like to talk. 🌸";
    default:
      return "Holding a little space for you today. 🌸";
  }
}

/* ─── 3. Symptoms Copy ──────────────────────────────────────────────────── */

/**
 * Deterministic copy for challenging symptoms or clusters.
 * Strict rules:
 * - Acknowledges rather than diagnoses.
 * - Cramps and abdominal pain are separate and distinct.
 * - No implied causation by the menstrual cycle.
 * - No medical certainty or treatment instructions.
 */
export function getSymptomCallerMessage(symptomOrCluster: string, isCluster = false): string {
  if (isCluster) {
    return "That's a lot to keep track of today. I've got the check-in. 🌸";
  }

  const rawLower = symptomOrCluster.toLowerCase().trim();
  const normalized = normalizeSymptom(symptomOrCluster).toLowerCase().trim();
  switch (normalized) {
    case "headache":
      return "Headache noted. Take care of yourself today. 🌸";
    case "migraine":
      return "Migraine noted. Take care of yourself today. 🌸";
    case "cramps":
      return "Cramps noted. I hope today feels a little kinder to you. 🌸";
    case "abdominal pain":
      return "Abdominal pain noted. Take care of yourself today. 🌸";
    case "fatigue":
      return "Fatigue noted. Be mindful of what your body is asking for today. 🌸";
    case "exhaustion":
      return "Exhaustion noted. Be mindful of what your body is asking for today. 🌸";
    case "insomnia":
      return "Sleep wasn't easy. Go as gently as you need to today. 🌸";
    case "bloating":
      return "Bloating noted. Giving your body room to just be today. 🌸";
    case "lower back ache":
      return rawLower === "backache"
        ? "Backache noted. Hoping you find a comfortable rhythm today. 🌸"
        : "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸";
    case "brain fog":
      return "Brain fog noted. No rush on anything today. 🌸";
    case "joint pain":
      return "Joint pain noted. Honoring what your body needs right now. 🌸";
    case "nausea":
      return "Nausea noted. Take things one moment at a time. 🌸";
    default:
      return `${symptomOrCluster} noted. Take care of yourself today. 🌸`;
  }
}

/* ─── 4. Restful Day Copy ───────────────────────────────────────────────── */

export function getRestfulDayCallerMessage(): string {
  return "Another restful day in the books. 🌿";
}

/* ─── 5. Cycle Transitions Copy ─────────────────────────────────────────── */

export function getPeriodStartedCallerCopy(): AmbientBloomCopy {
  const action = getContextualActionForEvent({
    shouldIntervene: true,
    level: "nudge",
    category: "cycle_transition",
    eventType: "period_started",
    reason: "period_start_transition",
    timestamp: Date.now(),
  });

  return {
    title: "A new cycle begins 🌸",
    message: "A fresh chapter of your cycle is starting. I'm here to help you notice what unfolds.",
    actionLabel: action?.label,
    actionId: action?.id,
  };
}

export function getPeriodEndedCallerCopy(): AmbientBloomCopy {
  return {
    message: "Your period has come to an end. 🌸",
  };
}

/* ─── 6. Journal Saved Copy ─────────────────────────────────────────────── */

/**
 * Journal saved copy.
 * STRICT PRIVACY: Never claims to have read or accessed the entry text.
 * Micro intervention provides a gentle, content-blind acknowledgment.
 */
export function getJournalCallerCopy(level: "micro" | "nudge" = "micro"): AmbientBloomCopy {
  const action = getContextualActionForEvent({
    shouldIntervene: true,
    level,
    category: "journal_reflection",
    eventType: "journal_saved",
    reason: "journal_entry_saved",
    timestamp: Date.now(),
  });

  if (level === "nudge") {
    return {
      title: "A thought worth keeping 🌸",
      message:
        "You left something with yourself today. If you'd like, you can reflect on it with me.",
      actionLabel: action?.label,
      actionId: action?.id,
    };
  }

  return {
    message: "You left something with yourself today. 🌸",
    actionLabel: action?.label,
    actionId: action?.id,
  };
}

/* ─── 7. Main Dispatcher ────────────────────────────────────────────────── */

/**
 * Pure deterministic function that takes a BloomInterventionDecision (and optional BloomEvent)
 * and returns the appropriate AmbientBloom presentation copy.
 *
 * Returns null if shouldIntervene is false or level is "none".
 */
export function getAmbientBloomCopy(
  decision: BloomInterventionDecision,
  event?: BloomEvent,
): AmbientBloomCopy | null {
  if (!decision.shouldIntervene || decision.level === "none") {
    return null;
  }

  const action = getContextualActionForEvent(decision, event);

  switch (decision.eventType) {
    case "hydration_logged": {
      const glasses =
        decision.metadata?.glasses ??
        (event && event.type === "hydration_logged" ? event.glasses : 6);
      return {
        message: getHydrationCallerMessage(glasses),
        // Hydration milestones strictly omit conversational action
      };
    }

    case "mood_logged": {
      const mood =
        decision.metadata?.dominantMood ??
        (event && event.type === "mood_logged" ? event.mood : "low");
      return {
        message: getMoodCallerMessage(mood),
        actionLabel: action?.label,
        actionId: action?.id,
      };
    }

    case "symptom_logged": {
      const isCluster = decision.reason === "multiple_symptoms_cluster";
      const symptom =
        decision.metadata?.subType ??
        (event && event.type === "symptom_logged" && event.symptoms.length > 0
          ? event.symptoms[0]
          : "symptom");
      return {
        message: getSymptomCallerMessage(symptom, isCluster),
        actionLabel: action?.label,
        actionId: action?.id,
      };
    }

    case "restful_day_logged": {
      return {
        message: getRestfulDayCallerMessage(),
      };
    }

    case "period_started": {
      return getPeriodStartedCallerCopy();
    }

    case "period_ended": {
      return getPeriodEndedCallerCopy();
    }

    case "journal_saved": {
      return getJournalCallerCopy(decision.level);
    }

    case "self_care_logged": {
      // 1F-B keeps individual self_care_logged silent; restful_day_logged handles milestones
      return null;
    }

    default:
      return null;
  }
}
