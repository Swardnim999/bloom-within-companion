/**
 * Milestone N9 — Privacy-Safe Production Telemetry
 *
 * Operational observability layer designed to answer:
 * "Is something broken in production, where is it broken, and how often?"
 *
 * PRIVACY GUARANTEES:
 * 1. ZERO CONTENT: Never collects prompts, messages, journal text, notes, symptoms, or moods.
 * 2. ZERO PII: Never collects emails, passwords, tokens, cookies, or user UUIDs.
 * 3. BOUNDED ENUMS: All values (latency, operations, failure categories) are strictly bounded.
 * 4. ALLOWLIST ENFORCEMENT: Strips any non-allowlisted keys before emission.
 * 5. LIGHTWEIGHT: Zero third-party SDK dependencies (Cloudflare / Nitro / browser compatible).
 */

import type { BloomEventType } from "@/lib/companion/events";

/* ─── Latency Buckets ────────────────────────────────────────────────────── */

export const COMPANION_LATENCY_BUCKETS = [
  "<250ms",
  "250ms-1s",
  "1s-3s",
  "3s-5s",
  "5s-10s",
  "10s-15s",
  "timeout",
] as const;

export type CompanionLatencyBucket = (typeof COMPANION_LATENCY_BUCKETS)[number];

export const SUPABASE_LATENCY_BUCKETS = [
  "<100ms",
  "100-500ms",
  "500ms-1s",
  "1s-3s",
  ">3s",
] as const;

export type SupabaseLatencyBucket = (typeof SUPABASE_LATENCY_BUCKETS)[number];

/* ─── Failure Categories ─────────────────────────────────────────────────── */

export const COMPANION_FAILURE_CATEGORIES = [
  "timeout",
  "rate_limited",
  "config_error",
  "auth_error",
  "network_error",
  "provider_error",
  "empty_response",
  "unknown",
] as const;

export type CompanionFailureCategory = (typeof COMPANION_FAILURE_CATEGORIES)[number];

export const SUPABASE_FAILURE_CATEGORIES = ["network_error", "auth_error", "unknown"] as const;

export type SupabaseFailureCategory = (typeof SUPABASE_FAILURE_CATEGORIES)[number];

/* ─── Telemetry Event Schemas ────────────────────────────────────────────── */

export type CompanionTelemetryEvent = {
  event: "companion_turn";
  status: "started" | "success" | "fallback";
  requestId: string;
  latencyBucket?: CompanionLatencyBucket;
  failureCategory?: CompanionFailureCategory;
};

export type SupabaseTelemetryEvent = {
  event: "supabase_sync";
  operation:
    | "profile"
    | "journal"
    | "daily_log"
    | "settings"
    | "movement_sessions"
    | "nourish_preferences"
    | "nourish_plans";
  action: "read" | "write";
  status: "success" | "failure" | "offline";
  latencyBucket?: SupabaseLatencyBucket;
  failureCategory?: SupabaseFailureCategory;
};

export type AmbientTelemetryEvent = {
  event: "ambient_bloom";
  eventType: BloomEventType;
  action: "evaluated" | "triggered" | "cooldown_suppressed" | "handoff_clicked";
};

export type AuthTelemetryEvent = {
  event: "auth_lifecycle";
  action: "sign_in_failure" | "sign_up_failure";
};

/* ─── UI Error Telemetry ─────────────────────────────────────────────────── */

export const UI_ERROR_FEATURES = [
  "dashboard",
  "cycle",
  "move",
  "journal",
  "nourish",
  "companion",
  "me",
  "profile",
  "settings",
  "onboarding",
  "ambient_bloom",
  "root",
] as const;

export type UiErrorFeature = (typeof UI_ERROR_FEATURES)[number];

export const UI_ERROR_ACTIONS = ["caught", "recovered"] as const;
export type UiErrorAction = (typeof UI_ERROR_ACTIONS)[number];

export const UI_ERROR_KINDS = [
  "type_error",
  "range_error",
  "syntax_error",
  "reference_error",
  "render_error",
  "unknown",
] as const;

export type UiErrorKind = (typeof UI_ERROR_KINDS)[number];

export type UiErrorTelemetryEvent = {
  event: "ui_error";
  feature: UiErrorFeature;
  action: UiErrorAction;
  errorKind: UiErrorKind;
};

export type TelemetryEvent =
  | CompanionTelemetryEvent
  | SupabaseTelemetryEvent
  | AmbientTelemetryEvent
  | AuthTelemetryEvent
  | UiErrorTelemetryEvent;

/* ─── Helpers ────────────────────────────────────────────────────────────── */

/** Generates a non-sensitive, cryptographically random UUID v4 request ID. */
export function generateRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Safe fallback if crypto.randomUUID is not present
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Buckets Companion request latency into discrete bounded ranges. */
export function bucketCompanionLatency(
  durationMs: number,
  isTimeout = false,
): CompanionLatencyBucket {
  if (isTimeout || durationMs >= 15_000) return "timeout";
  if (durationMs < 250) return "<250ms";
  if (durationMs < 1_000) return "250ms-1s";
  if (durationMs < 3_000) return "1s-3s";
  if (durationMs < 5_000) return "3s-5s";
  if (durationMs < 10_000) return "5s-10s";
  return "10s-15s";
}

/** Buckets Supabase operation latency into discrete bounded ranges. */
export function bucketSupabaseLatency(durationMs: number): SupabaseLatencyBucket {
  if (durationMs < 100) return "<100ms";
  if (durationMs < 500) return "100-500ms";
  if (durationMs < 1_000) return "500ms-1s";
  if (durationMs < 3_000) return "1s-3s";
  return ">3s";
}

/** Deterministically classifies Gemini failures into strict bounded categories without logging raw error text. */
export function classifyGeminiFailure(error: unknown): CompanionFailureCategory {
  if (!error) return "unknown";

  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  const name = error instanceof Error ? error.name.toLowerCase() : "";

  // 1. Timeout / Abort
  if (
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    name === "aborterror" ||
    msg.includes("abort")
  ) {
    return "timeout";
  }

  // 2. Rate limiting / Quota exhaustion
  if (
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("rate limit")
  ) {
    return "rate_limited";
  }

  // 3. Configuration errors (API key missing or bad config)
  if (
    msg.includes("gemini_api_key") ||
    msg.includes("not configured") ||
    msg.includes("configuration")
  ) {
    return "config_error";
  }

  // 4. Authentication / Authorization (invalid key, forbidden)
  if (
    msg.includes("401") ||
    msg.includes("403") ||
    msg.includes("unauthorized") ||
    msg.includes("permission_denied") ||
    msg.includes("api key not valid")
  ) {
    return "auth_error";
  }

  // 5. Network / Transport errors
  if (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("enotfound")
  ) {
    return "network_error";
  }

  // 6. Provider-side 5xx / Infrastructure errors
  if (
    msg.includes("500") ||
    msg.includes("503") ||
    msg.includes("internal") ||
    msg.includes("unavailable") ||
    msg.includes("overloaded")
  ) {
    return "provider_error";
  }

  // 7. Empty response
  if (msg.includes("empty response") || msg.includes("empty_response")) {
    return "empty_response";
  }

  return "unknown";
}

/** Classifies Supabase operational errors into bounded categories. */
export function classifySupabaseFailure(error: unknown): SupabaseFailureCategory {
  if (!error) return "unknown";
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();

  if (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("fetch failed") ||
    msg.includes("offline") ||
    msg.includes("timeout")
  ) {
    return "network_error";
  }

  if (
    msg.includes("jwt") ||
    msg.includes("auth") ||
    msg.includes("unauthorized") ||
    msg.includes("token") ||
    msg.includes("expired") ||
    msg.includes("permission denied")
  ) {
    return "auth_error";
  }

  return "unknown";
}

/**
 * Pure deterministic classifier for UI errors.
 * Relies strictly on the JavaScript error class.
 * Never inspects or serializes error.message or error.stack.
 */
export function classifyUiError(error: unknown): UiErrorKind {
  if (error instanceof TypeError) {
    return "type_error";
  }
  if (error instanceof RangeError) {
    return "range_error";
  }
  if (error instanceof SyntaxError) {
    return "syntax_error";
  }
  if (error instanceof ReferenceError) {
    return "reference_error";
  }
  if (error instanceof Error) {
    const className = error.constructor?.name || error.name;
    if (className === "RenderError" || className === "Error") {
      return "render_error";
    }
  }
  return "unknown";
}

/* ─── Privacy Sanitizer ──────────────────────────────────────────────────── */

/**
 * Strict allowlist sanitizer.
 * Discards ANY non-allowlisted keys or unexpected payloads before emission.
 */
export function sanitizeTelemetryEvent(event: TelemetryEvent): TelemetryEvent | null {
  if (!event || typeof event !== "object") return null;

  switch (event.event) {
    case "companion_turn": {
      if (typeof event.requestId !== "string" || !event.requestId) return null;
      if (!["started", "success", "fallback"].includes(event.status)) return null;

      const clean: CompanionTelemetryEvent = {
        event: "companion_turn",
        status: event.status,
        requestId: event.requestId,
      };

      if (
        event.latencyBucket &&
        (COMPANION_LATENCY_BUCKETS as readonly string[]).includes(event.latencyBucket)
      ) {
        clean.latencyBucket = event.latencyBucket;
      }

      if (
        event.failureCategory &&
        (COMPANION_FAILURE_CATEGORIES as readonly string[]).includes(event.failureCategory)
      ) {
        clean.failureCategory = event.failureCategory;
      }

      return clean;
    }

    case "supabase_sync": {
      const validOps = [
        "profile",
        "journal",
        "daily_log",
        "settings",
        "movement_sessions",
        "nourish_preferences",
        "nourish_plans",
      ] as const;
      const validActions = ["read", "write"] as const;
      const validStatuses = ["success", "failure", "offline"] as const;

      if (!validOps.includes(event.operation)) return null;
      if (!validActions.includes(event.action)) return null;
      if (!validStatuses.includes(event.status)) return null;

      const clean: SupabaseTelemetryEvent = {
        event: "supabase_sync",
        operation: event.operation,
        action: event.action,
        status: event.status,
      };

      if (
        event.latencyBucket &&
        (SUPABASE_LATENCY_BUCKETS as readonly string[]).includes(event.latencyBucket)
      ) {
        clean.latencyBucket = event.latencyBucket;
      }

      if (
        event.failureCategory &&
        (SUPABASE_FAILURE_CATEGORIES as readonly string[]).includes(event.failureCategory)
      ) {
        clean.failureCategory = event.failureCategory;
      }

      return clean;
    }

    case "ambient_bloom": {
      const validActions = [
        "evaluated",
        "triggered",
        "cooldown_suppressed",
        "handoff_clicked",
      ] as const;

      if (!validActions.includes(event.action)) return null;
      if (typeof event.eventType !== "string" || !event.eventType) return null;

      const clean: AmbientTelemetryEvent = {
        event: "ambient_bloom",
        eventType: event.eventType,
        action: event.action,
      };

      return clean;
    }

    case "auth_lifecycle": {
      const validActions = ["sign_in_failure", "sign_up_failure"] as const;

      if (!validActions.includes(event.action as (typeof validActions)[number])) return null;

      return {
        event: "auth_lifecycle",
        action: event.action as (typeof validActions)[number],
      };
    }

    case "ui_error": {
      if (!UI_ERROR_FEATURES.includes(event.feature)) return null;
      if (!UI_ERROR_ACTIONS.includes(event.action)) return null;
      if (!UI_ERROR_KINDS.includes(event.errorKind)) return null;

      const clean: UiErrorTelemetryEvent = {
        event: "ui_error",
        feature: event.feature,
        action: event.action,
        errorKind: event.errorKind,
      };

      return clean;
    }

    default:
      return null;
  }
}

/* ─── Event Emission & In-Memory Ring Buffer ─────────────────────────────── */

const MAX_RECENT_TELEMETRY = 100;
const inMemoryTelemetryHistory: TelemetryEvent[] = [];
const telemetryListeners = new Set<(event: TelemetryEvent) => void>();
const emittedFallbackRequestIds = new Set<string>();

/**
 * Emits a structured telemetry event.
 * Outputs one-line structured JSON without user content or raw error dumps.
 */
export function emitTelemetry(event: TelemetryEvent): void {
  const sanitized = sanitizeTelemetryEvent(event);
  if (!sanitized) return;

  // Deduplicate Companion fallback events: the same request must NEVER produce two fallback events
  if (sanitized.event === "companion_turn" && sanitized.status === "fallback") {
    if (emittedFallbackRequestIds.has(sanitized.requestId)) {
      return;
    }
    emittedFallbackRequestIds.add(sanitized.requestId);
    if (emittedFallbackRequestIds.size > 500) {
      const first = emittedFallbackRequestIds.values().next().value;
      if (first) emittedFallbackRequestIds.delete(first);
    }
  }

  // Single-line structured JSON output for Cloudflare Worker logs / DevTools
  const json = JSON.stringify(sanitized);
  const isFailure =
    ("status" in sanitized &&
      (sanitized.status === "fallback" || sanitized.status === "failure")) ||
    sanitized.event === "auth_lifecycle" ||
    (sanitized.event === "ui_error" && sanitized.action === "caught");

  if (isFailure) {
    console.error(json);
  } else {
    console.log(json);
  }

  inMemoryTelemetryHistory.push(sanitized);
  if (inMemoryTelemetryHistory.length > MAX_RECENT_TELEMETRY) {
    inMemoryTelemetryHistory.shift();
  }

  for (const listener of telemetryListeners) {
    try {
      listener(sanitized);
    } catch {
      /* ignore listener errors */
    }
  }
}

/** Subscribe to emitted telemetry events (used for test assertions and monitoring). */
export function subscribeTelemetry(listener: (event: TelemetryEvent) => void): () => void {
  telemetryListeners.add(listener);
  return () => {
    telemetryListeners.delete(listener);
  };
}

/** Returns recent telemetry events snapshot for testing and verification. */
export function getRecentTelemetryEvents(): readonly TelemetryEvent[] {
  return [...inMemoryTelemetryHistory];
}

/** Clears the in-memory telemetry history buffer (used in test teardown). */
export function clearTelemetryHistory(): void {
  inMemoryTelemetryHistory.length = 0;
  emittedFallbackRequestIds.clear();
}
