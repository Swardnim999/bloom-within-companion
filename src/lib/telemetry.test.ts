/**
 * Milestone N9 — Privacy-Safe Production Telemetry Test Suite
 *
 * Covers:
 * Section 10: Privacy tests (guarantees zero leakage of PII, free text, health info, raw errors)
 * Section 11: Telemetry tests (A through S requirements)
 */

import { describe, it, expect, beforeEach } from "bun:test";
import {
  generateRequestId,
  bucketCompanionLatency,
  bucketSupabaseLatency,
  classifyGeminiFailure,
  classifySupabaseFailure,
  classifyUiError,
  sanitizeTelemetryEvent,
  emitTelemetry,
  subscribeTelemetry,
  clearTelemetryHistory,
  getRecentTelemetryEvents,
  COMPANION_LATENCY_BUCKETS,
  SUPABASE_LATENCY_BUCKETS,
  COMPANION_FAILURE_CATEGORIES,
  SUPABASE_FAILURE_CATEGORIES,
  UI_ERROR_FEATURES,
  UI_ERROR_KINDS,
  type TelemetryEvent,
  type CompanionTelemetryEvent,
  type SupabaseTelemetryEvent,
  type AmbientTelemetryEvent,
  type AuthTelemetryEvent,
  type UiErrorTelemetryEvent,
  type UiErrorFeature,
  type UiErrorKind,
} from "./telemetry";

describe("Milestone N9 — Privacy-Safe Telemetry", () => {
  beforeEach(() => {
    clearTelemetryHistory();
  });

  /* ─── 11-A. Request ID Generation ───────────────────────────────────────── */
  describe("A. Request ID Generation", () => {
    it("generates a valid UUID v4 format", () => {
      const id = generateRequestId();
      const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      expect(uuidV4Regex.test(id)).toBe(true);
    });

    it("generates unique IDs on successive calls", () => {
      const ids = new Set(Array.from({ length: 50 }, () => generateRequestId()));
      expect(ids.size).toBe(50);
    });

    it("contains no embedded timestamps, user IDs, or email data", () => {
      const id = generateRequestId();
      expect(id).not.toContain("@");
      expect(id).not.toContain("user");
      expect(id).not.toContain("bloom");
      expect(id.length).toBe(36);
    });
  });

  /* ─── 11-B. Latency Buckets ─────────────────────────────────────────────── */
  describe("B. Latency Buckets", () => {
    describe("Companion Latency Buckets", () => {
      it("maps durations to bounded discrete buckets", () => {
        expect(bucketCompanionLatency(50)).toBe("<250ms");
        expect(bucketCompanionLatency(249)).toBe("<250ms");
        expect(bucketCompanionLatency(250)).toBe("250ms-1s");
        expect(bucketCompanionLatency(999)).toBe("250ms-1s");
        expect(bucketCompanionLatency(1000)).toBe("1s-3s");
        expect(bucketCompanionLatency(2999)).toBe("1s-3s");
        expect(bucketCompanionLatency(3000)).toBe("3s-5s");
        expect(bucketCompanionLatency(4999)).toBe("3s-5s");
        expect(bucketCompanionLatency(5000)).toBe("5s-10s");
        expect(bucketCompanionLatency(9999)).toBe("5s-10s");
        expect(bucketCompanionLatency(10000)).toBe("10s-15s");
        expect(bucketCompanionLatency(14999)).toBe("10s-15s");
        expect(bucketCompanionLatency(15000)).toBe("timeout");
        expect(bucketCompanionLatency(20000)).toBe("timeout");
      });

      it("explicit isTimeout flag forces 'timeout'", () => {
        expect(bucketCompanionLatency(200, true)).toBe("timeout");
        expect(bucketCompanionLatency(1500, true)).toBe("timeout");
      });

      it("all outcomes belong to allowlisted COMPANION_LATENCY_BUCKETS", () => {
        const samples = [0, 100, 500, 1500, 4000, 8000, 12000, 16000];
        for (const ms of samples) {
          expect(COMPANION_LATENCY_BUCKETS).toContain(bucketCompanionLatency(ms));
        }
      });
    });

    describe("Supabase Latency Buckets", () => {
      it("maps Supabase durations to bounded discrete buckets", () => {
        expect(bucketSupabaseLatency(20)).toBe("<100ms");
        expect(bucketSupabaseLatency(99)).toBe("<100ms");
        expect(bucketSupabaseLatency(100)).toBe("100-500ms");
        expect(bucketSupabaseLatency(499)).toBe("100-500ms");
        expect(bucketSupabaseLatency(500)).toBe("500ms-1s");
        expect(bucketSupabaseLatency(999)).toBe("500ms-1s");
        expect(bucketSupabaseLatency(1000)).toBe("1s-3s");
        expect(bucketSupabaseLatency(2999)).toBe("1s-3s");
        expect(bucketSupabaseLatency(3000)).toBe(">3s");
        expect(bucketSupabaseLatency(10000)).toBe(">3s");
      });

      it("all outcomes belong to allowlisted SUPABASE_LATENCY_BUCKETS", () => {
        const samples = [0, 50, 200, 750, 1500, 5000];
        for (const ms of samples) {
          expect(SUPABASE_LATENCY_BUCKETS).toContain(bucketSupabaseLatency(ms));
        }
      });
    });
  });

  /* ─── 11-C. Companion Started ───────────────────────────────────────────── */
  describe("C. Companion Started Event", () => {
    it("emits valid companion_turn started event", () => {
      const requestId = generateRequestId();
      const emitted: TelemetryEvent[] = [];
      const unsub = subscribeTelemetry((e) => emitted.push(e));

      emitTelemetry({
        event: "companion_turn",
        status: "started",
        requestId,
      });

      unsub();
      expect(emitted.length).toBe(1);
      expect(emitted[0]).toEqual({
        event: "companion_turn",
        status: "started",
        requestId,
      });
    });
  });

  /* ─── 11-D. Companion Success ───────────────────────────────────────────── */
  describe("D. Companion Success Event", () => {
    it("emits valid companion_turn success with latency bucket", () => {
      const requestId = generateRequestId();
      const emitted: TelemetryEvent[] = [];
      const unsub = subscribeTelemetry((e) => emitted.push(e));

      emitTelemetry({
        event: "companion_turn",
        status: "success",
        requestId,
        latencyBucket: "250ms-1s",
      });

      unsub();
      expect(emitted.length).toBe(1);
      expect(emitted[0]).toEqual({
        event: "companion_turn",
        status: "success",
        requestId,
        latencyBucket: "250ms-1s",
      });
    });
  });

  /* ─── 11-E. Companion Timeout ───────────────────────────────────────────── */
  describe("E. Companion Timeout Event", () => {
    it("classifies and emits timeout failure", () => {
      const timeoutError = new Error("Gemini request timed out after 15000ms");
      const category = classifyGeminiFailure(timeoutError);
      expect(category).toBe("timeout");

      const requestId = generateRequestId();
      const emitted: TelemetryEvent[] = [];
      const unsub = subscribeTelemetry((e) => emitted.push(e));

      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "timeout",
        failureCategory: category,
      });

      unsub();
      expect(emitted[0]).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "timeout",
        failureCategory: "timeout",
      });
    });

    it("classifies AbortError as timeout", () => {
      const abortError = new Error("The operation was aborted");
      abortError.name = "AbortError";
      expect(classifyGeminiFailure(abortError)).toBe("timeout");
    });
  });

  /* ─── 11-F. Companion Rate Limited ──────────────────────────────────────── */
  describe("F. Companion Rate Limited Event", () => {
    it("classifies 429 and quota exhaustion as rate_limited", () => {
      expect(classifyGeminiFailure(new Error("HTTP 429 Too Many Requests"))).toBe("rate_limited");
      expect(classifyGeminiFailure(new Error("RESOURCE_EXHAUSTED: Quota exceeded"))).toBe(
        "rate_limited",
      );
      expect(classifyGeminiFailure(new Error("Rate limit reached"))).toBe("rate_limited");
    });

    it("emits companion_turn fallback with rate_limited category", () => {
      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "250ms-1s",
        failureCategory: "rate_limited",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "250ms-1s",
        failureCategory: "rate_limited",
      });
    });
  });

  /* ─── 11-G. Companion Provider Error ────────────────────────────────────── */
  describe("G. Companion Provider Error Event", () => {
    it("classifies 500, 503, and internal provider errors as provider_error", () => {
      expect(classifyGeminiFailure(new Error("500 Internal Server Error"))).toBe("provider_error");
      expect(classifyGeminiFailure(new Error("503 Service Unavailable"))).toBe("provider_error");
      expect(classifyGeminiFailure(new Error("Model is overloaded"))).toBe("provider_error");
    });

    it("emits companion_turn fallback with provider_error", () => {
      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "3s-5s",
        failureCategory: "provider_error",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "3s-5s",
        failureCategory: "provider_error",
      });
    });
  });

  /* ─── 11-H. Companion Network Error ─────────────────────────────────────── */
  describe("H. Companion Network Error Event", () => {
    it("classifies fetch failures and ECONNRESET as network_error", () => {
      expect(classifyGeminiFailure(new Error("Failed to fetch"))).toBe("network_error");
      expect(classifyGeminiFailure(new Error("Network request failed"))).toBe("network_error");
      expect(classifyGeminiFailure(new Error("read ECONNRESET"))).toBe("network_error");
    });

    it("emits companion_turn fallback with network_error", () => {
      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "network_error",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "network_error",
      });
    });
  });

  /* ─── 11-I. Supabase Success ────────────────────────────────────────────── */
  describe("I. Supabase Success Event", () => {
    it("emits supabase_sync success for each operation", () => {
      const ops = ["profile", "journal", "daily_log", "settings"] as const;
      for (const op of ops) {
        emitTelemetry({
          event: "supabase_sync",
          operation: op,
          action: "write",
          status: "success",
          latencyBucket: "100-500ms",
        });
      }

      const recent = getRecentTelemetryEvents();
      expect(recent.length).toBe(4);
      for (let i = 0; i < ops.length; i++) {
        expect(recent[i]).toEqual({
          event: "supabase_sync",
          operation: ops[i],
          action: "write",
          status: "success",
          latencyBucket: "100-500ms",
        });
      }
    });
  });

  /* ─── 11-J. Supabase Failure ────────────────────────────────────────────── */
  describe("J. Supabase Failure Event", () => {
    it("emits supabase_sync failure with bounded category", () => {
      emitTelemetry({
        event: "supabase_sync",
        operation: "journal",
        action: "read",
        status: "failure",
        latencyBucket: "500ms-1s",
        failureCategory: "auth_error",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "supabase_sync",
        operation: "journal",
        action: "read",
        status: "failure",
        latencyBucket: "500ms-1s",
        failureCategory: "auth_error",
      });
    });
  });

  /* ─── 11-K. Supabase Offline ────────────────────────────────────────────── */
  describe("K. Supabase Offline Event", () => {
    it("emits supabase_sync offline with network_error category", () => {
      emitTelemetry({
        event: "supabase_sync",
        operation: "daily_log",
        action: "write",
        status: "offline",
        latencyBucket: "<100ms",
        failureCategory: "network_error",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "supabase_sync",
        operation: "daily_log",
        action: "write",
        status: "offline",
        latencyBucket: "<100ms",
        failureCategory: "network_error",
      });
    });
  });

  /* ─── 11-L. Ambient Evaluation ──────────────────────────────────────────── */
  describe("L. Ambient Evaluation Event", () => {
    it("emits ambient_bloom evaluated event with bounded BloomEventType", () => {
      emitTelemetry({
        event: "ambient_bloom",
        eventType: "symptom_logged",
        action: "evaluated",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "ambient_bloom",
        eventType: "symptom_logged",
        action: "evaluated",
      });
    });
  });

  /* ─── 11-M. Ambient Intervention ────────────────────────────────────────── */
  describe("M. Ambient Intervention Triggered Event", () => {
    it("emits ambient_bloom triggered with bounded action and eventType", () => {
      emitTelemetry({
        event: "ambient_bloom",
        eventType: "period_started",
        action: "triggered",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "ambient_bloom",
        eventType: "period_started",
        action: "triggered",
      });
    });
  });

  /* ─── 11-N. Ambient Cooldown Suppression ────────────────────────────────── */
  describe("N. Ambient Cooldown Suppression Event", () => {
    it("emits ambient_bloom cooldown_suppressed with bounded action and eventType", () => {
      emitTelemetry({
        event: "ambient_bloom",
        eventType: "symptom_logged",
        action: "cooldown_suppressed",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "ambient_bloom",
        eventType: "symptom_logged",
        action: "cooldown_suppressed",
      });
    });
  });

  /* ─── 11-O. Ambient Handoff ─────────────────────────────────────────────── */
  describe("O. Ambient Handoff Clicked Event", () => {
    it("emits ambient_bloom handoff_clicked", () => {
      emitTelemetry({
        event: "ambient_bloom",
        eventType: "mood_logged",
        action: "handoff_clicked",
      });

      const recent = getRecentTelemetryEvents();
      expect(recent[recent.length - 1]).toEqual({
        event: "ambient_bloom",
        eventType: "mood_logged",
        action: "handoff_clicked",
      });
    });
  });

  /* ─── 11-P. Auth Lifecycle Event ────────────────────────────────────────── */
  describe("P. Auth Lifecycle Event", () => {
    it("emits auth_lifecycle for bounded failure actions actually instrumented", () => {
      const actions = ["sign_in_failure", "sign_up_failure"] as const;

      for (const action of actions) {
        emitTelemetry({
          event: "auth_lifecycle",
          action,
        });
      }

      const recent = getRecentTelemetryEvents();
      expect(recent.length).toBe(2);
      for (let i = 0; i < actions.length; i++) {
        expect(recent[i]).toEqual({
          event: "auth_lifecycle",
          action: actions[i],
        });
      }
    });

    it("rejects speculative uninstrumented auth actions", () => {
      const uninstrumented1 = {
        event: "auth_lifecycle",
        action: "session_expired",
      } as unknown as TelemetryEvent;
      const uninstrumented2 = {
        event: "auth_lifecycle",
        action: "token_refresh_failure",
      } as unknown as TelemetryEvent;

      expect(sanitizeTelemetryEvent(uninstrumented1)).toBeNull();
      expect(sanitizeTelemetryEvent(uninstrumented2)).toBeNull();
    });
  });

  /* ─── 11-Q & 10. Privacy Allowlist & Data Rejection ─────────────────────── */
  describe("Q & 10. Privacy Allowlist Enforcement", () => {
    it("rejects events with unknown event names", () => {
      const unknownEvent = {
        event: "custom_user_tracking",
        data: "anything",
      } as unknown as TelemetryEvent;
      expect(sanitizeTelemetryEvent(unknownEvent)).toBeNull();
    });

    it("strips user email, passwords, prompts, tokens, and raw error messages", () => {
      const dirtyEvent = {
        event: "companion_turn",
        status: "fallback",
        requestId: generateRequestId(),
        latencyBucket: "1s-3s",
        failureCategory: "timeout",
        // FORBIDDEN SENSITIVE FIELDS:
        email: "user@example.com",
        password: "supersecretpassword",
        authToken: "sb-access-token-12345",
        userId: "123e4567-e89b-12d3-a456-426614174000",
        prompt: "I am feeling crampy and having dark thoughts",
        response: "Here is medical advice...",
        journalText: "Dear diary, today was exhausting...",
        symptoms: ["severe cramps", "pelvic pain"],
        mood: "depressed",
        rawError: new Error("Detailed provider error with API key in query param"),
      } as unknown as TelemetryEvent;

      const sanitized = sanitizeTelemetryEvent(dirtyEvent);
      expect(sanitized).not.toBeNull();
      const keys = Object.keys(sanitized!);

      // Only allowlisted keys remain
      expect(keys.sort()).toEqual(
        ["event", "failureCategory", "latencyBucket", "requestId", "status"].sort(),
      );

      // Verify no sensitive fields leaked
      const stringified = JSON.stringify(sanitized);
      expect(stringified).not.toContain("user@example.com");
      expect(stringified).not.toContain("supersecretpassword");
      expect(stringified).not.toContain("sb-access-token-12345");
      expect(stringified).not.toContain("123e4567");
      expect(stringified).not.toContain("dark thoughts");
      expect(stringified).not.toContain("medical advice");
      expect(stringified).not.toContain("Dear diary");
      expect(stringified).not.toContain("severe cramps");
      expect(stringified).not.toContain("depressed");
      expect(stringified).not.toContain("Detailed provider error");
    });

    it("strips meal ingredients, raw Supabase rows, and DB payloads from supabase_sync", () => {
      const dirtySupabase = {
        event: "supabase_sync",
        operation: "daily_log",
        action: "write",
        status: "success",
        latencyBucket: "100-500ms",
        // FORBIDDEN:
        mealName: "Salmon Salad",
        ingredients: ["salmon", "walnuts", "avocado"],
        rawRow: { id: "123", notes: "private medical history" },
      } as unknown as TelemetryEvent;

      const sanitized = sanitizeTelemetryEvent(dirtySupabase);
      expect(sanitized).not.toBeNull();
      const keys = Object.keys(sanitized!);
      expect(keys.sort()).toEqual(
        ["action", "event", "latencyBucket", "operation", "status"].sort(),
      );
      const str = JSON.stringify(sanitized);
      expect(str).not.toContain("Salmon");
      expect(str).not.toContain("private medical history");
    });

    it("strips policyId, user text, and generated copy from ambient_bloom", () => {
      const dirtyAmbient = {
        event: "ambient_bloom",
        eventType: "symptom_logged",
        action: "triggered",
        policyId: "tender_breasts_micro",
        // FORBIDDEN:
        userMessage: "I hurt all over",
        generatedCopy: "Holding space for you tenderly...",
        mood: "melancholy_free_text",
      } as unknown as TelemetryEvent;

      const sanitized = sanitizeTelemetryEvent(dirtyAmbient);
      expect(sanitized).not.toBeNull();
      expect(sanitized).toEqual({
        event: "ambient_bloom",
        eventType: "symptom_logged",
        action: "triggered",
      });
      expect(Object.keys(sanitized!)).toEqual(["event", "eventType", "action"]);
      const str = JSON.stringify(sanitized);
      expect(str).not.toContain("tender_breasts_micro");
      expect(str).not.toContain("policyId");
      expect(str).not.toContain("I hurt all over");
      expect(str).not.toContain("Holding space for you tenderly");
      expect(str).not.toContain("melancholy_free_text");
    });

    it("never contains health-specific policy IDs or health classifications in Ambient telemetry", () => {
      const healthSensitivePolicyIds = [
        "cramps_micro",
        "headache_relief",
        "nausea_support",
        "fatigue_rest",
        "anxious_grounding",
        "overwhelmed_breathing",
        "bloating_ease",
        "mood_low",
        "sad_comfort",
      ];

      for (const policyId of healthSensitivePolicyIds) {
        const dirty = {
          event: "ambient_bloom",
          eventType: "symptom_logged",
          action: "triggered",
          policyId,
        } as unknown as TelemetryEvent;

        const sanitized = sanitizeTelemetryEvent(dirty);
        expect(sanitized).not.toBeNull();
        expect(sanitized).toEqual({
          event: "ambient_bloom",
          eventType: "symptom_logged",
          action: "triggered",
        });

        // Ensure key is stripped
        expect("policyId" in sanitized!).toBe(false);

        // Emit and check serialization
        emitTelemetry(dirty);
        const recent = getRecentTelemetryEvents();
        const last = recent[recent.length - 1];
        const json = JSON.stringify(last);
        expect(json).not.toContain(policyId);
        expect(json).not.toContain("cramps");
        expect(json).not.toContain("headache");
        expect(json).not.toContain("nausea");
        expect(json).not.toContain("fatigue");
        expect(json).not.toContain("anxious");
        expect(json).not.toContain("overwhelmed");
        expect(json).not.toContain("policyId");
      }
    });

    it("strips arbitrary reason from auth_lifecycle", () => {
      const dirtyAuth = {
        event: "auth_lifecycle",
        action: "sign_in_failure",
        reason: "Invalid password for user alice@bloom.com",
      } as unknown as TelemetryEvent;

      const sanitized = sanitizeTelemetryEvent(dirtyAuth);
      expect(sanitized).not.toBeNull();
      expect(Object.keys(sanitized!)).toEqual(["event", "action"]);
      expect(JSON.stringify(sanitized)).not.toContain("alice@bloom.com");
    });
  });

  /* ─── 11-R. Unknown Failure Maps to 'unknown' ───────────────────────────── */
  describe("R. Unknown Failure Maps to 'unknown'", () => {
    it("maps unrecognized errors to unknown for Gemini", () => {
      expect(classifyGeminiFailure("something weird happened")).toBe("unknown");
      expect(classifyGeminiFailure(new Error("random application fault"))).toBe("unknown");
      expect(classifyGeminiFailure(null)).toBe("unknown");
      expect(classifyGeminiFailure(undefined)).toBe("unknown");
    });

    it("maps unrecognized errors to unknown for Supabase", () => {
      expect(classifySupabaseFailure("unexpected db glitch")).toBe("unknown");
      expect(classifySupabaseFailure(new Error("violates unique constraint"))).toBe("unknown");
      expect(classifySupabaseFailure(null)).toBe("unknown");
    });
  });

  /* ─── 11-S. Empty Gemini Response Maps to 'empty_response' ──────────────── */
  describe("S. Empty Gemini Response Maps to 'empty_response'", () => {
    it("maps empty response errors to empty_response", () => {
      expect(classifyGeminiFailure(new Error("empty_response from model"))).toBe("empty_response");
      expect(classifyGeminiFailure(new Error("empty response"))).toBe("empty_response");
      expect(classifyGeminiFailure("EMPTY_RESPONSE")).toBe("empty_response");
    });
  });

  /* ─── Failure Categories & Enums are Strictly Bounded ───────────────────── */
  describe("Bounded Enums & Type Safety", () => {
    it("COMPANION_FAILURE_CATEGORIES contains only approved strings", () => {
      const expected = [
        "timeout",
        "rate_limited",
        "config_error",
        "auth_error",
        "network_error",
        "provider_error",
        "empty_response",
        "unknown",
      ];
      expect([...COMPANION_FAILURE_CATEGORIES].sort()).toEqual(expected.sort());
    });

    it("SUPABASE_FAILURE_CATEGORIES contains only approved strings", () => {
      const expected = ["network_error", "auth_error", "unknown"];
      expect([...SUPABASE_FAILURE_CATEGORIES].sort()).toEqual(expected.sort());
    });
  });

  /* ─── Companion Turn Telemetry Ownership & Fallback Deduplication ───────── */
  describe("Companion Fallback Telemetry Ownership & Deduplication", () => {
    it("server fallback response produces exactly one fallback telemetry event", () => {
      const requestId = generateRequestId();

      // 1. Client emits started
      emitTelemetry({
        event: "companion_turn",
        status: "started",
        requestId,
      });

      // 2. Server encounters Gemini failure (e.g. timeout) and emits fallback
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "timeout",
        failureCategory: "timeout",
      });

      // 3. Server returns safe fallback response { reply: SAFE_FALLBACK_REPLY, ok: false, requestId }
      // Client receives this 200 OK response and does NOT emit fallback.

      const allEvents = getRecentTelemetryEvents();
      const eventsForRequest = allEvents.filter(
        (e): e is CompanionTelemetryEvent =>
          e.event === "companion_turn" && e.requestId === requestId,
      );
      const fallbackEvents = eventsForRequest.filter((e) => e.status === "fallback");

      expect(eventsForRequest.length).toBe(2); // started + fallback
      expect(fallbackEvents.length).toBe(1); // exactly ONE fallback
      expect(fallbackEvents[0]).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "timeout",
        failureCategory: "timeout",
      });
    });

    it("true client network failure produces exactly one client fallback telemetry event", () => {
      const requestId = generateRequestId();

      // 1. Client emits started
      emitTelemetry({
        event: "companion_turn",
        status: "started",
        requestId,
      });

      // 2. Network fails (server never reached / never returns).
      // Client catch handler emits fallback with network_error.
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "network_error",
      });

      const allEvents = getRecentTelemetryEvents();
      const eventsForRequest = allEvents.filter(
        (e): e is CompanionTelemetryEvent =>
          e.event === "companion_turn" && e.requestId === requestId,
      );
      const fallbackEvents = eventsForRequest.filter((e) => e.status === "fallback");

      expect(eventsForRequest.length).toBe(2); // started + fallback
      expect(fallbackEvents.length).toBe(1); // exactly ONE fallback
      expect(fallbackEvents[0]).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "network_error",
      });
    });

    it("duplicate fallback attempts for the same requestId are dropped by deduplication guard", () => {
      const requestId = generateRequestId();

      // Server emits fallback first
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "3s-5s",
        failureCategory: "provider_error",
      });

      // Client or secondary handler attempts duplicate emission for the same requestId
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "network_error",
      });

      const allEvents = getRecentTelemetryEvents();
      const fallbackEvents = allEvents.filter(
        (e): e is CompanionTelemetryEvent =>
          e.event === "companion_turn" && e.requestId === requestId && e.status === "fallback",
      );

      // Exactly ONE fallback event is recorded
      expect(fallbackEvents.length).toBe(1);
      expect(fallbackEvents[0].failureCategory).toBe("provider_error");
    });
  });

  /* ─── 11-T. Milestone N9 Step 4 — UI Error Telemetry ───────────────────── */
  describe("T. UI Error Telemetry & Error Classification", () => {
    describe("1. Deterministic Error Classifier (classifyUiError)", () => {
      it("classifies TypeError as type_error", () => {
        expect(classifyUiError(new TypeError("Cannot read properties of null"))).toBe("type_error");
      });

      it("classifies RangeError as range_error", () => {
        expect(classifyUiError(new RangeError("Maximum call stack size exceeded"))).toBe(
          "range_error",
        );
      });

      it("classifies SyntaxError as syntax_error", () => {
        expect(classifyUiError(new SyntaxError("Unexpected token in JSON"))).toBe("syntax_error");
      });

      it("classifies ReferenceError as reference_error", () => {
        expect(classifyUiError(new ReferenceError("router is not defined"))).toBe(
          "reference_error",
        );
      });

      it("classifies standard Error as render_error", () => {
        expect(classifyUiError(new Error("Component crashed during render"))).toBe("render_error");
      });

      it("classifies custom RenderError as render_error", () => {
        class RenderError extends Error {
          override name = "RenderError";
        }
        expect(classifyUiError(new RenderError("Render failure"))).toBe("render_error");
      });

      it("classifies unrecognized Error subclasses as unknown", () => {
        expect(classifyUiError(new URIError("Malformed URI"))).toBe("unknown");
      });

      it("classifies non-Error thrown values as unknown", () => {
        expect(classifyUiError("Plain string error")).toBe("unknown");
        expect(classifyUiError(12345)).toBe("unknown");
        expect(classifyUiError(null)).toBe("unknown");
        expect(classifyUiError(undefined)).toBe("unknown");
        expect(classifyUiError({ message: "fake error object" })).toBe("unknown");
      });

      it("never inspects or depends on error.message or error.stack", () => {
        // Even if the message contains words like 'syntax' or 'timeout',
        // classification relies strictly on the error class
        const typeErrWithMisleadingMessage = new TypeError("syntax error: timed out 429");
        expect(classifyUiError(typeErrWithMisleadingMessage)).toBe("type_error");

        const rangeErrWithMisleadingMessage = new RangeError("network failed 500 auth");
        expect(classifyUiError(rangeErrWithMisleadingMessage)).toBe("range_error");
      });
    });

    describe("2. UI Error Event Sanitization", () => {
      it("sanitizes a valid ui_error event cleanly", () => {
        const event: UiErrorTelemetryEvent = {
          event: "ui_error",
          feature: "dashboard",
          action: "caught",
          errorKind: "render_error",
        };
        const sanitized = sanitizeTelemetryEvent(event);
        expect(sanitized).toEqual({
          event: "ui_error",
          feature: "dashboard",
          action: "caught",
          errorKind: "render_error",
        });
      });

      it("allows all valid UI error feature values", () => {
        for (const feature of UI_ERROR_FEATURES) {
          const event: UiErrorTelemetryEvent = {
            event: "ui_error",
            feature,
            action: "caught",
            errorKind: "render_error",
          };
          const sanitized = sanitizeTelemetryEvent(event);
          expect(sanitized).not.toBeNull();
          expect((sanitized as UiErrorTelemetryEvent)?.feature).toBe(feature);
        }
      });

      it("allows all valid UI error kind values", () => {
        for (const errorKind of UI_ERROR_KINDS) {
          const event: UiErrorTelemetryEvent = {
            event: "ui_error",
            feature: "companion",
            action: "caught",
            errorKind,
          };
          const sanitized = sanitizeTelemetryEvent(event);
          expect(sanitized).not.toBeNull();
          expect((sanitized as UiErrorTelemetryEvent)?.errorKind).toBe(errorKind);
        }
      });

      it("rejects invalid feature values", () => {
        const invalid = {
          event: "ui_error",
          feature: "unauthorized_feature_name",
          action: "caught",
          errorKind: "render_error",
        } as unknown as UiErrorTelemetryEvent;
        expect(sanitizeTelemetryEvent(invalid)).toBeNull();
      });

      it("rejects invalid action values", () => {
        const invalid = {
          event: "ui_error",
          feature: "dashboard",
          action: "clicked",
          errorKind: "render_error",
        } as unknown as UiErrorTelemetryEvent;
        expect(sanitizeTelemetryEvent(invalid)).toBeNull();
      });

      it("rejects invalid errorKind values", () => {
        const invalid = {
          event: "ui_error",
          feature: "dashboard",
          action: "caught",
          errorKind: "fatal_crash",
        } as unknown as UiErrorTelemetryEvent;
        expect(sanitizeTelemetryEvent(invalid)).toBeNull();
      });

      it("strips raw error messages, stack traces, and arbitrary metadata", () => {
        const polluted = {
          event: "ui_error",
          feature: "journal",
          action: "caught",
          errorKind: "render_error",
          message: "User journal text failed to save",
          stack: "Error: at Component.render (bundle.js:1234:56)",
          journalText: "My confidential reflections",
          symptoms: ["cramps", "fatigue"],
          mood: "anxious",
          userId: "user-uuid-9876",
          token: "bearer-token-1234",
        } as unknown as UiErrorTelemetryEvent;

        const sanitized = sanitizeTelemetryEvent(polluted);
        expect(sanitized).toEqual({
          event: "ui_error",
          feature: "journal",
          action: "caught",
          errorKind: "render_error",
        });

        const json = JSON.stringify(sanitized);
        expect(json).not.toContain("User journal text failed to save");
        expect(json).not.toContain("bundle.js");
        expect(json).not.toContain("confidential");
        expect(json).not.toContain("cramps");
        expect(json).not.toContain("anxious");
        expect(json).not.toContain("user-uuid-9876");
        expect(json).not.toContain("bearer-token-1234");
      });
    });

    describe("3. Emission & Logging", () => {
      it("emits ui_error event and stores in recent telemetry history", () => {
        emitTelemetry({
          event: "ui_error",
          feature: "cycle",
          action: "caught",
          errorKind: "type_error",
        });

        const events = getRecentTelemetryEvents() as UiErrorTelemetryEvent[];
        expect(events.length).toBe(1);
        expect(events[0]).toEqual({
          event: "ui_error",
          feature: "cycle",
          action: "caught",
          errorKind: "type_error",
        });
      });

      it("logs ui_error caught failures via console.error", () => {
        const originalConsoleError = console.error;
        let loggedJson = "";
        console.error = (msg: unknown) => {
          loggedJson = String(msg);
        };

        try {
          emitTelemetry({
            event: "ui_error",
            feature: "ambient_bloom",
            action: "caught",
            errorKind: "render_error",
          });

          expect(loggedJson).toContain('"event":"ui_error"');
          expect(loggedJson).toContain('"feature":"ambient_bloom"');
          expect(loggedJson).toContain('"action":"caught"');
          expect(loggedJson).toContain('"errorKind":"render_error"');
        } finally {
          console.error = originalConsoleError;
        }
      });
    });
  });

  /* ─── 14. Milestone N9 Step 6 — Companion Client Catch Telemetry Classification ─── */
  describe("14. Milestone N9 Step 6 — Companion Client Catch Telemetry Classification", () => {
    it("classifies client-side network failure as network_error", () => {
      const error = new Error("Failed to fetch");
      const category = classifyGeminiFailure(error);
      const latency = bucketCompanionLatency(120, category === "timeout");

      expect(category).toBe("network_error");
      expect(latency).toBe("<250ms");

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: latency,
        failureCategory: category,
      });

      const recent = getRecentTelemetryEvents();
      const last = recent[recent.length - 1] as CompanionTelemetryEvent;
      expect(last).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "network_error",
      });
    });

    it("classifies client-side auth failure as auth_error", () => {
      const error = new Error("401 Unauthorized: Invalid API key or token expired");
      const category = classifyGeminiFailure(error);
      const latency = bucketCompanionLatency(350, category === "timeout");

      expect(category).toBe("auth_error");
      expect(latency).toBe("250ms-1s");

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: latency,
        failureCategory: category,
      });

      const recent = getRecentTelemetryEvents();
      const last = recent[recent.length - 1] as CompanionTelemetryEvent;
      expect(last).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "250ms-1s",
        failureCategory: "auth_error",
      });
    });

    it("classifies client-side timeout/abort as timeout", () => {
      const abortError = new Error("The operation was aborted due to timeout");
      abortError.name = "AbortError";
      const category = classifyGeminiFailure(abortError);
      const latency = bucketCompanionLatency(15_050, category === "timeout");

      expect(category).toBe("timeout");
      expect(latency).toBe("timeout");

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: latency,
        failureCategory: category,
      });

      const recent = getRecentTelemetryEvents();
      const last = recent[recent.length - 1] as CompanionTelemetryEvent;
      expect(last).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "timeout",
        failureCategory: "timeout",
      });
    });

    it("classifies client-side provider failure (500/503) as provider_error", () => {
      const error = new Error("503 Service Unavailable: Model overloaded");
      const category = classifyGeminiFailure(error);
      const latency = bucketCompanionLatency(2_200, category === "timeout");

      expect(category).toBe("provider_error");
      expect(latency).toBe("1s-3s");

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: latency,
        failureCategory: category,
      });

      const recent = getRecentTelemetryEvents();
      const last = recent[recent.length - 1] as CompanionTelemetryEvent;
      expect(last).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "1s-3s",
        failureCategory: "provider_error",
      });
    });

    it("falls back safely to unknown when error cannot be classified", () => {
      const error = new Error("Some obscure client-side DOM or state exception");
      const category = classifyGeminiFailure(error);
      const latency = bucketCompanionLatency(50, category === "timeout");

      expect(category).toBe("unknown");
      expect(latency).toBe("<250ms");

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: latency,
        failureCategory: category,
      });

      const recent = getRecentTelemetryEvents();
      const last = recent[recent.length - 1] as CompanionTelemetryEvent;
      expect(last).toEqual({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: "unknown",
      });
    });

    it("never leaks raw error messages, stack traces, or sensitive text into emitted telemetry", () => {
      const error = new Error("Secret user prompt: feeling very stressed and anxious today");
      const category = classifyGeminiFailure(error);

      const requestId = generateRequestId();
      emitTelemetry({
        event: "companion_turn",
        status: "fallback",
        requestId,
        latencyBucket: "<250ms",
        failureCategory: category,
      });

      const recent = getRecentTelemetryEvents();
      const last = recent[recent.length - 1];
      const serialized = JSON.stringify(last);

      expect(serialized).not.toContain("Secret user prompt");
      expect(serialized).not.toContain("stressed");
      expect(serialized).not.toContain("anxious");
    });
  });
});
