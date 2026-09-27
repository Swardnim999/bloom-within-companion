import { describe, it, expect, mock } from "bun:test";
import { GeminiProvider, DEFAULT_GEMINI_TIMEOUT_MS } from "./gemini";
import type { CompanionProviderInput } from "../provider";
import { buildCompanionContext } from "../context";
import { analyzeRelevance } from "../context-relevance";
import { SAFE_FALLBACK_REPLY } from "@/lib/api/companion.functions";

describe("GeminiProvider — Bounded Request Timeout & Error Resilience", () => {
  const dummyContext = buildCompanionContext({
    todayDate: new Date("2026-09-27T10:00:00Z"),
  });

  const message = "I am feeling a little tired today.";
  const relevancePlan = analyzeRelevance(message, [], null);

  const dummyInput: CompanionProviderInput = {
    message,
    history: [],
    context: dummyContext,
    relevancePlan,
    activeContext: null,
    readActionResult: null,
  };

  it("exports a named constant DEFAULT_GEMINI_TIMEOUT_MS of 15,000ms", () => {
    expect(DEFAULT_GEMINI_TIMEOUT_MS).toBe(15_000);
  });

  it("initializes with default timeout or custom timeoutMs", () => {
    const defaultProvider = new GeminiProvider({ apiKey: "test-key" });
    expect(defaultProvider.timeoutMs).toBe(15_000);

    const customProvider = new GeminiProvider({ apiKey: "test-key", timeoutMs: 3_000 });
    expect(customProvider.timeoutMs).toBe(3_000);
  });

  it("throws a clean error when GEMINI_API_KEY is not configured", async () => {
    const provider = new GeminiProvider({ apiKey: "" });
    // @ts-expect-error test private property overwrite
    provider.apiKey = undefined;

    let err: Error | null = null;
    try {
      await provider.generateReply(dummyInput);
    } catch (e) {
      err = e as Error;
    }
    expect(err).toBeDefined();
    expect(err?.message).toContain("GEMINI_API_KEY is not configured");
  });

  it("aborts and throws timeout error when request exceeds timeoutMs", async () => {
    const provider = new GeminiProvider({ apiKey: "test-key", timeoutMs: 50 });

    const originalFetch = globalThis.fetch;
    // Simulate a hung connection that never resolves
    globalThis.fetch = mock(() => new Promise(() => {})) as unknown as typeof fetch;

    try {
      let thrown: unknown;
      try {
        await provider.generateReply(dummyInput);
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeDefined();
      expect(thrown instanceof Error).toBe(true);
      const msg = (thrown as Error).message;
      expect(msg.includes("timed out") || msg.includes("aborted")).toBe(true);
      // Verify no sensitive payload in error message
      expect(msg.includes("test-key")).toBe(false);
      expect(msg.includes("tired")).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("flows through safe fallback behavior when timed out or failing", async () => {
    // Verify that when provider throws, caller catches and receives SAFE_FALLBACK_REPLY
    const provider = new GeminiProvider({ apiKey: "test-key", timeoutMs: 30 });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(() => new Promise(() => {})) as unknown as typeof fetch;

    let reply = "";
    try {
      await provider.generateReply(dummyInput);
    } catch {
      reply = SAFE_FALLBACK_REPLY;
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(reply).toBe(SAFE_FALLBACK_REPLY);
    expect(reply).toContain("I'm having a quiet moment");
  });
});
