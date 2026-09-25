/**
 * Milestone N8C — Ambient Bloom Generalization: Decision Engine Policy Tests
 *
 * Exhaustive test suite validating the deterministic decision matrix:
 * - Physical symptoms: 8 active micro support ("talk_it_through")
 * - Silent physical: acne, cravings ("none")
 * - Emotional symptoms: 5 active micro support ("talk_it_through")
 * - Positive emotional: joyful, grateful (micro, no action)
 * - Silent emotional: hopeful ("none")
 * - Vulnerable moods: low, heavy, tender (micro, "stay_with_it")
 * - Positive moods: radiant, blooming (micro, no action)
 * - Equanimous moods: calm, reflective ("none")
 * - Normalization: aliases produce identical canonical decisions
 * - Regressions: cramps, headache, hydration, restful day, self-care
 * - Action tests: correct contextual action mapping vs action null
 * - Silence tests: explicit non-undefined "none" reasons
 */

import { describe, it, expect, beforeEach } from "bun:test";
import {
  processBloomEvent,
  resetInterventionEngine,
  type BloomInterventionDecision,
} from "./intervention";
import { getContextualActionForEvent } from "./contextual-actions";
import type {
  SymptomLoggedEvent,
  MoodLoggedEvent,
  HydrationLoggedEvent,
  RestfulDayLoggedEvent,
  SelfCareLoggedEvent,
} from "./events";

describe("Milestone N8C — Decision Engine Policy Generalization", () => {
  beforeEach(() => {
    resetInterventionEngine();
  });

  /* ─── A. Physical Symptoms (Active Micro Support) ─────────────────────── */
  describe("A. Active Physical Symptoms (Micro Support)", () => {
    const activePhysicalList = [
      "cramps",
      "headache",
      "lower back ache",
      "nausea",
      "fatigue",
      "tender breasts",
      "bloating",
      "dizziness",
    ];

    for (const symptom of activePhysicalList) {
      it(`1-8. ${symptom} produces micro symptom_support with talk_it_through action`, () => {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 1000,
          symptoms: [symptom],
          dateKey: "2026-09-26",
        };

        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);
        expect(decision.level).toBe("micro");
        expect(decision.category).toBe("symptom_support");
        expect(decision.reason).toBe("challenging_symptoms_logged");
        expect(decision.metadata?.subType).toBe(symptom);
        expect(decision.action).toBe("talk_it_through");

        // Action resolution compatibility
        const action = getContextualActionForEvent(decision);
        expect(action).not.toBeNull();
        expect(action?.id).toBe("talk_it_through");
        expect(action?.label).toBe("Talk it through with Bloom");
      });
    }
  });

  /* ─── B. Low-Acuity / Sensitive Physical Symptoms (Silent) ────────────── */
  describe("B. Sensitive Physical Symptoms (Silent)", () => {
    it("9. acne produces intentional none silence decision", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["acne"],
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.category).toBe("none");
      expect(decision.reason).toBe("sensitive_physical_symptom_silent");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });

    it("10. cravings produces intentional none silence decision", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["cravings"],
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.category).toBe("none");
      expect(decision.reason).toBe("sensitive_physical_symptom_silent");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });
  });

  /* ─── C. Emotional Symptoms (Active Micro Support) ─────────────────────── */
  describe("C. Active Emotional Symptoms (Micro Support)", () => {
    const activeEmotionalList = ["anxious", "overwhelmed", "tearful", "lonely", "irritable"];

    for (const symptom of activeEmotionalList) {
      it(`11-15. ${symptom} produces micro emotional_support with talk_it_through action`, () => {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 1000,
          symptoms: [symptom],
          dateKey: "2026-09-26",
        };

        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);
        expect(decision.level).toBe("micro");
        expect(decision.category).toBe("emotional_support");
        expect(decision.reason).toBe("vulnerable_emotional_symptom_logged");
        expect(decision.metadata?.subType).toBe(symptom);
        expect(decision.action).toBe("talk_it_through");

        // Action resolution compatibility
        const action = getContextualActionForEvent(decision);
        expect(action).not.toBeNull();
        expect(action?.id).toBe("talk_it_through");
        expect(action?.label).toBe("Talk it through with Bloom");
      });
    }
  });

  /* ─── D. Positive Emotional Symptoms (Micro, No Action) ───────────────── */
  describe("D. Positive Emotional Symptoms (Quiet Acknowledgment)", () => {
    it("16. joyful produces micro positive_acknowledgment with NO Companion action", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["joyful"],
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("positive_acknowledgment");
      expect(decision.reason).toBe("positive_emotional_symptom_logged");
      expect(decision.metadata?.subType).toBe("joyful");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });

    it("17. grateful produces micro positive_acknowledgment with NO Companion action", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["grateful"],
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("positive_acknowledgment");
      expect(decision.reason).toBe("positive_emotional_symptom_logged");
      expect(decision.metadata?.subType).toBe("grateful");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });
  });

  /* ─── E. Silent Emotional Symptoms ────────────────────────────────────── */
  describe("E. Silent Emotional Symptoms", () => {
    it("18. hopeful produces intentional none silence decision", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["hopeful"],
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.category).toBe("none");
      expect(decision.reason).toBe("silent_emotional_symptom");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });
  });

  /* ─── F. Mood Keys (Vulnerable Moods) ─────────────────────────────────── */
  describe("F. Vulnerable Moods (Micro Presence)", () => {
    const vulnerableMoods = ["low", "heavy", "tender"];

    for (const mood of vulnerableMoods) {
      it(`19-21. mood ${mood} produces micro mood_presence with stay_with_it action`, () => {
        const event: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: 1000,
          mood,
          dateKey: "2026-09-26",
        };

        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);
        expect(decision.level).toBe("micro");
        expect(decision.category).toBe("mood_presence");
        expect(decision.reason).toBe("vulnerable_mood_logged");
        expect(decision.metadata?.dominantMood).toBe(mood);
        expect(decision.action).toBe("stay_with_it");

        // Action resolution compatibility
        const action = getContextualActionForEvent(decision);
        expect(action).not.toBeNull();
        expect(action?.id).toBe("stay_with_it");
        expect(action?.label).toBe("Stay with it");
      });
    }
  });

  /* ─── G. Positive Moods (Micro, No Action) ────────────────────────────── */
  describe("G. Positive Moods (Quiet Acknowledgment)", () => {
    it("22. radiant produces micro positive_acknowledgment with NO Companion action", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "radiant",
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("positive_acknowledgment");
      expect(decision.reason).toBe("positive_mood_logged");
      expect(decision.metadata?.dominantMood).toBe("radiant");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });

    it("23. blooming produces micro positive_acknowledgment with NO Companion action", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "blooming",
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("positive_acknowledgment");
      expect(decision.reason).toBe("positive_mood_logged");
      expect(decision.metadata?.dominantMood).toBe("blooming");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });
  });

  /* ─── H. Equanimous Moods (Silent) ────────────────────────────────────── */
  describe("H. Equanimous Moods (Silent)", () => {
    it("24. calm produces intentional none silence decision", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "calm",
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.category).toBe("none");
      expect(decision.reason).toBe("equanimous_mood_silent");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });

    it("25. reflective produces intentional none silence decision", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "reflective",
        dateKey: "2026-09-26",
      };

      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");
      expect(decision.category).toBe("none");
      expect(decision.reason).toBe("equanimous_mood_silent");
      expect(decision.action).toBeNull();
      expect(getContextualActionForEvent(decision)).toBeNull();
    });
  });

  /* ─── Normalization: Aliases produce canonical decision ──────────────── */
  describe("Normalization & Alias Consistency", () => {
    it("26-28. backache, lower back pain, back pain produce identical decision to lower back ache", () => {
      const canonicalEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["lower back ache"],
        dateKey: "2026-09-26",
      };
      const canonicalDecision = processBloomEvent(canonicalEvent, { ignoreCooldowns: true });

      const aliases = ["backache", "lower back pain", "back pain"];
      for (const alias of aliases) {
        const aliasEvent: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 1000,
          symptoms: [alias],
          dateKey: "2026-09-26",
        };
        const aliasDecision = processBloomEvent(aliasEvent, { ignoreCooldowns: true });

        expect(aliasDecision.shouldIntervene).toBe(canonicalDecision.shouldIntervene);
        expect(aliasDecision.level).toBe(canonicalDecision.level);
        expect(aliasDecision.category).toBe(canonicalDecision.category);
        expect(aliasDecision.reason).toBe(canonicalDecision.reason);
        expect(aliasDecision.action).toBe(canonicalDecision.action);
        expect(aliasDecision.metadata?.subType).toBe("lower back ache");
      }
    });
  });

  /* ─── Regressions: Existing Behaviors Preserved ───────────────────────── */
  describe("Regression Protection", () => {
    it("29. existing cramps behavior remains unchanged", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["cramps"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("symptom_support");
      expect(decision.metadata?.subType).toBe("cramps");
      expect(decision.action).toBe("talk_it_through");
    });

    it("30. existing headache behavior remains unchanged", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["headache"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("symptom_support");
      expect(decision.metadata?.subType).toBe("headache");
      expect(decision.action).toBe("talk_it_through");
    });

    it("31. existing vulnerable mood behavior remains unchanged", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "heavy",
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.category).toBe("mood_presence");
      expect(decision.action).toBe("stay_with_it");
    });

    it("32. existing hydration milestone behavior remains unchanged", () => {
      // 8 glasses -> milestone micro
      const milestone: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 1000,
        glasses: 8,
      };
      const milestoneDecision = processBloomEvent(milestone, { ignoreCooldowns: true });
      expect(milestoneDecision.shouldIntervene).toBe(true);
      expect(milestoneDecision.level).toBe("micro");
      expect(milestoneDecision.category).toBe("wellness_milestone");
      expect(milestoneDecision.action).toBeNull();

      // 2 glasses -> routine silence
      const routine: HydrationLoggedEvent = {
        type: "hydration_logged",
        timestamp: 2000,
        glasses: 2,
      };
      const routineDecision = processBloomEvent(routine, { ignoreCooldowns: true });
      expect(routineDecision.shouldIntervene).toBe(false);
      expect(routineDecision.level).toBe("none");
      expect(routineDecision.reason).toBe("routine_hydration_silent");
    });

    it("33. existing wellness behavior remains unchanged (self-care silent, restful day micro)", () => {
      // self-care activity -> silent
      const selfCare: SelfCareLoggedEvent = {
        type: "self_care_logged",
        timestamp: 1000,
        activities: ["warm bath"],
      };
      const selfCareDecision = processBloomEvent(selfCare, { ignoreCooldowns: true });
      expect(selfCareDecision.shouldIntervene).toBe(false);
      expect(selfCareDecision.level).toBe("none");
      expect(selfCareDecision.reason).toBe("self_care_silent");

      // restful day -> micro
      const restful: RestfulDayLoggedEvent = {
        type: "restful_day_logged",
        timestamp: 2000,
      };
      const restfulDecision = processBloomEvent(restful, { ignoreCooldowns: true });
      expect(restfulDecision.shouldIntervene).toBe(true);
      expect(restfulDecision.level).toBe("micro");
      expect(restfulDecision.category).toBe("wellness_milestone");
      expect(restfulDecision.reason).toBe("restful_day_achieved");
    });
  });

  /* ─── Action Tests ────────────────────────────────────────────────────── */
  describe("Action Compatibility Tests", () => {
    it("34. active physical symptom produces talk_it_through-compatible decision", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["nausea"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.action).toBe("talk_it_through");
      expect(getContextualActionForEvent(decision)?.id).toBe("talk_it_through");
    });

    it("35. active emotional symptom produces talk_it_through-compatible decision", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["anxious"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.action).toBe("talk_it_through");
      expect(getContextualActionForEvent(decision)?.id).toBe("talk_it_through");
    });

    it("36. vulnerable mood produces stay_with_it-compatible decision", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 1000,
        mood: "tender",
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.action).toBe("stay_with_it");
      expect(getContextualActionForEvent(decision)?.id).toBe("stay_with_it");
    });

    it("37. positive states have NO Companion action", () => {
      // Positive emotional symptom
      const joyfulEvent: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: 1000,
        symptoms: ["joyful"],
      };
      const joyfulDecision = processBloomEvent(joyfulEvent, { ignoreCooldowns: true });
      expect(joyfulDecision.action).toBeNull();
      expect(getContextualActionForEvent(joyfulDecision)).toBeNull();

      // Positive mood
      const radiantEvent: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: 2000,
        mood: "radiant",
      };
      const radiantDecision = processBloomEvent(radiantEvent, { ignoreCooldowns: true });
      expect(radiantDecision.action).toBeNull();
      expect(getContextualActionForEvent(radiantDecision)).toBeNull();
    });
  });

  /* ─── Silence Tests ───────────────────────────────────────────────────── */
  describe("Silence Tests", () => {
    it("38. silent events must explicitly return intentional 'none' decisions with defined reason", () => {
      const silentCases = [
        {
          event: {
            type: "symptom_logged",
            timestamp: 1000,
            symptoms: ["acne"],
          } as SymptomLoggedEvent,
          expectedReason: "sensitive_physical_symptom_silent",
        },
        {
          event: {
            type: "symptom_logged",
            timestamp: 1000,
            symptoms: ["cravings"],
          } as SymptomLoggedEvent,
          expectedReason: "sensitive_physical_symptom_silent",
        },
        {
          event: {
            type: "symptom_logged",
            timestamp: 1000,
            symptoms: ["hopeful"],
          } as SymptomLoggedEvent,
          expectedReason: "silent_emotional_symptom",
        },
        {
          event: { type: "mood_logged", timestamp: 1000, mood: "calm" } as MoodLoggedEvent,
          expectedReason: "equanimous_mood_silent",
        },
        {
          event: { type: "mood_logged", timestamp: 1000, mood: "reflective" } as MoodLoggedEvent,
          expectedReason: "equanimous_mood_silent",
        },
        {
          event: { type: "symptom_logged", timestamp: 1000, symptoms: [] } as SymptomLoggedEvent,
          expectedReason: "empty_symptoms_silent",
        },
        {
          event: {
            type: "symptom_logged",
            timestamp: 1000,
            symptoms: ["random unknown"],
          } as SymptomLoggedEvent,
          expectedReason: "mild_symptoms_silent",
        },
      ];

      for (const { event, expectedReason } of silentCases) {
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(false);
        expect(decision.level).toBe("none");
        expect(decision.category).toBe("none");
        expect(decision.reason).toBe(expectedReason);
        expect(decision.reason).not.toBeUndefined();
        expect(decision.action).toBeNull();
      }
    });
  });
});
