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

  /* ── 4. Cooldown Behavior (Global and Category) ── */
  describe("4. Cooldown Anti-Spam", () => {
    it("enforces global cooldown between different event interventions", () => {
      const event1: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 0,
        mood: "heavy",
      };
      const decision1 = processBloomEvent(event1, { now: 0 });
      expect(decision1.shouldIntervene).toBe(true);

      // Event 2 arrives 15 seconds later (within 30s global cooldown)
      const event2: JournalSavedEvent = {
        type: "journal_saved",
        timestamp: 15_000,
        hasMood: false,
      };
      const decision2 = processBloomEvent(event2, {
        now: 15_000,
        burstWindowMs: 0, // Disable burst window to specifically test global cooldown
      });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("global_cooldown_active");

      // Event 3 arrives 35 seconds later (after global cooldown of 30s)
      const decision3 = processBloomEvent(event2, {
        now: 35_000,
        burstWindowMs: 0,
      });
      expect(decision3.shouldIntervene).toBe(true);
      expect(decision3.category).toBe("journal_reflection");
    });

    it("enforces category cooldown preventing the same category from firing too frequently", () => {
      const moodEvent1: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 0,
        mood: "tender",
      };
      const decision1 = processBloomEvent(moodEvent1, { now: 0 });
      expect(decision1.shouldIntervene).toBe(true);

      // Another vulnerable mood arrives 40 seconds later (past global cooldown 30s, but within category cooldown 120s)
      const moodEvent2: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 40_000,
        mood: "low",
      };
      const decision2 = processBloomEvent(moodEvent2, { now: 40_000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("category_cooldown_active");

      // After category cooldown elapses (130s later)
      const decision3 = processBloomEvent(moodEvent2, { now: 130_000 });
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

  /* ── 6. Event Burst Suppression ── */
  describe("6. Event Burst Suppression", () => {
    it("favors a single meaningful intervention when multiple check-in events arrive in quick succession", () => {
      // User checks in: logs tender mood, then headache, then water intake within 3 seconds
      const t0 = 100_000;

      const event1: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: t0,
        mood: "tender",
      };
      const decision1 = processBloomEvent(event1, { now: t0 });
      expect(decision1.shouldIntervene).toBe(true);
      expect(decision1.level).toBe("micro");
      expect(decision1.category).toBe("mood_presence");

      // Event 2 (symptom logged 1 second later)
      const event2: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: t0 + 1000,
        symptoms: ["headache"],
      };
      const decision2 = processBloomEvent(event2, { now: t0 + 1000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("burst_suppressed");

      // Event 3 (hydration 6 glasses logged 2 seconds later)
      const event3: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: t0 + 2000,
        glasses: 6,
      };
      const decision3 = processBloomEvent(event3, { now: t0 + 2000 });
      expect(decision3.shouldIntervene).toBe(false);
      expect(decision3.reason).toBe("burst_suppressed");

      // Verify that out of the 3 events, only 1 intervention was approved
      const history = getInterventionHistory();
      expect(history.length).toBe(1);
      expect(history[0].eventType).toBe("mood_logged");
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
