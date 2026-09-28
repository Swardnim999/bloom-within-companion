/**
 * Milestone N9 Step 5 — Central Error Normalization
 *
 * Provides deterministic error classification, privacy-safe normalization,
 * and calm user-facing messages for expected operational failures.
 *
 * PRIVACY GUARANTEES:
 * 1. ZERO RAW LEAKS: Never exposes raw error.message, error.stack, or Supabase internals.
 * 2. ZERO PII: Never exposes emails, passwords, tokens, or session IDs.
 * 3. ZERO SENSITIVE DATA: Never exposes journal text, symptoms, moods, or cycle data.
 * 4. STATIC COPY: All user-facing messages come from static allowlisted copy.
 */

import { isNetworkError } from "@/lib/session";

/* ─── Bounded Error Categories ───────────────────────────────────────────── */

export const APP_ERROR_CATEGORIES = [
  "network",
  "timeout",
  "auth",
  "validation",
  "provider",
  "persistence",
  "conflict",
  "unknown",
] as const;

export type AppErrorCategory = (typeof APP_ERROR_CATEGORIES)[number];

/* ─── Normalized Error Shape ─────────────────────────────────────────────── */

export type NormalizedAppError = {
  category: AppErrorCategory;
  userMessage: string;
  userDescription?: string;
  retryable: boolean;
};

/* ─── Static Allowlisted Copy ────────────────────────────────────────────── */

export const STATIC_ERROR_MESSAGES: Record<
  AppErrorCategory,
  { userMessage: string; userDescription?: string; retryable: boolean }
> = {
  network: {
    userMessage: "You appear to be offline.",
    userDescription: "Please check your connection and try again.",
    retryable: true,
  },
  timeout: {
    userMessage: "That took a little longer than expected.",
    userDescription: "Please try again in a moment.",
    retryable: true,
  },
  auth: {
    userMessage: "Please check your details and try again.",
    userDescription: undefined,
    retryable: true,
  },
  validation: {
    userMessage: "Please check the highlighted information.",
    userDescription: undefined,
    retryable: false,
  },
  provider: {
    userMessage: "Bloom is taking a quiet breath.",
    userDescription: "Please try again shortly.",
    retryable: true,
  },
  persistence: {
    userMessage: "We couldn't save that just yet.",
    userDescription: "Please try again in a moment.",
    retryable: true,
  },
  conflict: {
    userMessage: "Something changed while you were working.",
    userDescription: "Please try again.",
    retryable: true,
  },
  unknown: {
    userMessage: "Something went wrong.",
    userDescription: "Please try again.",
    retryable: true,
  },
};

export interface NormalizeErrorOptions {
  /** True only if the caller explicitly verified that data is safely preserved locally */
  preservesLocalData?: boolean;
  /** Explicit category override if known by caller */
  category?: AppErrorCategory;
  /** Safe, pre-approved static override for the user message */
  customMessage?: string;
  /** Safe, pre-approved static override for description */
  customDescription?: string;
}

/* ─── Deterministic Classifier ───────────────────────────────────────────── */

/**
 * Classifies an unknown error into one of the 8 bounded AppErrorCategory values.
 * Strictly adheres to known error signatures and never parses arbitrary message text for sensitive terms.
 */
export function classifyError(
  error: unknown,
  overrideCategory?: AppErrorCategory,
): AppErrorCategory {
  if (overrideCategory && APP_ERROR_CATEGORIES.includes(overrideCategory)) {
    return overrideCategory;
  }

  if (!error) return "unknown";

  // 1. If already normalized or carries explicit category
  if (typeof error === "object" && error !== null) {
    const candidate = (error as { category?: unknown }).category;
    if (
      typeof candidate === "string" &&
      (APP_ERROR_CATEGORIES as readonly string[]).includes(candidate)
    ) {
      return candidate as AppErrorCategory;
    }

    // 2. Known SaveFailureReason mapping from save-feedback.ts
    const reason = (error as { reason?: unknown }).reason;
    if (reason === "offline") return "network";
    if (reason === "auth") return "auth";
    if (reason === "error") return "persistence";

    // 3. Known failureCategory from Telemetry (Companion / Supabase)
    const failureCat = (error as { failureCategory?: unknown }).failureCategory;
    if (failureCat === "timeout") return "timeout";
    if (failureCat === "network_error") return "network";
    if (failureCat === "auth_error") return "auth";
    if (
      failureCat === "rate_limited" ||
      failureCat === "provider_error" ||
      failureCat === "config_error" ||
      failureCat === "empty_response"
    ) {
      return "provider";
    }

    // 4. Known validation tag
    const kind = (error as { kind?: unknown }).kind;
    if (kind === "validation") return "validation";
    if (kind === "conflict") return "conflict";
  }

  // 5. Network / Transport detection via session helper
  if (isNetworkError(error)) {
    return "network";
  }

  // 6. Native JS error names
  if (error instanceof Error) {
    const name = error.name.toLowerCase();
    if (name === "aborterror" || name === "timeouterror") {
      return "timeout";
    }
    if (name === "validationerror" || name === "zoderror") {
      return "validation";
    }
    // Supabase Auth error names
    if (name === "authapierror" || name === "autherror" || name === "authsessionmissingerror") {
      return "auth";
    }
  }

  // 7. Supabase / HTTP status code detection
  if (typeof error === "object" && error !== null) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") {
      if (status === 401 || status === 403) return "auth";
      if (status === 408 || status === 504) return "timeout";
      if (status === 409) return "conflict";
      if (status === 422) return "validation";
      if (status === 429 || status === 502 || status === 503) return "provider";
    }
  }

  return "unknown";
}

/**
 * Normalizes an unknown operational error into a safe, bounded NormalizedAppError.
 * Guarantees zero leakage of raw error.message, error.stack, or sensitive health/auth content.
 */
export function normalizeError(
  error: unknown,
  options?: NormalizeErrorOptions,
): NormalizedAppError {
  // If already a valid NormalizedAppError, return a clean clone
  if (
    error &&
    typeof error === "object" &&
    "category" in error &&
    "userMessage" in error &&
    "retryable" in error &&
    APP_ERROR_CATEGORIES.includes((error as NormalizedAppError).category)
  ) {
    const existing = error as NormalizedAppError;
    return {
      category: existing.category,
      userMessage: existing.userMessage,
      userDescription: existing.userDescription,
      retryable: existing.retryable,
    };
  }

  const category = classifyError(error, options?.category);
  const defaults = STATIC_ERROR_MESSAGES[category];

  let userMessage = defaults.userMessage;
  if (options?.customMessage) {
    userMessage = options.customMessage;
  }

  let userDescription = defaults.userDescription;
  if (options?.customDescription !== undefined) {
    userDescription = options.customDescription;
  } else if (options?.preservesLocalData) {
    // Only claim local safety if the operation actually preserves the data locally
    if (category === "network") {
      userDescription = "Your changes are safe on this device. Reconnect and try again.";
    } else if (category === "persistence") {
      userDescription = "Your changes remain safe on this device.";
    }
  }

  return {
    category,
    userMessage,
    userDescription,
    retryable: defaults.retryable,
  };
}
