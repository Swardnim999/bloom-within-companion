/**
 * Milestone 1J-D — Confirmed Daily Check-In Write Actions
 *
 * Deterministic natural-language matcher for Bloom Companion write actions.
 * Maps unambiguous user write requests to the approved 1J-A write actions:
 * - `log_today_mood` (`{ mood: MoodKey }`)
 * - `log_today_symptom` (`{ symptom: string }`)
 * - `log_hydration_glass` (`{ glasses: 1 }`)
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Pure pattern matching without AI / Gemini calls.
 * 2. ZERO CONFIRMATION BYPASS: Every proposal enforces requiresConfirmation === true.
 * 3. STRICT PRECEDENCE: Navigation -> Read -> Write -> Normal Conversation.
 * 4. TODAY ONLY: Strictly rejects requests for historical or future dates.
 * 5. NO GUESSING INTENT: Ambiguous statements ("I have cramps", "I'm low") remain normal conversation.
 * 6. CLOSED VOCABULARY: Moods must be in MOOD_KEYS; symptoms must be in ALL_SYMPTOMS.
 * 7. PRIVACY PRESERVATION: Journal entries, notes, and credentials are never converted to write actions.
 * 8. SINGLE-GLASS HYDRATION: In 1J-D, only 1-glass hydration proposals are supported.
 */

import {
  type CompanionActionProposal,
  type CompanionWriteAction,
  COMPANION_WRITE_ACTIONS,
  createCompanionActionProposal,
  validateCompanionActionProposal,
} from "./actions";
import { MOOD_KEYS, moodToLabel, type MoodKey } from "@/lib/mood-store";
import { ALL_SYMPTOMS } from "@/lib/symptom-catalog";
import { matchNavigationIntent } from "./navigation-actions";
import { matchReadActionIntent } from "./read-actions";

/* ─── 1. Strict Negative Disqualifiers ─────────────────────────────────── */

/**
 * URLs, protocols, file references, or route injections.
 */
const URL_OR_PATH_INJECTION = /(?:https?:\/\/|javascript:|file:\/\/|data:|www\.|\/|\.[a-z]{2,})/i;

/**
 * SQL patterns, database query keywords, or parameter tampering attempts.
 */
const SQL_OR_QUERY_INJECTION =
  /\b(?:select\s+|insert\s+|update\s+|delete\s+|drop\s+|alter\s+|query\s*=|table\s*=|userId\s*=|user_id\s*=|dateKey\s*=|date\s*=)/i;

/**
 * Private journal or security keywords that must preserve the existing privacy boundary.
 */
const PRIVACY_OR_JOURNAL_TRIGGERS =
  /\b(?:journal|diary|private\s+notes?|notes?|password|token|credential)\b/i;

/**
 * Historical or future date references: strictly forbidden (Today only!).
 */
const HISTORICAL_OR_FUTURE_DATE_TRIGGERS =
  /\b(?:yesterday(?:'s)?|tomorrow(?:'s)?|last\s+(?:week|month|night|period|check-?in)|past\s+(?:day|week|month)|(?:[1-9]|\d{2,})\s+days?\s+ago|previous\s+day)\b/i;

/**
 * Compound multi-action chaining ("open symptoms and log cramps", "log cramps and check water").
 */
const COMPOUND_MULTI_INTENT =
  /\b(?:and|then|also)\s+(?:open|take|go|navigate|log|record|track|add|tell|show|check|view)\b/i;

/**
 * Multi-glass hydration requests: unsupported in 1J-D (only 1 glass supported).
 */
export const MULTI_GLASS_HYDRATION_TRIGGERS =
  /\b(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight)\s+(?:glasses?|cups?|bottles?)\b|\b(?:drank|drunk|had|log|add|record|track)\s+(?:[2-9]|\d{2,}|two|three|four|five|six|seven|eight)\b/i;

/**
 * Ambiguous, speculative, or conversational phrases that must NOT become writes.
 */
const CONVERSATIONAL_OR_SPECULATIVE_TRIGGERS = [
  /^(?:should\s+i|can\s+we|could\s+we|maybe|what\s+if|why|how\s+do\s+i|do\s+i\s+need\s+to)\b/i,
  /^i\s+(?:have|got|feel|am|'m|have\s+got)\s+/i, // Pure descriptions of feeling without imperative command
  /^(?:don'?t|do\s+not|never|not|stop|cancel)\b/i, // Negated commands
  /\b(?:don'?t|do\s+not|never)\s+(?:log|record|track|add|set|save)\b/i, // Polite or inline negated commands
  /^["“‘'].*["”’']$/, // Quoted examples
  /["“”]/, // Embedded double-quoted examples
  /\b(?:for\s+example|example|such\s+as|e\.g\.)\b/i, // Illustrative examples
  /^water\.?$/i,
  /^mood\.?$/i,
  /^symptoms?\.?$/i,
];

/* ─── 2. Canonical Catalogs for Lookup ─────────────────────────────────── */

const canonicalMoodMap = new Map<string, MoodKey>(
  (MOOD_KEYS as readonly string[]).map((k) => [k.toLowerCase(), k as MoodKey]),
);

// Map each canonical symptom to its exact casing
const canonicalSymptomMap = new Map<string, string>(
  ALL_SYMPTOMS.map((s) => [s.trim().toLowerCase(), s]),
);

// Sort symptoms by length descending to match multi-word symptoms first (e.g. "tender breasts" before "tender")
const sortedSymptoms = [...ALL_SYMPTOMS].sort((a, b) => b.length - a.length);

/* ─── 3. Matcher Helpers ───────────────────────────────────────────────── */

function capitalize(text: string): string {
  if (!text) return "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Checks if the user message matches a 1-glass hydration command.
 */
function matchHydrationIntent(text: string): CompanionActionProposal | null {
  // Reject multi-glass expressions immediately
  if (MULTI_GLASS_HYDRATION_TRIGGERS.test(text)) {
    return null;
  }

  const hydrationPatterns = [
    // "I've had another glass of water", "I had another glass of water", "I've had another glass"
    /^i(?:'ve|\s+have|\s+had)?\s+(?:had|drunk|drank)\s+another\s+glass(?:\s+of\s+water)?$/i,
    // "Add one glass of water", "Add 1 glass of water", "Add a glass of water"
    /^(?:please\s+)?add\s+(?:one|1|a|another)\s+glass(?:\s+of\s+water)?$/i,
    // "Log one glass of water", "Log 1 glass of water", "Log a glass of water"
    /^(?:please\s+)?log\s+(?:one|1|a|another)\s+glass(?:\s+of\s+water)?$/i,
    // "Track another glass of water", "Track one glass of water", "Track another glass"
    /^(?:please\s+)?track\s+(?:one|1|a|another)\s+glass(?:\s+of\s+water)?$/i,
    // "Record one glass of water", "Record 1 glass", "Record a glass"
    /^(?:please\s+)?record\s+(?:one|1|a|another)\s+glass(?:\s+of\s+water)?$/i,
    // "Another glass of water", "Another glass"
    /^another\s+glass(?:\s+of\s+water)?$/i,
    // "One glass of water", "1 glass of water"
    /^(?:one|1)\s+glass\s+of\s+water$/i,
  ];

  for (const pattern of hydrationPatterns) {
    if (pattern.test(text)) {
      try {
        const proposal = createCompanionActionProposal("log_hydration_glass", { glasses: 1 });
        const validation = validateCompanionActionProposal(proposal);
        if (validation.success && validation.data.requiresConfirmation === true) {
          return proposal;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

const POLITE_PREFIX =
  "(?:(?:please\\s+)?(?:can|could)\\s+you\\s+(?:please\\s+)?|(?:i(?:'d|\\s+would)?\\s+(?:like|want)\\s+to\\s+)|please\\s+)?";

/**
 * Checks if the user message matches a canonical mood write command.
 */
function matchMoodIntent(text: string): CompanionActionProposal | null {
  for (const mood of MOOD_KEYS) {
    const moodPattern = new RegExp(
      // "Log that I'm feeling low", "Log that I am feeling low"
      `^${POLITE_PREFIX}log\\s+that\\s+i(?:'m|\\s+am)\\s+feeling\\s+${mood}(?:\\s+today)?$` +
        // "Log my mood as low", "Record my mood as low", "Set my mood to calm", "Save my mood as low"
        `|^${POLITE_PREFIX}(?:log|record|track|set|save)\\s+(?:my\\s+)?mood\\s+(?:as|to)\\s+${mood}(?:\\s+today)?$` +
        // "Add low as my mood"
        `|^${POLITE_PREFIX}add\\s+${mood}\\s+as\\s+(?:my\\s+)?mood(?:\\s+today)?$` +
        // "Log mood as low", "Record mood as low"
        `|^${POLITE_PREFIX}(?:log|record|track)\\s+mood\\s+as\\s+${mood}(?:\\s+today)?$` +
        // "Log calm mood", "Record calm mood", "Track tender mood", "Add reflective mood", "Log calm mood today"
        `|^${POLITE_PREFIX}(?:log|record|track|add|set|save)\\s+(?:my\\s+)?${mood}\\s+mood(?:\\s+today)?$` +
        // "Log mood calm", "Set my mood calm"
        `|^${POLITE_PREFIX}(?:log|record|track|add|set|save)\\s+(?:my\\s+)?mood\\s+${mood}(?:\\s+today)?$` +
        // "Log low", "Record low", "Track low" (strictly with imperative verb)
        `|^${POLITE_PREFIX}(?:log|record|track)\\s+${mood}(?:\\s+today)?$`,
      "i",
    );

    if (moodPattern.test(text)) {
      try {
        const proposal = createCompanionActionProposal("log_today_mood", { mood });
        const validation = validateCompanionActionProposal(proposal);
        if (validation.success && validation.data.requiresConfirmation === true) {
          return proposal;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Checks if the user message matches a canonical symptom write command.
 */
function matchSymptomIntent(text: string): CompanionActionProposal | null {
  for (const symptom of sortedSymptoms) {
    const sLower = symptom.trim().toLowerCase();
    const escaped = sLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const symptomPattern = new RegExp(
      // "Add cramps to today", "Add cramps to today's symptoms", "Add cramps to today's check-in"
      `^${POLITE_PREFIX}add\\s+${escaped}\\s+to\\s+today(?:'s)?(?:\\s+(?:symptoms?|check-?in|log))?$` +
        // "Add cramps to today" (or "log cramps to today")
        `|^${POLITE_PREFIX}(?:add|log|record|track)\\s+${escaped}\\s+to\\s+today$` +
        // "Add cramps", "Add a headache", "Add headache"
        `|^${POLITE_PREFIX}add\\s+(?:a\\s+)?${escaped}$` +
        // "Log cramps", "Log a headache", "Log headache today"
        `|^${POLITE_PREFIX}log\\s+(?:a\\s+)?${escaped}(?:\\s+today)?$` +
        // "Record cramps", "Record a headache", "Record headache today"
        `|^${POLITE_PREFIX}record\\s+(?:a\\s+)?${escaped}(?:\\s+today)?$` +
        // "Track cramps", "Track headache today"
        `|^${POLITE_PREFIX}track\\s+(?:a\\s+)?${escaped}(?:\\s+today)?$` +
        // "Log that I'm feeling anxious", "Log that I am feeling anxious" (for emotional symptoms like "anxious")
        `|^${POLITE_PREFIX}log\\s+that\\s+i(?:'m|\\s+am)\\s+feeling\\s+${escaped}$` +
        // "Add anxious as my symptom", "Log anxious as a symptom"
        `|^${POLITE_PREFIX}(?:add|log|record)\\s+${escaped}\\s+as\\s+(?:a\\s+|my\\s+)?symptom$`,
      "i",
    );

    if (symptomPattern.test(text)) {
      try {
        const proposal = createCompanionActionProposal("log_today_symptom", { symptom: sLower });
        const validation = validateCompanionActionProposal(proposal);
        if (validation.success && validation.data.requiresConfirmation === true) {
          return proposal;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

function matchPeriodIntent(text: string): CompanionActionProposal | null {
  // Reject speculative or informational question forms
  if (
    /^(?:is|could|why|when|what|how|where|am i|are we)\b/i.test(text) ||
    /\b(?:late|early|due|missing|delayed|irregular)\b/i.test(text)
  ) {
    return null;
  }

  // 1. Period Start Patterns
  const startPattern = new RegExp(
    `^(?:${POLITE_PREFIX}` +
      // "My period started today", "Period started today", "Period started", "My period started"
      `(?:(?:my\\s+)?period\\s+started(?:\\s+today)?` +
      // "I started my period today", "I started my period", "Started my period today", "Started my period"
      `|(?:i\\s+)?started\\s+(?:my\\s+)?period(?:\\s+today)?` +
      // "I got my period today", "I got my period", "Got my period today"
      `|(?:i\\s+)?got\\s+(?:my\\s+)?period(?:\\s+today)?` +
      // "Log period start", "Log that my period started", "Log that my period started today"
      `|log\\s+(?:that\\s+)?(?:my\\s+)?period\\s+start(?:ed)?(?:\\s+today)?` +
      // "Log that I started my period", "Log that I started my period today"
      `|log\\s+(?:that\\s+)?i\\s+started\\s+(?:my\\s+)?period(?:\\s+today)?` +
      // "Start my period today", "Start my period"
      `|start\\s+(?:my\\s+)?period(?:\\s+today)?` +
      // "I started bleeding today", "Started bleeding today", "I started bleeding"
      `|(?:i\\s+)?started\\s+bleeding(?:\\s+today)?` +
      // "Log my period", "Log period"
      `|log\\s+(?:my\\s+)?period(?:\\s+today)?` +
      // "Track period start", "Track my period start"
      `|track\\s+(?:my\\s+)?period\\s+start(?:ed)?(?:\\s+today)?` +
      `))$`,
    "i",
  );

  if (startPattern.test(text)) {
    try {
      const proposal = createCompanionActionProposal("log_period_start", {});
      const validation = validateCompanionActionProposal(proposal);
      if (validation.success && validation.data.requiresConfirmation === true) {
        return proposal;
      }
    } catch {
      return null;
    }
  }

  // 2. Period End Patterns
  const endPattern = new RegExp(
    `^(?:${POLITE_PREFIX}` +
      // "My period ended today", "Period ended today", "Period ended", "My period ended"
      `(?:(?:my\\s+)?period\\s+ended(?:\\s+today)?` +
      // "My period is over", "My period is over today", "Period is over", "Period is over today"
      `|(?:my\\s+)?period\\s+(?:is\\s+)?over(?:\\s+today)?` +
      // "My period is done", "Period is done"
      `|(?:my\\s+)?period\\s+(?:is\\s+)?done(?:\\s+today)?` +
      // "My period finished today", "Period finished today", "I finished my period"
      `|(?:(?:my\\s+)?period\\s+finished(?:\\s+today)?|(?:i\\s+)?finished\\s+(?:my\\s+)?period(?:\\s+today)?)` +
      // "Period stopped today", "My period stopped today", "Period stopped", "My period stopped"
      `|(?:my\\s+)?period\\s+stopped(?:\\s+today)?` +
      // "Log period end", "Log that my period ended", "Log that my period ended today"
      `|log\\s+(?:that\\s+)?(?:my\\s+)?period\\s+end(?:ed)?(?:\\s+today)?` +
      // "Log that my period stopped"
      `|log\\s+(?:that\\s+)?(?:my\\s+)?period\\s+stopped(?:\\s+today)?` +
      // "Track period end", "Track my period end"
      `|track\\s+(?:my\\s+)?period\\s+end(?:ed)?(?:\\s+today)?` +
      `))$`,
    "i",
  );

  if (endPattern.test(text)) {
    try {
      const proposal = createCompanionActionProposal("log_period_end", {});
      const validation = validateCompanionActionProposal(proposal);
      if (validation.success && validation.data.requiresConfirmation === true) {
        return proposal;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/* ─── 4. Main Deterministic Matcher ────────────────────────────────────── */

/**
 * Deterministically checks whether a user message represents an unambiguous write request for today.
 *
 * If clear write intent is detected, returns a validated 1J-A CompanionActionProposal with
 * `requiresConfirmation: true`.
 * Returns null if the message is conversational, ambiguous, navigation, read-only, or historical.
 */
export function matchWriteActionIntent(message: unknown): CompanionActionProposal | null {
  if (typeof message !== "string") return null;

  const trimmed = message.trim();
  // Write commands are concise; reject empty or oversized messages
  if (!trimmed || trimmed.length > 140) return null;

  // Clean trailing punctuation
  const cleaned = trimmed.replace(/[.,!?;:]+$/, "").trim();

  // 1. Disqualify URLs, path traversal, protocols
  if (URL_OR_PATH_INJECTION.test(cleaned)) {
    return null;
  }

  // 2. Disqualify SQL injection or parameter tampering
  if (SQL_OR_QUERY_INJECTION.test(cleaned)) {
    return null;
  }

  // 3. Enforce strict journal, notes, and credential privacy boundaries
  if (PRIVACY_OR_JOURNAL_TRIGGERS.test(cleaned)) {
    return null;
  }

  // 4. Reject historical or future date references (Today only!)
  if (HISTORICAL_OR_FUTURE_DATE_TRIGGERS.test(cleaned)) {
    return null;
  }

  // 5. Disqualify compound multi-intent commands ("open symptoms and log cramps")
  if (COMPOUND_MULTI_INTENT.test(cleaned)) {
    return null;
  }

  // 6. Preserve 1J-B navigation precedence: clear navigation must NOT become a write
  if (matchNavigationIntent(cleaned) !== null) {
    return null;
  }

  // 7. Preserve 1J-C read precedence: clear read inquiries must NOT become a write
  if (matchReadActionIntent(cleaned) !== null) {
    return null;
  }

  // 8. Disqualify ambiguous conversational / speculative triggers without imperative command
  for (const trigger of CONVERSATIONAL_OR_SPECULATIVE_TRIGGERS) {
    if (trigger.test(cleaned)) {
      return null;
    }
  }

  // 9. Match Hydration intent (1 glass only; strictly reject multi-glass triggers)
  if (MULTI_GLASS_HYDRATION_TRIGGERS.test(cleaned)) {
    return null;
  }
  const hydrationProposal = matchHydrationIntent(cleaned);
  if (hydrationProposal) return hydrationProposal;

  // 10. Match Mood intent (canonical MOOD_KEYS only)
  const moodProposal = matchMoodIntent(cleaned);
  if (moodProposal) return moodProposal;

  // 11. Match Symptom intent (canonical ALL_SYMPTOMS only)
  const symptomProposal = matchSymptomIntent(cleaned);
  if (symptomProposal) return symptomProposal;

  // 12. Match Period Lifecycle intent (start / end)
  const periodProposal = matchPeriodIntent(cleaned);
  if (periodProposal) return periodProposal;

  return null;
}

// Convenient alias
export const matchWriteIntent = matchWriteActionIntent;

/* ─── 5. UI Confirmation Prompt Helper ─────────────────────────────────── */

export interface WriteConfirmationUI {
  question: string;
  confirmLabel: string;
  declineLabel: string;
}

/**
 * Returns the exact confirmation prompt question and button labels for a proposed write action.
 */
export function getWriteConfirmationPrompt(proposal: CompanionActionProposal): WriteConfirmationUI {
  switch (proposal.action) {
    case "log_today_mood": {
      const label = moodToLabel(proposal.payload.mood);
      return {
        question: `Would you like me to log '${label}' for today? 🌸`,
        confirmLabel: "Log it",
        declineLabel: "Not now",
      };
    }

    case "log_today_symptom": {
      const label = capitalize(proposal.payload.symptom);
      return {
        question: `Would you like me to add '${label}' to today's symptoms? 🌸`,
        confirmLabel: "Add it",
        declineLabel: "Not now",
      };
    }

    case "log_hydration_glass": {
      return {
        question: "Would you like me to add one glass of water to today's total? 💧",
        confirmLabel: "Add 1 glass",
        declineLabel: "Not now",
      };
    }

    case "log_period_start": {
      return {
        question:
          "Would you like me to log that your period started today? This will mark Day 1 of your new cycle. 🌸",
        confirmLabel: "Log period start",
        declineLabel: "Not now",
      };
    }

    case "log_period_end": {
      return {
        question: "Would you like me to log that your period ended today? 🌸",
        confirmLabel: "Log period end",
        declineLabel: "Not now",
      };
    }

    default:
      return {
        question: "Would you like me to save this to today's check-in? 🌸",
        confirmLabel: "Confirm",
        declineLabel: "Not now",
      };
  }
}
