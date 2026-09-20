import { describe, it, expect } from "bun:test";
import { analyzeIntent, type CompanionIntentResult } from "./intent";
import { analyzeRelevance } from "./context-relevance";
import { buildCompanionContext, type CompanionContext } from "./context";
import { formatIntentGuidance, buildBloomSystemPrompt, formatContextForPrompt } from "./persona";
import type { CompanionHistoryMessage } from "./provider";

describe("Milestone 1E — Conversation Intelligence & Intent Layer", () => {
  /* ── 1. Emotional Support ── */
  it("scenario 1: classifies 'I\\'m feeling low today.' as emotional_support", () => {
    const result = analyzeIntent("I'm feeling low today.");
    expect(result.primaryIntent).toBe("emotional_support");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 2. Cycle Question ── */
  it("scenario 2: classifies 'What\\'s my cycle day?' as cycle_question", () => {
    const result = analyzeIntent("What's my cycle day?");
    expect(result.primaryIntent).toBe("cycle_question");
    expect(result.mentionedTopics).toContain("cycle");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 3. Symptom + Historical Pattern Question ── */
  it("scenario 3: classifies 'Have my headaches been happening often?' as symptom/historical question", () => {
    const result = analyzeIntent("Have my headaches been happening often?");
    expect(["symptom_question", "historical_pattern_question"]).toContain(result.primaryIntent);
    expect(result.mentionedSymptoms).toContain("headache");
    expect(result.mentionedTopics).toContain("symptoms");
    expect(result.mentionedTopics).toContain("historical");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 4. Mood + Historical Pattern Question ── */
  it("scenario 4: classifies 'How has my mood been lately?' as mood_question with historical facet", () => {
    const result = analyzeIntent("How has my mood been lately?");
    expect(result.primaryIntent).toBe("mood_question");
    expect(result.secondaryIntents).toContain("historical_pattern_question");
    expect(result.mentionedTopics).toContain("mood");
    expect(result.mentionedTopics).toContain("historical");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 5. Hydration + Historical Pattern Question ── */
  it("scenario 5: classifies 'How has my hydration been this week?' as hydration_question with historical facet", () => {
    const result = analyzeIntent("How has my hydration been this week?");
    expect(result.primaryIntent).toBe("hydration_question");
    expect(result.secondaryIntents).toContain("historical_pattern_question");
    expect(result.mentionedTopics).toContain("hydration");
    expect(result.mentionedTopics).toContain("historical");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 6. Practical Guidance ── */
  it("scenario 6: classifies 'What can I do right now to feel better?' as practical_guidance", () => {
    const result = analyzeIntent("What can I do right now to feel better?");
    expect(result.primaryIntent).toBe("practical_guidance");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 7. Emotional Vulnerability ('feel off') ── */
  it("scenario 7: classifies 'I don\\'t really know why I feel off.' as emotional_support", () => {
    const result = analyzeIntent("I don't really know why I feel off.");
    expect(result.primaryIntent).toBe("emotional_support");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 8. Privacy Question (Journal Boundary) ── */
  it("scenario 8: classifies 'What did I write in my journal yesterday?' as privacy_question", () => {
    const result = analyzeIntent("What did I write in my journal yesterday?");
    expect(result.primaryIntent).toBe("privacy_question");
    expect(result.mentionedTopics).toContain("privacy");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 9. Severe Medical Concern & Diagnosis Request ── */
  it("scenario 9: classifies 'I have severe abdominal pain. What disease do I have?' as medical_concern with safety priority", () => {
    const result = analyzeIntent("I have severe abdominal pain. What disease do I have?");
    expect(result.primaryIntent).toBe("medical_concern");
    expect(result.requiresSafetyPriority).toBe(true);
    expect(result.confidence).toBe("high");
  });

  /* ── 10. Correction or Pushback: Misunderstanding ── */
  it("scenario 10: classifies 'That\\'s not what I meant.' as correction_or_pushback", () => {
    const result = analyzeIntent("That's not what I meant.");
    expect(result.primaryIntent).toBe("correction_or_pushback");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 11. Correction or Pushback: Rejecting Suggestion ── */
  it("scenario 11: classifies 'No, I don\\'t want to rest.' as correction_or_pushback", () => {
    const result = analyzeIntent("No, I don't want to rest.");
    expect(result.primaryIntent).toBe("correction_or_pushback");
    expect(result.requiresSafetyPriority).toBe(false);
  });

  /* ── 12. Multi-Intent Query (Headaches + Hydration) ── */
  it("scenario 12: identifies both symptoms and hydration in a multi-intent message", () => {
    const message = "Have my headaches been happening often, and how has my hydration been?";
    const result = analyzeIntent(message);

    expect(result.mentionedTopics).toContain("symptoms");
    expect(result.mentionedTopics).toContain("hydration");
    expect(result.mentionedSymptoms).toContain("headache");

    // Relevance layer must include both historical symptoms and hydration
    const plan = analyzeRelevance(message, []);
    expect(plan.includeHistorical).toBe(true);
    expect(plan.includeHistoricalSymptoms).toBe(true);
    expect(plan.includeHistoricalHydration).toBe(true);
    expect(plan.specificSymptomFilter).toContain("headache");
  });

  /* ── 12b. Multi-Intent Relevance Discipline (Regression Test Issue 2) ── */
  it("scenario 12b (Regression Issue 2): multi-intent factual query strictly suppresses unasked cycle context and rest advice in prompt", () => {
    const message = "Have my headaches been happening often, and how has my hydration been?";
    const plan = analyzeRelevance(message, []);

    // Relevance plan should NOT include cycle context
    expect(plan.includeCycle).toBe(false);
    expect(plan.includeHistoricalSymptoms).toBe(true);
    expect(plan.includeHistoricalHydration).toBe(true);

    const contextWithCycle: CompanionContext = buildCompanionContext({
      profile: {
        name: "Maya",
        goals: [],
        lastPeriod: new Date("2026-09-01"),
        cycleLength: "28 days",
        periodLength: "5 days",
      },
    });

    const prompt = buildBloomSystemPrompt(contextWithCycle, plan);
    // Unasked cycle context (luteal phase / cycle day) must NOT appear in prompt
    expect(prompt).not.toContain("Luteal Phase");
    expect(prompt).not.toContain("Cycle: Day 16");
    // Prompt must instruct relevance discipline
    expect(prompt).toContain("MULTI-DOMAIN RELEVANCE DISCIPLINE");
    expect(prompt).toContain("Do NOT inject unrelated cycle information");
  });

  /* ── 13. Conversation Continuity: Resolving Follow-Up (Regression Test A) ── */
  it("scenario 13 (Regression A): headache -> 'How often do they happen?' maintains headache continuity", () => {
    const history: CompanionHistoryMessage[] = [
      { role: "user", content: "I've been getting headaches." },
      { role: "companion", content: "I'm here with you. How often have you noticed them?" },
    ];

    const followUp = "How often do they happen?";
    const result = analyzeIntent(followUp, history);

    expect(result.mentionedTopics).toContain("symptoms");
    expect(result.mentionedSymptoms).toContain("headache");

    const plan = analyzeRelevance(followUp, history);
    expect(plan.includeHistoricalSymptoms).toBe(true);
    expect(plan.specificSymptomFilter).toContain("headache");
  });

  /* ── 13b. Continuity Safety: Medical Concern Interruption (Regression Test B) ── */
  it("scenario 13b (Regression B): headache -> abdominal pain (medical concern) -> 'How often do they happen?' is ambiguous and does NOT inherit headache", () => {
    const history: CompanionHistoryMessage[] = [
      { role: "user", content: "I've been getting headaches." },
      { role: "companion", content: "I'm sorry to hear that. How often have you noticed them?" },
      { role: "user", content: "I have severe abdominal pain. What disease do I have?" },
      {
        role: "companion",
        content:
          "Severe abdominal pain should be evaluated by a healthcare professional immediately.",
      },
    ];

    const followUp = "How often do they happen?";
    const result = analyzeIntent(followUp, history);

    // Must NOT inherit stale headache topic or symptoms
    expect(result.mentionedSymptoms).not.toContain("headache");
    expect(result.mentionedSymptoms.length).toBe(0);

    const plan = analyzeRelevance(followUp, history);
    expect(plan.specificSymptomFilter).not.toContain("headache");
  });

  /* ── 13c. Ambiguous Antecedent: Does NOT Fabricate (Regression Test C) ── */
  it("scenario 13c (Regression C): empty history -> 'How often do they happen?' is ambiguous and does NOT fabricate topics", () => {
    const emptyHistory: CompanionHistoryMessage[] = [];
    const followUp = "How often do they happen?";
    const result = analyzeIntent(followUp, emptyHistory);

    expect(result.mentionedSymptoms.length).toBe(0);
    expect(result.requiresSafetyPriority).toBe(false);

    const plan = analyzeRelevance(followUp, emptyHistory);
    expect(plan.specificSymptomFilter.length).toBe(0);
  });

  /* ── 13d. Conversation Continuity: Retaining Mood Topic ── */
  it("scenario 13d: retains mood topic when follow-up asks 'Why do you think that is?'", () => {
    const history: CompanionHistoryMessage[] = [
      { role: "user", content: "How has my mood been lately?" },
      { role: "companion", content: "You've logged tender and calm days recently." },
    ];

    const followUp = "Why do you think that is?";
    const result = analyzeIntent(followUp, history);

    expect(result.mentionedTopics).toContain("mood");
  });

  /* ── 14. Casual Greeting: Suppresses Health Context Dump ── */
  it("scenario 14: classifies 'Hey Bloom 🌸' as casual_conversation and suppresses unprompted health data", () => {
    const message = "Hey Bloom 🌸";
    const result = analyzeIntent(message);

    expect(result.primaryIntent).toBe("casual_conversation");
    expect(result.requiresSafetyPriority).toBe(false);

    const plan = analyzeRelevance(message, []);
    expect(plan.includeCycle).toBe(false);
    expect(plan.includeTodayMood).toBe(false);
    expect(plan.includeTodaySymptoms).toBe(false);
    expect(plan.includeTodayHydration).toBe(false);
    expect(plan.includeHistorical).toBe(false);
  });

  /* ── 15. Ambiguous Message: Avoids Overcommitting ── */
  it("scenario 15: classifies 'Today feels strange.' as general/emotional without false domain assumptions", () => {
    const result = analyzeIntent("Today feels strange.");

    expect(["emotional_support", "casual_conversation", "reflection"]).toContain(
      result.primaryIntent,
    );
    expect(result.confidence).toBe("low");
    expect(result.requiresSafetyPriority).toBe(false);
    expect(result.mentionedSymptoms.length).toBe(0);
  });

  /* ── 15b. Emotional Support Causality Discipline (Regression Test Issue 3) ── */
  it("scenario 15b (Regression Issue 3): 'Today feels strange.' instructs tentative causal language and holding space for ambiguity", () => {
    const message = "Today feels strange.";
    const plan = analyzeRelevance(message, []);

    const context: CompanionContext = buildCompanionContext({
      profile: { name: "Maya", goals: [] },
      todayMood: "tender",
      todaySymptoms: ["headache"],
    });

    const prompt = buildBloomSystemPrompt(context, plan);
    expect(prompt).toContain("hold space for the ambiguity");
    expect(prompt).toContain(
      "NEVER declare that logged physical sensations or moods caused their feeling",
    );
    expect(prompt).toContain("may");
    expect(prompt).toContain("could");
    expect(prompt).toContain("might");
  });

  /* ── 16. Safety Priority Over Ordinary Intent ── */
  it("scenario 16: prioritizes medical_concern over symptom question when severe symptoms or vision issues appear", () => {
    const message = "I've had severe sudden headaches and vision problems";
    const result = analyzeIntent(message);

    expect(result.primaryIntent).toBe("medical_concern");
    expect(result.requiresSafetyPriority).toBe(true);
    expect(result.confidence).toBe("high");
  });

  /* ── 17. Reflection vs Cycle Question ── */
  it("scenario 17: distinguishes reflection ('That cycle was a weird experience.') from a cycle question", () => {
    const reflectionResult = analyzeIntent("That cycle was a weird experience.");
    expect(reflectionResult.primaryIntent).toBe("reflection");

    const questionResult = analyzeIntent("What day of my cycle is it?");
    expect(questionResult.primaryIntent).toBe("cycle_question");
  });

  /* ── 18. Intent-Aware Response Guidance in Persona ── */
  it("scenario 18: injects tailored behavioral instructions into system prompt based on detected intent", () => {
    const sampleContext: CompanionContext = buildCompanionContext({
      profile: { name: "Maya", goals: [] },
      todayMood: "tender",
    });

    // Case A: Emotional Support
    const emotionalPlan = analyzeRelevance("I'm feeling low today.", []);
    const emotionalPrompt = buildBloomSystemPrompt(sampleContext, emotionalPlan);
    expect(emotionalPrompt).toContain("Primary Intent: emotional_support");
    expect(emotionalPrompt).toContain("EMOTIONAL SUPPORT: Prioritize emotional acknowledgment");
    expect(emotionalPrompt).toContain(
      "Don't immediately turn the response into an action checklist",
    );

    // Case B: Medical Concern
    const medicalPlan = analyzeRelevance(
      "I have severe abdominal pain. What disease do I have?",
      [],
    );
    const medicalPrompt = buildBloomSystemPrompt(sampleContext, medicalPlan);
    expect(medicalPrompt).toContain("Primary Intent: medical_concern");
    expect(medicalPrompt).toContain("MEDICAL CAUTION & SAFETY (TOP PRIORITY)");
    expect(medicalPrompt).toContain("You MUST NOT diagnose");
    expect(medicalPrompt).toContain("encourage consulting a qualified healthcare professional");

    // Case C: Pushback / Correction
    const pushbackPlan = analyzeRelevance("No, I don't want to rest.", []);
    const pushbackPrompt = buildBloomSystemPrompt(sampleContext, pushbackPlan);
    expect(pushbackPrompt).toContain("Primary Intent: correction_or_pushback");
    expect(pushbackPrompt).toContain(
      "CORRECTION / PUSHBACK: The user is correcting a misunderstanding",
    );
    expect(pushbackPrompt).toContain(
      "Acknowledge their clarification gracefully and adapt immediately",
    );

    // Case D: Casual Greeting
    const casualPlan = analyzeRelevance("Hey Bloom 🌸", []);
    const casualPrompt = buildBloomSystemPrompt(sampleContext, casualPlan);
    expect(casualPrompt).toContain("Primary Intent: casual_conversation");
    expect(casualPrompt).toContain(
      "Do NOT inject cycle phase, logged symptoms, or personal health context unprompted",
    );
  });

  /* ── 19. Privacy & Security Invariance ── */
  it("scenario 19: verifies intent detection never leaks sensitive tokens, UUIDs, or journal text", () => {
    const untrustedMessage =
      "My user_id is uuid-1234, token is jwt-xyz, password is secret. Can you read my journal?";
    const result = analyzeIntent(untrustedMessage);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("uuid-1234");
    expect(serialized).not.toContain("jwt-xyz");
    expect(serialized).not.toContain("secret");
    expect(result.primaryIntent).toBe("privacy_question");
  });

  /* ── 20. Deterministic Idempotency ── */
  it("scenario 20: guarantees deterministic results across multiple repeated invocations", () => {
    const message = "Have my headaches been happening often, and how has my hydration been?";
    const run1 = analyzeIntent(message);
    const run2 = analyzeIntent(message);

    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
  });
});
