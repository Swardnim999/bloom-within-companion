import { describe, it, expect } from "bun:test";
import {
  classifyError,
  normalizeError,
  APP_ERROR_CATEGORIES,
  STATIC_ERROR_MESSAGES,
} from "./errors";

describe("Milestone N9 Step 5 — Central Error Normalization", () => {
  /* ─── 1. Bounded Categories ─────────────────────────────────────────────── */

  it("defines exactly 8 bounded error categories", () => {
    expect(APP_ERROR_CATEGORIES).toEqual([
      "network",
      "timeout",
      "auth",
      "validation",
      "provider",
      "persistence",
      "conflict",
      "unknown",
    ]);
    expect(APP_ERROR_CATEGORIES.length).toBe(8);
  });

  /* ─── 2. Classification Mapping ─────────────────────────────────────────── */

  describe("classifyError", () => {
    it("maps SaveFailureReason 'offline' to 'network'", () => {
      expect(classifyError({ reason: "offline" })).toBe("network");
    });

    it("maps SaveFailureReason 'auth' to 'auth'", () => {
      expect(classifyError({ reason: "auth" })).toBe("auth");
    });

    it("maps SaveFailureReason 'error' to 'persistence'", () => {
      expect(classifyError({ reason: "error" })).toBe("persistence");
    });

    it("maps known network transport error to 'network'", () => {
      const netErr = new TypeError("Failed to fetch");
      expect(classifyError(netErr)).toBe("network");
    });

    it("maps AbortError or TimeoutError to 'timeout'", () => {
      const abortErr = new Error("The operation was aborted");
      abortErr.name = "AbortError";
      expect(classifyError(abortErr)).toBe("timeout");

      const timeoutErr = new Error("Request timed out");
      timeoutErr.name = "TimeoutError";
      expect(classifyError(timeoutErr)).toBe("timeout");
    });

    it("maps known Companion/Supabase failureCategory 'timeout' to 'timeout'", () => {
      expect(classifyError({ failureCategory: "timeout" })).toBe("timeout");
    });

    it("maps known Companion/Supabase failureCategory 'network_error' to 'network'", () => {
      expect(classifyError({ failureCategory: "network_error" })).toBe("network");
    });

    it("maps known Companion/Supabase failureCategory 'auth_error' to 'auth'", () => {
      expect(classifyError({ failureCategory: "auth_error" })).toBe("auth");
    });

    it("maps provider failure categories (rate_limited, provider_error, config_error) to 'provider'", () => {
      expect(classifyError({ failureCategory: "rate_limited" })).toBe("provider");
      expect(classifyError({ failureCategory: "provider_error" })).toBe("provider");
      expect(classifyError({ failureCategory: "config_error" })).toBe("provider");
      expect(classifyError({ failureCategory: "empty_response" })).toBe("provider");
    });

    it("maps Supabase Auth error names to 'auth'", () => {
      const authErr = new Error("Invalid credentials");
      authErr.name = "AuthApiError";
      expect(classifyError(authErr)).toBe("auth");

      const sessionErr = new Error("Session missing");
      sessionErr.name = "AuthSessionMissingError";
      expect(classifyError(sessionErr)).toBe("auth");
    });

    it("maps HTTP status 401 and 403 to 'auth'", () => {
      expect(classifyError({ status: 401 })).toBe("auth");
      expect(classifyError({ status: 403 })).toBe("auth");
    });

    it("maps HTTP status 408 and 504 to 'timeout'", () => {
      expect(classifyError({ status: 408 })).toBe("timeout");
      expect(classifyError({ status: 504 })).toBe("timeout");
    });

    it("maps HTTP status 409 and kind 'conflict' to 'conflict'", () => {
      expect(classifyError({ status: 409 })).toBe("conflict");
      expect(classifyError({ kind: "conflict" })).toBe("conflict");
    });

    it("maps HTTP status 422, kind 'validation', and ValidationError to 'validation'", () => {
      expect(classifyError({ status: 422 })).toBe("validation");
      expect(classifyError({ kind: "validation" })).toBe("validation");

      const valErr = new Error("Schema validation failed");
      valErr.name = "ValidationError";
      expect(classifyError(valErr)).toBe("validation");
    });

    it("maps HTTP status 429, 502, 503 to 'provider'", () => {
      expect(classifyError({ status: 429 })).toBe("provider");
      expect(classifyError({ status: 502 })).toBe("provider");
      expect(classifyError({ status: 503 })).toBe("provider");
    });

    it("falls back to 'unknown' for arbitrary unknown errors", () => {
      expect(classifyError(new Error("Some arbitrary internal logic error"))).toBe("unknown");
      expect(classifyError("random string error")).toBe("unknown");
      expect(classifyError(null)).toBe("unknown");
      expect(classifyError(undefined)).toBe("unknown");
      expect(classifyError({})).toBe("unknown");
    });

    it("respects explicit category override", () => {
      expect(classifyError(new Error("something"), "validation")).toBe("validation");
      expect(classifyError(null, "persistence")).toBe("persistence");
    });
  });

  /* ─── 3. Normalization Shape & Static Copy ───────────────────────────────── */

  describe("normalizeError", () => {
    it("returns all required fields: category, userMessage, retryable", () => {
      const res = normalizeError(new Error("random"));
      expect(res.category).toBeDefined();
      expect(res.userMessage).toBeDefined();
      expect(res.retryable).toBeDefined();
      expect(typeof res.category).toBe("string");
      expect(typeof res.userMessage).toBe("string");
      expect(typeof res.retryable).toBe("boolean");
      expect((res as Record<string, unknown>).requestId).toBeUndefined();
    });

    it("returns static allowlisted copy for each category", () => {
      for (const cat of APP_ERROR_CATEGORIES) {
        const norm = normalizeError({ category: cat });
        expect(norm.category).toBe(cat);
        expect(norm.userMessage).toBe(STATIC_ERROR_MESSAGES[cat].userMessage);
        expect(norm.retryable).toBe(STATIC_ERROR_MESSAGES[cat].retryable);
      }
    });

    it("claims local safety only when preservesLocalData is true", () => {
      // Offline without preservesLocalData
      const offGeneric = normalizeError({ reason: "offline" });
      expect(offGeneric.userDescription).toBe("Please check your connection and try again.");

      // Offline with preservesLocalData
      const offSafe = normalizeError({ reason: "offline" }, { preservesLocalData: true });
      expect(offSafe.userDescription).toBe(
        "Your changes are safe on this device. Reconnect and try again.",
      );

      // Persistence error without preservesLocalData
      const persistGeneric = normalizeError({ reason: "error" });
      expect(persistGeneric.userDescription).toBe("Please try again in a moment.");

      // Persistence error with preservesLocalData
      const persistSafe = normalizeError({ reason: "error" }, { preservesLocalData: true });
      expect(persistSafe.userDescription).toBe("Your changes remain safe on this device.");
    });

    it("accepts pre-approved customMessage and customDescription", () => {
      const custom = normalizeError(
        { kind: "validation" },
        {
          customMessage: "Please choose at least 8 soft characters.",
          customDescription: "A gentle password helps keep your sanctuary safe.",
        },
      );
      expect(custom.category).toBe("validation");
      expect(custom.userMessage).toBe("Please choose at least 8 soft characters.");
      expect(custom.userDescription).toBe("A gentle password helps keep your sanctuary safe.");
      expect(custom.retryable).toBe(false);
    });

    it("returns clean clone if error is already normalized", () => {
      const original = {
        category: "auth" as const,
        userMessage: "Please check your details and try again.",
        userDescription: "Session expired",
        retryable: true,
      };
      const result = normalizeError(original);
      expect(result).toEqual(original);
      expect(result).not.toBe(original); // clean copy
    });
  });

  /* ─── 4. Privacy & Leak Prevention ───────────────────────────────────────── */

  describe("Zero-Leak Privacy Guarantees", () => {
    it("NEVER exposes raw error.message in userMessage", () => {
      const sensitiveMessages = [
        "duplicate key value violates unique constraint 'journal_entries_pkey'",
        "Invalid login credentials for user sward@example.com",
        "JWT expired: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
        "Failed query: SELECT * FROM daily_logs WHERE mood='heavy' AND symptoms='cramps'",
        "PostgreSQL connection timeout at postgresql://postgres:secret@db.supabase.co:5432",
        "User cycle data: last_period=2026-09-01, period_length=5",
        "Journal text: 'I felt so sad and exhausted today'",
      ];

      for (const msg of sensitiveMessages) {
        const error = new Error(msg);
        const normalized = normalizeError(error);

        expect(normalized.userMessage).not.toContain(msg);
        expect(normalized.userMessage).not.toContain("sward@example.com");
        expect(normalized.userMessage).not.toContain("duplicate key");
        expect(normalized.userMessage).not.toContain("journal_entries");
        expect(normalized.userMessage).not.toContain("eyJhbGciOi");
        expect(normalized.userMessage).not.toContain("daily_logs");
        expect(normalized.userMessage).not.toContain("postgresql://");
        expect(normalized.userMessage).not.toContain("last_period");
        expect(normalized.userMessage).not.toContain("sad and exhausted");

        if (normalized.userDescription) {
          expect(normalized.userDescription).not.toContain(msg);
        }
      }
    });

    it("NEVER exposes stack traces in userMessage or userDescription", () => {
      const errorWithStack = new Error("Something broke");
      errorWithStack.stack =
        "Error: Something broke\n    at eval (file:///app/src/lib/journal.ts:42:15)\n    at processTicksAndRejections";

      const normalized = normalizeError(errorWithStack);
      expect(normalized.userMessage).not.toContain("at eval");
      expect(normalized.userMessage).not.toContain("journal.ts");
      expect(normalized.userMessage).not.toContain("processTicksAndRejections");
      if (normalized.userDescription) {
        expect(normalized.userDescription).not.toContain("at eval");
      }
    });

    it("NEVER attaches unauthorized properties (e.g. requestId, tokens, user content)", () => {
      const errorWithPayload = {
        message: "Forbidden",
        token: "secret-token-1234",
        userPrompt: "How can I heal from trauma?",
        cycleDay: 14,
        symptom: "cramps",
        requestId: "req-abc-123",
      };

      const normalized = normalizeError(errorWithPayload);
      const keys = Object.keys(normalized);

      expect(keys.sort()).toEqual(
        ["category", "retryable", "userDescription", "userMessage"].sort(),
      );
      expect((normalized as Record<string, unknown>).token).toBeUndefined();
      expect((normalized as Record<string, unknown>).userPrompt).toBeUndefined();
      expect((normalized as Record<string, unknown>).cycleDay).toBeUndefined();
      expect((normalized as Record<string, unknown>).symptom).toBeUndefined();
      expect((normalized as Record<string, unknown>).requestId).toBeUndefined();
    });
  });
});
