import { describe, it, expect, beforeEach } from "bun:test";
import {
  createAmbientAggregation,
  canMergeIntoAggregation,
  mergeIntoAggregation,
  getAggregatedBloomCopy,
  getAggregatedBloomDecision,
  processBloomEventWithAggregation,
  formatSymptomList,
  type AmbientAggregation,
} from "./aggregation";
import { resetInterventionEngine, type BloomInterventionDecision } from "./intervention";
import type {
  SymptomLoggedEvent,
  MoodLoggedEvent,
  HydrationLoggedEvent,
  PeriodStartedEvent,
} from "./events";

describe("Milestone 1F-E — Ambient Bloom Event Aggregation", () => {
  beforeEach(() => {
    resetInterventionEngine();
  });

  /* ── 1. Helper Formatting ── */
  describe("formatSymptomList", () => {
    it("formats single symptom", () => {
      expect(formatSymptomList(["headache"])).toBe("Headache");
    });

    it("formats two symptoms with 'and'", () => {
      expect(formatSymptomList(["headache", "cramps"])).toBe("Headache and cramps");
    });

    it("formats three symptoms with Oxford comma", () => {
      expect(formatSymptomList(["headache", "cramps", "tender breasts"])).toBe(
        "Headache, cramps, and tender breasts",
      );
    });

    it("formats four or more symptoms concisely", () => {
      expect(formatSymptomList(["headache", "cramps", "nausea", "bloating"])).toBe(
        "Headache, cramps, and 2 other notes",
      );
    });
  });

  /* ── 2. Intrinsic Meaning & 1F-B Authority ── */
  describe("1F-B Authority & Intrinsic Meaning", () => {
    it("ignores intrinsically silent events completely (e.g. routine hydration)", () => {
      const routineHydration: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 2,
      };

      const result = processBloomEventWithAggregation(routineHydration, null, { now: 1000 });
      expect(result.action).toBe("ignored");
      expect(result.aggregation).toBeNull();
      expect(result.copy).toBeNull();
    });

    it("ignores calm or radiant moods completely", () => {
      const calmMood: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "calm",
      };

      const result = processBloomEventWithAggregation(calmMood, null, { now: 1000 });
      expect(result.action).toBe("ignored");
      expect(result.aggregation).toBeNull();
    });

    it("does not merge intrinsically silent events into an active aggregation", () => {
      const initialSymptom: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };
      const initialResult = processBloomEventWithAggregation(initialSymptom, null, { now: 1000 });
      expect(initialResult.action).toBe("created");

      // Routine 2 glasses of water while aggregation is active
      const routineHydration: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 2000,
        glasses: 2,
      };
      const nextResult = processBloomEventWithAggregation(
        routineHydration,
        initialResult.aggregation,
        { now: 2000 },
      );

      expect(nextResult.action).toBe("ignored");
      expect(nextResult.aggregation).toBe(initialResult.aggregation);
      expect(nextResult.aggregation?.events.length).toBe(1);
    });
  });

  /* ── 3. Evolving Single Ambient Moment ── */
  describe("Evolving Ambient Moment Workflow", () => {
    it("evolves from Headache to Headache + Cramps to Headache + Cramps + Tender Breasts", () => {
      // 1. Initial event: Headache at t = 1000
      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };

      const step1 = processBloomEventWithAggregation(headacheEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");
      expect(step1.aggregation).not.toBeNull();
      expect(step1.aggregation!.symptoms).toEqual(["headache"]);
      expect(step1.copy?.message).toBe("Headache noted. Take care of yourself today. 🌸");

      const initialId = step1.aggregation!.id;

      // 2. Second event: Cramps shortly afterward at t = 2500 (within 10s burst window)
      const crampsEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 2500,
        symptoms: ["cramps"],
      };

      const step2 = processBloomEventWithAggregation(crampsEvent, step1.aggregation, { now: 2500 });
      expect(step2.action).toBe("evolved");
      expect(step2.aggregation).not.toBeNull();
      // ID remains stable so UI does not unmount or flicker
      expect(step2.aggregation!.id).toBe(initialId);
      expect(step2.aggregation!.symptoms).toEqual(["headache", "cramps"]);
      expect(step2.aggregation!.events.length).toBe(2);
      expect(step2.copy?.message).toBe(
        "I'm noticing a few things today. 🌸\nHeadache and cramps are on your check-in. I'm here if you want to talk.",
      );

      // 3. Third event: Tender breasts shortly afterward at t = 4000
      const breastsEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 4000,
        symptoms: ["tender breasts"],
      };

      const step3 = processBloomEventWithAggregation(breastsEvent, step2.aggregation, {
        now: 4000,
      });
      expect(step3.action).toBe("evolved");
      expect(step3.aggregation!.id).toBe(initialId);
      expect(step3.aggregation!.symptoms).toEqual(["headache", "cramps", "tender breasts"]);
      expect(step3.aggregation!.events.length).toBe(3);
      expect(step3.copy?.message).toBe(
        "I'm noticing a few things today. 🌸\nHeadache, cramps, and tender breasts are on your check-in. I'm here if you want to talk.",
      );
    });
  });

  /* ── 4. Never Create Aggregation on Cooldown Suppression Without Active Moment ── */
  describe("Cooldown-Suppressed Isolation", () => {
    it("NEVER creates a new aggregation when an event is cooldown-suppressed and no active aggregation exists", () => {
      // 1. Trigger initial event at t = 1000
      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };
      const step1 = processBloomEventWithAggregation(headacheEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");

      // 2. Simulate dismissal: active aggregation is now null
      const activeAggregation = null;

      // 3. User logs cramps at t = 3000 (within burst window, 1F-B suppresses it)
      const crampsEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 3000,
        symptoms: ["cramps"],
      };

      const step2 = processBloomEventWithAggregation(crampsEvent, activeAggregation, { now: 3000 });
      // MUST be ignored because no aggregation is active and 1F-B burst suppression is active
      expect(step2.action).toBe("ignored");
      expect(step2.aggregation).toBeNull();
      expect(step2.copy).toBeNull();
      expect(step2.decision.shouldIntervene).toBe(false);
      expect(step2.decision.reason).toBe("burst_suppressed");
    });
  });

  /* ── 5. Duplicate Suppression ── */
  describe("Duplicate Suppression", () => {
    it("does not evolve or duplicate when identical event arrives", () => {
      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };
      const step1 = processBloomEventWithAggregation(headacheEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");

      // Re-logging exact same symptom "headache"
      const duplicateEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 2000,
        symptoms: ["headache"],
      };

      const step2 = processBloomEventWithAggregation(duplicateEvent, step1.aggregation, {
        now: 2000,
      });
      expect(step2.action).toBe("ignored");
      expect(step2.aggregation?.symptoms).toEqual(["headache"]);
      expect(step2.aggregation?.events.length).toBe(1);
    });
  });

  /* ── 6. Expiration Window ── */
  describe("Aggregation Window Expiration", () => {
    it("does not merge into an expired aggregation", () => {
      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };
      const step1 = processBloomEventWithAggregation(headacheEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");

      // Event arrives at t = 20,000 (19 seconds later, past default 15s window)
      const crampsEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 20_000,
        symptoms: ["cramps"],
      };

      const canMerge = canMergeIntoAggregation(
        step1.aggregation,
        crampsEvent,
        {
          shouldIntervene: false,
          level: "none",
          category: "none",
          eventType: "symptom_logged",
          reason: "burst_suppressed",
          timestamp: 20_000,
        },
        20_000,
        15_000,
      );

      expect(canMerge).toBe(false);
    });
  });

  /* ── 7. Mixed Category Aggregation ── */
  describe("Mixed Category Aggregation", () => {
    it("merges vulnerable mood and symptom into a mixed category", () => {
      const moodEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "heavy",
      };

      const step1 = processBloomEventWithAggregation(moodEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");
      expect(step1.aggregation?.category).toBe("mood_presence");

      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 2500,
        symptoms: ["headache"],
      };

      const step2 = processBloomEventWithAggregation(headacheEvent, step1.aggregation, {
        now: 2500,
      });
      expect(step2.action).toBe("evolved");
      expect(step2.aggregation?.category).toBe("mixed");
      expect(step2.aggregation?.mood).toBe("heavy");
      expect(step2.aggregation?.symptoms).toEqual(["headache"]);
      expect(step2.copy?.message).toBe(
        "Noticing a heavy mood and headache on your check-in today. Holding space for you. 🌸",
      );
      // Correction 3: mood + symptoms derives talk_it_through
      expect(step2.copy?.actionLabel).toBe("Talk it through with Bloom");
      expect(step2.copy?.actionId).toBe("talk_it_through");
    });

    it("Correction 3: hydration + symptoms derives talk_it_through", () => {
      const hydrationEvent: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 8,
      };
      const step1 = processBloomEventWithAggregation(hydrationEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");
      // Hydration alone has NO action
      expect(step1.copy?.actionLabel).toBeUndefined();

      const crampsEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 2500,
        symptoms: ["cramps"],
      };
      const step2 = processBloomEventWithAggregation(crampsEvent, step1.aggregation, { now: 2500 });
      expect(step2.action).toBe("evolved");
      expect(step2.copy?.actionLabel).toBe("Talk it through with Bloom");
      expect(step2.copy?.actionId).toBe("talk_it_through");
    });

    it("Correction 3: hydration + vulnerable mood derives stay_with_it", () => {
      const hydrationEvent: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 8,
      };
      const step1 = processBloomEventWithAggregation(hydrationEvent, null, { now: 1000 });

      const moodEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 2500,
        mood: "tender",
      };
      const step2 = processBloomEventWithAggregation(moodEvent, step1.aggregation, { now: 2500 });
      expect(step2.action).toBe("evolved");
      expect(step2.copy?.actionLabel).toBe("Stay with it");
      expect(step2.copy?.actionId).toBe("stay_with_it");
    });
  });

  /* ── 8. Level Escalation ── */
  describe("Level Escalation", () => {
    it("escalates level to nudge when a nudge event merges into a micro aggregation", () => {
      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };
      const step1 = processBloomEventWithAggregation(headacheEvent, null, { now: 1000 });
      expect(step1.aggregation?.level).toBe("micro");

      const periodStartEvent: PeriodStartedEvent = {
        type: "period_started",
        timestamp: 2500,
        dateKey: "2026-9-17",
      };

      const step2 = processBloomEventWithAggregation(periodStartEvent, step1.aggregation, {
        now: 2500,
      });
      expect(step2.action).toBe("evolved");
      expect(step2.aggregation?.level).toBe("nudge");
    });
  });

  /* ── 9. Cramps + Headache In-Place Evolution Lifecycle ── */
  describe("Cramps then Headache Aggregation & In-Place Visible Evolution Lifecycle", () => {
    it("preserves active intervention decision and updates copy in place when headache merges into cramps", () => {
      // Step 1: User logs cramps at t = 1000 -> Aggregation A is created and displayed
      const crampsEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["cramps"],
      };

      const step1 = processBloomEventWithAggregation(crampsEvent, null, { now: 1000 });
      expect(step1.action).toBe("created");
      expect(step1.aggregation).not.toBeNull();
      expect(step1.aggregation!.symptoms).toEqual(["cramps"]);
      expect(step1.decision.shouldIntervene).toBe(true);
      expect(step1.decision.level).toBe("micro");
      expect(step1.aggregatedDecision?.shouldIntervene).toBe(true);
      expect(step1.aggregatedDecision?.level).toBe("micro");
      expect(step1.copy?.message).toBe(
        "Cramps noted. I hope today feels a little kinder to you. 🌸",
      );

      const aggregationId = step1.aggregation!.id;

      // Step 2: User logs headache while cramps Bloom is visible (t = 2500, within 10s burst window)
      const headacheEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 2500,
        symptoms: ["headache"],
      };

      const step2 = processBloomEventWithAggregation(headacheEvent, step1.aggregation, {
        now: 2500,
      });
      expect(step2.action).toBe("evolved");
      expect(step2.aggregation).not.toBeNull();
      // ID MUST be preserved so React / Framer Motion key remains stable
      expect(step2.aggregation!.id).toBe(aggregationId);
      expect(step2.aggregation!.symptoms).toEqual(["cramps", "headache"]);

      // Invariant 1: 1F-B decision for the incoming event remains suppressed (anti-spam intact!)
      expect(step2.decision.shouldIntervene).toBe(false);
      expect(step2.decision.level).toBe("none");
      expect(step2.decision.reason).toBe("burst_suppressed");

      // Invariant 2: Aggregated decision for the active moment MUST have shouldIntervene: true
      // so the visible Bloom remains active and does NOT disappear
      expect(step2.aggregatedDecision).not.toBeNull();
      expect(step2.aggregatedDecision!.shouldIntervene).toBe(true);
      expect(step2.aggregatedDecision!.level).toBe("micro");

      // Invariant 3: The copy updates to the merged copy and provides talk_it_through action
      expect(step2.copy?.message).toBe(
        "I'm noticing a few things today. 🌸\nCramps and headache are on your check-in. I'm here if you want to talk.",
      );
      expect(step2.copy?.actionLabel).toBe("Talk it through with Bloom");
      expect(step2.copy?.actionId).toBe("talk_it_through");

      // Step 3: User logs a third symptom (bloating) at t = 4000 -> continues updating same active Bloom
      const bloatingEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 4000,
        symptoms: ["bloating"],
      };

      const step3 = processBloomEventWithAggregation(bloatingEvent, step2.aggregation, {
        now: 4000,
      });
      expect(step3.action).toBe("evolved");
      expect(step3.aggregation!.id).toBe(aggregationId);
      expect(step3.aggregation!.symptoms).toEqual(["cramps", "headache", "bloating"]);
      expect(step3.aggregatedDecision!.shouldIntervene).toBe(true);
      expect(step3.copy?.message).toBe(
        "I'm noticing a few things today. 🌸\nCramps, headache, and bloating are on your check-in. I'm here if you want to talk.",
      );
      expect(step3.copy?.actionLabel).toBe("Talk it through with Bloom");
      expect(step3.copy?.actionId).toBe("talk_it_through");

      // Step 4: When aggregation is no longer active (null, e.g. after dismissal),
      // an event during burst window (t = 5000) does NOT create a Bloom
      const step4 = processBloomEventWithAggregation(
        { type: "symptom_logged", timestamp: 5000, symptoms: ["nausea"] },
        null,
        { now: 5000 },
      );
      expect(step4.action).toBe("ignored");
      expect(step4.aggregation).toBeNull();
      expect(step4.aggregatedDecision).toBeNull();
      expect(step4.decision.shouldIntervene).toBe(false);

      // Step 5: After category cooldown expires (t = 150_000 > 120s category cooldown),
      // a genuinely new event creates a brand new aggregation according to 1F-B rules
      const step5 = processBloomEventWithAggregation(
        { type: "symptom_logged", timestamp: 150_000, symptoms: ["fatigue"] },
        null,
        { now: 150_000 },
      );
      expect(step5.action).toBe("created");
      expect(step5.aggregation).not.toBeNull();
      expect(step5.aggregation!.id).not.toBe(aggregationId);
      expect(step5.aggregatedDecision!.shouldIntervene).toBe(true);
      expect(step5.copy?.message).toBe(
        "Fatigue noted. Be mindful of what your body is asking for today. 🌸",
      );
    });
  });
});
