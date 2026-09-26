/**
 * Milestone 1F-E — Ambient Bloom Event Aggregation
 *
 * In-memory, deterministic aggregation layer that enables multiple meaningful
 * user actions happening close together to combine into ONE calm, evolving
 * Bloom moment rather than being silently discarded or stacking notifications.
 *
 * CORE PRINCIPLES & INVARIANTS:
 * 1. 1F-B REMAINS THE AUTHORITY: Never weakens duplicate suppression, 10s burst
 *    suppression, 30s global cooldown, or 120s category cooldown.
 * 2. DISTINGUISHES INTRINSIC MEANING FROM SUPPRESSION:
 *    - Intrinsically non-meaningful events (level === 'none') are ignored completely.
 *    - Intrinsically meaningful events that are cooldown/burst-suppressed are ONLY
 *      eligible to merge into an existing active aggregation; they NEVER create a new aggregation.
 * 3. 100% IN-MEMORY & EPHEMERAL: Zero localStorage, sessionStorage, cookies, or DB writes.
 * 4. DETERMINISTIC CALLER COPY: Zero AI calls, zero Gemini calls, zero LLM prompts.
 * 5. ATTENTIVE, NOT NOISY: Exactly ONE evolving ambient moment, never multiple stacked popups.
 */

import type { BloomEvent } from "./events";
import {
  isMeaningfulBloomEvent,
  evaluateEventRule,
  processBloomEvent,
  POSITIVE_EMOTIONAL_SYMPTOMS,
  POSITIVE_MOODS,
  type BloomInterventionDecision,
  type BloomInterventionCategory,
  type BloomInterventionLevel,
  type InterventionEngineOptions,
} from "./intervention";
import { getAmbientBloomCopy, type AmbientBloomCopy } from "./ambient-messages";
import { getContextualActionForAggregation } from "./contextual-actions";

/* ─── Types ─────────────────────────────────────────────────────────────── */

export interface AmbientAggregation {
  /** Stable unique ID for the aggregation session */
  id: string;
  /** Ordered list of bloom events merged into this moment */
  events: BloomEvent[];
  /** Decisions associated with each merged event */
  decisions: BloomInterventionDecision[];
  /** Highest severity level among merged events ('micro' | 'nudge') */
  level: BloomInterventionLevel;
  /** High-level category or 'mixed' if events span different categories */
  category: BloomInterventionCategory | "mixed";
  /** Epoch timestamp when aggregation started */
  createdAt: number;
  /** Epoch timestamp of most recent update */
  updatedAt: number;
  /** Distinct list of symptoms accumulated in this moment */
  symptoms: string[];
  /** Dominant mood if mood event is included */
  mood?: string;
  /** Hydration glasses if hydration milestone is included */
  glasses?: number;
}

export interface AggregationResult {
  /** Action taken by the aggregation engine */
  action: "created" | "evolved" | "ignored";
  /** Current aggregation state (or null if none active) */
  aggregation: AmbientAggregation | null;
  /** 1F-B decision for the incoming event */
  decision: BloomInterventionDecision;
  /** Effective intervention decision for the active aggregation moment */
  aggregatedDecision: BloomInterventionDecision | null;
  /** Formatted caller copy for the aggregated moment */
  copy: AmbientBloomCopy | null;
}

export interface AggregationOptions extends InterventionEngineOptions {
  /** Time window in ms during which an active moment accepts merges (default: 15,000ms) */
  aggregationWindowMs?: number;
  /** Active check-in session duration in ms from session start (default: 12,000ms) */
  checkinSessionMs?: number;
}

/* ─── Constants ─────────────────────────────────────────────────────────── */

export const DEFAULT_CHECKIN_SESSION_MS = 12_000;
export const DEFAULT_AGGREGATION_WINDOW_MS = 15_000;

/* ─── Pure Helper Functions ─────────────────────────────────────────────── */

function capitalizeFirst(s: string): string {
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Deterministically formats an array of symptoms into a natural, calm list.
 * e.g.:
 * - ["headache"] -> "Headache"
 * - ["headache", "cramps"] -> "Headache and cramps"
 * - ["headache", "cramps", "tender breasts"] -> "Headache, cramps, and tender breasts"
 */
export function formatSymptomList(symptoms: string[]): string {
  if (symptoms.length === 0) return "symptoms";
  if (symptoms.length === 1) return capitalizeFirst(symptoms[0]);
  if (symptoms.length === 2) {
    return `${capitalizeFirst(symptoms[0])} and ${symptoms[1].toLowerCase()}`;
  }
  if (symptoms.length === 3) {
    return `${capitalizeFirst(symptoms[0])}, ${symptoms[1].toLowerCase()}, and ${symptoms[2].toLowerCase()}`;
  }
  const firstTwo = `${capitalizeFirst(symptoms[0])}, ${symptoms[1].toLowerCase()}`;
  const remaining = symptoms.length - 2;
  return `${firstTwo}, and ${remaining} other notes`;
}

function extractEventSymptoms(event: BloomEvent): string[] {
  if (event.type === "symptom_logged" && Array.isArray(event.symptoms)) {
    return event.symptoms.filter((s) => typeof s === "string" && s.trim().length > 0);
  }
  return [];
}

/* ─── Aggregation Lifecycle ─────────────────────────────────────────────── */

let idCounter = 0;

/**
 * Initializes a new AmbientAggregation session from an approved 1F-B event.
 */
export function createAmbientAggregation(
  event: BloomEvent,
  decision: BloomInterventionDecision,
  now?: number,
): AmbientAggregation {
  const timestamp = now ?? Date.now();
  idCounter += 1;
  const id = `agg-${timestamp}-${idCounter}`;

  const symptoms = extractEventSymptoms(event);
  const mood =
    event.type === "mood_logged" && typeof event.mood === "string" ? event.mood : undefined;
  const glasses =
    event.type === "hydration_logged" && typeof event.glasses === "number"
      ? event.glasses
      : undefined;

  return {
    id,
    events: [event],
    decisions: [decision],
    level: decision.level,
    category: decision.category,
    createdAt: timestamp,
    updatedAt: timestamp,
    symptoms,
    mood,
    glasses,
  };
}

/**
 * Determines whether an incoming event is eligible to merge into an existing aggregation.
 */
export function canMergeIntoAggregation(
  aggregation: AmbientAggregation | null,
  event: BloomEvent,
  decision: BloomInterventionDecision,
  now?: number,
  windowMs?: number,
  sessionMs?: number,
): boolean {
  // 1. Must have an active aggregation to merge into
  if (!aggregation) {
    return false;
  }

  // 2. Event must be intrinsically meaningful
  if (!isMeaningfulBloomEvent(event)) {
    return false;
  }

  // 3. Duplicate events are suppressed and never evolve the moment
  if (decision.reason === "duplicate_event_suppressed") {
    return false;
  }

  const currentTime = now ?? Date.now();

  // 4. Active check-in session must not be expired (12s from session start)
  const allowedSession = sessionMs ?? DEFAULT_CHECKIN_SESSION_MS;
  if (currentTime - aggregation.createdAt >= allowedSession) {
    return false;
  }

  // 5. Aggregation window between updates must not be expired (15s from last update)
  const allowedWindow = windowMs ?? DEFAULT_AGGREGATION_WINDOW_MS;
  if (currentTime - aggregation.updatedAt > allowedWindow) {
    return false;
  }

  // 5. Must introduce new or distinct information
  if (event.type === "symptom_logged") {
    const existingSet = new Set(aggregation.symptoms.map((s) => s.toLowerCase().trim()));
    const hasNewSymptom = event.symptoms.some((s) => !existingSet.has(s.toLowerCase().trim()));
    if (!hasNewSymptom) {
      return false;
    }
  } else if (event.type === "mood_logged") {
    if (aggregation.mood && aggregation.mood.toLowerCase() === event.mood.toLowerCase()) {
      return false;
    }
  } else if (event.type === "hydration_logged") {
    if (aggregation.glasses === event.glasses) {
      return false;
    }
  }

  return true;
}

/**
 * Merges a meaningful event into an existing active aggregation and updates its state.
 */
export function mergeIntoAggregation(
  aggregation: AmbientAggregation,
  event: BloomEvent,
  decision: BloomInterventionDecision,
  now?: number,
): AmbientAggregation {
  const timestamp = now ?? Date.now();

  // Merge unique symptoms
  const currentSet = new Set(aggregation.symptoms.map((s) => s.toLowerCase().trim()));
  const updatedSymptoms = [...aggregation.symptoms];
  for (const s of extractEventSymptoms(event)) {
    const norm = s.toLowerCase().trim();
    if (!currentSet.has(norm)) {
      currentSet.add(norm);
      updatedSymptoms.push(s);
    }
  }

  // Update mood
  const mood =
    event.type === "mood_logged" && typeof event.mood === "string" ? event.mood : aggregation.mood;

  // Update glasses
  const glasses =
    event.type === "hydration_logged" && typeof event.glasses === "number"
      ? event.glasses
      : aggregation.glasses;

  const rule = evaluateEventRule(event);

  // Escalate level if any merged event is a nudge
  const level: BloomInterventionLevel =
    decision.level === "nudge" || rule.level === "nudge" || aggregation.level === "nudge"
      ? "nudge"
      : "micro";

  // Category becomes 'mixed' if events span different categories
  const incomingCategory = rule.category !== "none" ? rule.category : decision.category;
  const category: BloomInterventionCategory | "mixed" =
    incomingCategory !== "none" &&
    aggregation.category !== "none" &&
    aggregation.category !== incomingCategory
      ? "mixed"
      : aggregation.category !== "none"
        ? aggregation.category
        : incomingCategory;

  return {
    ...aggregation,
    events: [...aggregation.events, event],
    decisions: [...aggregation.decisions, decision],
    level,
    category,
    updatedAt: timestamp,
    symptoms: updatedSymptoms,
    mood,
    glasses,
  };
}

/* ─── Deterministic Copy Generation for Aggregated Moments ─────────────── */

/**
 * Produces calm, evolving caller copy for an AmbientAggregation.
 * Adheres strictly to the principle: "Bloom should be attentive, not noisy."
 */
export function getAggregatedBloomCopy(aggregation: AmbientAggregation): AmbientBloomCopy {
  const action = getContextualActionForAggregation(aggregation);

  const isPositiveSymptoms =
    aggregation.symptoms.length > 0 &&
    aggregation.symptoms.every((s) => POSITIVE_EMOTIONAL_SYMPTOMS.has(s.toLowerCase().trim()));

  const isPositiveMood = Boolean(
    aggregation.mood && POSITIVE_MOODS.has(aggregation.mood.toLowerCase().trim()),
  );

  // Case 1: Three Domains — Mood + Symptom + Hydration
  if (aggregation.glasses && aggregation.mood && aggregation.symptoms.length > 0) {
    const symptomStr =
      aggregation.symptoms.length === 1
        ? aggregation.symptoms[0].toLowerCase()
        : formatSymptomList(aggregation.symptoms).toLowerCase();

    return {
      message: `Hydration logged, a ${aggregation.mood} mood, and ${symptomStr} on your check-in today. Holding space for you. 🌸`,
      actionLabel: action?.label,
      actionId: action?.id,
    };
  }

  // Case 2: Mixed category — Mood + Symptom
  if (aggregation.mood && aggregation.symptoms.length > 0) {
    const symptomStr =
      aggregation.symptoms.length === 1
        ? aggregation.symptoms[0].toLowerCase()
        : formatSymptomList(aggregation.symptoms).toLowerCase();

    if (isPositiveMood && isPositiveSymptoms) {
      return {
        message: `Noticing a ${aggregation.mood} mood and ${symptomStr} on your check-in today. Glad there's some lightness with you. 🌸`,
        actionLabel: undefined,
        actionId: undefined,
      };
    }

    return {
      message: `Noticing a ${aggregation.mood} mood and ${symptomStr} on your check-in today. Holding space for you. 🌸`,
      actionLabel: action?.label,
      actionId: action?.id,
    };
  }

  // Case 3: Mixed category — Hydration + Symptom
  if (aggregation.glasses && aggregation.symptoms.length > 0) {
    const symptomStr =
      aggregation.symptoms.length === 1
        ? aggregation.symptoms[0].toLowerCase()
        : formatSymptomList(aggregation.symptoms).toLowerCase();

    if (isPositiveSymptoms) {
      return {
        message: `Hydration logged and ${symptomStr} noted. Glad there's some lightness with you today. 🌸`,
        actionLabel: undefined,
        actionId: undefined,
      };
    }

    return {
      message: `Hydration logged and ${symptomStr} noted. Take gentle care today. 🌸`,
      actionLabel: action?.label,
      actionId: action?.id,
    };
  }

  // Case 4: Mixed category — Hydration + Mood
  if (aggregation.glasses && aggregation.mood) {
    if (isPositiveMood) {
      return {
        message: `Hydration logged alongside a ${aggregation.mood} mood. Glad you're feeling that brightness today. 🌸`,
        actionLabel: undefined,
        actionId: undefined,
      };
    }

    return {
      message: `Hydration logged alongside a ${aggregation.mood} mood. Be gentle with yourself today. 🌸`,
      actionLabel: action?.label,
      actionId: action?.id,
    };
  }

  // Case 5: Multiple symptoms logged
  if (aggregation.symptoms.length >= 2) {
    const formatted = formatSymptomList(aggregation.symptoms);
    if (isPositiveSymptoms) {
      return {
        message: `${formatted} noted on your check-in. Glad there's some lightness with you today. 🌸`,
        actionLabel: undefined,
        actionId: undefined,
      };
    }

    return {
      message: `I'm noticing a few things today. 🌸\n${formatted} are on your check-in. I'm here if you want to talk.`,
      actionLabel: action?.label,
      actionId: action?.id,
    };
  }

  // Case 6: Single event / single symptom — delegate directly to 1F-D copy
  if (aggregation.decisions.length > 0 && aggregation.events.length > 0) {
    const fallbackCopy = getAmbientBloomCopy(aggregation.decisions[0], aggregation.events[0]);
    if (fallbackCopy) {
      return {
        ...fallbackCopy,
        actionLabel: action?.label,
        actionId: action?.id,
      };
    }
  }

  // Fallback default
  return {
    message: "Holding a little space for you today. 🌸",
    actionLabel: action?.label,
    actionId: action?.id,
  };
}

/**
 * Constructs the effective BloomInterventionDecision for an active AmbientAggregation session.
 *
 * An active aggregation is by definition an ongoing intervention (`shouldIntervene: true`),
 * whose level reflects the highest severity of all merged events. Even when an incoming
 * merged event was cooldown/burst-suppressed by 1F-B (`shouldIntervene: false`, `level: 'none'`),
 * the overall visible aggregation remains an active intervention and must not be hidden.
 */
export function getAggregatedBloomDecision(
  aggregation: AmbientAggregation,
): BloomInterventionDecision {
  const primaryDecision = aggregation.decisions[0];
  const primaryEvent = aggregation.events[0];

  return {
    shouldIntervene: true,
    level: aggregation.level,
    category:
      aggregation.category === "mixed"
        ? (primaryDecision?.category ?? "symptom")
        : aggregation.category,
    eventType: primaryDecision?.eventType ?? primaryEvent?.type ?? "symptom_logged",
    reason: primaryDecision?.reason ?? "rule_matched",
    timestamp: aggregation.updatedAt,
    metadata: {
      ...primaryDecision?.metadata,
      ...(aggregation.symptoms.length > 0
        ? {
            subType: aggregation.symptoms[0],
            itemCount: aggregation.symptoms.length,
          }
        : {}),
      ...(aggregation.mood ? { dominantMood: aggregation.mood } : {}),
      ...(typeof aggregation.glasses === "number" ? { glasses: aggregation.glasses } : {}),
    },
  };
}

/* ─── Engine State Machine ─────────────────────────────────────────────── */

/**
 * Evaluates an incoming event through 1F-B and the aggregation layer.
 *
 * Flow:
 * 1. 1F-B intrinsic rule evaluation:
 *    - If NOT intrinsically meaningful -> ignored completely.
 * 2. 1F-B cooldown/intervention decision:
 *    - If allowed: merges into existing aggregation if eligible, otherwise creates a new aggregation.
 *    - If cooldown/burst suppressed: ONLY eligible to merge into an existing active aggregation;
 *      NEVER creates a new aggregation.
 */
export function processBloomEventWithAggregation(
  event: BloomEvent,
  currentAggregation: AmbientAggregation | null,
  options?: AggregationOptions,
): AggregationResult {
  const now = options?.now ?? Date.now();
  const windowMs = options?.aggregationWindowMs ?? DEFAULT_AGGREGATION_WINDOW_MS;
  const sessionMs = options?.checkinSessionMs ?? DEFAULT_CHECKIN_SESSION_MS;

  // Active check-in session boundary: if existing aggregation's session expired, it cannot accept new merges
  const isSessionExpired =
    currentAggregation !== null && now - currentAggregation.createdAt >= sessionMs;
  const activeAggregation = isSessionExpired ? null : currentAggregation;

  // Step 1: Is the event intrinsically meaningful?
  if (!isMeaningfulBloomEvent(event)) {
    return {
      action: "ignored",
      aggregation: activeAggregation,
      decision: {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: event.type,
        reason: "intrinsically_silent",
        timestamp: now,
      },
      aggregatedDecision: activeAggregation ? getAggregatedBloomDecision(activeAggregation) : null,
      copy: null,
    };
  }

  // Step 2: 1F-B Cooldown & Anti-Spam Decision
  const decision = processBloomEvent(event, options);

  // Case A: 1F-B approves the intervention
  if (decision.shouldIntervene && decision.level !== "none") {
    if (canMergeIntoAggregation(activeAggregation, event, decision, now, windowMs, sessionMs)) {
      const evolved = mergeIntoAggregation(activeAggregation!, event, decision, now);
      return {
        action: "evolved",
        aggregation: evolved,
        decision,
        aggregatedDecision: getAggregatedBloomDecision(evolved),
        copy: getAggregatedBloomCopy(evolved),
      };
    }

    const created = createAmbientAggregation(event, decision, now);
    return {
      action: "created",
      aggregation: created,
      decision,
      aggregatedDecision: getAggregatedBloomDecision(created),
      copy: getAggregatedBloomCopy(created),
    };
  }

  // Case B: 1F-B cooldown / burst suppressed
  // "ONLY eligible to merge into an EXISTING active aggregation"
  // "NEVER create a new aggregation"
  if (canMergeIntoAggregation(activeAggregation, event, decision, now, windowMs, sessionMs)) {
    const evolved = mergeIntoAggregation(activeAggregation!, event, decision, now);
    return {
      action: "evolved",
      aggregation: evolved,
      decision,
      aggregatedDecision: getAggregatedBloomDecision(evolved),
      copy: getAggregatedBloomCopy(evolved),
    };
  }

  // Not eligible to merge and not allowed to create a new aggregation
  return {
    action: "ignored",
    aggregation: activeAggregation,
    decision,
    aggregatedDecision: activeAggregation ? getAggregatedBloomDecision(activeAggregation) : null,
    copy: null,
  };
}
