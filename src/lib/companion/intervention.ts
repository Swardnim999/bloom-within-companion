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
import { normalizeSymptom } from "@/lib/symptom-catalog";
import type { ContextualBloomActionId } from "./contextual-actions";

/* ─── Types ──────────────────────────────────────────────────────────── */

export type BloomInterventionLevel = "none" | "micro" | "nudge";

export type BloomInterventionCategory =
  | "cycle_transition"
  | "journal_reflection"
  | "symptom_support"
  | "emotional_support"
  | "positive_acknowledgment"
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
  /** Optional deterministic action intent (e.g. "talk_it_through", "stay_with_it", or null) */
  action?: ContextualBloomActionId | null;
  /** Minimal, non-sensitive context for future rendering */
  metadata?: {
    dateKey?: string;
    itemCount?: number;
    subType?: string;
    dominantMood?: string;
    glasses?: number;
    action?: ContextualBloomActionId | null;
  };
}

export interface InterventionEngineOptions {
  /** Override timestamp for deterministic testing (defaults to Date.now()) */
  now?: number;
  /** Ignore cooldowns (useful for isolated rule testing) */
  ignoreCooldowns?: boolean;
  /** Custom global cooldown in milliseconds (defaults to 0) */
  globalCooldownMs?: number;
  /** Custom category cooldown in milliseconds (defaults to 30,000ms) */
  categoryCooldownMs?: number;
  /** Custom event burst suppression window in milliseconds (defaults to 10,000ms same category/domain) */
  burstWindowMs?: number;
}

/* ─── Engine Constants ────────────────────────────────────────────────── */

export const DEFAULT_GLOBAL_COOLDOWN_MS = 0; // Cooldown is domain/category scoped in N8E
export const DEFAULT_CATEGORY_COOLDOWN_MS = 30_000; // 30 seconds between same category interventions
export const DEFAULT_BURST_WINDOW_MS = 10_000; // 10 seconds burst window for same category

// A. Active physical symptoms warranting micro symptom support ("talk_it_through")
export const ACTIVE_PHYSICAL_SYMPTOMS = new Set([
  "cramps",
  "headache",
  "lower back ache",
  "nausea",
  "fatigue",
  "tender breasts",
  "bloating",
  "dizziness",
  // Legacy / backward-compatible physical symptoms
  "backache",
  "migraine",
  "abdominal pain",
  "exhaustion",
  "insomnia",
  "joint pain",
  "brain fog",
]);

// Internal alias preserving backward compatibility
export const CHALLENGING_SYMPTOMS = ACTIVE_PHYSICAL_SYMPTOMS;

// B. Low-acuity / sensitive physical symptoms that remain silent individually
export const SILENT_PHYSICAL_SYMPTOMS = new Set(["acne", "cravings"]);

// C. Vulnerable emotional symptoms warranting micro emotional support ("talk_it_through")
export const ACTIVE_EMOTIONAL_SYMPTOMS = new Set([
  "anxious",
  "overwhelmed",
  "tearful",
  "lonely",
  "irritable",
]);

// D. Positive emotional symptoms warranting quiet non-actionable micro acknowledgment (no action)
export const POSITIVE_EMOTIONAL_SYMPTOMS = new Set(["joyful", "grateful"]);

// E. Silent emotional symptoms that remain intentionally silent
export const SILENT_EMOTIONAL_SYMPTOMS = new Set(["hopeful"]);

// F. Vulnerable moods warranting gentle micro presence ("stay_with_it")
export const VULNERABLE_MOODS = new Set(["low", "heavy", "tender"]);

// G. Positive moods warranting quiet non-actionable micro acknowledgment (no action)
export const POSITIVE_MOODS = new Set(["radiant", "blooming"]);

// H. Equanimous moods that remain completely silent
export const SILENT_MOODS = new Set(["calm", "reflective"]);

// Hydration milestones that warrant a wellness encouragement
export const HYDRATION_MILESTONES = new Set([6, 8, 10]);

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
  action?: ContextualBloomActionId | null;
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
        action: "explore_phase",
        metadata: { dateKey: event.dateKey, action: "explore_phase" },
      };

    /* 2. Period Ended — Cycle transition */
    case "period_ended":
      return {
        level: "micro",
        category: "cycle_transition",
        reason: "period_end_transition",
        action: null,
        metadata: { dateKey: event.dateKey, action: null },
      };

    /* 3. Journal Saved — Quiet acknowledgment of reflection */
    case "journal_saved":
      return {
        level: "micro",
        category: "journal_reflection",
        reason: "journal_reflection_saved",
        action: "reflect_with_bloom",
        metadata: {
          dateKey: event.dateKey,
          dominantMood: event.mood ?? undefined,
          action: "reflect_with_bloom",
        },
      };

    /* 4. Restful Day — Wellness milestone across check-in habits */
    case "restful_day_logged":
      return {
        level: "micro",
        category: "wellness_milestone",
        reason: "restful_day_achieved",
        action: null,
        metadata: { dateKey: event.dateKey, action: null },
      };

    /* 5. Mood Logged */
    case "mood_logged": {
      const lower = event.mood.toLowerCase().trim();

      // Vulnerable moods warrant gentle presence with stay_with_it action
      if (VULNERABLE_MOODS.has(lower)) {
        return {
          level: "micro",
          category: "mood_presence",
          reason: "vulnerable_mood_logged",
          action: "stay_with_it",
          metadata: {
            dateKey: event.dateKey,
            dominantMood: event.mood,
            action: "stay_with_it",
          },
        };
      }

      // Positive moods receive quiet non-actionable micro acknowledgment
      if (POSITIVE_MOODS.has(lower)) {
        return {
          level: "micro",
          category: "positive_acknowledgment",
          reason: "positive_mood_logged",
          action: null,
          metadata: {
            dateKey: event.dateKey,
            dominantMood: event.mood,
            action: null,
          },
        };
      }

      // Equanimous moods (calm, reflective) remain completely silent
      if (SILENT_MOODS.has(lower)) {
        return {
          level: "none",
          category: "none",
          reason: "equanimous_mood_silent",
          action: null,
        };
      }

      // Any other unknown/unspecified mood remains silent
      return {
        level: "none",
        category: "none",
        reason: "ordinary_mood_silent",
        action: null,
      };
    }

    /* 6. Symptom Logged */
    case "symptom_logged": {
      if (event.symptoms.length === 0) {
        return {
          level: "none",
          category: "none",
          reason: "empty_symptoms_silent",
          action: null,
        };
      }

      // Canonical normalization via N8B resolver
      const normalizedList = event.symptoms.map((s) => normalizeSymptom(s).toLowerCase().trim());

      // 1. Active physical symptoms warrant micro symptom support ("talk_it_through")
      const activePhysical = normalizedList.filter((s) => ACTIVE_PHYSICAL_SYMPTOMS.has(s));
      if (activePhysical.length > 0) {
        return {
          level: "micro",
          category: "symptom_support",
          reason: "challenging_symptoms_logged",
          action: "talk_it_through",
          metadata: {
            dateKey: event.dateKey,
            itemCount: activePhysical.length,
            subType: activePhysical[0],
            action: "talk_it_through",
          },
        };
      }

      // 2. Active emotional symptoms warrant micro emotional support ("talk_it_through")
      const activeEmotional = normalizedList.filter((s) => ACTIVE_EMOTIONAL_SYMPTOMS.has(s));
      if (activeEmotional.length > 0) {
        return {
          level: "micro",
          category: "emotional_support",
          reason: "vulnerable_emotional_symptom_logged",
          action: "talk_it_through",
          metadata: {
            dateKey: event.dateKey,
            itemCount: activeEmotional.length,
            subType: activeEmotional[0],
            action: "talk_it_through",
          },
        };
      }

      // 3. Positive emotional symptoms warrant quiet non-actionable micro acknowledgment (no action)
      const positiveEmotional = normalizedList.filter((s) => POSITIVE_EMOTIONAL_SYMPTOMS.has(s));
      if (positiveEmotional.length > 0) {
        return {
          level: "micro",
          category: "positive_acknowledgment",
          reason: "positive_emotional_symptom_logged",
          action: null,
          metadata: {
            dateKey: event.dateKey,
            itemCount: positiveEmotional.length,
            subType: positiveEmotional[0],
            action: null,
          },
        };
      }

      // 4. Low-acuity / sensitive physical symptoms: intentionally silent
      if (normalizedList.every((s) => SILENT_PHYSICAL_SYMPTOMS.has(s))) {
        return {
          level: "none",
          category: "none",
          reason: "sensitive_physical_symptom_silent",
          action: null,
        };
      }

      // 5. Silent emotional symptoms (hopeful): intentionally silent
      if (normalizedList.every((s) => SILENT_EMOTIONAL_SYMPTOMS.has(s))) {
        return {
          level: "none",
          category: "none",
          reason: "silent_emotional_symptom",
          action: null,
        };
      }

      // 6. If multiple mild symptoms were logged, offer a small presence
      if (event.symptoms.length >= 3) {
        return {
          level: "micro",
          category: "symptom_support",
          reason: "multiple_symptoms_cluster",
          action: "talk_it_through",
          metadata: {
            dateKey: event.dateKey,
            itemCount: event.symptoms.length,
            action: "talk_it_through",
          },
        };
      }

      // 7. 1-2 mild symptoms remain silent
      return {
        level: "none",
        category: "none",
        reason: "mild_symptoms_silent",
        action: null,
      };
    }

    /* 7. Self Care Logged */
    case "self_care_logged": {
      return {
        level: "none",
        category: "none",
        reason: "self_care_silent",
        action: null,
      };
    }

    /* 8. Hydration Logged */
    case "hydration_logged": {
      if (HYDRATION_MILESTONES.has(event.glasses)) {
        return {
          level: "micro",
          category: "wellness_milestone",
          reason: "hydration_target_met",
          action: null,
          metadata: {
            dateKey: event.dateKey,
            glasses: event.glasses,
            action: null,
          },
        };
      }
      return {
        level: "none",
        category: "none",
        reason: "routine_hydration_silent",
        action: null,
      };
    }

    default:
      return {
        level: "none",
        category: "none",
        reason: "unknown_event_silent",
        action: null,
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
      action: null,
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
      action: rule.action ?? null,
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
      action: null,
    };
  }

  // 3. Category/Domain Timing Checks (Scoped Ephemeral Timing)
  const lastCatTime = state.lastCategoryInterventionTime.get(rule.category);
  if (lastCatTime !== undefined) {
    const timeSinceLastCategory = now - lastCatTime;

    // 3a. Same-category burst suppression (10s window on rapid successive interventions within same category)
    if (timeSinceLastCategory < burstWindowMs) {
      return {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: event.type,
        reason: "burst_suppressed",
        timestamp: now,
        action: null,
      };
    }

    // 3b. Category Cooldown Check (30s cooldown on same category interventions)
    if (timeSinceLastCategory < categoryCooldownMs) {
      return {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: event.type,
        reason: "category_cooldown_active",
        timestamp: now,
        action: null,
      };
    }
  }

  // 4. Optional Global Cooldown Check (if explicitly configured > 0)
  if (globalCooldownMs > 0 && state.lastInterventionTime !== null) {
    const timeSinceLastIntervention = now - state.lastInterventionTime;
    if (timeSinceLastIntervention < globalCooldownMs) {
      return {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: event.type,
        reason: "global_cooldown_active",
        timestamp: now,
        action: null,
      };
    }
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
    action: rule.action ?? null,
    metadata: rule.metadata,
  };

  state.decisionHistory.push(decision);
  return decision;
}
