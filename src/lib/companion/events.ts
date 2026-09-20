/**
 * Milestone 1F-A — Ambient Bloom Event System
 *
 * Lightweight, typed, in-memory event bus for recognizing meaningful user actions
 * across Bloom Within without coupling existing stores to Gemini, AI providers,
 * UI components, or persistent database tables.
 *
 * STRICT PRIVACY & DATA SAFETY RULES:
 * - NO user UUIDs, IDs, or session information.
 * - NO emails, passwords, or auth tokens.
 * - NO Date of Birth (DOB).
 * - NO raw journal text or entry notes.
 * - NO arbitrary daily-log notes.
 * - NO persistent event storage (neither Supabase nor localStorage).
 * - Zero AI / LLM provider calls occur during event handling.
 */

/* ─── Event Types ──────────────────────────────────────────────────────── */

export const BLOOM_EVENT_TYPES = [
  "hydration_logged",
  "mood_logged",
  "symptom_logged",
  "self_care_logged",
  "restful_day_logged",
  "journal_saved",
  "period_started",
  "period_ended",
] as const;

export type BloomEventType = (typeof BLOOM_EVENT_TYPES)[number];

/* ─── Event Payloads ───────────────────────────────────────────────────── */

export interface BaseBloomEvent {
  type: BloomEventType;
  timestamp: number;
  dateKey?: string;
}

export interface HydrationLoggedEvent extends BaseBloomEvent {
  type: "hydration_logged";
  glasses: number;
}

export interface MoodLoggedEvent extends BaseBloomEvent {
  type: "mood_logged";
  mood: string;
}

export interface SymptomLoggedEvent extends BaseBloomEvent {
  type: "symptom_logged";
  symptoms: string[];
}

export interface SelfCareLoggedEvent extends BaseBloomEvent {
  type: "self_care_logged";
  activities: string[];
}

export interface RestfulDayLoggedEvent extends BaseBloomEvent {
  type: "restful_day_logged";
}

/**
 * Journal saved event.
 *
 * Strictly omits raw journal text or notes.
 * Only records that a journal entry was saved, and whether a mood was attached.
 */
export interface JournalSavedEvent extends BaseBloomEvent {
  type: "journal_saved";
  hasMood: boolean;
  mood?: string | null;
}

export interface PeriodStartedEvent extends BaseBloomEvent {
  type: "period_started";
}

export interface PeriodEndedEvent extends BaseBloomEvent {
  type: "period_ended";
}

export type BloomEvent =
  | HydrationLoggedEvent
  | MoodLoggedEvent
  | SymptomLoggedEvent
  | SelfCareLoggedEvent
  | RestfulDayLoggedEvent
  | JournalSavedEvent
  | PeriodStartedEvent
  | PeriodEndedEvent;

/* ─── Validation & Privacy Guard ───────────────────────────────────────── */

const FORBIDDEN_KEYS = new Set([
  "text",
  "notes",
  "note",
  "entry",
  "body",
  "content",
  "email",
  "password",
  "token",
  "session",
  "user_id",
  "userId",
  "id",
  "uuid",
  "dob",
  "dateOfBirth",
  "birthDate",
]);

/**
 * Validates whether a value is a known BloomEventType string.
 */
export function isValidBloomEventType(type: unknown): type is BloomEventType {
  return typeof type === "string" && (BLOOM_EVENT_TYPES as readonly string[]).includes(type);
}

/**
 * Sanitizes and validates an incoming raw event, enforcing the minimum-necessary
 * metadata principle and completely stripping any forbidden or private fields.
 */
export function sanitizeBloomEvent(raw: unknown): BloomEvent | null {
  if (!raw || typeof raw !== "object") return null;

  const candidate = raw as Record<string, unknown>;
  const type = candidate.type;
  if (!isValidBloomEventType(type)) return null;

  const timestamp =
    typeof candidate.timestamp === "number" && Number.isFinite(candidate.timestamp)
      ? candidate.timestamp
      : Date.now();

  const dateKey = typeof candidate.dateKey === "string" ? candidate.dateKey : undefined;

  switch (type) {
    case "hydration_logged": {
      const glasses =
        typeof candidate.glasses === "number" && Number.isFinite(candidate.glasses)
          ? Math.max(0, Math.floor(candidate.glasses))
          : 0;
      return { type, timestamp, ...(dateKey ? { dateKey } : {}), glasses };
    }

    case "mood_logged": {
      const mood = typeof candidate.mood === "string" ? candidate.mood.trim() : "";
      if (!mood) return null;
      return { type, timestamp, ...(dateKey ? { dateKey } : {}), mood };
    }

    case "symptom_logged": {
      const symptoms = Array.isArray(candidate.symptoms)
        ? candidate.symptoms.filter(
            (s): s is string => typeof s === "string" && s.trim().length > 0,
          )
        : [];
      return { type, timestamp, ...(dateKey ? { dateKey } : {}), symptoms };
    }

    case "self_care_logged": {
      const activities = Array.isArray(candidate.activities)
        ? candidate.activities.filter(
            (a): a is string => typeof a === "string" && a.trim().length > 0,
          )
        : [];
      return { type, timestamp, ...(dateKey ? { dateKey } : {}), activities };
    }

    case "restful_day_logged": {
      return { type, timestamp, ...(dateKey ? { dateKey } : {}) };
    }

    case "journal_saved": {
      // STRICT PRIVACY: NEVER copy 'text', 'notes', or entry body under any circumstance.
      const mood =
        typeof candidate.mood === "string" && candidate.mood.trim().length > 0
          ? candidate.mood.trim()
          : null;
      const hasMood = typeof candidate.hasMood === "boolean" ? candidate.hasMood : Boolean(mood);
      return {
        type,
        timestamp,
        ...(dateKey ? { dateKey } : {}),
        hasMood,
        ...(mood ? { mood } : {}),
      };
    }

    case "period_started": {
      return { type, timestamp, ...(dateKey ? { dateKey } : {}) };
    }

    case "period_ended": {
      return { type, timestamp, ...(dateKey ? { dateKey } : {}) };
    }

    default:
      return null;
  }
}

/**
 * Checks if a given object contains any forbidden personal or sensitive keys.
 */
export function containsForbiddenKeys(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  return Object.keys(obj as Record<string, unknown>).some((k) =>
    FORBIDDEN_KEYS.has(k.toLowerCase()),
  );
}

/* ─── In-Memory Event Bus ──────────────────────────────────────────────── */

type SpecificListener<T extends BloomEventType> = (event: Extract<BloomEvent, { type: T }>) => void;
type WildcardListener = (event: BloomEvent) => void;

type RawListener = (event: BloomEvent) => void;

const typeListeners = new Map<BloomEventType, Set<RawListener>>();
const allListeners = new Set<WildcardListener>();

// Ephemeral in-memory ring buffer (up to 50 events, strictly never persisted)
const MAX_IN_MEMORY_EVENTS = 50;
const inMemoryEventHistory: BloomEvent[] = [];

/**
 * Subscribes to events of a specific type.
 * Returns an unsubscribe function.
 */
export function subscribeBloomEvent<T extends BloomEventType>(
  type: T,
  listener: SpecificListener<T>,
): () => void {
  let set = typeListeners.get(type);
  if (!set) {
    set = new Set();
    typeListeners.set(type, set);
  }
  const raw = listener as unknown as RawListener;
  set.add(raw);

  return () => {
    set?.delete(raw);
    if (set && set.size === 0) {
      typeListeners.delete(type);
    }
  };
}

/**
 * Subscribes to all Bloom events.
 * Returns an unsubscribe function.
 */
export function subscribeAllBloomEvents(listener: WildcardListener): () => void {
  allListeners.add(listener);
  return () => {
    allListeners.delete(listener);
  };
}

/**
 * Emits a validated BloomEvent across the in-memory event bus.
 *
 * Guarantees:
 * - Event is validated and sanitized before dispatch.
 * - No AI or external provider calls are triggered.
 * - Listeners execute safely; failure in one listener does not break others.
 * - No data is written to Supabase or localStorage.
 */
export function emitBloomEvent(event: BloomEvent): void {
  const sanitized = sanitizeBloomEvent(event);
  if (!sanitized) return;

  // Append to in-memory ring buffer
  inMemoryEventHistory.push(sanitized);
  if (inMemoryEventHistory.length > MAX_IN_MEMORY_EVENTS) {
    inMemoryEventHistory.shift();
  }

  // Dispatch to specific listeners
  const specific = typeListeners.get(sanitized.type);
  if (specific) {
    for (const listener of specific) {
      try {
        listener(sanitized);
      } catch (err) {
        console.error(`[BloomEvents] Error in listener for ${sanitized.type}:`, err);
      }
    }
  }

  // Dispatch to wildcard listeners
  for (const listener of allListeners) {
    try {
      listener(sanitized);
    } catch (err) {
      console.error(`[BloomEvents] Error in wildcard listener for ${sanitized.type}:`, err);
    }
  }
}

/**
 * Returns a read-only snapshot of the recent in-memory events.
 * Intended for inspection and test verification.
 */
export function getRecentBloomEvents(): readonly BloomEvent[] {
  return [...inMemoryEventHistory];
}

/**
 * Clears all registered listeners and the in-memory event buffer.
 * Used for testing isolation.
 */
export function clearBloomEventListeners(): void {
  typeListeners.clear();
  allListeners.clear();
  inMemoryEventHistory.length = 0;
}

/* ─── Convenient Action Emitters ───────────────────────────────────────── */

export function emitHydrationLogged(glasses: number, dateKey?: string): void {
  emitBloomEvent({
    type: "hydration_logged",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
    glasses,
  });
}

export function emitMoodLogged(mood: string, dateKey?: string): void {
  emitBloomEvent({
    type: "mood_logged",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
    mood,
  });
}

export function emitSymptomLogged(symptoms: string[], dateKey?: string): void {
  if (!symptoms || symptoms.length === 0) return;
  emitBloomEvent({
    type: "symptom_logged",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
    symptoms,
  });
}

export function emitSelfCareLogged(activities: string[], dateKey?: string): void {
  if (!activities || activities.length === 0) return;
  emitBloomEvent({
    type: "self_care_logged",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
    activities,
  });
}

export function emitRestfulDayLogged(dateKey?: string): void {
  emitBloomEvent({
    type: "restful_day_logged",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
  });
}

/**
 * Emits journal_saved.
 * Note: Intentionally does NOT accept text or notes as parameters.
 */
export function emitJournalSaved(mood?: string | null, dateKey?: string): void {
  emitBloomEvent({
    type: "journal_saved",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
    hasMood: Boolean(mood && mood.trim().length > 0),
    ...(mood && mood.trim().length > 0 ? { mood: mood.trim() } : {}),
  });
}

export function emitPeriodStarted(dateKey?: string): void {
  emitBloomEvent({
    type: "period_started",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
  });
}

export function emitPeriodEnded(dateKey?: string): void {
  emitBloomEvent({
    type: "period_ended",
    timestamp: Date.now(),
    ...(dateKey ? { dateKey } : {}),
  });
}
