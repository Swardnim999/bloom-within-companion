/**
 * Milestone 1I — Active Conversation Context
 *
 * Ephemeral, bounded, in-memory conversational continuity context for Bloom Companion.
 *
 * Core Guarantees:
 * 1. BOUNDED LIFETIME: Maximum 3 user turns (MAX_ACTIVE_TURNS = 3).
 * 2. STRICT PRIVACY: Zero journal text, notes, user IDs, DOB, emails, tokens, or credentials.
 * 3. IN-MEMORY ONLY: Never persisted to localStorage, sessionStorage, cookies, or Supabase.
 * 4. DETERMINISTIC LIFECYCLE: Controlled turn advancement, explicit topic overrides, and single-use handoff bridging.
 */

import { z } from "zod";
import type { CompanionHandoffContext } from "./ambient-handoff";
import type { CompanionActionProposal, CompanionActionResult } from "./actions";

export type ActiveConversationSource =
  | "ambient_bloom"
  | "cycle"
  | "emotional_patterns"
  | "companion_action";
export type ActiveConversationSurface = "cycle" | "emotional_patterns" | "ambient_bloom";
export type ActiveConversationTopic =
  | "cycle"
  | "pattern"
  | "symptom"
  | "mood"
  | "hydration"
  | "wellness"
  | "reflection"
  | "nourish";

export type ActiveConversationContext = {
  source: ActiveConversationSource | null;
  surface: ActiveConversationSurface | null;
  topic: ActiveConversationTopic | null;
  phase?: string | null;
  cycleDay?: number | null;
  topMood?: string | null;
  topSymptom?: string | null;
  mealSlot?: "breakfast" | "lunch" | "snack" | "dinner" | null;
  activeForTurns: number;
};

export const MAX_ACTIVE_TURNS = 3;

export const activeConversationContextSchema = z
  .object({
    source: z
      .enum(["ambient_bloom", "cycle", "emotional_patterns", "companion_action"])
      .nullable()
      .optional(),
    surface: z.enum(["cycle", "emotional_patterns", "ambient_bloom"]).nullable().optional(),
    topic: z
      .enum([
        "cycle",
        "pattern",
        "symptom",
        "mood",
        "hydration",
        "wellness",
        "reflection",
        "nourish",
      ])
      .nullable()
      .optional(),
    phase: z.string().nullable().optional(),
    cycleDay: z.number().nullable().optional(),
    topMood: z.string().nullable().optional(),
    topSymptom: z.string().nullable().optional(),
    mealSlot: z.enum(["breakfast", "lunch", "snack", "dinner"]).nullable().optional(),
    activeForTurns: z.number().int().min(0).max(MAX_ACTIVE_TURNS).default(0),
  })
  .nullable()
  .optional();

/* ─── Privacy Guard & Allowlist ────────────────────────────────────────── */

const FORBIDDEN_KEYS = new Set([
  "text",
  "notes",
  "note",
  "entry",
  "body",
  "journalText",
  "journal_text",
  "journalSummary",
  "journal_summary",
  "user_id",
  "userId",
  "uuid",
  "id",
  "email",
  "password",
  "token",
  "session",
  "dob",
  "birthdate",
]);

const ALLOWED_KEYS = new Set([
  "source",
  "surface",
  "topic",
  "phase",
  "cycleDay",
  "topMood",
  "topSymptom",
  "mealSlot",
  "activeForTurns",
]);

const VALID_SOURCES = new Set([
  "ambient_bloom",
  "cycle",
  "emotional_patterns",
  "companion_action",
  null,
]);
const VALID_SURFACES = new Set(["cycle", "emotional_patterns", "ambient_bloom", null]);
const VALID_TOPICS = new Set([
  "cycle",
  "pattern",
  "symptom",
  "mood",
  "hydration",
  "wellness",
  "reflection",
  "nourish",
  null,
]);

/**
 * Validates and sanitizes an untrusted or serialized ActiveConversationContext object.
 * Returns null if forbidden keys or invalid data types are encountered.
 */
export function validateActiveConversationContext(raw: unknown): ActiveConversationContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;

  // Check forbidden keys anywhere on the object
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return null;
    }
    if (!ALLOWED_KEYS.has(key)) {
      return null;
    }
  }

  const source = record.source ?? null;
  if (source !== null && typeof source === "string" && !VALID_SOURCES.has(source)) {
    return null;
  }

  const surface = record.surface ?? null;
  if (surface !== null && typeof surface === "string" && !VALID_SURFACES.has(surface)) {
    return null;
  }

  const topic = record.topic ?? null;
  if (topic !== null && typeof topic === "string" && !VALID_TOPICS.has(topic)) {
    return null;
  }

  const activeForTurns = record.activeForTurns;
  if (
    typeof activeForTurns !== "number" ||
    !Number.isFinite(activeForTurns) ||
    activeForTurns < 0 ||
    activeForTurns > MAX_ACTIVE_TURNS
  ) {
    return null;
  }

  const result: ActiveConversationContext = {
    source: (source as ActiveConversationSource) ?? null,
    surface: (surface as ActiveConversationSurface) ?? null,
    topic: (topic as ActiveConversationTopic) ?? null,
    activeForTurns: Math.floor(activeForTurns),
  };

  if (typeof record.phase === "string" && record.phase.trim()) {
    result.phase = record.phase.trim();
  }

  if (
    typeof record.cycleDay === "number" &&
    Number.isFinite(record.cycleDay) &&
    record.cycleDay >= 1
  ) {
    result.cycleDay = Math.floor(record.cycleDay);
  }

  if (typeof record.topMood === "string" && record.topMood.trim()) {
    result.topMood = record.topMood.trim();
  }

  if (typeof record.topSymptom === "string" && record.topSymptom.trim()) {
    result.topSymptom = record.topSymptom.trim();
  }

  if (
    typeof record.mealSlot === "string" &&
    ["breakfast", "lunch", "snack", "dinner"].includes(record.mealSlot)
  ) {
    result.mealSlot = record.mealSlot as "breakfast" | "lunch" | "snack" | "dinner";
  }

  return Object.freeze(result);
}

/**
 * Initializes an ActiveConversationContext from a valid CompanionHandoffContext.
 *
 * Rules:
 * - Retains only the minimal context needed for follow-up continuity.
 * - Starts with activeForTurns = 0.
 * - Does NOT store journal content or private notes.
 */
export function createActiveContextFromHandoff(
  handoff: CompanionHandoffContext | null,
): ActiveConversationContext | null {
  if (!handoff) return null;

  if (handoff.source === "surface") {
    if (handoff.surface === "cycle") {
      return Object.freeze({
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: handoff.phase,
        cycleDay: handoff.cycleDay,
        activeForTurns: 0,
      });
    }

    if (handoff.surface === "emotional_patterns") {
      return Object.freeze({
        source: "emotional_patterns",
        surface: "emotional_patterns",
        topic: "pattern",
        phase: handoff.phase,
        topMood: handoff.topMood ?? null,
        topSymptom: handoff.topSymptom ?? null,
        activeForTurns: 0,
      });
    }

    return null;
  }

  if (handoff.source === "ambient_bloom") {
    let topic: ActiveConversationTopic = "wellness";
    let topMood: string | null = null;
    let topSymptom: string | null = null;

    switch (handoff.eventType) {
      case "hydration_logged":
        topic = "hydration";
        break;
      case "mood_logged":
        topic = "mood";
        topMood = handoff.mood ?? null;
        break;
      case "symptom_logged":
        topic = "symptom";
        topSymptom = handoff.subType ?? handoff.symptoms?.[0] ?? null;
        break;
      case "period_started":
      case "period_ended":
        topic = "cycle";
        break;
      case "restful_day_logged":
        topic = "wellness";
        break;
      case "journal_saved":
        topic = "reflection";
        break;
      default:
        topic = "wellness";
        break;
    }

    return Object.freeze({
      source: "ambient_bloom",
      surface: "ambient_bloom",
      topic,
      topMood,
      topSymptom,
      activeForTurns: 0,
    });
  }

  return null;
}

/**
 * Merges a newly consumed CompanionHandoffContext with an existing ActiveConversationContext.
 *
 * Rules:
 * - If no handoff, preserves existing context.
 * - If no existing context, initializes directly from handoff.
 * - If existing context is present:
 *   - Fresh handoff resets activeForTurns to 0 (gives user up to MAX_ACTIVE_TURNS for the new focus).
 *   - If topics match, preserves un-overridden scalar fields (e.g. phase, cycleDay, topMood, topSymptom).
 *   - If topic shifts, the new handoff topic overrides previous topic.
 * - Defense-in-depth: Sanitizes output through validateActiveConversationContext.
 */
export function mergeActiveContextWithHandoff(
  existing: ActiveConversationContext | null,
  handoff: CompanionHandoffContext | null,
): ActiveConversationContext | null {
  if (!handoff) return existing;

  const handoffCtx = createActiveContextFromHandoff(handoff);
  if (!handoffCtx) return existing;

  if (!existing) return handoffCtx;

  const isSameTopic = existing.topic === handoffCtx.topic;

  const merged: ActiveConversationContext = {
    source: handoffCtx.source,
    surface: handoffCtx.surface,
    topic: handoffCtx.topic,
    phase: handoffCtx.phase ?? (isSameTopic ? existing.phase : null),
    cycleDay: handoffCtx.cycleDay ?? (isSameTopic ? existing.cycleDay : null),
    topMood: handoffCtx.topMood ?? (isSameTopic ? existing.topMood : null),
    topSymptom: handoffCtx.topSymptom ?? (isSameTopic ? existing.topSymptom : null),
    mealSlot: isSameTopic ? (existing.mealSlot ?? null) : null,
    activeForTurns: 0,
  };

  return validateActiveConversationContext(merged);
}

/**
 * Checks whether the given active context is currently active (within turn limits and non-expired).
 */
export function isContextActive(ctx: ActiveConversationContext | null): boolean {
  if (!ctx) return false;
  return ctx.activeForTurns < MAX_ACTIVE_TURNS && ctx.topic !== null;
}

/**
 * Advances the active context turn count by 1.
 * If the turn limit reaches MAX_ACTIVE_TURNS, the context expires and returns null.
 */
export function advanceActiveContextTurns(
  ctx: ActiveConversationContext | null,
): ActiveConversationContext | null {
  if (!ctx || !isContextActive(ctx)) return null;

  const nextTurns = ctx.activeForTurns + 1;
  if (nextTurns >= MAX_ACTIVE_TURNS) {
    return null; // Expired naturally
  }

  return Object.freeze({
    ...ctx,
    activeForTurns: nextTurns,
  });
}

/**
 * Updates active context when an explicit topic shift occurs, or preserves it if the thread continues.
 */
export function updateActiveTopic(
  ctx: ActiveConversationContext | null,
  newTopic: ActiveConversationTopic | null,
): ActiveConversationContext | null {
  if (!ctx) return null;

  // If no new topic was specified, preserve existing context
  if (!newTopic || newTopic === ctx.topic) {
    return ctx;
  }

  // An explicit new topic overrides the previous topic
  return Object.freeze({
    ...ctx,
    topic: newTopic,
    mealSlot: newTopic === "nourish" ? (ctx.mealSlot ?? null) : null,
  });
}

/**
 * Milestone 1J-E: Action-Result Conversational Continuity
 *
 * Derives an ephemeral, bounded ActiveConversationContext directly from a successful
 * Companion action result (both read-only actions and confirmed write actions).
 *
 * Invariants:
 * 1. ZERO GUESSING: Context is strictly derived from verified action payloads and results.
 * 2. SUCCESS ONLY: Failed, cancelled, or error actions return null.
 * 3. NO NAVIGATION SEEDING: Navigation actions navigate screens and return null.
 * 4. BOUNDED LIFETIME: Initializes with activeForTurns: 0 (active for up to 3 follow-up turns).
 * 5. STRICT PRIVACY: Only allowlisted scalar topic/phase/symptom/mood fields are populated.
 */
export function createActiveContextFromActionResult(
  proposal: CompanionActionProposal,
  result: CompanionActionResult,
): ActiveConversationContext | null {
  if (result.status !== "success") {
    return null;
  }

  switch (proposal.action) {
    case "get_cycle_phase": {
      const cycleData = result.data as
        | { phase?: string | null; cycleDay?: number | null }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: null,
        topic: "cycle",
        phase: cycleData?.phase ?? null,
        cycleDay: cycleData?.cycleDay ?? null,
        topMood: null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "get_cycle_predictions": {
      const predData = result.data as
        | { phase?: string | null; cycleDay?: number | null }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: "cycle",
        topic: "cycle",
        phase: predData?.phase ?? null,
        cycleDay: predData?.cycleDay ?? null,
        topMood: null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "get_hydration_status": {
      return Object.freeze({
        source: "companion_action",
        surface: null,
        topic: "hydration",
        phase: null,
        cycleDay: null,
        topMood: null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "get_today_summary": {
      const summaryData = result.data as
        | {
            mood?: { key: string; label: string } | null;
            symptoms?: string[];
          }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: null,
        topic: "reflection",
        phase: null,
        cycleDay: null,
        topMood: summaryData?.mood?.key ?? null,
        topSymptom: summaryData?.symptoms?.[0] ?? null,
        activeForTurns: 0,
      });
    }

    case "get_recent_patterns": {
      const patternData = result.data as
        | {
            subtype?: string;
            topMood?: string | null;
            topSymptom?: string | null;
            specificSymptomFrequency?: { symptom: string } | null;
          }
        | undefined;

      let topic: ActiveConversationTopic = "pattern";
      if (patternData?.subtype === "restful_days") topic = "wellness";
      else if (patternData?.subtype === "hydration") topic = "hydration";
      else if (patternData?.subtype === "mood") topic = "mood";
      else if (patternData?.subtype === "symptoms") topic = "symptom";

      return Object.freeze({
        source: "companion_action",
        surface: "emotional_patterns",
        topic,
        phase: null,
        cycleDay: null,
        topMood: patternData?.topMood ?? null,
        topSymptom:
          patternData?.specificSymptomFrequency?.symptom ?? patternData?.topSymptom ?? null,
        activeForTurns: 0,
      });
    }

    case "get_phase_patterns": {
      const phaseData = result.data as
        | {
            resolvedPhase?: string | null;
            topMoods?: string[];
            topSymptoms?: string[];
          }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: "emotional_patterns",
        topic: "pattern",
        phase: phaseData?.resolvedPhase ? phaseData.resolvedPhase.toLowerCase() : null,
        cycleDay: null,
        topMood: phaseData?.topMoods?.[0]?.toLowerCase() ?? null,
        topSymptom: phaseData?.topSymptoms?.[0]?.toLowerCase() ?? null,
        activeForTurns: 0,
      });
    }

    case "log_today_mood": {
      const payload = proposal.payload as { mood: string };
      return Object.freeze({
        source: "companion_action",
        surface: null,
        topic: "mood",
        phase: null,
        cycleDay: null,
        topMood: payload.mood ?? null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "log_today_symptom": {
      const payload = proposal.payload as { symptom: string };
      return Object.freeze({
        source: "companion_action",
        surface: null,
        topic: "symptom",
        phase: null,
        cycleDay: null,
        topMood: null,
        topSymptom: payload.symptom ?? null,
        activeForTurns: 0,
      });
    }

    case "log_hydration_glass": {
      return Object.freeze({
        source: "companion_action",
        surface: null,
        topic: "hydration",
        phase: null,
        cycleDay: null,
        topMood: null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "log_period_start": {
      return Object.freeze({
        source: "companion_action",
        surface: "cycle",
        topic: "cycle",
        phase: "period",
        cycleDay: 1,
        topMood: null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "log_period_end": {
      const cycleData = result.data as
        | { phase?: string | null; cycleDay?: number | null }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: "cycle",
        topic: "cycle",
        phase: cycleData?.phase ?? null,
        cycleDay: cycleData?.cycleDay ?? null,
        topMood: null,
        topSymptom: null,
        activeForTurns: 0,
      });
    }

    case "get_cycle_history": {
      const historyData = result.data as
        | {
            cycleDay?: number | null;
            dominantMood?: { key: string } | null;
            cycleSymptoms?: Array<{ key: string }> | null;
          }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: "cycle",
        topic: "cycle",
        phase: null,
        cycleDay: historyData?.cycleDay ?? null,
        topMood: historyData?.dominantMood?.key ?? null,
        topSymptom: historyData?.cycleSymptoms?.[0]?.key ?? null,
        activeForTurns: 0,
      });
    }

    case "get_wellness_summary": {
      const wellnessData = result.data as
        | {
            qualifyingFactors?: { moodLabel?: string | null };
            wellnessActivities?: string[];
          }
        | undefined;
      return Object.freeze({
        source: "companion_action",
        surface: "emotional_patterns",
        topic: "wellness",
        phase: null,
        cycleDay: null,
        topMood: wellnessData?.qualifyingFactors?.moodLabel?.toLowerCase() ?? null,
        topSymptom: wellnessData?.wellnessActivities?.[0]?.toLowerCase() ?? null,
        activeForTurns: 0,
      });
    }

    default:
      return null;
  }
}
