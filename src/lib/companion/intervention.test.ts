import { describe, it, expect, beforeEach } from "bun:test";
import {
  processBloomEvent,
  resetInterventionEngine,
  getInterventionHistory,
  DEFAULT_GLOBAL_COOLDOWN_MS,
  DEFAULT_CATEGORY_COOLDOWN_MS,
  DEFAULT_BURST_WINDOW_MS,
  type BloomInterventionDecision,
} from "./intervention";
import { processBloomEventWithAggregation } from "./aggregation";
import type {
  BloomEvent,
  HydrationLoggedEvent,
  MoodLoggedEvent,
  SymptomLoggedEvent,
  SelfCareLoggedEvent,
  RestfulDayLoggedEvent,
  JournalSavedEvent,
  PeriodStartedEvent,
  PeriodEndedEvent,
} from "./events";

describe("Milestone 1F-B — Ambient Bloom Intervention Engine", () => {
  beforeEach(() => {
    resetInterventionEngine();
  });

  /* ── 1. Comprehensive Coverage of All 8 Event Types ── */
  describe("1. Supported Event Types & Baseline Decisions", () => {
    it("handles period_started with a contextual nudge", () => {
      const event: PeriodStartedEvent = {
        type: "period_started",
        timestamp: 1000,
        dateKey: "2026-9-16",
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("nudge");
      expect(decision.category).toBe("cycle_transition");
      expect(decision.reason).toBe("period_start_transition");
      expect(decision.eventType).toBe("period_started");
      expect(decision.metadata?.dateKey).toBe("2026-9-16");
    });

    it("handles period_ended with a micro intervention", () => {
      const event: PeriodEndedEvent = {
        type: "period_ended",
        timestamp: 1000,
        dateKey: "2026-9-20",
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("cycle_transition");
      expect(decision.reason).toBe("period_end_transition");
    });

    it("handles journal_saved with a micro intervention", () => {
      const event: JournalSavedEvent = {
        type: "journal_saved",
        timestamp: 1000,
        hasMood: true,
        mood: "tender",
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("journal_reflection");
      expect(decision.reason).toBe("journal_reflection_saved");
      expect(decision.metadata?.dominantMood).toBe("tender");
    });

    it("handles restful_day_logged with a wellness milestone micro intervention", () => {
      const event: RestfulDayLoggedEvent = {
        type: "restful_day_logged",
        timestamp: 1000,
        dateKey: "2026-9-16",
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("wellness_milestone");
      expect(decision.reason).toBe("restful_day_achieved");
    });

    it("handles mood_logged: vulnerable moods produce micro intervention", () => {
      const tenderEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "tender",
      };
      const decision = processBloomEvent(tenderEvent, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("mood_presence");
      expect(decision.reason).toBe("vulnerable_mood_logged");
      expect(decision.metadata?.dominantMood).toBe("tender");
    });

    it("handles symptom_logged: challenging symptoms produce micro intervention", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache", "fatigue"],
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("symptom_support");
      expect(decision.reason).toBe("challenging_symptoms_logged");
      expect(decision.metadata?.subType).toBe("headache");
      expect(decision.metadata?.itemCount).toBe(2);
    });

    it("handles hydration_logged: milestone hydration (8 glasses) produces micro intervention", () => {
      const event: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 8,
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("wellness_milestone");
      expect(decision.reason).toBe("hydration_target_met");
      expect(decision.metadata?.glasses).toBe(8);
    });

    it("handles self_care_logged: individual self-care remains silent (non-intrusive)", () => {
      const event: SelfCareLoggedEvent = {
        type: "self_care_logged",
        timestamp: 1000,
        activities: ["warm bath", "gentle movement"],
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.reason).toBe("self_care_silent");
    });
  });

  /* ── 2. Events That Correctly Produce NO Intervention ── */
  describe("2. Non-Intrusive Silence Policy", () => {
    it("remains silent for routine, incremental water logging (e.g. 2 glasses)", () => {
      const event: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 2,
      };
      const decision = processBloomEvent(event, { now: 1000 });

      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.reason).toBe("routine_hydration_silent");
    });

    it("remains silent for calm, reflective, or ordinary moods to avoid conversational clutter", () => {
      const calmEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "calm",
      };
      const calmDecision = processBloomEvent(calmEvent, { now: 1000 });

      expect(calmDecision.shouldIntervene).toBe(false);
      expect(calmDecision.level).toBe("none");
      expect(calmDecision.reason).toBe("equanimous_mood_silent");

      const reflectiveEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 2000,
        mood: "reflective",
      };
      const reflectiveDecision = processBloomEvent(reflectiveEvent, { now: 2000 });

      expect(reflectiveDecision.shouldIntervene).toBe(false);
      expect(reflectiveDecision.level).toBe("none");
      expect(reflectiveDecision.reason).toBe("equanimous_mood_silent");
    });

    it("remains silent for empty symptoms or single mild symptom", () => {
      const emptyEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: [],
      };
      const emptyDecision = processBloomEvent(emptyEvent, { now: 1000 });
      expect(emptyDecision.shouldIntervene).toBe(false);
      expect(emptyDecision.reason).toBe("empty_symptoms_silent");

      const mildEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 2000,
        symptoms: ["appetite shift"],
      };
      const mildDecision = processBloomEvent(mildEvent, { now: 2000 });
      expect(mildDecision.shouldIntervene).toBe(false);
      expect(mildDecision.reason).toBe("mild_symptoms_silent");
    });
  });

  /* ── 3. Repeated Identical Event Suppression ── */
  describe("3. Duplicate Event Suppression", () => {
    it("suppresses repeated identical events", () => {
      const event: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 6,
        dateKey: "2026-9-16",
      };

      const first = processBloomEvent(event, { now: 1000, globalCooldownMs: 0 });
      expect(first.shouldIntervene).toBe(true);

      // Same event repeated 5 seconds later
      const duplicate = processBloomEvent(event, { now: 6000, globalCooldownMs: 0 });
      expect(duplicate.shouldIntervene).toBe(false);
      expect(duplicate.level).toBe("none");
      expect(duplicate.reason).toBe("duplicate_event_suppressed");
    });
  });

  /* ── 4. Cooldown Behavior (Category-Scoped & Cross-Domain Preservation) ── */
  describe("4. Cooldown Anti-Spam", () => {
    it("preserves cross-domain evaluations without global cooldown suppression", () => {
      // B. Cross-domain preservation: symptom at t=0 → mood at t=20s is NOT globally suppressed
      const symptomEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 0,
        symptoms: ["cramps"],
      };
      const decision1 = processBloomEvent(symptomEvent, { now: 0 });
      expect(decision1.shouldIntervene).toBe(true);
      expect(decision1.category).toBe("symptom_support");

      const moodEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 20_000,
        mood: "low",
      };
      const decision2 = processBloomEvent(moodEvent, { now: 20_000 });
      expect(decision2.shouldIntervene).toBe(true);
      expect(decision2.category).toBe("mood_presence");

      // B. Cross-domain preservation: mood at t=0 → hydration at t=15s is NOT globally suppressed
      resetInterventionEngine();
      const moodEvent1: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 0,
        mood: "tender",
      };
      const d1 = processBloomEvent(moodEvent1, { now: 0 });
      expect(d1.shouldIntervene).toBe(true);

      const hydrationEvent: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 15_000,
        glasses: 8,
      };
      const d2 = processBloomEvent(hydrationEvent, { now: 15_000 });
      expect(d2.shouldIntervene).toBe(true);
      expect(d2.category).toBe("wellness_milestone");
    });

    it("enforces category cooldown (30s) preventing the same category from firing too frequently", () => {
      // C. Same-domain cooldown: same category within 30s is suppressed
      const moodEvent1: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 0,
        mood: "tender",
      };
      const decision1 = processBloomEvent(moodEvent1, { now: 0 });
      expect(decision1.shouldIntervene).toBe(true);

      // Another vulnerable mood arrives 20 seconds later (within 30s category cooldown)
      const moodEvent2: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 20_000,
        mood: "low",
      };
      const decision2 = processBloomEvent(moodEvent2, { now: 20_000, burstWindowMs: 0 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("category_cooldown_active");

      // C. Same-domain cooldown: same category after 30s is allowed (35s later)
      const decision3 = processBloomEvent(moodEvent2, { now: 35_000 });
      expect(decision3.shouldIntervene).toBe(true);
      expect(decision3.category).toBe("mood_presence");
    });
  });

  /* ── 5. Reset Behavior ── */
  describe("5. In-Memory Reset", () => {
    it("resetInterventionEngine clears all cooldowns and history", () => {
      const event: PeriodStartedEvent = {
        type: "period_started",
        timestamp: 1000,
      };

      const decision1 = processBloomEvent(event, { now: 1000 });
      expect(decision1.shouldIntervene).toBe(true);
      expect(getInterventionHistory().length).toBe(1);

      // Immediately repeated event is suppressed
      const decision2 = processBloomEvent(event, { now: 2000 });
      expect(decision2.shouldIntervene).toBe(false);

      // Reset the engine
      resetInterventionEngine();
      expect(getInterventionHistory().length).toBe(0);

      // Now the event can intervene again immediately
      const decision3 = processBloomEvent(event, { now: 2000 });
      expect(decision3.shouldIntervene).toBe(true);
      expect(getInterventionHistory().length).toBe(1);
    });
  });

  /* ── 6. Category/Domain Scoped Burst Suppression (N8E) ── */
  describe("6. Category/Domain Scoped Burst Suppression", () => {
    // A. Same-category burst suppression
    it("A. suppresses rapid repeat of events in the same category within 10s", () => {
      const t0 = 100_000;

      // Event 1: cramps at t=0 (category: symptom_support)
      const event1: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0,
        symptoms: ["cramps"],
      };
      const decision1 = processBloomEvent(event1, { now: t0 });
      expect(decision1.shouldIntervene).toBe(true);
      expect(decision1.category).toBe("symptom_support");

      // Event 2: headache at t=3s (same category: symptom_support within 10s)
      const event2: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0 + 3000,
        symptoms: ["headache"],
      };
      const decision2 = processBloomEvent(event2, { now: t0 + 3000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("burst_suppressed");

      // Also verify another domain: tender mood at t=0, heavy mood at t=2s
      resetInterventionEngine();
      const mood1: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: t0,
        mood: "tender",
      };
      const d1 = processBloomEvent(mood1, { now: t0 });
      expect(d1.shouldIntervene).toBe(true);
      expect(d1.category).toBe("mood_presence");

      const mood2: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: t0 + 2000,
        mood: "heavy",
      };
      const d2 = processBloomEvent(mood2, { now: t0 + 2000 });
      expect(d2.shouldIntervene).toBe(false);
      expect(d2.reason).toBe("burst_suppressed");
    });

    // B. Different-category/domain event within 10s is allowed
    it("B. allows cross-domain/category events within 10s without burst suppression", () => {
      const t0 = 100_000;

      // Event 1: cramps at t=0 (category: symptom_support)
      const event1: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0,
        symptoms: ["cramps"],
      };
      const decision1 = processBloomEvent(event1, { now: t0 });
      expect(decision1.shouldIntervene).toBe(true);
      expect(decision1.category).toBe("symptom_support");

      // Event 2: anxious at t=3s (category: emotional_support) -> NOT burst_suppressed
      const event2: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0 + 3000,
        symptoms: ["anxious"],
      };
      const decision2 = processBloomEvent(event2, { now: t0 + 3000 });
      expect(decision2.shouldIntervene).toBe(true);
      expect(decision2.category).toBe("emotional_support");
      expect(decision2.reason).toBe("vulnerable_emotional_symptom_logged");

      // Event 3: low mood at t=6s (category: mood_presence) -> NOT burst_suppressed
      const event3: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: t0 + 6000,
        mood: "low",
      };
      const decision3 = processBloomEvent(event3, { now: t0 + 6000 });
      expect(decision3.shouldIntervene).toBe(true);
      expect(decision3.category).toBe("mood_presence");
      expect(decision3.reason).toBe("vulnerable_mood_logged");

      // Verify all 3 cross-domain events were approved in history
      const history = getInterventionHistory();
      expect(history.length).toBe(3);
      expect(history.map((h) => h.category)).toEqual([
        "symptom_support",
        "emotional_support",
        "mood_presence",
      ]);
    });

    // C. Different-category event can participate in aggregation
    it("C. allows different-category event within 10s to participate in aggregation", () => {
      const t0 = 100_000;

      // Event 1: cramps at t=0 starts an aggregation session
      const event1: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0,
        symptoms: ["cramps"],
      };
      const step1 = processBloomEventWithAggregation(event1, null, { now: t0 });
      expect(step1.action).toBe("created");
      expect(step1.aggregation!.symptoms).toEqual(["cramps"]);

      // Event 2: low mood at t=3s arrives within 10s burst window of event1
      // Because burst suppression is category-scoped, mood is approved and evolves the aggregation
      const event2: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: t0 + 3000,
        mood: "low",
      };
      const step2 = processBloomEventWithAggregation(event2, step1.aggregation, { now: t0 + 3000 });
      expect(step2.action).toBe("evolved");
      expect(step2.aggregation!.symptoms).toEqual(["cramps"]);
      expect(step2.aggregation!.mood).toBe("low");
      expect(step2.copy?.message).toContain("cramps");
      expect(step2.copy?.message).toContain("low");
    });

    // D. 30s same-category cooldown still works
    it("D. preserves 30s same-category cooldown while releasing after expiry", () => {
      const t0 = 100_000;

      // Event 1: cramps at t=0
      const event1: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0,
        symptoms: ["cramps"],
      };
      const decision1 = processBloomEvent(event1, { now: t0 });
      expect(decision1.shouldIntervene).toBe(true);

      // Event 2: headache at t=3s (within 10s burst window) -> burst_suppressed
      const event2: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0 + 3000,
        symptoms: ["headache"],
      };
      const decision2 = processBloomEvent(event2, { now: t0 + 3000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("burst_suppressed");

      // Event 3: bloating at t=15s (outside 10s burst, but within 30s category cooldown) -> category_cooldown_active
      const event3: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0 + 15_000,
        symptoms: ["bloating"],
      };
      const decision3 = processBloomEvent(event3, { now: t0 + 15_000 });
      expect(decision3.shouldIntervene).toBe(false);
      expect(decision3.reason).toBe("category_cooldown_active");

      // Event 4: tender breasts at t=35s (outside 30s category cooldown) -> approved
      const event4: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0 + 35_000,
        symptoms: ["tender breasts"],
      };
      const decision4 = processBloomEvent(event4, { now: t0 + 35_000 });
      expect(decision4.shouldIntervene).toBe(true);
      expect(decision4.category).toBe("symptom_support");
    });

    // E. Explicit globalCooldownMs > 0 still works if that API is intentionally supported
    it("E. respects explicit globalCooldownMs > 0 override if passed by caller", () => {
      const t0 = 100_000;

      // Event 1: cramps at t=0
      const event1: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0,
        symptoms: ["cramps"],
      };
      const decision1 = processBloomEvent(event1, { now: t0, globalCooldownMs: 60_000 });
      expect(decision1.shouldIntervene).toBe(true);

      // Event 2: mood at t=15s (different category, outside 10s burst window)
      // Under default globalCooldownMs=0, this would intervene.
      // But caller explicitly passed globalCooldownMs=60_000, so it is blocked.
      const event2: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: t0 + 15_000,
        mood: "low",
      };
      const decision2 = processBloomEvent(event2, { now: t0 + 15_000, globalCooldownMs: 60_000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("global_cooldown_active");

      // Event 3: mood at t=65s (after 60s global cooldown expires) -> approved
      const decision3 = processBloomEvent(event2, { now: t0 + 65_000, globalCooldownMs: 60_000 });
      expect(decision3.shouldIntervene).toBe(true);
      expect(decision3.category).toBe("mood_presence");
    });
  });

  /* ── 7. Privacy & Minimal Metadata ── */
  describe("7. Privacy & Minimal Metadata Guarantee", () => {
    it("decision contains zero journal text, credentials, UUIDs, or sensitive data", () => {
      const journalEvent: JournalSavedEvent = {
        type: "journal_saved",
        timestamp: 1000,
        hasMood: true,
        mood: "calm",
        dateKey: "2026-9-16",
      };

      const decision = processBloomEvent(journalEvent, { now: 1000 });
      const serialized = JSON.stringify(decision);

      // Verify no sensitive keys or values exist in the decision
      expect(serialized).not.toContain("text");
      expect(serialized).not.toContain("password");
      expect(serialized).not.toContain("email");
      expect(serialized).not.toContain("token");
      expect(serialized).not.toContain("uuid");
      expect(serialized).not.toContain("user_id");
      expect(serialized).not.toContain("dob");
      expect((decision as unknown as Record<string, unknown>).entry).toBeUndefined();

      // Decision contains programmatic identifiers, not user-facing prose
      expect(decision.reason).toBe("journal_reflection_saved");
      expect(decision.category).toBe("journal_reflection");
    });
  });

  /* ── 8. Deterministic Output ── */
  describe("8. Deterministic Output", () => {
    it("produces identical decision structures given the same inputs and runtime state", () => {
      const event: PeriodStartedEvent = {
        type: "period_started",
        timestamp: 5000,
        dateKey: "2026-9-16",
      };

      resetInterventionEngine();
      const run1 = processBloomEvent(event, { now: 5000 });

      resetInterventionEngine();
      const run2 = processBloomEvent(event, { now: 5000 });

      expect(run1).toEqual(run2);
    });
  });

  /* ── 9. Zero AI / Provider Calls & Zero Persistence ── */
  describe("9. Zero AI Calls & Zero Persistence", () => {
    it("executes completely in-memory with zero network or AI provider calls", () => {
      const originalFetch = globalThis.fetch;
      let fetchCalled = false;
      globalThis.fetch = (() => {
        fetchCalled = true;
        return Promise.resolve(new Response());
      }) as typeof fetch;

      try {
        processBloomEvent({ type: "period_started", timestamp: 1000 }, { now: 1000 });
        processBloomEvent(
          { type: "mood_logged", mood: "tender", timestamp: 50_000 },
          { now: 50_000 },
        );
        processBloomEvent(
          { type: "journal_saved", hasMood: false, timestamp: 100_000 },
          { now: 100_000 },
        );

        expect(fetchCalled).toBe(false);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("does not write to window.localStorage", () => {
      if (typeof window !== "undefined" && window.localStorage) {
        expect(window.localStorage.getItem("bloom.intervention")).toBeNull();
        expect(window.localStorage.getItem("bloom.cooldown")).toBeNull();
      }
    });
  });
});
