/**
 * Milestone 1F-B — Ambient Bloom Intervention Engine
 *
 * Deterministic, non-intrusive decision layer that receives Bloom events
 * and decides whether Bloom should remain silent ("none"), show a small
 * micro-interaction ("micro"), or surface a stronger contextual nudge ("nudge").
 *
 * CORE PRINCIPLES:
 * 1. DETERMINISTIC: Zero AI/LLM calls, zero network requests, pure logic.
 * 2. NON-INTRUSIVE: Bloom remains silent for many ordinary events.
 * 3. CONTEXTUAL PRIORITY: Meaningful transitions (e.g. period started) receive higher priority.
 * 4. COOLDOWNS & ANTI-SPAM: In-memory runtime state only; zero persistence.
 * 5. EVENT BURSTS: Closely spaced events (e.g. mood + symptoms + hydration) produce at most one moment.
 * 6. PRIVACY: Operates strictly on minimal 1F-A metadata; never accesses journal text or credentials.
 * 7. SEPARATION: Generates decisions only; does NOT create UI or prose.
 */

import type { BloomEvent, BloomEventType } from "./events";

/* ─── Types ──────────────────────────────────────────────────────────── */

export type BloomInterventionLevel = "none" | "micro" | "nudge";

export type BloomInterventionCategory =
  | "cycle_transition"
  | "journal_reflection"
  | "symptom_support"
  | "mood_presence"
  | "wellness_milestone"
  | "none";

export interface BloomInterventionDecision {
  /** Whether Bloom should appear in the ambient UI */
  shouldIntervene: boolean;
  /** Severity / scale of the intervention */
  level: BloomInterventionLevel;
  /** High-level category to guide future UI rendering */
  category: BloomInterventionCategory;
  /** The originating event type */
  eventType: BloomEventType;
  /** Deterministic rule or suppression code (programmatic identifier, NOT user copy) */
  reason: string;
  /** Timestamp when the decision was made */
  timestamp: number;
  /** Minimal, non-sensitive context for future rendering */
  metadata?: {
    dateKey?: string;
    itemCount?: number;
    subType?: string;
    dominantMood?: string;
    glasses?: number;
  };
}

export interface InterventionEngineOptions {
  /** Override timestamp for deterministic testing (defaults to Date.now()) */
  now?: number;
  /** Ignore cooldowns (useful for isolated rule testing) */
  ignoreCooldowns?: boolean;
  /** Custom global cooldown in milliseconds (defaults to 30,000ms) */
  globalCooldownMs?: number;
  /** Custom category cooldown in milliseconds (defaults to 120,000ms) */
  categoryCooldownMs?: number;
  /** Custom event burst suppression window in milliseconds (defaults to 10,000ms) */
  burstWindowMs?: number;
}

/* ─── Engine Constants ────────────────────────────────────────────────── */

export const DEFAULT_GLOBAL_COOLDOWN_MS = 30_000; // 30 seconds minimum between any interventions
export const DEFAULT_CATEGORY_COOLDOWN_MS = 120_000; // 2 minutes between same category interventions
export const DEFAULT_BURST_WINDOW_MS = 10_000; // 10 seconds burst window

// Challenging symptoms that warrant a supportive micro-interaction
const CHALLENGING_SYMPTOMS = new Set([
  "headache",
  "migraine",
  "cramps",
  "abdominal pain",
  "nausea",
  "fatigue",
  "exhaustion",
  "insomnia",
  "bloating",
  "backache",
  "brain fog",
  "joint pain",
  "tender breasts",
]);

// Vulnerable moods that warrant a supportive micro-interaction
const VULNERABLE_MOODS = new Set(["low", "heavy", "tender", "overwhelmed", "anxious"]);

// Hydration milestones that warrant a wellness encouragement
const HYDRATION_MILESTONES = new Set([6, 8, 10]);

/* ─── Ephemeral In-Memory State ───────────────────────────────────────── */

interface InterventionState {
  lastInterventionTime: number | null;
  lastCategoryInterventionTime: Map<BloomInterventionCategory, number>;
  lastEventSignature: string | null;
  lastEventSignatureTime: number | null;
  decisionHistory: BloomInterventionDecision[];
}

const state: InterventionState = {
  lastInterventionTime: null,
  lastCategoryInterventionTime: new Map(),
  lastEventSignature: null,
  lastEventSignatureTime: null,
  decisionHistory: [],
};

/**
 * Resets all ephemeral in-memory cooldowns and history.
 * Primarily used for test isolation.
 */
export function resetInterventionEngine(): void {
  state.lastInterventionTime = null;
  state.lastCategoryInterventionTime.clear();
  state.lastEventSignature = null;
  state.lastEventSignatureTime = null;
  state.decisionHistory.length = 0;
}

/**
 * Returns a read-only snapshot of decision history.
 */
export function getInterventionHistory(): readonly BloomInterventionDecision[] {
  return [...state.decisionHistory];
}

/* ─── Helper: Event Signatures for Duplicate Detection ─────────────────── */

function createEventSignature(event: BloomEvent): string {
  switch (event.type) {
    case "hydration_logged":
      return `hydration:${event.glasses}:${event.dateKey ?? ""}`;
    case "mood_logged":
      return `mood:${event.mood.toLowerCase()}:${event.dateKey ?? ""}`;
    case "symptom_logged":
      return `symptom:${[...event.symptoms].sort().join(",")}:${event.dateKey ?? ""}`;
    case "self_care_logged":
      return `selfcare:${[...event.activities].sort().join(",")}:${event.dateKey ?? ""}`;
    case "journal_saved":
      return `journal:${event.mood ?? "none"}:${event.dateKey ?? ""}`;
    case "restful_day_logged":
      return `restful:${event.dateKey ?? ""}`;
    case "period_started":
      return `period_start:${event.dateKey ?? ""}`;
    case "period_ended":
      return `period_end:${event.dateKey ?? ""}`;
  }
}

/* ─── Decision Evaluator (Pure Rule Logic) ─────────────────────────────── */

export interface EvaluatedRule {
  level: BloomInterventionLevel;
  category: BloomInterventionCategory;
  reason: string;
  metadata?: BloomInterventionDecision["metadata"];
}

/**
 * Pure function that evaluates the natural priority of an event
 * based on non-intrusive domain rules, independent of cooldown state.
 */
export function evaluateEventRule(event: BloomEvent): EvaluatedRule {
  switch (event.type) {
    /* 1. Period Started — Significant cycle milestone */
    case "period_started":
      return {
        level: "nudge",
        category: "cycle_transition",
        reason: "period_start_transition",
        metadata: { dateKey: event.dateKey },
      };

    /* 2. Period Ended — Cycle transition */
    case "period_ended":
      return {
        level: "micro",
        category: "cycle_transition",
        reason: "period_end_transition",
        metadata: { dateKey: event.dateKey },
      };

    /* 3. Journal Saved — Quiet acknowledgment of reflection */
    case "journal_saved":
      return {
        level: "micro",
        category: "journal_reflection",
        reason: "journal_reflection_saved",
        metadata: {
          dateKey: event.dateKey,
          dominantMood: event.mood ?? undefined,
        },
      };

    /* 4. Restful Day — Wellness milestone across check-in habits */
    case "restful_day_logged":
      return {
        level: "micro",
        category: "wellness_milestone",
        reason: "restful_day_achieved",
        metadata: { dateKey: event.dateKey },
      };

    /* 5. Mood Logged */
    case "mood_logged": {
      const lower = event.mood.toLowerCase();
      // Only vulnerable or heavy moods warrant a gentle presence
      if (VULNERABLE_MOODS.has(lower)) {
        return {
          level: "micro",
          category: "mood_presence",
          reason: "vulnerable_mood_logged",
          metadata: {
            dateKey: event.dateKey,
            dominantMood: event.mood,
          },
        };
      }
      // Calm, radiant, or ordinary moods remain silent to avoid chatty disruption
      return {
        level: "none",
        category: "none",
        reason: "ordinary_mood_silent",
      };
    }

    /* 6. Symptom Logged */
    case "symptom_logged": {
      if (event.symptoms.length === 0) {
        return {
          level: "none",
          category: "none",
          reason: "empty_symptoms_silent",
        };
      }

      // Check if any challenging symptoms were logged
      const challenging = event.symptoms.filter((s) => CHALLENGING_SYMPTOMS.has(s.toLowerCase()));

      if (challenging.length > 0) {
        return {
          level: "micro",
          category: "symptom_support",
          reason: "challenging_symptoms_logged",
          metadata: {
            dateKey: event.dateKey,
            itemCount: challenging.length,
            subType: challenging[0],
          },
        };
      }

      // If multiple mild symptoms were logged, offer a small presence
      if (event.symptoms.length >= 3) {
        return {
          level: "micro",
          category: "symptom_support",
          reason: "multiple_symptoms_cluster",
          metadata: {
            dateKey: event.dateKey,
            itemCount: event.symptoms.length,
          },
        };
      }

      // 1-2 mild symptoms remain silent
      return {
        level: "none",
        category: "none",
        reason: "mild_symptoms_silent",
      };
    }

    /* 7. Self Care Logged */
    case "self_care_logged": {
      // Individual self-care activities remain silent; restful_day_logged celebrates the milestone
      return {
        level: "none",
        category: "none",
        reason: "self_care_silent",
      };
    }

    /* 8. Hydration Logged */
    case "hydration_logged": {
      // Meaningful daily targets (e.g. 6 or 8 glasses) warrant a gentle milestone micro-moment
      if (HYDRATION_MILESTONES.has(event.glasses)) {
        return {
          level: "micro",
          category: "wellness_milestone",
          reason: "hydration_target_met",
          metadata: {
            dateKey: event.dateKey,
            glasses: event.glasses,
          },
        };
      }
      // Incremental water logging remains silent
      return {
        level: "none",
        category: "none",
        reason: "routine_hydration_silent",
      };
    }

    default:
      return {
        level: "none",
        category: "none",
        reason: "unknown_event_silent",
      };
  }
}

/**
 * Checks whether an event is intrinsically meaningful under 1F-B rules,
 * independent of cooldown and suppression states.
 */
export function isMeaningfulBloomEvent(event: BloomEvent): boolean {
  return evaluateEventRule(event).level !== "none";
}

/* ─── Main Decision Engine ────────────────────────────────────────────── */

/**
 * Evaluates an incoming BloomEvent against deterministic rules, cooldowns,
 * duplicate checks, and burst suppression.
 *
 * Updates internal ephemeral runtime state only if `shouldIntervene === true`.
 */
export function processBloomEvent(
  event: BloomEvent,
  options?: InterventionEngineOptions,
): BloomInterventionDecision {
  const now = options?.now ?? Date.now();
  const ignoreCooldowns = options?.ignoreCooldowns ?? false;
  const globalCooldownMs = options?.globalCooldownMs ?? DEFAULT_GLOBAL_COOLDOWN_MS;
  const categoryCooldownMs = options?.categoryCooldownMs ?? DEFAULT_CATEGORY_COOLDOWN_MS;
  const burstWindowMs = options?.burstWindowMs ?? DEFAULT_BURST_WINDOW_MS;

  // 1. Evaluate baseline rule
  const rule = evaluateEventRule(event);

  // If the event naturally requires no intervention, return immediately
  if (rule.level === "none") {
    return {
      shouldIntervene: false,
      level: "none",
      category: "none",
      eventType: event.type,
      reason: rule.reason,
      timestamp: now,
    };
  }

  // If cooldowns are explicitly bypassed (e.g. unit testing rule outcomes)
  if (ignoreCooldowns) {
    const decision: BloomInterventionDecision = {
      shouldIntervene: true,
      level: rule.level,
      category: rule.category,
      eventType: event.type,
      reason: rule.reason,
      timestamp: now,
      metadata: rule.metadata,
    };
    state.decisionHistory.push(decision);
    return decision;
  }

  // 2. Duplicate Event Suppression
  const signature = createEventSignature(event);
  if (
    state.lastEventSignature === signature &&
    state.lastEventSignatureTime !== null &&
    now - state.lastEventSignatureTime < categoryCooldownMs
  ) {
    return {
      shouldIntervene: false,
      level: "none",
      category: "none",
      eventType: event.type,
      reason: "duplicate_event_suppressed",
      timestamp: now,
    };
  }

  // 3. Event Burst Suppression & 4. Global Cooldown Check
  if (state.lastInterventionTime !== null) {
    const timeSinceLastIntervention = now - state.lastInterventionTime;
    if (timeSinceLastIntervention < burstWindowMs) {
      return {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: event.type,
        reason: "burst_suppressed",
        timestamp: now,
      };
    }

    if (timeSinceLastIntervention < globalCooldownMs) {
      return {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: event.type,
        reason: "global_cooldown_active",
        timestamp: now,
      };
    }
  }

  // 5. Category Cooldown Check
  const lastCatTime = state.lastCategoryInterventionTime.get(rule.category);
  if (lastCatTime !== undefined && now - lastCatTime < categoryCooldownMs) {
    return {
      shouldIntervene: false,
      level: "none",
      category: "none",
      eventType: event.type,
      reason: "category_cooldown_active",
      timestamp: now,
    };
  }

  // 6. Approved Intervention: Commit to ephemeral state
  state.lastInterventionTime = now;
  state.lastCategoryInterventionTime.set(rule.category, now);
  state.lastEventSignature = signature;
  state.lastEventSignatureTime = now;

  const decision: BloomInterventionDecision = {
    shouldIntervene: true,
    level: rule.level,
    category: rule.category,
    eventType: event.type,
    reason: rule.reason,
    timestamp: now,
    metadata: rule.metadata,
  };

  state.decisionHistory.push(decision);
  return decision;
}
