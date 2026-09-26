import { describe, it, expect, beforeEach } from "bun:test";
import {
  createAmbientAggregation,
  canMergeIntoAggregation,
  mergeIntoAggregation,
  getAggregatedBloomCopy,
  getAggregatedBloomDecision,
  processBloomEventWithAggregation,
  formatSymptomList,
  DEFAULT_CHECKIN_SESSION_MS,
  DEFAULT_AGGREGATION_WINDOW_MS,
  type AmbientAggregation,
} from "./aggregation";
import {
  resetInterventionEngine,
  DEFAULT_CATEGORY_COOLDOWN_MS,
  type BloomInterventionDecision,
} from "./intervention";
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
      expect(step5.copy?.message).toBe("Fatigue noted. Be gentle with yourself today. 🌸");
    });
  });

  /* ── Milestone N8E — Aggregation & Cooldown Refinements ── */
  describe("Milestone N8E — Aggregation & Cooldown Refinements", () => {
    /* A. 12-second check-in session */
    describe("A. 12-Second Check-in Session", () => {
      it("starts session at t=0, joins session at t=8s, and starts a new evaluation cycle after t=12s", () => {
        // Event at t=0 starts session
        const event1: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 0,
          symptoms: ["cramps"],
        };
        const step1 = processBloomEventWithAggregation(event1, null, { now: 0 });
        expect(step1.action).toBe("created");
        expect(step1.aggregation).not.toBeNull();
        expect(step1.aggregation!.createdAt).toBe(0);
        expect(step1.aggregation!.symptoms).toEqual(["cramps"]);
        const sessionId = step1.aggregation!.id;

        // Event at t=8s joins session
        const event2: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 8000,
          mood: "heavy",
        };
        const step2 = processBloomEventWithAggregation(event2, step1.aggregation, { now: 8000 });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation!.id).toBe(sessionId);
        expect(step2.aggregation!.createdAt).toBe(0);
        expect(step2.aggregation!.symptoms).toEqual(["cramps"]);
        expect(step2.aggregation!.mood).toBe("heavy");

        // Event after t=12s starts a new evaluation cycle
        const event3: HydrationLoggedEvent = {
          type: "hydration_logged",
          timestamp: 14_000,
          glasses: 8,
        };
        const step3 = processBloomEventWithAggregation(event3, step2.aggregation, { now: 14_000 });
        expect(step3.action).toBe("created");
        expect(step3.aggregation!.id).not.toBe(sessionId);
        expect(step3.aggregation!.createdAt).toBe(14_000);
        expect(step3.aggregation!.glasses).toBe(8);
      });
    });

    /* B. Cross-domain preservation */
    describe("B. Cross-Domain Preservation", () => {
      it("symptom at t=0 -> mood at t=20s is NOT globally suppressed", () => {
        const symptomEvent: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 0,
          symptoms: ["cramps"],
        };
        const step1 = processBloomEventWithAggregation(symptomEvent, null, { now: 0 });
        expect(step1.action).toBe("created");

        const moodEvent: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 20_000,
          mood: "low",
        };
        // After 12s session expired, mood receives independent evaluation without global cooldown suppression
        const step2 = processBloomEventWithAggregation(moodEvent, step1.aggregation, {
          now: 20_000,
        });
        expect(step2.action).toBe("created");
        expect(step2.decision.shouldIntervene).toBe(true);
        expect(step2.decision.category).toBe("mood_presence");
        expect(step2.aggregation?.mood).toBe("low");
      });

      it("mood at t=0 -> hydration at t=15s is NOT globally suppressed", () => {
        const moodEvent: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 0,
          mood: "tender",
        };
        const step1 = processBloomEventWithAggregation(moodEvent, null, { now: 0 });
        expect(step1.action).toBe("created");

        const hydrationEvent: HydrationLoggedEvent = {
          type: "hydration_logged",
          timestamp: 15_000,
          glasses: 8,
        };
        const step2 = processBloomEventWithAggregation(hydrationEvent, step1.aggregation, {
          now: 15_000,
        });
        expect(step2.action).toBe("created");
        expect(step2.decision.shouldIntervene).toBe(true);
        expect(step2.decision.category).toBe("wellness_milestone");
        expect(step2.aggregation?.glasses).toBe(8);
      });

      it("hydration at t=0 -> symptom at t=8s can aggregate", () => {
        const hydrationEvent: HydrationLoggedEvent = {
          type: "hydration_logged",
          timestamp: 0,
          glasses: 8,
        };
        const step1 = processBloomEventWithAggregation(hydrationEvent, null, { now: 0 });
        expect(step1.action).toBe("created");

        const symptomEvent: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 8000,
          symptoms: ["cramps"],
        };
        const step2 = processBloomEventWithAggregation(symptomEvent, step1.aggregation, {
          now: 8000,
        });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation?.glasses).toBe(8);
        expect(step2.aggregation?.symptoms).toEqual(["cramps"]);
        expect(step2.copy?.message).toBe(
          "Hydration logged and cramps noted. Take gentle care today. 🌸",
        );
        expect(step2.copy?.actionLabel).toBe("Talk it through with Bloom");
      });
    });

    /* C. Same-domain cooldown */
    describe("C. Same-Domain Cooldown (30s)", () => {
      it("suppresses same category within 30s and allows same category after 30s", () => {
        const mood1: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 0,
          mood: "tender",
        };
        const step1 = processBloomEventWithAggregation(mood1, null, { now: 0 });
        expect(step1.action).toBe("created");

        // Same category at t=20s (outside 12s session, within 30s category cooldown)
        const mood2: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 20_000,
          mood: "low",
        };
        const step2 = processBloomEventWithAggregation(mood2, step1.aggregation, { now: 20_000 });
        expect(step2.action).toBe("ignored");
        expect(step2.decision.shouldIntervene).toBe(false);
        expect(step2.decision.reason).toBe("category_cooldown_active");

        // Same category after 30s cooldown (t=35s) is allowed
        const mood3: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 35_000,
          mood: "low",
        };
        const step3 = processBloomEventWithAggregation(mood3, null, { now: 35_000 });
        expect(step3.action).toBe("created");
        expect(step3.decision.shouldIntervene).toBe(true);
        expect(step3.decision.category).toBe("mood_presence");
      });
    });

    /* D. 3-domain aggregation */
    describe("D. Three-Domain Aggregation (Mood + Symptom + Hydration)", () => {
      it("preserves all three pieces of domain information: radiant + cramps + hydration milestone", () => {
        // 1. Radiant mood logged at t=0
        const moodEvent: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 0,
          mood: "radiant",
        };
        const step1 = processBloomEventWithAggregation(moodEvent, null, { now: 0 });
        expect(step1.action).toBe("created");
        expect(step1.aggregation?.mood).toBe("radiant");

        // 2. Cramps logged at t=3000 (within 12s session)
        const symptomEvent: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 3000,
          symptoms: ["cramps"],
        };
        const step2 = processBloomEventWithAggregation(symptomEvent, step1.aggregation, {
          now: 3000,
        });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation?.mood).toBe("radiant");
        expect(step2.aggregation?.symptoms).toEqual(["cramps"]);

        // 3. Hydration milestone (8 glasses) logged at t=6000 (within 12s session)
        const hydrationEvent: HydrationLoggedEvent = {
          type: "hydration_logged",
          timestamp: 6000,
          glasses: 8,
        };
        const step3 = processBloomEventWithAggregation(hydrationEvent, step2.aggregation, {
          now: 6000,
        });
        expect(step3.action).toBe("evolved");

        // Verify all three domains survive together in aggregation state
        expect(step3.aggregation?.mood).toBe("radiant");
        expect(step3.aggregation?.symptoms).toEqual(["cramps"]);
        expect(step3.aggregation?.glasses).toBe(8);

        // Verify deterministic non-clinical copy mentions all three domains
        expect(step3.copy?.message).toBe(
          "Hydration logged, a radiant mood, and cramps on your check-in today. Holding space for you. 🌸",
        );
        // Valid vulnerable state (cramps) independently provides CTA
        expect(step3.copy?.actionLabel).toBe("Talk it through with Bloom");
        expect(step3.copy?.actionId).toBe("talk_it_through");
      });
    });

    /* E. Positive-state aggregation CTA safety */
    describe("E. Positive-State Aggregation CTA Safety", () => {
      it("joyful + grateful -> gentle acknowledgment with strictly NO CTA", () => {
        const joyfulEvent: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 0,
          symptoms: ["joyful"],
        };
        const step1 = processBloomEventWithAggregation(joyfulEvent, null, { now: 0 });
        expect(step1.action).toBe("created");
        expect(step1.copy?.actionLabel).toBeUndefined();

        const gratefulEvent: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 2000,
          symptoms: ["grateful"],
        };
        const step2 = processBloomEventWithAggregation(gratefulEvent, step1.aggregation, {
          now: 2000,
        });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation?.symptoms).toEqual(["joyful", "grateful"]);
        expect(step2.copy?.message).toBe(
          "Joyful and grateful noted on your check-in. Glad there's some lightness with you today. 🌸",
        );
        // Positive-state CTA safety: strictly NO CTA
        expect(step2.copy?.actionLabel).toBeUndefined();
        expect(step2.copy?.actionId).toBeUndefined();
      });

      it("radiant + blooming -> gentle acknowledgment with strictly NO CTA", () => {
        const radiantEvent: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 0,
          mood: "radiant",
        };
        const step1 = processBloomEventWithAggregation(radiantEvent, null, { now: 0 });
        expect(step1.action).toBe("created");
        expect(step1.copy?.actionLabel).toBeUndefined();

        const bloomingEvent: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 2000,
          mood: "blooming",
        };
        const step2 = processBloomEventWithAggregation(bloomingEvent, step1.aggregation, {
          now: 2000,
        });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation?.mood).toBe("blooming");
        expect(step2.copy?.actionLabel).toBeUndefined();
        expect(step2.copy?.actionId).toBeUndefined();
      });

      it("positive mood + hydration -> strictly NO vulnerable CTA", () => {
        const radiantEvent: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 0,
          mood: "radiant",
        };
        const step1 = processBloomEventWithAggregation(radiantEvent, null, { now: 0 });
        expect(step1.action).toBe("created");

        const hydrationEvent: HydrationLoggedEvent = {
          type: "hydration_logged",
          timestamp: 2000,
          glasses: 8,
        };
        const step2 = processBloomEventWithAggregation(hydrationEvent, step1.aggregation, {
          now: 2000,
        });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation?.mood).toBe("radiant");
        expect(step2.aggregation?.glasses).toBe(8);
        expect(step2.copy?.message).toBe(
          "Hydration logged alongside a radiant mood. Glad you're feeling that brightness today. 🌸",
        );
        // Strictly NO vulnerable CTA
        expect(step2.copy?.actionLabel).toBeUndefined();
        expect(step2.copy?.actionId).toBeUndefined();
      });
    });

    /* F. Dismissal continuity */
    describe("F. Dismissal Continuity (Session State Survives UI Dismissal)", () => {
      it("preserves check-in session when visual UI is dismissed, allowing aggregation within 12s", () => {
        // t=0: cramps logged -> session starts, Ambient Bloom appears
        const event1: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 0,
          symptoms: ["cramps"],
        };
        const step1 = processBloomEventWithAggregation(event1, null, { now: 0 });
        expect(step1.action).toBe("created");
        const sessionAggregation = step1.aggregation;

        // t=2s: user dismisses visual popup
        // The visual card disappears, but sessionAggregation remains active in-memory
        let visualMounted = false;
        expect(visualMounted).toBe(false);

        // t=5s: heavy mood logged within 12s session
        const event2: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 5000,
          mood: "heavy",
        };
        const step2 = processBloomEventWithAggregation(event2, sessionAggregation, { now: 5000 });
        expect(step2.action).toBe("evolved");
        expect(step2.aggregation?.symptoms).toEqual(["cramps"]);
        expect(step2.aggregation?.mood).toBe("heavy");
        expect(step2.copy?.message).toBe(
          "Noticing a heavy mood and cramps on your check-in today. Holding space for you. 🌸",
        );
        expect(step2.copy?.actionLabel).toBe("Talk it through with Bloom");

        // Evolved aggregation can now mount and be shown again
        visualMounted = true;
        expect(visualMounted).toBe(true);
      });
    });
  });
});
