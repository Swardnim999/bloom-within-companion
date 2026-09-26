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
 * Deterministic copy for moods that pass the intervention policy.
 * Acknowledging and supportive without diagnosing or prescribing rest/tea.
 * Positive moods receive gentle acknowledgment without celebratory excess.
 * Silent moods (calm, reflective) and unsupported moods produce empty string (no copy).
 */
export function getMoodCallerMessage(mood: string): string {
  if (!mood) return "";
  const normalized = mood.toLowerCase().trim();
  switch (normalized) {
    // 4. Vulnerable moods (N8D)
    case "low":
      return "Looks like today feels a little heavy. I'm here if you want some company. 🌸";
    case "tender":
      return "A tender kind of day? Be kind to yourself. 🌸";
    case "heavy":
      return "Some days feel heavier than others. I'm here if you'd like to talk. 🌸";
    case "anxious":
      return "Your mind may be carrying a little more today. You don't have to sort it all out at once. 🌸";
    case "overwhelmed":
      return "That's a lot to be carrying. You can take this one moment at a time. 🌸";

    // 5. Positive moods (N8D)
    case "radiant":
      return "A radiant kind of day. Glad you're feeling that brightness. 🌸";
    case "blooming":
      return "In full bloom today. Glad things feel open and light. 🌸";

    // 6. Silent moods (N8D)
    case "calm":
    case "reflective":
      return "";

    // Unsupported / unknown moods produce no ambient copy
    default:
      return "";
  }
}

/* ─── 3. Symptoms Copy ──────────────────────────────────────────────────── */

/**
 * Deterministic copy for active symptoms, emotional symptoms, or clusters.
 * Strict rules:
 * - Acknowledges rather than diagnoses.
 * - Cramps and abdominal pain are separate and distinct.
 * - No implied causation by the menstrual cycle.
 * - No medical certainty or treatment instructions.
 * - Positive emotional symptoms receive quiet, non-gamified acknowledgment.
 * - Silent symptoms (acne, cravings, hopeful) and unsupported symptoms produce empty string (no copy).
 */
export function getSymptomCallerMessage(symptomOrCluster: string, isCluster = false): string {
  if (isCluster) {
    return "That's a lot to keep track of today. I've got the check-in. 🌸";
  }

  if (!symptomOrCluster) {
    return "";
  }

  const rawLower = symptomOrCluster.toLowerCase().trim();
  const normalized = normalizeSymptom(symptomOrCluster).toLowerCase().trim();
  switch (normalized) {
    // 1. Active physical symptoms (N8D)
    case "cramps":
      return "Cramps noted. I hope today feels a little kinder to you. 🌸";
    case "headache":
      return "Headache noted. Take care of yourself today. 🌸";
    case "lower back ache":
      return rawLower === "backache"
        ? "Backache noted. Hoping you find a comfortable rhythm today. 🌸"
        : "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸";
    case "nausea":
      return "Nausea noted. Take things one moment at a time. 🌸";
    case "fatigue":
      return "Fatigue noted. Be gentle with yourself today. 🌸";
    case "tender breasts":
      return "Tender breasts noted. Be gentle with yourself today. 🌸";
    case "bloating":
      return "Bloating noted. Giving your body room to just be today. 🌸";
    case "dizziness":
      return "Dizziness noted. Take things slowly and gently today. 🌸";

    // Legacy / backward-compatible physical symptoms
    case "migraine":
      return "Migraine noted. Take care of yourself today. 🌸";
    case "abdominal pain":
      return "Abdominal pain noted. Take care of yourself today. 🌸";
    case "exhaustion":
      return "Exhaustion noted. Be mindful of what your body is asking for today. 🌸";
    case "insomnia":
      return "Sleep wasn't easy. Go as gently as you need to today. 🌸";
    case "brain fog":
      return "Brain fog noted. No rush on anything today. 🌸";
    case "joint pain":
      return "Joint pain noted. Honoring what your body needs right now. 🌸";

    // 2. Vulnerable emotional symptoms (N8D)
    case "anxious":
      return "Your mind may be carrying a little more today. You don't have to sort it all out at once. 🌸";
    case "overwhelmed":
      return "That's a lot to be carrying. You can take this one moment at a time. 🌸";
    case "tearful":
      return "Holding gentle space for you today. Be kind to yourself through whatever is here. 🌸";
    case "lonely":
      return "I'm right here with you today. You don't have to carry things alone. 🌸";
    case "irritable":
      return "Some days carry a little more friction. Giving yourself room to take things slowly today. 🌸";

    // 3. Positive emotional symptoms (N8D)
    case "joyful":
      return "A bright, joyful moment today. Glad there's some lightness with you. 🌸";
    case "grateful":
      return "A quiet moment of gratitude noted. Glad there's something good with you today. 🌸";

    // 7. Silent physical symptoms (N8D)
    case "acne":
    case "cravings":
      return "";

    // 8. Hopeful (N8D: silent)
    case "hopeful":
      return "";

    // Unsupported / unknown symptoms produce no ambient copy
    default:
      return "";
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
        (event && event.type === "mood_logged" ? event.mood : "");
      const message = getMoodCallerMessage(mood);
      if (!message) return null;
      const copy: AmbientBloomCopy = { message };
      if (action) {
        copy.actionLabel = action.label;
        copy.actionId = action.id;
      }
      return copy;
    }

    case "symptom_logged": {
      const isCluster = decision.reason === "multiple_symptoms_cluster";
      const symptom =
        decision.metadata?.subType ??
        (event && event.type === "symptom_logged" && event.symptoms.length > 0
          ? event.symptoms[0]
          : "");
      const message = getSymptomCallerMessage(symptom, isCluster);
      if (!message) return null;
      const copy: AmbientBloomCopy = { message };
      if (action) {
        copy.actionLabel = action.label;
        copy.actionId = action.id;
      }
      return copy;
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
