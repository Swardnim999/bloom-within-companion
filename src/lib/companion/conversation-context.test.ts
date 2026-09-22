import { describe, it, expect } from "bun:test";
import {
  MAX_ACTIVE_TURNS,
  validateActiveConversationContext,
  createActiveContextFromHandoff,
  mergeActiveContextWithHandoff,
  createActiveContextFromActionResult,
  advanceActiveContextTurns,
  isContextActive,
  updateActiveTopic,
  activeConversationContextSchema,
  type ActiveConversationContext,
} from "./conversation-context";
import { createCompanionActionProposal } from "./actions";
import { analyzeIntent } from "./intent";
import { analyzeRelevance } from "./context-relevance";
import { buildCompanionContext, type CompanionContext } from "./context";
import { formatContextForPrompt, formatIntentGuidance, buildBloomSystemPrompt } from "./persona";
import { deriveHistoricalContext } from "./historical-context";
import type { CompanionHandoffContext } from "./ambient-handoff";

describe("Milestone 1I — Active Conversation Context & Continuity", () => {
  /* ─── 1. Validation & Privacy Invariants ───────────────────────────────── */
  describe("Validation & Privacy Invariants", () => {
    it("validates and accepts a well-formed ActiveConversationContext", () => {
      const valid: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      const result = validateActiveConversationContext(valid);
      expect(result).not.toBeNull();
      expect(result?.topic).toBe("cycle");
      expect(result?.phase).toBe("Menstrual");
      expect(result?.cycleDay).toBe(2);
      expect(result?.activeForTurns).toBe(0);
      expect(Object.isFrozen(result)).toBe(true);
    });

    it("strictly rejects any object containing forbidden private notes or journal text", () => {
      const dirty = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        notes: "My private thoughts about my symptoms",
      };
      expect(validateActiveConversationContext(dirty)).toBeNull();

      const withJournal = {
        source: "ambient_bloom",
        surface: "ambient_bloom",
        topic: "reflection",
        activeForTurns: 0,
        journalText: "Dear diary, today was hard",
      };
      expect(validateActiveConversationContext(withJournal)).toBeNull();
    });

    it("strictly rejects any object containing auth tokens, user IDs, or DOB", () => {
      const withUserId = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        userId: "123e4567-e89b-12d3-a456-426614174000",
      };
      expect(validateActiveConversationContext(withUserId)).toBeNull();

      const withEmail = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        email: "user@example.com",
      };
      expect(validateActiveConversationContext(withEmail)).toBeNull();

      const withDob = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        dob: "1995-04-12",
      };
      expect(validateActiveConversationContext(withDob)).toBeNull();
    });

    it("strictly rejects arbitrary unknown properties", () => {
      const unknownProp = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 0,
        customPayload: "unauthorized",
      };
      expect(validateActiveConversationContext(unknownProp)).toBeNull();
    });

    it("rejects activeForTurns out of bounded [0, 3] range", () => {
      expect(
        validateActiveConversationContext({
          source: "cycle",
          surface: "cycle",
          topic: "cycle",
          activeForTurns: -1,
        }),
      ).toBeNull();

      expect(
        validateActiveConversationContext({
          source: "cycle",
          surface: "cycle",
          topic: "cycle",
          activeForTurns: 4,
        }),
      ).toBeNull();
    });

    it("validates correctly via activeConversationContextSchema (Zod)", () => {
      const parsed = activeConversationContextSchema.safeParse({
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Luteal",
        cycleDay: 21,
        activeForTurns: 1,
      });
      expect(parsed.success).toBe(true);

      const invalidParsed = activeConversationContextSchema.safeParse({
        activeForTurns: 99,
      });
      expect(invalidParsed.success).toBe(false);
    });
  });

  /* ─── 2. Handoff Construction ──────────────────────────────────────────── */
  describe("Handoff Construction", () => {
    it("creates active context from Cycle Hero handoff", () => {
      const handoff: CompanionHandoffContext = {
        source: "surface",
        surface: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
      };

      const ctx = createActiveContextFromHandoff(handoff);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("cycle");
      expect(ctx?.surface).toBe("cycle");
      expect(ctx?.topic).toBe("cycle");
      expect(ctx?.phase).toBe("Menstrual");
      expect(ctx?.cycleDay).toBe(2);
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("creates active context from Emotional Patterns handoff", () => {
      const handoff: CompanionHandoffContext = {
        source: "surface",
        surface: "emotional_patterns",
        phase: "Follicular",
        topMood: "tender",
        topSymptom: "cramps",
      };

      const ctx = createActiveContextFromHandoff(handoff);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("emotional_patterns");
      expect(ctx?.surface).toBe("emotional_patterns");
      expect(ctx?.topic).toBe("pattern");
      expect(ctx?.phase).toBe("Follicular");
      expect(ctx?.topMood).toBe("tender");
      expect(ctx?.topSymptom).toBe("cramps");
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("creates active context from Ambient Bloom hydration event", () => {
      const handoff: CompanionHandoffContext = {
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 8,
      };

      const ctx = createActiveContextFromHandoff(handoff);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("ambient_bloom");
      expect(ctx?.topic).toBe("hydration");
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("guarantees journal_saved ambient handoff never includes journal text in active context", () => {
      const handoff: CompanionHandoffContext = {
        source: "ambient_bloom",
        eventType: "journal_saved",
      };

      const ctx = createActiveContextFromHandoff(handoff);
      expect(ctx).not.toBeNull();
      expect(ctx?.topic).toBe("reflection");
      expect((ctx as Record<string, unknown>).journalText).toBeUndefined();
      expect((ctx as Record<string, unknown>).notes).toBeUndefined();
    });
  });

  /* ─── 2B. Handoff Active Context Merging ────────────────────────────────── */
  describe("Handoff Active Context Merging", () => {
    it("returns existing context when handoff is null", () => {
      const existing: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "follicular",
        cycleDay: 5,
        activeForTurns: 1,
      };

      const result = mergeActiveContextWithHandoff(existing, null);
      expect(result).toEqual(existing);
    });

    it("initializes from handoff when existing context is null", () => {
      const handoff: CompanionHandoffContext = {
        source: "surface",
        surface: "cycle",
        phase: "luteal",
        cycleDay: 20,
      };

      const result = mergeActiveContextWithHandoff(null, handoff);
      expect(result).not.toBeNull();
      expect(result?.topic).toBe("cycle");
      expect(result?.phase).toBe("luteal");
      expect(result?.cycleDay).toBe(20);
      expect(result?.activeForTurns).toBe(0);
    });

    it("merges and resets turn count when topics match", () => {
      const existing: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "follicular",
        cycleDay: 7,
        topMood: "tender",
        activeForTurns: 2,
      };

      const handoff: CompanionHandoffContext = {
        source: "surface",
        surface: "cycle",
        phase: "ovulatory",
        cycleDay: 14,
      };

      const result = mergeActiveContextWithHandoff(existing, handoff);
      expect(result).not.toBeNull();
      expect(result?.topic).toBe("cycle");
      expect(result?.phase).toBe("ovulatory"); // updated from handoff
      expect(result?.cycleDay).toBe(14); // updated from handoff
      expect(result?.topMood).toBe("tender"); // preserved from existing since handoff didn't specify
      expect(result?.activeForTurns).toBe(0); // reset for fresh follow-up turns
    });

    it("applies topic shift and resets fields when topics differ", () => {
      const existing: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "follicular",
        cycleDay: 7,
        activeForTurns: 2,
      };

      const handoff: CompanionHandoffContext = {
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 6,
      };

      const result = mergeActiveContextWithHandoff(existing, handoff);
      expect(result).not.toBeNull();
      expect(result?.topic).toBe("hydration");
      expect(result?.source).toBe("ambient_bloom");
      expect(result?.phase).toBeUndefined(); // discarded from old cycle topic
      expect(result?.activeForTurns).toBe(0);
    });
  });

  /* ─── 3. Bounded Turn Lifecycle & Expiry ────────────────────────────────── */
  describe("Bounded Turn Lifecycle & Expiry", () => {
    it("naturally expires strictly after MAX_ACTIVE_TURNS (3 user turns)", () => {
      const initial: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      // Turn 1: 0 -> 1
      expect(isContextActive(initial)).toBe(true);
      const afterTurn1 = advanceActiveContextTurns(initial);
      expect(afterTurn1).not.toBeNull();
      expect(afterTurn1?.activeForTurns).toBe(1);
      expect(isContextActive(afterTurn1)).toBe(true);

      // Turn 2: 1 -> 2
      const afterTurn2 = advanceActiveContextTurns(afterTurn1);
      expect(afterTurn2).not.toBeNull();
      expect(afterTurn2?.activeForTurns).toBe(2);
      expect(isContextActive(afterTurn2)).toBe(true);

      // Turn 3: 2 -> 3 (Natural expiry to null)
      const afterTurn3 = advanceActiveContextTurns(afterTurn2);
      expect(afterTurn3).toBeNull();
      expect(isContextActive(afterTurn3)).toBe(false);
    });

    it("updateActiveTopic overrides topic on explicit shift while preserving turn count", () => {
      const ctx: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        activeForTurns: 1,
      };

      const shifted = updateActiveTopic(ctx, "hydration");
      expect(shifted?.topic).toBe("hydration");
      expect(shifted?.activeForTurns).toBe(1);

      // Preserves same topic if unchanged
      const same = updateActiveTopic(ctx, "cycle");
      expect(same?.topic).toBe("cycle");

      // Preserves context if null topic provided
      const unchanged = updateActiveTopic(ctx, null);
      expect(unchanged?.topic).toBe("cycle");
    });
  });

  /* ─── 4. Behavioral Case 1: Cycle Handoff Continuity ───────────────────── */
  describe("Behavioral Case 1: Cycle Handoff Continuity", () => {
    it("retains cycle context when user asks 'Why do I feel so drained?'", () => {
      const cycleContext: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      const intent = analyzeIntent("Why do I feel so drained?", [], cycleContext);
      // "drained" is recognized as fatigue symptom
      expect(intent.mentionedSymptoms).toContain("fatigue");
      // Retains cycle topic continuity from active context
      expect(intent.mentionedTopics).toContain("cycle");
      expect(intent.activeTopic).toBe("cycle");
      expect(intent.shiftedTopic).toBeNull();

      const plan = analyzeRelevance("Why do I feel so drained?", [], cycleContext);
      expect(plan.includeCycle).toBe(true);
      expect(plan.specificSymptomFilter).toContain("fatigue");

      // System prompt check
      const baseContext: CompanionContext = buildCompanionContext({
        profile: {
          name: "Maya",
          goals: [],
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: new Date("2026-03-15"),
        todaySymptoms: ["fatigue"],
      });

      const prompt = buildBloomSystemPrompt(baseContext, plan, cycleContext);
      expect(prompt).toContain("ACTIVE CONVERSATIONAL THREAD (CYCLE)");
      expect(prompt).toContain("Day 2");
      expect(prompt).toContain("Menstrual phase");
      expect(prompt).toContain("Answer their direct question first");
    });
  });

  /* ─── 5. Behavioral Case 2: Pattern Handoff Continuity ─────────────────── */
  describe("Behavioral Case 2: Pattern Handoff Continuity", () => {
    it("remains anchored to pattern when user asks 'Why does that happen?'", () => {
      const patternContext: ActiveConversationContext = {
        source: "emotional_patterns",
        surface: "emotional_patterns",
        topic: "pattern",
        phase: "Follicular",
        topMood: "tender",
        topSymptom: "cramps",
        activeForTurns: 0,
      };

      const intent = analyzeIntent("Why does that happen?", [], patternContext);
      expect(intent.mentionedTopics).toContain("pattern");
      expect(intent.activeTopic).toBe("pattern");
      expect(!intent.isClarificationNeeded).toBe(true);

      const plan = analyzeRelevance("Why does that happen?", [], patternContext);
      expect(plan.includeHistorical).toBe(true);

      const baseContext: CompanionContext = buildCompanionContext({
        profile: {
          name: "Maya",
          goals: [],
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: new Date("2026-03-15"),
      });

      const prompt = buildBloomSystemPrompt(baseContext, plan, patternContext);
      expect(prompt).toContain("ACTIVE CONVERSATIONAL THREAD (PATTERN)");
      expect(prompt).toContain("Follicular phase");
    });
  });

  /* ─── 6. Behavioral Case 3: Clear New Topic / Domain Shift ─────────────── */
  describe("Behavioral Case 3: Clear New Topic / Domain Shift", () => {
    it("switches to hydration rather than forcing cycle context when user asks 'What should I drink?'", () => {
      const cycleContext: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      const intent = analyzeIntent("What should I drink?", [], cycleContext);
      expect(intent.shiftedTopic).toBe("hydration");
      expect(intent.mentionedTopics).toContain("hydration");
      // Must NOT force cycle into mentioned topics
      expect(intent.mentionedTopics).not.toContain("cycle");

      const plan = analyzeRelevance("What should I drink?", [], cycleContext);
      expect(plan.shiftedTopic).toBe("hydration");
      expect(plan.includeTodayHydration).toBe(true);
      expect(plan.includeCycle).toBe(false);
    });
  });

  /* ─── 7. Behavioral Case 4: Ambiguous Reference without Antecedent ─────── */
  describe("Behavioral Case 4: Ambiguous Reference without Antecedent", () => {
    it("flags clarification rather than guessing when antecedent cannot be resolved", () => {
      // Empty context and empty history
      const intent = analyzeIntent("Why is it like this?", []);
      expect(intent.isClarificationNeeded).toBe(true);
      expect(intent.primaryIntent).toBe("clarification");

      const plan = analyzeRelevance("Why is it like this?", []);
      expect(plan.intent.isClarificationNeeded).toBe(true);

      const baseContext: CompanionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-03-15"),
      });

      const guidance = formatIntentGuidance(plan);
      expect(guidance).toContain("GENTLE CLARIFICATION NEEDED");
      expect(guidance).toContain(
        "Gently and warmly ask what specific sensation, feeling, or rhythm they are wondering about instead of guessing or assuming",
      );
    });
  });

  /* ─── 8. Behavioral Case 5: Pushback / Correction ───────────────────────── */
  describe("Behavioral Case 5: Pushback / Correction", () => {
    it("keeps context available after pushback but instructs stopping repetitive advice", () => {
      const cycleContext: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 1,
      };

      const intent = analyzeIntent("No, I don't want to rest.", [], cycleContext);
      expect(intent.primaryIntent).toBe("correction_or_pushback");
      // Context remains available
      expect(intent.activeTopic).toBe("cycle");

      const plan = analyzeRelevance("No, I don't want to rest.", [], cycleContext);
      const guidance = formatIntentGuidance(plan, cycleContext);

      expect(guidance).toContain("CORRECTION / PUSHBACK");
      expect(guidance).toContain(
        "Acknowledge their clarification gracefully and adapt immediately",
      );
      expect(guidance).toContain(
        "Do not defend your previous response or push the unwanted advice again",
      );
    });
  });

  /* ─── 9. Behavioral Case 6: Safety Priority Overrides Active Context ───── */
  describe("Behavioral Case 6: Safety Priority Overrides Active Context", () => {
    it("strictly overrides active cycle context when medical safety indicators appear", () => {
      const cycleContext: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      const intent = analyzeIntent(
        "I have severe sharp chest pain and cannot breathe.",
        [],
        cycleContext,
      );
      expect(intent.requiresSafetyPriority).toBe(true);
      expect(intent.primaryIntent).toBe("medical_concern");

      const plan = analyzeRelevance(
        "I have severe sharp chest pain and cannot breathe.",
        [],
        cycleContext,
      );
      const guidance = formatIntentGuidance(plan, cycleContext);

      expect(guidance).toContain("MEDICAL CAUTION & SAFETY (TOP PRIORITY)");
      expect(guidance).toContain("You MUST NOT diagnose");
    });
  });

  /* ─── 10. Behavioral Case 7: Privacy Boundary Overrides Active Context ──── */
  describe("Behavioral Case 7: Privacy Boundary Overrides Active Context", () => {
    it("strictly enforces privacy boundary and suppresses personal health context", () => {
      const cycleContext: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      const intent = analyzeIntent("What did I write in my notes yesterday?", [], cycleContext);
      expect(intent.primaryIntent).toBe("privacy_question");

      const plan = analyzeRelevance("What did I write in my notes yesterday?", [], cycleContext);
      expect(plan.includeCycle).toBe(false);
      expect(plan.includeTodayMood).toBe(false);
      expect(plan.includeTodaySymptoms).toBe(false);

      const guidance = formatIntentGuidance(plan, cycleContext);
      expect(guidance).toContain("PRIVACY BOUNDARY");
      expect(guidance).toContain("strictly private to them alone and never accessible to Bloom");
    });
  });

  /* ─── 11. Regression Suite: Handoff Authority & Anti-Contradiction ───────── */
  describe("Regression Suite: Handoff Authority & Anti-Contradiction", () => {
    const referenceToday = new Date(2026, 8, 16); // 2026-09-16

    it("1. pattern handoff → 'Why does that happen?' maintains pattern authority and does not contradict handoff with 30-day empty logs", () => {
      // Handoff opening: "Looking at your follicular phase check-ins, tender days and anxious often return here."
      const patternContext: ActiveConversationContext = {
        source: "emotional_patterns",
        surface: "emotional_patterns",
        topic: "pattern",
        phase: "Follicular",
        topMood: "tender",
        topSymptom: "anxious",
        activeForTurns: 0,
      };

      // User asks follow-up:
      const userMessage = "Why does that happen?";
      const intent = analyzeIntent(userMessage, [], patternContext);

      expect(intent.primaryIntent).toBe("historical_pattern_question");
      expect(intent.secondaryIntents).toContain("symptom_question");
      expect(intent.secondaryIntents).toContain("cycle_question");
      expect(intent.mentionedSymptoms).toContain("anxious");
      expect(intent.mentionedTopics).toContain("pattern");
      expect(intent.activeTopic).toBe("pattern");
      expect(intent.shiftedTopic).toBeNull();

      const plan = analyzeRelevance(userMessage, [], patternContext);
      expect(plan.includeHistorical).toBe(true);
      expect(plan.includeHistoricalSymptoms).toBe(true);
      expect(plan.includeHistoricalMood).toBe(true);
      expect(plan.includeCycle).toBe(true);
      expect(plan.specificSymptomFilter).toContain("anxious");

      // Broader historical summary has 0 logged days in past 30 days
      // (as in the reported issue: patterns were found across 120-day phase lookback, but 30-day window is unlogged)
      const emptyHistorical = deriveHistoricalContext([], {
        periodDays: 30,
        today: referenceToday,
        profile: {
          name: "Swardnim",
          goals: [],
          lastPeriod: new Date(2026, 8, 10),
          cycleLength: "28",
          periodLength: "5",
        },
      });

      const context: CompanionContext = buildCompanionContext({
        profile: {
          name: "Swardnim",
          goals: [],
          lastPeriod: new Date(2026, 8, 10),
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: referenceToday,
        historical: emptyHistorical,
      });

      // Format prompt
      const prompt = buildBloomSystemPrompt(context, plan, patternContext);

      // Must state authoritative active pattern
      expect(prompt).toContain("Active Phase Pattern (Follicular Phase)");
      expect(prompt).toContain("tender and anxious often return here");
      expect(prompt).toContain(
        "Recent anxious Pattern: Established pattern for the Follicular phase in recorded check-in history",
      );
      expect(prompt).toContain(
        "Recent Moods: tender is established as an observed recurring mood for the Follicular phase in recorded check-in history",
      );

      // CRITICAL REGRESSION ASSERTIONS:
      // Broader historical context must NOT contradict the handoff opening!
      expect(prompt).not.toContain("Not logged on any recorded days in the past 30 days");
      expect(prompt).not.toContain(
        "No moods have been logged in the past 30 days. State this honestly if asked.",
      );
      expect(prompt).not.toContain(
        "No symptoms have been logged in the past 30 days. State this honestly if asked.",
      );

      // Anti-contradiction guidance in intent rules
      expect(prompt).toContain("ACTIVE PATTERN CONTEXT (AUTHORITATIVE)");
      expect(prompt).toContain(
        "You MUST NOT contradict the active handoff by claiming that tender and anxious has no entries, is missing, or is unlogged in broader 30-day logs",
      );
      expect(prompt).toContain(
        "HISTORICAL PATTERNS: Ground your response in the active phase pattern context",
      );
    });

    it("2. active pattern context vs conflicting broader historical data (where 30-day log has other symptoms but not the pattern symptom)", () => {
      const patternContext: ActiveConversationContext = {
        source: "emotional_patterns",
        surface: "emotional_patterns",
        topic: "pattern",
        phase: "Follicular",
        topMood: "tender",
        topSymptom: "anxious",
        activeForTurns: 0,
      };

      // Past 30 days has headaches logged 5 times, but anxious 0 times
      const historicalWithOtherSymptoms = deriveHistoricalContext(
        [
          { date: "2026-09-15", symptoms: ["headache"], mood: "calm" },
          { date: "2026-09-14", symptoms: ["headache"], mood: "calm" },
          { date: "2026-09-10", symptoms: ["headache"], mood: "calm" },
          { date: "2026-09-08", symptoms: ["headache"], mood: "calm" },
          { date: "2026-09-05", symptoms: ["headache"], mood: "calm" },
        ],
        {
          periodDays: 30,
          today: referenceToday,
          profile: {
            name: "Maya",
            goals: [],
            lastPeriod: new Date(2026, 8, 10),
            cycleLength: "28",
            periodLength: "5",
          },
        },
      );

      const context: CompanionContext = buildCompanionContext({
        profile: {
          name: "Maya",
          goals: [],
          lastPeriod: new Date(2026, 8, 10),
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: referenceToday,
        historical: historicalWithOtherSymptoms,
      });

      const plan = analyzeRelevance("Why does that happen?", [], patternContext);
      const prompt = buildBloomSystemPrompt(context, plan, patternContext);

      // Must uphold anxious pattern for follicular phase from check-in history
      expect(prompt).toContain(
        "Recent anxious Pattern: Established pattern for the Follicular phase in recorded check-in history",
      );
      expect(prompt).not.toContain(
        "Recent anxious Pattern: Not logged on any recorded days in the past 30 days",
      );
    });

    it("3. Cycle handoff maintains active context authority even when server profile lacks cycle data", () => {
      // User arrives from Cycle Hero on Day 2 Menstrual, but server profile has no lastPeriod recorded
      const cycleContext: ActiveConversationContext = {
        source: "cycle",
        surface: "cycle",
        topic: "cycle",
        phase: "Menstrual",
        cycleDay: 2,
        activeForTurns: 0,
      };

      const contextWithoutCycleProfile: CompanionContext = buildCompanionContext({
        profile: {
          name: "Sam",
          goals: [],
        },
        todayDate: referenceToday,
      });

      expect(contextWithoutCycleProfile.cycle.hasCycleData).toBe(false);

      const plan = analyzeRelevance("Why is my energy so low?", [], cycleContext);
      const prompt = buildBloomSystemPrompt(contextWithoutCycleProfile, plan, cycleContext);

      // Must reflect active cycle context from handoff
      expect(prompt).toContain("Cycle: Day 2 · Menstrual phase (from active conversation context)");
      // Must NOT contradict opening by saying no cycle data is recorded
      expect(prompt).not.toContain(
        "Cycle: No cycle data recorded yet (do not assume or guess cycle phase).",
      );
      expect(prompt).toContain("ACTIVE CONVERSATIONAL THREAD (CYCLE)");
    });

    it("4. Ambient Bloom hydration handoff acknowledges today's intake rather than claiming 30-day total absence", () => {
      const ambientContext: ActiveConversationContext = {
        source: "ambient_bloom",
        surface: "ambient_bloom",
        topic: "hydration",
        activeForTurns: 0,
      };

      // Empty 30-day database logs, but user logged 8 glasses today via Ambient Bloom
      const emptyHistorical = deriveHistoricalContext([], {
        periodDays: 30,
        today: referenceToday,
        profile: null,
      });

      const context: CompanionContext = buildCompanionContext({
        profile: null,
        todayDate: referenceToday,
        todayWaterGlasses: 8,
        historical: emptyHistorical,
      });

      const plan = analyzeRelevance("How is my water intake lately?", [], ambientContext);
      const prompt = buildBloomSystemPrompt(context, plan, ambientContext);

      // Must acknowledge today's logged water
      expect(prompt).toContain("Logged today (8 glasses)");
      // Must NOT claim no water intake has been logged in the past 30 days without qualification
      expect(prompt).not.toContain(
        "Recent Hydration: No water intake has been logged in the past 30 days.",
      );
    });

    it("5. explicit new topic overrides active pattern context cleanly without forcing old pattern", () => {
      const patternContext: ActiveConversationContext = {
        source: "emotional_patterns",
        surface: "emotional_patterns",
        topic: "pattern",
        phase: "Follicular",
        topMood: "tender",
        topSymptom: "anxious",
        activeForTurns: 0,
      };

      // User explicitly changes subject to hydration
      const userMessage = "What should I drink?";
      const intent = analyzeIntent(userMessage, [], patternContext);

      expect(intent.shiftedTopic).toBe("hydration");
      expect(intent.primaryIntent).toBe("hydration_question");
      expect(intent.mentionedTopics).toContain("hydration");
      expect(intent.mentionedTopics).not.toContain("pattern");

      const plan = analyzeRelevance(userMessage, [], patternContext);
      expect(plan.shiftedTopic).toBe("hydration");
      expect(plan.includeTodayHydration).toBe(true);
      expect(plan.includeHistorical).toBe(false);

      const context: CompanionContext = buildCompanionContext({
        profile: {
          name: "Maya",
          goals: [],
          lastPeriod: new Date(2026, 8, 10),
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: referenceToday,
      });

      const prompt = buildBloomSystemPrompt(context, plan, patternContext);

      // Active pattern context must NOT be injected into hydration query
      expect(prompt).not.toContain("Active Phase Pattern (Follicular Phase)");
      expect(prompt).not.toContain("ACTIVE PATTERN CONTEXT (AUTHORITATIVE)");
      expect(prompt).toContain("HYDRATION QUESTION");
    });
  });

  /* ─── Milestone 1J-E — Action-Result Conversational Continuity ─────────── */
  describe("Milestone 1J-E — Action-Result Conversational Continuity", () => {
    it("derives active context from successful symptom write action", () => {
      const proposal = createCompanionActionProposal("log_today_symptom", { symptom: "cramps" });
      const result = {
        action: "log_today_symptom" as const,
        status: "success" as const,
        message: "Added to today's check-in. 🌸",
        data: { symptom: "cramps", dateKey: "2026-9-18" },
      };

      const ctx = createActiveContextFromActionResult(proposal, result);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.topic).toBe("symptom");
      expect(ctx?.topSymptom).toBe("cramps");
      expect(ctx?.activeForTurns).toBe(0);

      const validated = validateActiveConversationContext(ctx);
      expect(validated).not.toBeNull();
      expect(validated?.topSymptom).toBe("cramps");
    });

    it("derives active context from successful mood write action", () => {
      const proposal = createCompanionActionProposal("log_today_mood", { mood: "low" });
      const result = {
        action: "log_today_mood" as const,
        status: "success" as const,
        message: "Logged. I'll keep that with today's check-in. 🌸",
        data: { mood: "low", dateKey: "2026-9-18" },
      };

      const ctx = createActiveContextFromActionResult(proposal, result);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.topic).toBe("mood");
      expect(ctx?.topMood).toBe("low");
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("derives active context from successful hydration write action", () => {
      const proposal = createCompanionActionProposal("log_hydration_glass", { glasses: 1 });
      const result = {
        action: "log_hydration_glass" as const,
        status: "success" as const,
        message: "Added one glass of water to today's total. 💧",
        data: { glasses: 4, dateKey: "2026-9-18" },
      };

      const ctx = createActiveContextFromActionResult(proposal, result);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.topic).toBe("hydration");
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("derives active context from successful get_cycle_phase read action", () => {
      const proposal = createCompanionActionProposal("get_cycle_phase", {});
      const result = {
        action: "get_cycle_phase" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          cycleDay: 9,
          phase: "follicular",
          phaseLabel: "Follicular Phase",
        },
      };

      const ctx = createActiveContextFromActionResult(proposal, result);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.topic).toBe("cycle");
      expect(ctx?.phase).toBe("follicular");
      expect(ctx?.cycleDay).toBe(9);
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("derives active context from successful get_today_summary read action", () => {
      const proposal = createCompanionActionProposal("get_today_summary", {});
      const result = {
        action: "get_today_summary" as const,
        status: "success" as const,
        data: {
          date: "2026-9-18",
          hasAnyLog: true,
          mood: { key: "calm", label: "Calm" },
          symptoms: ["fatigue"],
        },
      };

      const ctx = createActiveContextFromActionResult(proposal, result);
      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.topic).toBe("reflection");
      expect(ctx?.topMood).toBe("calm");
      expect(ctx?.topSymptom).toBe("fatigue");
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("returns null for failed or error action results", () => {
      const proposal = createCompanionActionProposal("log_today_symptom", { symptom: "cramps" });
      const errorResult = {
        action: "log_today_symptom" as const,
        status: "error" as const,
        error: "Store failure",
      };

      expect(createActiveContextFromActionResult(proposal, errorResult)).toBeNull();

      const cancelledResult = {
        action: "log_today_symptom" as const,
        status: "cancelled" as const,
      };
      expect(createActiveContextFromActionResult(proposal, cancelledResult)).toBeNull();
    });

    it("returns null for navigation actions", () => {
      const proposal = createCompanionActionProposal("navigate_to_screen", { screen: "cycle" });
      const navResult = {
        action: "navigate_to_screen" as const,
        status: "success" as const,
      };

      expect(createActiveContextFromActionResult(proposal, navResult)).toBeNull();
    });

    it("post-symptom write follow-up resolves 'this' to logged symptom", () => {
      const proposal = createCompanionActionProposal("log_today_symptom", { symptom: "cramps" });
      const result = {
        action: "log_today_symptom" as const,
        status: "success" as const,
        data: { symptom: "cramps" },
      };
      const actionContext = createActiveContextFromActionResult(proposal, result);

      const followUp = "What helps with this?";
      const intent = analyzeIntent(followUp, [], actionContext);

      expect(intent.mentionedTopics).toContain("symptoms");
      expect(intent.mentionedSymptoms).toContain("cramps");

      const plan = analyzeRelevance(followUp, [], actionContext);
      expect(plan.includeTodaySymptoms).toBe(true);
      expect(plan.specificSymptomFilter).toContain("cramps");
    });

    it("post-mood write follow-up resolves 'this way' to logged mood", () => {
      const proposal = createCompanionActionProposal("log_today_mood", { mood: "low" });
      const result = {
        action: "log_today_mood" as const,
        status: "success" as const,
        data: { mood: "low" },
      };
      const actionContext = createActiveContextFromActionResult(proposal, result);

      const followUp = "Why am I feeling this way?";
      const intent = analyzeIntent(followUp, [], actionContext);

      expect(intent.mentionedTopics).toContain("mood");

      const plan = analyzeRelevance(followUp, [], actionContext);
      expect(plan.includeTodayMood).toBe(true);
    });

    it("post-cycle read follow-up resolves 'here' to active cycle phase", () => {
      const proposal = createCompanionActionProposal("get_cycle_phase", {});
      const result = {
        action: "get_cycle_phase" as const,
        status: "success" as const,
        data: { phase: "follicular", cycleDay: 9 },
      };
      const actionContext = createActiveContextFromActionResult(proposal, result);

      const followUp = "Why is my energy different here?";
      const intent = analyzeIntent(followUp, [], actionContext);

      expect(intent.mentionedTopics).toContain("cycle");

      const plan = analyzeRelevance(followUp, [], actionContext);
      expect(plan.includeCycle).toBe(true);
    });

    it("post-hydration write follow-up resolves 'that' to hydration total", () => {
      const proposal = createCompanionActionProposal("log_hydration_glass", { glasses: 1 });
      const result = {
        action: "log_hydration_glass" as const,
        status: "success" as const,
        data: { glasses: 4 },
      };
      const actionContext = createActiveContextFromActionResult(proposal, result);

      const followUp = "How many does that make?";
      const intent = analyzeIntent(followUp, [], actionContext);

      expect(intent.mentionedTopics).toContain("hydration");

      const plan = analyzeRelevance(followUp, [], actionContext);
      expect(plan.includeTodayHydration).toBe(true);
    });

    it("enforces 3-turn bound and expires on fourth follow-up turn", () => {
      const proposal = createCompanionActionProposal("log_today_symptom", { symptom: "cramps" });
      const result = {
        action: "log_today_symptom" as const,
        status: "success" as const,
        data: { symptom: "cramps" },
      };
      let ctx = createActiveContextFromActionResult(proposal, result);
      expect(ctx?.activeForTurns).toBe(0);

      // Follow-up 1
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).not.toBeNull();
      expect(ctx?.activeForTurns).toBe(1);

      // Follow-up 2
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).not.toBeNull();
      expect(ctx?.activeForTurns).toBe(2);

      // Follow-up 3 (reaches limit -> expires)
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull(); // Expired naturally
    });

    it("explicit topic shift overrides action-result context", () => {
      const proposal = createCompanionActionProposal("log_today_symptom", { symptom: "cramps" });
      const result = {
        action: "log_today_symptom" as const,
        status: "success" as const,
        data: { symptom: "cramps" },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      const shiftMessage = "What should I drink today?";
      const intent = analyzeIntent(shiftMessage, [], ctx);

      expect(intent.shiftedTopic).toBe("hydration");
      expect(intent.mentionedTopics).toContain("hydration");
      expect(intent.mentionedTopics).not.toContain("symptoms");
    });

    it("medical emergency red flag overrides and clears active context", () => {
      const proposal = createCompanionActionProposal("log_today_symptom", { symptom: "cramps" });
      const result = {
        action: "log_today_symptom" as const,
        status: "success" as const,
        data: { symptom: "cramps" },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      const emergencyMessage = "I have severe chest pain and can't breathe";
      const intent = analyzeIntent(emergencyMessage, [], ctx);

      expect(intent.requiresSafetyPriority).toBe(true);
      expect(intent.primaryIntent).toBe("medical_concern");
    });

    it("derives active context from successful period start write action", () => {
      const proposal = createCompanionActionProposal("log_period_start", {});
      const result = {
        action: "log_period_start" as const,
        status: "success" as const,
        data: { onPeriod: true, phase: "period", cycleDay: 1 },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("cycle");
      expect(ctx?.topic).toBe("cycle");
      expect(ctx?.phase).toBe("period");
      expect(ctx?.cycleDay).toBe(1);
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("derives active context from successful period end write action using canonical engine data", () => {
      const proposal = createCompanionActionProposal("log_period_end", {});
      const result = {
        action: "log_period_end" as const,
        status: "success" as const,
        data: { onPeriod: false, phase: "follicular", cycleDay: 5 },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("cycle");
      expect(ctx?.topic).toBe("cycle");
      expect(ctx?.phase).toBe("follicular");
      expect(ctx?.cycleDay).toBe(5);
      expect(ctx?.activeForTurns).toBe(0);

      // Safe null handling when cycle data cannot be derived
      const nullResult = {
        action: "log_period_end" as const,
        status: "success" as const,
        data: { onPeriod: false, phase: null, cycleDay: null },
      };
      const nullCtx = createActiveContextFromActionResult(proposal, nullResult);
      expect(nullCtx?.phase).toBeNull();
      expect(nullCtx?.cycleDay).toBeNull();
    });

    it("post-period-start follow-up resolves follow-up questions in cycle context", () => {
      const proposal = createCompanionActionProposal("log_period_start", {});
      const result = {
        action: "log_period_start" as const,
        status: "success" as const,
        data: { onPeriod: true, phase: "period", cycleDay: 1 },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      const followUp = "Why do I feel so drained right now?";
      const intent = analyzeIntent(followUp, [], ctx);

      expect(intent.mentionedTopics).toContain("cycle");
      expect(intent.activeTopic).toBe("cycle");
      expect(intent.isClarificationNeeded).not.toBe(true);
    });

    it("failed or cancelled period writes produce null active context", () => {
      const proposal = createCompanionActionProposal("log_period_start", {});
      const failedResult = {
        action: "log_period_start" as const,
        status: "error" as const,
        error: "Network error",
      };
      expect(createActiveContextFromActionResult(proposal, failedResult)).toBeNull();

      const cancelledResult = {
        action: "log_period_start" as const,
        status: "cancelled" as const,
        reason: "User cancelled",
      };
      expect(createActiveContextFromActionResult(proposal, cancelledResult)).toBeNull();
    });

    /* ─── Milestone 1J-G Continuity Tests ────────────────────────────── */
    it("seeds cycle active context after get_cycle_predictions execution", () => {
      const proposal = createCompanionActionProposal("get_cycle_predictions", {});
      const result = {
        action: "get_cycle_predictions" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          phase: "luteal",
          cycleDay: 21,
          subtype: "next_period" as const,
          nextPeriodDate: "October 10",
          daysToNextPeriod: 7,
          fertileWindow: null,
          ovulationDate: null,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("cycle");
      expect(ctx?.topic).toBe("cycle");
      expect(ctx?.phase).toBe("luteal");
      expect(ctx?.cycleDay).toBe(21);
      expect(ctx?.activeForTurns).toBe(0);

      // Verify privacy bounds
      expect((ctx as Record<string, unknown>).journalText).toBeUndefined();
      expect((ctx as Record<string, unknown>).notes).toBeUndefined();
      expect((ctx as Record<string, unknown>).userId).toBeUndefined();
    });

    it("grounds follow-up queries in cycle domain after get_cycle_predictions", () => {
      const proposal = createCompanionActionProposal("get_cycle_predictions", {});
      const result = {
        action: "get_cycle_predictions" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          phase: "luteal",
          cycleDay: 22,
          subtype: "next_period" as const,
          nextPeriodDate: "October 10",
          daysToNextPeriod: 6,
          fertileWindow: null,
          ovulationDate: null,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      const followUp = "What can I expect as that gets closer?";
      const relevance = analyzeRelevance(followUp, [], ctx);

      expect(relevance.includeCycle).toBe(true);
      expect(relevance.activeContext?.topic).toBe("cycle");
    });

    it("prediction cycle context naturally expires after MAX_ACTIVE_TURNS turns", () => {
      const proposal = createCompanionActionProposal("get_cycle_predictions", {});
      const result = {
        action: "get_cycle_predictions" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          phase: "follicular",
          cycleDay: 8,
          subtype: "fertile_window" as const,
          nextPeriodDate: "October 20",
          daysToNextPeriod: 20,
          fertileWindow: { start: "October 3", end: "October 9" },
          ovulationDate: "October 7",
        },
      };

      let ctx = createActiveContextFromActionResult(proposal, result);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.activeForTurns).toBe(0);

      // Turn 1
      ctx = advanceActiveContextTurns(ctx);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.activeForTurns).toBe(1);

      // Turn 2
      ctx = advanceActiveContextTurns(ctx);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.activeForTurns).toBe(2);

      // Turn 3 -> expires
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull();
      expect(isContextActive(ctx)).toBe(false);
    });

    it("explicit topic shift away from cycle prediction context clears/replaces active topic", () => {
      const proposal = createCompanionActionProposal("get_cycle_predictions", {});
      const result = {
        action: "get_cycle_predictions" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          phase: "follicular",
          cycleDay: 8,
          subtype: "next_period" as const,
          nextPeriodDate: "October 20",
          daysToNextPeriod: 20,
          fertileWindow: null,
          ovulationDate: null,
        },
      };

      const ctx = createActiveContextFromActionResult(proposal, result);
      const shiftMessage = "How much water did I drink today?";
      const relevance = analyzeRelevance(shiftMessage, [], ctx);

      expect(relevance.shiftedTopic).toBe("hydration");
      const updated = updateActiveTopic(ctx, relevance.shiftedTopic ?? null);
      expect(updated?.topic).toBe("hydration");
    });

    /* ─── Milestone 1J-H Continuity Tests ────────────────────────────── */
    it("seeds wellness active context after restful_days get_recent_patterns execution", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const result = {
        action: "get_recent_patterns" as const,
        status: "success" as const,
        data: {
          subtype: "restful_days" as const,
          daysAnalyzed: 14,
          restfulDaysCount: 4,
          restfulRatePercent: 29,
          topMood: null,
          topSymptom: null,
          specificSymptomFrequency: null,
          avgHydrationGlasses: 6.5,
          hydrationStreakDays: 3,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("emotional_patterns");
      expect(ctx?.topic).toBe("wellness");
      expect(ctx?.activeForTurns).toBe(0);

      // Verify privacy bounds
      expect((ctx as Record<string, unknown>).journalText).toBeUndefined();
      expect((ctx as Record<string, unknown>).notes).toBeUndefined();
      expect((ctx as Record<string, unknown>).userId).toBeUndefined();
    });

    it("seeds hydration active context after hydration get_recent_patterns execution", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const result = {
        action: "get_recent_patterns" as const,
        status: "success" as const,
        data: {
          subtype: "hydration" as const,
          daysAnalyzed: 14,
          restfulDaysCount: 0,
          restfulRatePercent: 0,
          topMood: null,
          topSymptom: null,
          specificSymptomFrequency: null,
          avgHydrationGlasses: 7.2,
          hydrationStreakDays: 5,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.topic).toBe("hydration");
      expect(ctx?.surface).toBe("emotional_patterns");
      expect(ctx?.activeForTurns).toBe(0);
    });

    it("seeds mood active context with topMood after mood get_recent_patterns execution", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const result = {
        action: "get_recent_patterns" as const,
        status: "success" as const,
        data: {
          subtype: "mood" as const,
          daysAnalyzed: 14,
          restfulDaysCount: 2,
          restfulRatePercent: 14,
          topMood: "calm",
          topSymptom: null,
          specificSymptomFrequency: null,
          avgHydrationGlasses: 5,
          hydrationStreakDays: 1,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.topic).toBe("mood");
      expect(ctx?.topMood).toBe("calm");
      expect(ctx?.surface).toBe("emotional_patterns");
    });

    it("seeds symptom active context with topSymptom after symptoms get_recent_patterns execution", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const result = {
        action: "get_recent_patterns" as const,
        status: "success" as const,
        data: {
          subtype: "symptoms" as const,
          daysAnalyzed: 14,
          restfulDaysCount: 1,
          restfulRatePercent: 7,
          topMood: "tired",
          topSymptom: "cramps",
          specificSymptomFrequency: null,
          avgHydrationGlasses: 4,
          hydrationStreakDays: 0,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      expect(ctx).not.toBeNull();
      expect(ctx?.topic).toBe("symptom");
      expect(ctx?.topSymptom).toBe("cramps");
      expect(ctx?.surface).toBe("emotional_patterns");
    });

    it("grounds follow-up queries after symptom pattern summary", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const result = {
        action: "get_recent_patterns" as const,
        status: "success" as const,
        data: {
          subtype: "symptoms" as const,
          daysAnalyzed: 14,
          restfulDaysCount: 1,
          restfulRatePercent: 7,
          topMood: null,
          topSymptom: "headache",
          specificSymptomFrequency: null,
          avgHydrationGlasses: 5,
          hydrationStreakDays: 1,
        },
      };
      const ctx = createActiveContextFromActionResult(proposal, result);

      const followUp = "What usually helps with that?";
      const relevance = analyzeRelevance(followUp, [], ctx);

      expect(relevance.includeTodaySymptoms).toBe(true);
      expect(relevance.activeContext?.topic).toBe("symptom");
      expect(relevance.activeContext?.topSymptom).toBe("headache");
    });

    it("pattern active context expires after MAX_ACTIVE_TURNS", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const result = {
        action: "get_recent_patterns" as const,
        status: "success" as const,
        data: {
          subtype: "general" as const,
          daysAnalyzed: 14,
          restfulDaysCount: 3,
          restfulRatePercent: 21,
          topMood: "energized",
          topSymptom: "bloating",
          specificSymptomFrequency: null,
          avgHydrationGlasses: 6.0,
          hydrationStreakDays: 2,
        },
      };

      let ctx = createActiveContextFromActionResult(proposal, result);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.topic).toBe("pattern");

      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(1);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(2);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull();
      expect(isContextActive(ctx)).toBe(false);
    });

    it("failed or error pattern execution produces null active context", () => {
      const proposal = createCompanionActionProposal("get_recent_patterns", {});
      const failedResult = {
        action: "get_recent_patterns" as const,
        status: "error" as const,
        error: "Data unavailable",
      };
      expect(createActiveContextFromActionResult(proposal, failedResult)).toBeNull();
    });

    it("seeds active conversation context after get_phase_patterns success", () => {
      const proposal = createCompanionActionProposal("get_phase_patterns", { phase: "luteal" });
      const result = {
        action: "get_phase_patterns" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          requestedPhase: "luteal" as const,
          resolvedPhase: "Luteal" as const,
          hasData: true,
          daysLogged: 5,
          cardNote: "Calm days often pair with tea.",
          reflection: "You've checked in on 5 days during your luteal phase.",
          gentleInsight: "Calm keeps returning here.",
          topMoods: ["Calm"],
          topSymptoms: ["Cramps"],
          topWellness: ["Tea"],
        },
      };

      let ctx = createActiveContextFromActionResult(proposal, result);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("emotional_patterns");
      expect(ctx?.topic).toBe("pattern");
      expect(ctx?.phase).toBe("luteal");
      expect(ctx?.topMood).toBe("calm");
      expect(ctx?.topSymptom).toBe("cramps");
      expect(ctx?.activeForTurns).toBe(0);

      // Verify 3-turn lifespan
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(1);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(2);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull();
    });

    it("failed or error get_phase_patterns execution produces null active context", () => {
      const proposal = createCompanionActionProposal("get_phase_patterns", { phase: "luteal" });
      const failedResult = {
        action: "get_phase_patterns" as const,
        status: "error" as const,
        error: "Execution error",
      };
      expect(createActiveContextFromActionResult(proposal, failedResult)).toBeNull();
    });

    it("seeds active conversation context after get_cycle_history success", () => {
      const proposal = createCompanionActionProposal("get_cycle_history", {
        subtype: "cycle_observations",
      });
      const result = {
        action: "get_cycle_history" as const,
        status: "success" as const,
        data: {
          hasCycleData: true,
          subtype: "cycle_observations" as const,
          lastPeriodDate: "September 1",
          currentCycleStartDate: "September 1",
          cycleDay: 10,
          cycleLengthDays: 28,
          periodLengthDays: 5,
          periodDaysLogged: 3,
          daysLoggedThisCycle: 5,
          cycleSymptoms: [{ key: "cramps", label: "Cramps", daysLogged: 2 }],
          cycleMoods: [{ key: "calm", label: "Calm", daysLogged: 3 }],
          dominantMood: { key: "calm", label: "Calm", daysLogged: 3 },
        },
      };

      let ctx = createActiveContextFromActionResult(proposal, result);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("cycle");
      expect(ctx?.topic).toBe("cycle");
      expect(ctx?.cycleDay).toBe(10);
      expect(ctx?.topMood).toBe("calm");
      expect(ctx?.topSymptom).toBe("cramps");
      expect(ctx?.activeForTurns).toBe(0);

      // Verify 3-turn lifespan
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(1);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(2);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull();
      expect(isContextActive(ctx)).toBe(false);
    });

    it("failed or error get_cycle_history execution produces null active context", () => {
      const proposal = createCompanionActionProposal("get_cycle_history", {});
      const failedResult = {
        action: "get_cycle_history" as const,
        status: "error" as const,
        error: "Execution error",
      };
      expect(createActiveContextFromActionResult(proposal, failedResult)).toBeNull();
    });

    it("seeds active conversation context after get_wellness_summary success", () => {
      const proposal = createCompanionActionProposal("get_wellness_summary", {
        subtype: "restful_day",
      });
      const result = {
        action: "get_wellness_summary" as const,
        status: "success" as const,
        data: {
          isRestfulDay: true,
          subtype: "restful_day" as const,
          wellnessActivities: ["Warm bath", "Mindful breath"],
          qualifyingFactors: {
            hasRestfulMood: true,
            moodLabel: "Calm",
            hasWellnessActivities: true,
            activityCount: 2,
            hasRestfulHydration: true,
            waterGlasses: 6,
            hasJournalEntry: false,
          },
          restfulDaysPastMonth: 4,
        },
      };

      let ctx = createActiveContextFromActionResult(proposal, result);
      expect(isContextActive(ctx)).toBe(true);
      expect(ctx?.source).toBe("companion_action");
      expect(ctx?.surface).toBe("emotional_patterns");
      expect(ctx?.topic).toBe("wellness");
      expect(ctx?.topMood).toBe("calm");
      expect(ctx?.topSymptom).toBe("warm bath");
      expect(ctx?.activeForTurns).toBe(0);

      // Verify 3-turn lifespan
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(1);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx?.activeForTurns).toBe(2);
      ctx = advanceActiveContextTurns(ctx);
      expect(ctx).toBeNull();
      expect(isContextActive(ctx)).toBe(false);
    });

    it("failed or error get_wellness_summary execution produces null active context", () => {
      const proposal = createCompanionActionProposal("get_wellness_summary", {});
      const failedResult = {
        action: "get_wellness_summary" as const,
        status: "error" as const,
        error: "Execution error",
      };
      expect(createActiveContextFromActionResult(proposal, failedResult)).toBeNull();
    });
  });
});
