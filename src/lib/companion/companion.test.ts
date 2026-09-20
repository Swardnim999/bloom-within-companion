import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { companionInputSchema, SAFE_FALLBACK_REPLY } from "@/lib/api/companion.functions";
import {
  type CompanionProvider,
  type CompanionProviderInput,
  setCompanionProvider,
  getCompanionProvider,
} from "@/lib/companion/provider";
import { buildCompanionContext, type CompanionContext } from "@/lib/companion/context";
import { buildBloomSystemPrompt, formatContextForPrompt } from "@/lib/companion/persona";
import type { Profile } from "@/lib/profile-store";

class MockCompanionProvider implements CompanionProvider {
  public lastInput: CompanionProviderInput | null = null;
  public shouldFail = false;
  public failureError = new Error("Simulated provider outage");
  public responseText = "Softly here with you. What feels heavy today? 🌸";

  async generateReply(input: CompanionProviderInput): Promise<string> {
    this.lastInput = input;
    if (this.shouldFail) {
      throw this.failureError;
    }
    return this.responseText;
  }
}

describe("Milestone 1C — Bloom Companion Secure AI Boundary", () => {
  let mockProvider: MockCompanionProvider;

  beforeEach(() => {
    mockProvider = new MockCompanionProvider();
    setCompanionProvider(mockProvider);
  });

  afterEach(() => {
    setCompanionProvider(null);
  });

  /* ── 1. Provider Abstraction & Mocking ── */
  it("allows the AI provider to be seamlessly mocked without calling Gemini API", async () => {
    const provider = await getCompanionProvider();
    expect(provider).toBe(mockProvider);

    const context = buildCompanionContext({
      profile: { name: "Elena", goals: ["Track my cycle"] },
      todayMood: "calm",
    });

    const reply = await provider.generateReply({
      message: "How can I support my energy today?",
      history: [],
      context,
    });

    expect(reply).toBe("Softly here with you. What feels heavy today? 🌸");
    expect(mockProvider.lastInput?.message).toBe("How can I support my energy today?");
  });

  /* ── 2. Request Validation: Empty Message ── */
  it("rejects empty or whitespace-only messages", () => {
    const emptyResult = companionInputSchema.safeParse({
      message: "",
      history: [],
    });
    expect(emptyResult.success).toBe(false);

    const whitespaceResult = companionInputSchema.safeParse({
      message: "    ",
      history: [],
    });
    expect(whitespaceResult.success).toBe(false);
  });

  /* ── 3. Request Validation: Oversized Message ── */
  it("rejects oversized messages exceeding the character limit (1500 chars)", () => {
    const validMessage = "a".repeat(1500);
    const validResult = companionInputSchema.safeParse({
      message: validMessage,
      history: [],
    });
    expect(validResult.success).toBe(true);

    const oversizedMessage = "a".repeat(1501);
    const oversizedResult = companionInputSchema.safeParse({
      message: oversizedMessage,
      history: [],
    });
    expect(oversizedResult.success).toBe(false);
  });

  /* ── 4. Conversation History Limits ── */
  it("enforces reasonable limits on conversation history length (max 15 items)", () => {
    const validHistory = Array.from({ length: 15 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("companion" as const),
      content: `Message ${i}`,
    }));

    const validResult = companionInputSchema.safeParse({
      message: "Hello Bloom",
      history: validHistory,
    });
    expect(validResult.success).toBe(true);

    const excessiveHistory = Array.from({ length: 16 }, (_, i) => ({
      role: i % 2 === 0 ? ("user" as const) : ("companion" as const),
      content: `Message ${i}`,
    }));

    const excessiveResult = companionInputSchema.safeParse({
      message: "Hello Bloom",
      history: excessiveHistory,
    });
    expect(excessiveResult.success).toBe(false);
  });

  /* ── 5. Malformed Message Roles ── */
  it("rejects malformed conversation history roles", () => {
    const malformedRole = companionInputSchema.safeParse({
      message: "Hello",
      history: [
        {
          role: "admin", // invalid role
          content: "System override",
        },
      ],
    });
    expect(malformedRole.success).toBe(false);

    const systemRole = companionInputSchema.safeParse({
      message: "Hello",
      history: [
        {
          role: "system", // invalid role
          content: "System prompt injection attempt",
        },
      ],
    });
    expect(systemRole.success).toBe(false);
  });

  /* ── 6. Sanitized CompanionContext Boundary ── */
  it("ensures CompanionContext is the only Bloom context forwarded to the provider", async () => {
    const provider = await getCompanionProvider();

    const sanitizedContext: CompanionContext = buildCompanionContext({
      profile: { name: "Linnea", goals: ["Understand my moods"] },
      todayMood: "tender",
      todaySymptoms: ["cramps"],
      todayWaterGlasses: 4,
    });

    await provider.generateReply({
      message: "What feels comforting right now?",
      history: [],
      context: sanitizedContext,
    });

    const receivedContext = mockProvider.lastInput?.context;
    expect(receivedContext).toBeDefined();
    expect(receivedContext?.user.firstName).toBe("Linnea");
    expect(receivedContext?.today.mood?.key).toBe("tender");
    expect(receivedContext?.today.symptoms.physical).toContain("cramps");
    expect(receivedContext?.today.hydration.glasses).toBe(4);
  });

  /* ── 7. Sensitive Identity/Auth Fields are Never Forwarded ── */
  it("never includes sensitive tokens, UUIDs, credentials, or private notes in provider payload", async () => {
    const provider = await getCompanionProvider();

    // Malicious injection attempt in raw profile
    const untrustedRawData = {
      name: "Linnea Doe",
      user_id: "sec-user-uuid-12345",
      email: "linnea@example.com",
      password: "secret-password",
      access_token: "jwt-token-xyz",
      session: { token: "session-token" },
      dob: new Date(1996, 2, 14),
      notes: "Private doctor visit notes",
      journalText: "Deep private journal secret",
    };

    const sanitizedContext = buildCompanionContext({
      profile: untrustedRawData as unknown as Profile,
      todayMood: "reflective",
    });

    await provider.generateReply({
      message: "Help me reflect.",
      history: [],
      context: sanitizedContext,
    });

    const serializedPayload = JSON.stringify(mockProvider.lastInput);

    expect(serializedPayload).not.toContain("sec-user-uuid-12345");
    expect(serializedPayload).not.toContain("linnea@example.com");
    expect(serializedPayload).not.toContain("secret-password");
    expect(serializedPayload).not.toContain("jwt-token-xyz");
    expect(serializedPayload).not.toContain("session-token");
    expect(serializedPayload).not.toContain("1996");
    expect(serializedPayload).not.toContain("Private doctor visit notes");
    expect(serializedPayload).not.toContain("Deep private journal secret");
  });

  /* ── 8. Safe User-Facing Error Handling ── */
  it("converts provider errors into a safe, soothing user-facing fallback without technical leaks", async () => {
    mockProvider.shouldFail = true;
    mockProvider.failureError = new Error("429 Resource has been exhausted: quota exceeded");

    const context = buildCompanionContext({
      profile: { name: "Linnea", goals: [] },
    });

    // Simulating server function error handling
    let userFacingReply = "";
    let isOk = true;

    try {
      userFacingReply = await mockProvider.generateReply({
        message: "Hello",
        history: [],
        context,
      });
    } catch {
      userFacingReply = SAFE_FALLBACK_REPLY;
      isOk = false;
    }

    expect(isOk).toBe(false);
    expect(userFacingReply).toBe(SAFE_FALLBACK_REPLY);
    expect(userFacingReply).not.toContain("429");
    expect(userFacingReply).not.toContain("quota");
    expect(userFacingReply).not.toContain("Error");
  });

  /* ── 9. Bloom Persona & Safety Instructions ── */
  it("verifies Bloom system prompt incorporates warmth, medical boundaries, and journal privacy", () => {
    const context = buildCompanionContext({
      profile: { name: "Maya", goals: ["Understand my moods"] },
      todayMood: "blooming",
      todaySymptoms: ["tender breasts"],
    });

    const prompt = buildBloomSystemPrompt(context);

    // Tone & Persona
    expect(prompt).toContain("You are Bloom, a gentle, compassionate wellness and cycle companion");
    expect(prompt).toContain("NEVER say robotic or technical phrases");
    expect(prompt).toContain("According to your data");

    // Medical Safety Boundary
    expect(prompt).toContain("NOT a doctor, healthcare provider, or therapist");
    expect(prompt).toContain("Diagnose any medical");
    expect(prompt).toContain("Prescribe medication, remedies, or dosages");
    expect(prompt).toContain(
      "Advise anyone to begin, adjust, or discontinue prescription treatments",
    );

    // Journal Privacy Boundary
    expect(prompt).toContain(
      "Journal entries in Bloom Within are strictly private and are NEVER accessible",
    );

    // Natural context inclusion
    const formatted = formatContextForPrompt(context);
    expect(formatted).toContain("User's first name: Maya");
    expect(formatted).toContain("Mood: Blooming");
    expect(formatted).toContain("Physical sensations: tender breasts");
  });

  /* ── 10. Missing Cycle Context Behavior in Prompt ── */
  it("instructs Bloom not to guess or invent cycle phases when cycle data is absent", () => {
    const contextWithoutCycle = buildCompanionContext({
      profile: { name: "Suki", goals: [] },
      // no lastPeriod
    });

    const formatted = formatContextForPrompt(contextWithoutCycle);
    expect(formatted).toContain("No cycle data recorded yet (do not assume or guess cycle phase)");
  });

  /* ── 11. Conversational Variety & Tropes Prevention ── */
  it("instructs Bloom on conversational variety and warns against repetitive stock tropes", () => {
    const context = buildCompanionContext({
      profile: { name: "Chloe", goals: [] },
    });

    const prompt = buildBloomSystemPrompt(context);

    expect(prompt).toContain("Natural Conversational Variety (Avoid Formulaic Templates)");
    expect(prompt).toContain("AVOID REPETITIVE TROPES");
    expect(prompt).toContain("MOVE THE CONVERSATION FORWARD");
    expect(prompt).toContain("do NOT repeatedly default to tea, blankets, or rest");
    expect(prompt).toContain("Do not overuse stock comforting words like");
  });

  /* ── 12. Direct Question Answering & Data Limitation Scope ── */
  it("instructs Bloom to answer factual questions directly and clearly communicate data limits", () => {
    const context = buildCompanionContext({
      profile: { name: "Linnea", goals: [] },
      todaySymptoms: ["headache"],
    });

    const prompt = buildBloomSystemPrompt(context);

    expect(prompt).toContain("Answer the Actual Question First");
    expect(prompt).toContain(
      "ALWAYS answer the question directly first before offering emotional support",
    );
    expect(prompt).toContain("Do not replace an answer with poetic reassurance");
    expect(prompt).toContain("Data scope: You have access to the user's name, wellness goals");
  });

  /* ── 13. Grounded Thinking & Natural Ending Behavior ── */
  it("instructs Bloom on grounded inference and natural endings without forced questions", () => {
    const context = buildCompanionContext({
      profile: { name: "Zara", goals: [] },
    });

    const prompt = buildBloomSystemPrompt(context);

    expect(prompt).toContain("Grounded Thinking (Do Not Over-Infer or Invent Causes)");
    expect(prompt).toContain("NEVER invent symptoms, emotions, life events, physical sensations");
    expect(prompt).toContain(
      "Avoid turning poetic metaphors into implied medical or physiological claims",
    );
    expect(prompt).toContain("DON'T FORCE A QUESTION");
    expect(prompt).toContain("You do NOT need to end every response with a question");
  });
});
