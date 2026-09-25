/**
 * Milestone 1G — Ambient Bloom → Companion Handoff
 *
 * Lightweight, privacy-safe, deterministic, and cost-conscious ephemeral bridge
 * that allows the Companion page to understand why the user arrived from Ambient Bloom.
 *
 * CORE ARCHITECTURAL INVARIANTS:
 * 1. ZERO AUTOMATIC AI CALLS: Opening /companion NEVER calls Gemini or makes an AI request.
 * 2. TRANSIENT EPHEMERAL LIFECYCLE: In-memory only; single-use; cleared on consumption.
 *    Ambient handoff ≠ memory. Never persisted to localStorage, sessionStorage, cookies, or Supabase.
 * 3. STRICT PRIVACY & ALLOWLIST: Property-by-property explicit construction. Zero user IDs,
 *    zero tokens, zero DOB, zero raw notes.
 * 4. STRICT MINIMAL JOURNAL HANDOFF: journal_saved returns ONLY { source: "ambient_bloom", eventType: "journal_saved" }.
 *    Never passes dateKey, mood, metadata, notes, or journal text.
 * 5. DETERMINISTIC OPENING COPY: Generates warm, continuation-style greetings without duplicate prose.
 */

import type { BloomEvent, BloomEventType } from "./events";
import type { BloomInterventionDecision } from "./intervention";
import { normalizeSymptom } from "@/lib/symptom-catalog";

/* ─── Types ─────────────────────────────────────────────────────────────── */

export interface AmbientBloomHandoffContext {
  source: "ambient_bloom";
  eventType: BloomEventType;
  dateKey?: string;
  subType?: string;
  glasses?: number;
  mood?: string;
  symptoms?: string[];
}

export interface CycleSurfaceHandoffContext {
  source: "surface";
  surface: "cycle";
  phase: string;
  cycleDay: number;
}

export interface EmotionalPatternsSurfaceHandoffContext {
  source: "surface";
  surface: "emotional_patterns";
  phase: string;
  topMood?: string | null;
  topSymptom?: string | null;
}

export type SurfaceHandoffContext =
  | CycleSurfaceHandoffContext
  | EmotionalPatternsSurfaceHandoffContext;

export type CompanionHandoffContext = AmbientBloomHandoffContext | SurfaceHandoffContext;

// Backward-compatible alias
export type AmbientHandoffContext = CompanionHandoffContext;

/* ─── Privacy Guard & Defense-in-Depth Allowlist ────────────────────────── */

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

const AMBIENT_ALLOWED_KEYS = new Set([
  "source",
  "eventType",
  "dateKey",
  "subType",
  "glasses",
  "mood",
  "symptoms",
]);

const CYCLE_ALLOWED_KEYS = new Set(["source", "surface", "phase", "cycleDay"]);

const EMOTIONAL_PATTERNS_ALLOWED_KEYS = new Set([
  "source",
  "surface",
  "phase",
  "topMood",
  "topSymptom",
]);

/**
 * Validates and sanitizes a CompanionHandoffContext against strict discriminated privacy rules.
 * Defense-in-depth validator ensuring no forbidden or arbitrary keys are ever passed.
 */
export function validateAndSanitizeHandoff(raw: unknown): CompanionHandoffContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;

  // Check for forbidden keys anywhere on the object
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return null;
    }
  }

  // Discriminated validation by source
  if (record.source === "ambient_bloom") {
    // Must have a valid eventType string
    if (typeof record.eventType !== "string" || !record.eventType) {
      return null;
    }

    // Ensure all keys are allowlisted for ambient_bloom
    for (const key of Object.keys(record)) {
      if (!AMBIENT_ALLOWED_KEYS.has(key)) {
        return null;
      }
    }

    // Targeted Invariant: journal_saved must be strictly minimal
    if (record.eventType === "journal_saved") {
      const keys = Object.keys(record);
      if (keys.length !== 2 || !keys.includes("source") || !keys.includes("eventType")) {
        return null;
      }
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "journal_saved",
      });
    }

    const sanitized: AmbientBloomHandoffContext = {
      source: "ambient_bloom",
      eventType: record.eventType as BloomEventType,
    };

    if (typeof record.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.dateKey)) {
      sanitized.dateKey = record.dateKey;
    }

    if (typeof record.subType === "string" && record.subType.trim()) {
      sanitized.subType = record.subType.trim();
    }

    if (
      typeof record.glasses === "number" &&
      Number.isFinite(record.glasses) &&
      record.glasses >= 0
    ) {
      sanitized.glasses = record.glasses;
    }

    if (typeof record.mood === "string" && record.mood.trim()) {
      sanitized.mood = record.mood.trim();
    }

    if (Array.isArray(record.symptoms)) {
      const cleanSymptoms = record.symptoms
        .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        .map((s) => s.trim());
      if (cleanSymptoms.length > 0) {
        sanitized.symptoms = cleanSymptoms;
      }
    }

    return Object.freeze(sanitized);
  }

  if (record.source === "surface") {
    // Discriminated by surface
    if (record.surface === "cycle") {
      // Must only contain CYCLE_ALLOWED_KEYS
      for (const key of Object.keys(record)) {
        if (!CYCLE_ALLOWED_KEYS.has(key)) {
          return null;
        }
      }

      if (typeof record.phase !== "string" || !record.phase.trim()) {
        return null;
      }

      if (
        typeof record.cycleDay !== "number" ||
        !Number.isFinite(record.cycleDay) ||
        record.cycleDay < 1
      ) {
        return null;
      }

      return Object.freeze({
        source: "surface",
        surface: "cycle",
        phase: record.phase.trim(),
        cycleDay: Math.floor(record.cycleDay),
      });
    }

    if (record.surface === "emotional_patterns") {
      // Must only contain EMOTIONAL_PATTERNS_ALLOWED_KEYS
      for (const key of Object.keys(record)) {
        if (!EMOTIONAL_PATTERNS_ALLOWED_KEYS.has(key)) {
          return null;
        }
      }

      if (typeof record.phase !== "string" || !record.phase.trim()) {
        return null;
      }

      const sanitized: EmotionalPatternsSurfaceHandoffContext = {
        source: "surface",
        surface: "emotional_patterns",
        phase: record.phase.trim(),
      };

      if (typeof record.topMood === "string" && record.topMood.trim()) {
        sanitized.topMood = record.topMood.trim();
      }

      if (typeof record.topSymptom === "string" && record.topSymptom.trim()) {
        sanitized.topSymptom = record.topSymptom.trim();
      }

      return Object.freeze(sanitized);
    }

    // Unsupported surface
    return null;
  }

  // Unsupported source
  return null;
}

/* ─── Explicit Construction Paths ───────────────────────────────────────── */

/**
 * Constructs an explicit allowlisted AmbientBloomHandoffContext directly from
 * approved event properties and intervention decisions.
 *
 * Never blindly copies or spreads event or decision objects.
 */
export function createAmbientHandoff(
  event: BloomEvent,
  decision: BloomInterventionDecision,
): AmbientBloomHandoffContext | null {
  if (!decision.shouldIntervene || decision.level === "none") {
    return null;
  }

  // Explicit constructor per event type
  switch (decision.eventType) {
    case "journal_saved": {
      // Strictly minimal invariant: ONLY source and eventType
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "journal_saved",
      });
    }

    case "hydration_logged": {
      const glasses =
        decision.metadata?.glasses ??
        (event.type === "hydration_logged" && typeof event.glasses === "number"
          ? event.glasses
          : 6);
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses,
        ...(event.dateKey ? { dateKey: event.dateKey } : {}),
      });
    }

    case "mood_logged": {
      const mood =
        decision.metadata?.dominantMood ??
        (event.type === "mood_logged" && typeof event.mood === "string" ? event.mood : "low");
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "mood_logged",
        mood,
        ...(event.dateKey ? { dateKey: event.dateKey } : {}),
      });
    }

    case "symptom_logged": {
      const symptomsList: string[] =
        event.type === "symptom_logged" && Array.isArray(event.symptoms)
          ? event.symptoms.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
          : [];
      const subType =
        decision.metadata?.subType ??
        (symptomsList.length > 0 ? normalizeSymptom(symptomsList[0]) : "symptom");
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "symptom_logged",
        subType,
        ...(symptomsList.length > 0 ? { symptoms: symptomsList } : {}),
        ...(event.dateKey ? { dateKey: event.dateKey } : {}),
      });
    }

    case "period_started": {
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "period_started",
        ...(event.dateKey ? { dateKey: event.dateKey } : {}),
      });
    }

    case "period_ended": {
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "period_ended",
        ...(event.dateKey ? { dateKey: event.dateKey } : {}),
      });
    }

    case "restful_day_logged": {
      return Object.freeze({
        source: "ambient_bloom",
        eventType: "restful_day_logged",
        ...(event.dateKey ? { dateKey: event.dateKey } : {}),
      });
    }

    default:
      return null;
  }
}

/**
 * Constructs an explicit allowlisted CycleSurfaceHandoffContext.
 */
export function createCycleSurfaceHandoff(params: {
  phase: string;
  cycleDay: number;
}): CycleSurfaceHandoffContext | null {
  if (
    !params.phase ||
    typeof params.phase !== "string" ||
    typeof params.cycleDay !== "number" ||
    !Number.isFinite(params.cycleDay) ||
    params.cycleDay < 1
  ) {
    return null;
  }
  return Object.freeze({
    source: "surface",
    surface: "cycle",
    phase: params.phase.trim(),
    cycleDay: Math.floor(params.cycleDay),
  });
}

/**
 * Constructs an explicit allowlisted EmotionalPatternsSurfaceHandoffContext.
 */
export function createEmotionalPatternsSurfaceHandoff(params: {
  phase: string;
  topMood?: string | null;
  topSymptom?: string | null;
}): EmotionalPatternsSurfaceHandoffContext | null {
  if (!params.phase || typeof params.phase !== "string") {
    return null;
  }
  const clean: EmotionalPatternsSurfaceHandoffContext = {
    source: "surface",
    surface: "emotional_patterns",
    phase: params.phase.trim(),
  };
  if (params.topMood && typeof params.topMood === "string" && params.topMood.trim()) {
    clean.topMood = params.topMood.trim();
  }
  if (params.topSymptom && typeof params.topSymptom === "string" && params.topSymptom.trim()) {
    clean.topSymptom = params.topSymptom.trim();
  }
  return Object.freeze(clean);
}

/* ─── Ephemeral Single-Use State ────────────────────────────────────────── */

let ephemeralHandoff: CompanionHandoffContext | null = null;

/**
 * Sets the active ephemeral handoff context in-memory.
 */
export function setCompanionHandoff(context: CompanionHandoffContext): void {
  const sanitized = validateAndSanitizeHandoff(context);
  ephemeralHandoff = sanitized;
}

export const setAmbientHandoff = setCompanionHandoff;

/**
 * Consumes the active ephemeral handoff context.
 * Single-use: returns the context and clears it immediately so subsequent reads or refreshes return null.
 */
export function consumeCompanionHandoff(): CompanionHandoffContext | null {
  const current = ephemeralHandoff;
  ephemeralHandoff = null;
  return current;
}

export const consumeAmbientHandoff = consumeCompanionHandoff;

/**
 * Inspects the current handoff without consuming it (primarily for testing and inspection).
 */
export function peekCompanionHandoff(): CompanionHandoffContext | null {
  return ephemeralHandoff;
}

export const peekAmbientHandoff = peekCompanionHandoff;

/**
 * Explicitly clears the active ephemeral handoff.
 */
export function clearCompanionHandoff(): void {
  ephemeralHandoff = null;
}

export const clearAmbientHandoff = clearCompanionHandoff;

/* ─── Deterministic Companion Opening Copy ──────────────────────────────── */

/**
 * Generates the deterministic, non-AI companion opening message from a CompanionHandoffContext.
 *
 * Rules:
 * - 100% deterministic (no Math.random(), no rotating arrays).
 * - Avoids duplicate phrasing with Ambient Bloom notifications (acts as a continuation).
 * - Does not dump unrelated health metrics, streaks, or cycle phases.
 * - Zero medical diagnosis or prescriptive advice.
 */
export function getCompanionHandoffOpening(handoff: CompanionHandoffContext): string {
  if (handoff.source === "surface") {
    if (handoff.surface === "cycle") {
      const phaseClean = handoff.phase
        .toLowerCase()
        .replace(/ phase/i, "")
        .trim();
      return `You're on Day ${handoff.cycleDay} of your cycle — in your ${phaseClean} phase. 🌸\nWould you like to explore what your body is experiencing right now?`;
    }

    if (handoff.surface === "emotional_patterns") {
      const phaseClean = handoff.phase
        .toLowerCase()
        .replace(/ phase/i, "")
        .trim();
      const moodClean = handoff.topMood?.toLowerCase().trim();
      const symptomClean = handoff.topSymptom?.toLowerCase().trim();

      if (moodClean && symptomClean) {
        return `Looking at your ${phaseClean} phase check-ins, ${moodClean} days and ${symptomClean} often return here. 🌸\nHow can I support you as you navigate this phase?`;
      }
      if (moodClean) {
        return `Looking at your ${phaseClean} phase check-ins, ${moodClean} days often return here. 🌸\nHow can I support you as you navigate this phase?`;
      }
      if (symptomClean) {
        return `Looking at your ${phaseClean} phase check-ins, ${symptomClean} often returns here. 🌸\nHow can I support you as you navigate this phase?`;
      }
      return `Looking at your ${phaseClean} phase check-ins, your rhythms have softly gathered here. 🌸\nHow can I support you as you navigate this phase?`;
    }

    return "I'm here with you. 🌸\nHow are you feeling right now?";
  }

  switch (handoff.eventType) {
    case "hydration_logged": {
      const glasses = handoff.glasses ?? 6;
      let countWord = "Six";
      if (glasses === 8) countWord = "Eight";
      else if (glasses === 10) countWord = "Ten";
      else if (glasses !== 6) countWord = String(glasses);

      return `${countWord} glasses today. Nice going. 💧\nHow are you feeling?`;
    }

    case "mood_logged": {
      const mood = (handoff.mood ?? "low").toLowerCase().trim();
      if (mood === "tender") {
        return "You marked today as tender. 🌸\nWant to tell me a little about how you're feeling?";
      }
      if (mood === "low") {
        return "You marked today as low. 🌸\nWant some company for a bit?";
      }
      if (mood === "anxious") {
        return "You marked today as anxious. 🌸\nWant to take a quiet moment together?";
      }
      if (mood === "overwhelmed") {
        return "You marked today as overwhelmed. 🌸\nI'm here with you — we can take this one breath at a time.";
      }
      if (mood === "heavy") {
        return "You marked today as heavy. 🌸\nWant some company for a bit?";
      }
      return `You marked today as ${mood}. 🌸\nWant to tell me a little about how you're feeling?`;
    }

    case "symptom_logged": {
      const isCluster =
        (handoff.symptoms && handoff.symptoms.length > 1) ||
        handoff.subType === "multiple_symptoms_cluster";

      if (isCluster) {
        return "I noticed you logged several symptoms today. 🌸\nHow are you feeling right now?";
      }

      const rawSymptom = (handoff.subType || (handoff.symptoms && handoff.symptoms[0]) || "")
        .toLowerCase()
        .trim();
      const symptom = normalizeSymptom(rawSymptom);

      if (symptom === "cramps") {
        return "I noticed you logged cramps today. 🌸\nHow are you doing?";
      }
      if (symptom === "headache") {
        return "I noticed you logged a headache today. 🌸\nHow are you feeling?";
      }
      if (symptom === "abdominal pain") {
        return "I noticed you logged abdominal pain today. 🌸\nHow are you feeling?";
      }
      if (symptom === "migraine") {
        return "I noticed you logged a migraine today. 🌸\nHow are you feeling?";
      }
      if (symptom === "fatigue" || symptom === "exhaustion") {
        return "I noticed you logged fatigue today. 🌸\nHow are your energy levels feeling right now?";
      }
      if (symptom === "insomnia") {
        return "I noticed sleep was difficult today. 🌸\nHow are you holding up?";
      }
      if (symptom) {
        return `I noticed you logged ${symptom} today. 🌸\nHow are you feeling?`;
      }
      return "I noticed you checked in with some symptoms today. 🌸\nHow are you feeling?";
    }

    case "period_started": {
      return "A new cycle has begun. 🌸\nHow are you feeling today?";
    }

    case "period_ended": {
      return "Your period has wrapped up. 🌸\nHow are you feeling as you move into this next rhythm?";
    }

    case "restful_day_logged": {
      return "You made a little room for rest today. 🌿\nHow are you feeling?";
    }

    case "journal_saved": {
      // Content-blind invitation to reflect; never claims to have read entry
      return "You wrote something today. 🌸\nIf you'd like, you can share it with me and we can reflect on it together.";
    }

    default:
      return "I'm here with you. 🌸\nHow are you feeling right now?";
  }
}

export const getAmbientHandoffOpening = getCompanionHandoffOpening;
