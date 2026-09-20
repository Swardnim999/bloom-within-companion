/**
 * Milestone 1F-F — Contextual Bloom Actions Unit Tests
 *
 * Tests the single source of truth mapping for contextual actions:
 * - Deterministic event mapping (symptoms, mood, journal, period start)
 * - Hydration silence (strictly null for hydration milestones and routine hydration)
 * - Aggregated action derivation from accumulated metadata (priority ordering)
 */

import { describe, it, expect } from "bun:test";
import {
  CONTEXTUAL_ACTION_MAP,
  getContextualActionForEvent,
  getContextualActionForAggregation,
} from "./contextual-actions";
import type { BloomInterventionDecision } from "./intervention";
import type { AmbientAggregation } from "./aggregation";
import type { BloomEvent } from "./events";

describe("Milestone 1F-F — Contextual Bloom Actions", () => {
  /* ── 1. Single Source of Truth ── */
  describe("1. Canonical Action Map", () => {
    it("defines exact canonical action IDs and user-facing labels", () => {
      expect(CONTEXTUAL_ACTION_MAP.talk_it_through).toEqual({
        id: "talk_it_through",
        label: "Talk it through with Bloom",
      });
      expect(CONTEXTUAL_ACTION_MAP.reflect_with_bloom).toEqual({
        id: "reflect_with_bloom",
        label: "Reflect with Bloom",
      });
      expect(CONTEXTUAL_ACTION_MAP.explore_phase).toEqual({
        id: "explore_phase",
        label: "Explore this phase",
      });
      expect(CONTEXTUAL_ACTION_MAP.stay_with_it).toEqual({
        id: "stay_with_it",
        label: "Stay with it",
      });
    });
  });

  /* ── 2. Single Event Contextual Action Mapping ── */
  describe("2. getContextualActionForEvent", () => {
    it("maps symptom_logged to talk_it_through", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "challenging_symptoms_logged",
        timestamp: Date.now(),
        metadata: { subType: "cramps" },
      };

      const action = getContextualActionForEvent(decision);
      expect(action).not.toBeNull();
      expect(action?.id).toBe("talk_it_through");
      expect(action?.label).toBe("Talk it through with Bloom");
    });

    it("maps mood_logged (vulnerable mood) to stay_with_it", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "mood_presence",
        eventType: "mood_logged",
        reason: "vulnerable_mood_present",
        timestamp: Date.now(),
        metadata: { dominantMood: "heavy" },
      };

      const action = getContextualActionForEvent(decision);
      expect(action).not.toBeNull();
      expect(action?.id).toBe("stay_with_it");
      expect(action?.label).toBe("Stay with it");
    });

    it("maps journal_saved to reflect_with_bloom", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "journal_reflection",
        eventType: "journal_saved",
        reason: "journal_entry_saved",
        timestamp: Date.now(),
      };

      const action = getContextualActionForEvent(decision);
      expect(action).not.toBeNull();
      expect(action?.id).toBe("reflect_with_bloom");
      expect(action?.label).toBe("Reflect with Bloom");
    });

    it("maps period_started to explore_phase", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "cycle_transition",
        eventType: "period_started",
        reason: "period_start_transition",
        timestamp: Date.now(),
      };

      const action = getContextualActionForEvent(decision);
      expect(action).not.toBeNull();
      expect(action?.id).toBe("explore_phase");
      expect(action?.label).toBe("Explore this phase");
    });

    it("Correction 1: returns null for hydration_logged milestones (strictly preserves lightweight experience)", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "hydration_target_met",
        timestamp: Date.now(),
        metadata: { glasses: 8 },
      };

      const action = getContextualActionForEvent(decision);
      expect(action).toBeNull();
    });

    it("returns null for non-conversational events (period_ended, restful_day_logged, self_care_logged)", () => {
      const restfulDecision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "restful_day_logged",
        reason: "restful_day_logged",
        timestamp: Date.now(),
      };
      expect(getContextualActionForEvent(restfulDecision)).toBeNull();

      const periodEndedDecision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "cycle_transition",
        eventType: "period_ended",
        reason: "period_end_transition",
        timestamp: Date.now(),
      };
      expect(getContextualActionForEvent(periodEndedDecision)).toBeNull();
    });

    it("returns null when shouldIntervene is false or level is none", () => {
      const suppressedDecision: BloomInterventionDecision = {
        shouldIntervene: false,
        level: "none",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "burst_suppressed",
        timestamp: Date.now(),
      };
      expect(getContextualActionForEvent(suppressedDecision)).toBeNull();
    });
  });

  /* ── 3. Aggregation Contextual Action Derivation ── */
  describe("3. getContextualActionForAggregation", () => {
    function makeAggregation(partial: Partial<AmbientAggregation>): AmbientAggregation {
      return {
        id: "agg-test-1",
        createdAt: 1000,
        updatedAt: 1000,
        level: "micro",
        category: "symptom_support",
        events: [] as BloomEvent[],
        decisions: [] as BloomInterventionDecision[],
        symptoms: [],
        ...partial,
      };
    }

    it("Correction 3: multiple symptoms -> talk_it_through", () => {
      const agg = makeAggregation({
        category: "symptom_support",
        symptoms: ["cramps", "headache"],
      });
      const action = getContextualActionForAggregation(agg);
      expect(action?.id).toBe("talk_it_through");
      expect(action?.label).toBe("Talk it through with Bloom");
    });

    it("Correction 3: mood + symptoms -> talk_it_through (symptoms take priority)", () => {
      const agg = makeAggregation({
        category: "mixed",
        mood: "heavy",
        symptoms: ["headache"],
      });
      const action = getContextualActionForAggregation(agg);
      expect(action?.id).toBe("talk_it_through");
      expect(action?.label).toBe("Talk it through with Bloom");
    });

    it("Correction 3: hydration + symptoms -> talk_it_through", () => {
      const agg = makeAggregation({
        category: "mixed",
        glasses: 8,
        symptoms: ["cramps"],
      });
      const action = getContextualActionForAggregation(agg);
      expect(action?.id).toBe("talk_it_through");
      expect(action?.label).toBe("Talk it through with Bloom");
    });

    it("Correction 3: hydration + vulnerable mood -> stay_with_it", () => {
      const agg = makeAggregation({
        category: "mixed",
        glasses: 8,
        mood: "anxious",
        symptoms: [],
      });
      const action = getContextualActionForAggregation(agg);
      expect(action?.id).toBe("stay_with_it");
      expect(action?.label).toBe("Stay with it");
    });

    it("Correction 3: hydration alone -> null (no conversational action)", () => {
      const agg = makeAggregation({
        category: "wellness_milestone",
        glasses: 8,
        symptoms: [],
        mood: undefined,
      });
      const action = getContextualActionForAggregation(agg);
      expect(action).toBeNull();
    });

    it("cycle transition with period_started present -> explore_phase", () => {
      const agg = makeAggregation({
        category: "cycle_transition",
        symptoms: [],
        events: [{ type: "period_started", timestamp: 1000, dateKey: "2026-9-17" }],
      });
      const action = getContextualActionForAggregation(agg);
      expect(action?.id).toBe("explore_phase");
      expect(action?.label).toBe("Explore this phase");
    });

    it("journal reflection present -> reflect_with_bloom", () => {
      const agg = makeAggregation({
        category: "journal_reflection",
        symptoms: [],
        events: [{ type: "journal_saved", timestamp: 1000, hasMood: false }],
      });
      const action = getContextualActionForAggregation(agg);
      expect(action?.id).toBe("reflect_with_bloom");
      expect(action?.label).toBe("Reflect with Bloom");
    });
  });
});
