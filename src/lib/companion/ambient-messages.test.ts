/**
 * Milestone 1F-D — Ambient Bloom Contextual Micro-Responses Tests
 *
 * Comprehensive tests for deterministic, non-AI copy generation across all
 * supported Ambient Bloom event types.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  getAmbientBloomCopy,
  getHydrationCallerMessage,
  getMoodCallerMessage,
  getSymptomCallerMessage,
  getRestfulDayCallerMessage,
  getPeriodStartedCallerCopy,
  getPeriodEndedCallerCopy,
  getJournalCallerCopy,
} from "./ambient-messages";
import {
  processBloomEvent,
  resetInterventionEngine,
  type BloomInterventionDecision,
} from "./intervention";
import {
  clearBloomEventListeners,
  emitHydrationLogged,
  emitMoodLogged,
  emitSymptomLogged,
  emitSelfCareLogged,
  emitRestfulDayLogged,
  emitJournalSaved,
  emitPeriodStarted,
  emitPeriodEnded,
  type BloomEvent,
} from "./events";

describe("Milestone 1F-D — Contextual Micro-Responses", () => {
  beforeEach(() => {
    clearBloomEventListeners();
    resetInterventionEngine();
  });

  afterEach(() => {
    clearBloomEventListeners();
    resetInterventionEngine();
  });

  /* ── A. Hydration Copy ── */

  describe("A. Hydration Copy", () => {
    it("generates approved Bloom-native copy for milestone hydration levels", () => {
      expect(getHydrationCallerMessage(6)).toBe("Six glasses today. Nice going. 💧");
      expect(getHydrationCallerMessage(8)).toBe(
        "Eight glasses today 💧 A little more if you're up for it.",
      );
      expect(getHydrationCallerMessage(10)).toBe(
        "Ten glasses today. Nice work staying on top of your water. 💧",
      );
    });

    it("generates safe fallback copy for other hydration counts", () => {
      expect(getHydrationCallerMessage(12)).toBe("12 glasses today. Nice going. 💧");
    });

    it("does not imply universal medical sufficiency in hydration copy", () => {
      const msgs = [
        getHydrationCallerMessage(6),
        getHydrationCallerMessage(8),
        getHydrationCallerMessage(10),
      ];
      for (const m of msgs) {
        expect(m).not.toContain("sufficient");
        expect(m).not.toContain("prescribed");
        expect(m).not.toContain("required");
        expect(m).not.toContain("doctor");
      }
    });

    it("generates hydration copy via getAmbientBloomCopy when milestone decision is received", () => {
      const event: BloomEvent = {
        type: "hydration_logged",
        timestamp: Date.now(),
        glasses: 8,
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).not.toBeNull();
      expect(copy?.message).toBe("Eight glasses today 💧 A little more if you're up for it.");
      expect(copy?.actionLabel).toBeUndefined();
      expect(copy?.actionId).toBeUndefined();
    });
  });

  /* ── B. Mood Copy ── */

  describe("B. Mood Copy", () => {
    it("generates distinct, empathetic copy for each vulnerable mood", () => {
      expect(getMoodCallerMessage("low")).toBe(
        "Looks like today feels a little heavy. I'm here if you want some company. 🌸",
      );
      expect(getMoodCallerMessage("tender")).toBe("A tender kind of day? Be kind to yourself. 🌸");
      expect(getMoodCallerMessage("anxious")).toBe(
        "Your mind may be carrying a little more today. You don't have to sort it all out at once. 🌸",
      );
      expect(getMoodCallerMessage("overwhelmed")).toBe(
        "That's a lot to be carrying. You can take this one moment at a time. 🌸",
      );
      expect(getMoodCallerMessage("heavy")).toBe(
        "Some days feel heavier than others. I'm here if you'd like to talk. 🌸",
      );
    });

    it("does not diagnose, mention cycles, or prescribe tea/blankets/rest in mood copy", () => {
      const moods = ["low", "tender", "anxious", "overwhelmed", "heavy"];
      for (const m of moods) {
        const copy = getMoodCallerMessage(m);
        expect(copy).not.toContain("cycle");
        expect(copy).not.toContain("period");
        expect(copy).not.toContain("tea");
        expect(copy).not.toContain("blanket");
        expect(copy).not.toContain("diagnos");
        expect(copy).not.toContain("rest");
      }
    });

    it("returns null copy for equanimous moods because silence policy suppresses them", () => {
      const event: BloomEvent = {
        type: "mood_logged",
        timestamp: Date.now(),
        mood: "calm",
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).toBeNull();
    });

    it("generates mood copy via getAmbientBloomCopy for vulnerable mood", () => {
      const event: BloomEvent = {
        type: "mood_logged",
        timestamp: Date.now(),
        mood: "tender",
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).not.toBeNull();
      expect(copy?.message).toBe("A tender kind of day? Be kind to yourself. 🌸");
      expect(copy?.actionLabel).toBe("Stay with it");
      expect(copy?.actionId).toBe("stay_with_it");
    });
  });

  /* ── C. Symptoms Copy ── */

  describe("C. Symptoms Copy", () => {
    it("distinguishes cramps and abdominal pain with separate, non-diagnostic acknowledgements", () => {
      const crampsCopy = getSymptomCallerMessage("cramps");
      const abdominalCopy = getSymptomCallerMessage("abdominal pain");

      expect(crampsCopy).toBe("Cramps noted. I hope today feels a little kinder to you. 🌸");
      expect(abdominalCopy).toBe("Abdominal pain noted. Take care of yourself today. 🌸");

      // Verify they are distinct
      expect(crampsCopy).not.toBe(abdominalCopy);

      // Verify no menstrual causation or treatment claims
      expect(abdominalCopy).not.toContain("cramps");
      expect(abdominalCopy).not.toContain("period");
      expect(abdominalCopy).not.toContain("cycle");
      expect(abdominalCopy).not.toContain("take medication");
      expect(abdominalCopy).not.toContain("cure");
    });

    it("acknowledges common challenging symptoms without diagnosis or medical treatment advice", () => {
      expect(getSymptomCallerMessage("headache")).toBe(
        "Headache noted. Take care of yourself today. 🌸",
      );
      expect(getSymptomCallerMessage("migraine")).toBe(
        "Migraine noted. Take care of yourself today. 🌸",
      );
      expect(getSymptomCallerMessage("fatigue")).toBe(
        "Fatigue noted. Be mindful of what your body is asking for today. 🌸",
      );
      expect(getSymptomCallerMessage("insomnia")).toBe(
        "Sleep wasn't easy. Go as gently as you need to today. 🌸",
      );
      expect(getSymptomCallerMessage("bloating")).toBe(
        "Bloating noted. Giving your body room to just be today. 🌸",
      );
      expect(getSymptomCallerMessage("backache")).toBe(
        "Backache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
      expect(getSymptomCallerMessage("brain fog")).toBe(
        "Brain fog noted. No rush on anything today. 🌸",
      );
      expect(getSymptomCallerMessage("joint pain")).toBe(
        "Joint pain noted. Honoring what your body needs right now. 🌸",
      );
    });

    it("acknowledges symptom clusters cleanly without diagnosis", () => {
      const clusterCopy = getSymptomCallerMessage("multiple", true);
      expect(clusterCopy).toBe("That's a lot to keep track of today. I've got the check-in. 🌸");
    });

    it("generates symptom copy via getAmbientBloomCopy when challenging symptom event is received", () => {
      const event: BloomEvent = {
        type: "symptom_logged",
        timestamp: Date.now(),
        symptoms: ["headache"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).not.toBeNull();
      expect(copy?.message).toBe("Headache noted. Take care of yourself today. 🌸");
      expect(copy?.actionLabel).toBe("Talk it through with Bloom");
      expect(copy?.actionId).toBe("talk_it_through");
    });

    it("returns null for mild/empty symptoms that 1F-B keeps silent", () => {
      const event: BloomEvent = {
        type: "symptom_logged",
        timestamp: Date.now(),
        symptoms: [],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).toBeNull();
    });
  });

  /* ── D. Self-Care / Wellness ── */

  describe("D. Self-Care / Wellness", () => {
    it("respects 1F-B policy: individual self_care_logged remains silent and yields null copy", () => {
      const event: BloomEvent = {
        type: "self_care_logged",
        timestamp: Date.now(),
        activities: ["warm bath", "reading"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).toBeNull();
    });
  });

  /* ── E. Restful Day ── */

  describe("E. Restful Day", () => {
    it("generates restful day copy without implying rest is medically required", () => {
      const copy = getRestfulDayCallerMessage();
      expect(copy).toBe("Another restful day in the books. 🌿");
      expect(copy).not.toContain("must");
      expect(copy).not.toContain("required");
    });

    it("generates restful day copy via getAmbientBloomCopy", () => {
      const event: BloomEvent = {
        type: "restful_day_logged",
        timestamp: Date.now(),
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).not.toBeNull();
      expect(copy?.message).toBe("Another restful day in the books. 🌿");
    });
  });

  /* ── F. Cycle Transitions (Period Started & Ended) ── */

  describe("F. Cycle Transitions", () => {
    it("period_started produces nudge copy with title, message, and actionLabel", () => {
      const copy = getPeriodStartedCallerCopy();
      expect(copy.title).toBe("A new cycle begins 🌸");
      expect(copy.message).toBe(
        "A fresh chapter of your cycle is starting. I'm here to help you notice what unfolds.",
      );
      expect(copy.actionLabel).toBe("Explore this phase");
      expect(copy.actionId).toBe("explore_phase");
      expect(copy.message).not.toContain("always");
      expect(copy.message).not.toContain("normal");
    });

    it("period_ended produces micro copy", () => {
      const copy = getPeriodEndedCallerCopy();
      expect(copy.message).toBe("Your period has come to an end. 🌸");
      expect(copy.title).toBeUndefined();
      expect(copy.actionLabel).toBeUndefined();
    });

    it("generates period_started nudge via getAmbientBloomCopy", () => {
      const event: BloomEvent = {
        type: "period_started",
        timestamp: Date.now(),
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("nudge");

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy?.title).toBe("A new cycle begins 🌸");
      expect(copy?.actionLabel).toBe("Explore this phase");
      expect(copy?.actionId).toBe("explore_phase");
    });

    it("generates period_ended micro via getAmbientBloomCopy", () => {
      const event: BloomEvent = {
        type: "period_ended",
        timestamp: Date.now(),
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy?.message).toBe("Your period has come to an end. 🌸");
      expect(copy?.title).toBeUndefined();
    });
  });

  /* ── G. Journal Saved & Privacy ── */

  describe("G. Journal Saved & Privacy", () => {
    it("provides content-blind micro acknowledgment without claiming to read entry", () => {
      const copy = getJournalCallerCopy("micro");
      expect(copy.message).toBe("You left something with yourself today. 🌸");
      expect(copy.actionLabel).toBe("Reflect with Bloom");
      expect(copy.actionId).toBe("reflect_with_bloom");

      // Critical privacy assertions:
      expect(copy.message).not.toContain("read");
      expect(copy.message).not.toContain("wrote");
      expect(copy.message).not.toContain("entry");
      expect(copy.message).not.toContain("feel");
      // Must NOT contain action language in micro
      expect(copy.message).not.toContain("Want to reflect on it with me?");
    });

    it("supports optional nudge copy if elevated in the future or in tests", () => {
      const copy = getJournalCallerCopy("nudge");
      expect(copy.title).toBe("A thought worth keeping 🌸");
      expect(copy.message).toBe(
        "You left something with yourself today. If you'd like, you can reflect on it with me.",
      );
      expect(copy.actionLabel).toBe("Reflect with Bloom");
      expect(copy.actionId).toBe("reflect_with_bloom");
    });

    it("generates journal_saved copy via getAmbientBloomCopy for 1F-B decision", () => {
      const event: BloomEvent = {
        type: "journal_saved",
        timestamp: Date.now(),
        hasMood: true,
        mood: "tender",
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).not.toBeNull();
      expect(copy?.message).toBe("You left something with yourself today. 🌸");
    });
  });

  /* ── H. Pipeline Integration & Anti-Spam Respect ── */

  describe("H. Pipeline Integration & Anti-Spam Respect", () => {
    it("respects global cooldown: rapid second intervention returns null copy", () => {
      const now = 1_000_000;
      const event1: BloomEvent = {
        type: "hydration_logged",
        timestamp: now,
        glasses: 8,
      };
      const decision1 = processBloomEvent(event1, { now });
      expect(decision1.shouldIntervene).toBe(true);
      expect(getAmbientBloomCopy(decision1, event1)).not.toBeNull();

      // Second event 5 seconds later is blocked by global cooldown
      const event2: BloomEvent = {
        type: "mood_logged",
        timestamp: now + 5_000,
        mood: "low",
      };
      const decision2 = processBloomEvent(event2, { now: now + 5_000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(getAmbientBloomCopy(decision2, event2)).toBeNull();
    });

    it("respects burst suppression: rapid successive check-in events return null copy", () => {
      const now = 2_000_000;
      const event1: BloomEvent = {
        type: "symptom_logged",
        timestamp: now,
        symptoms: ["cramps"],
      };
      const decision1 = processBloomEvent(event1, { now });
      expect(decision1.shouldIntervene).toBe(true);

      const event2: BloomEvent = {
        type: "mood_logged",
        timestamp: now + 2_000,
        mood: "heavy",
      };
      const decision2 = processBloomEvent(event2, { now: now + 2_000 });
      expect(decision2.shouldIntervene).toBe(false);
      expect(decision2.reason).toBe("burst_suppressed");
      expect(getAmbientBloomCopy(decision2, event2)).toBeNull();
    });
  });

  /* ── I. Determinism ── */

  describe("I. Determinism", () => {
    it("produces strictly identical copy across repeated runs with zero randomness", () => {
      const event: BloomEvent = {
        type: "hydration_logged",
        timestamp: 500,
        glasses: 6,
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });

      const first = getAmbientBloomCopy(decision, event);
      for (let i = 0; i < 50; i++) {
        const next = getAmbientBloomCopy(decision, event);
        expect(next?.message).toBe(first?.message ?? "");
      }
    });
  });

  /* ── J. Privacy & Zero AI Guarantees ── */

  describe("J. Privacy & Zero AI Guarantees", () => {
    it("never includes user identifiers, email, DOB, or tokens in returned copy", () => {
      const events: BloomEvent[] = [
        { type: "hydration_logged", timestamp: 1, glasses: 6 },
        { type: "mood_logged", timestamp: 2, mood: "low" },
        { type: "symptom_logged", timestamp: 3, symptoms: ["fatigue"] },
        { type: "restful_day_logged", timestamp: 4 },
        { type: "journal_saved", timestamp: 5, hasMood: false },
        { type: "period_started", timestamp: 6 },
        { type: "period_ended", timestamp: 7 },
      ];

      for (const ev of events) {
        const decision = processBloomEvent(ev, { ignoreCooldowns: true });
        const copy = getAmbientBloomCopy(decision, ev);
        if (!copy) continue;

        const combined =
          `${copy.title ?? ""} ${copy.message} ${copy.actionLabel ?? ""}`.toLowerCase();
        expect(combined).not.toContain("uuid");
        expect(combined).not.toContain("user_id");
        expect(combined).not.toContain("email");
        expect(combined).not.toContain("@");
        expect(combined).not.toContain("token");
        expect(combined).not.toContain("password");
        expect(combined).not.toContain("birth");
      }
    });

    it("executes completely in-memory with zero localStorage writes", () => {
      const storage: Record<string, string> = {};
      const origWindow = globalThis.window;
      globalThis.window = {
        localStorage: {
          setItem: (k: string, v: string) => {
            storage[k] = v;
          },
          getItem: (k: string) => storage[k] ?? null,
        },
      } as unknown as Window & typeof globalThis;

      try {
        const event: BloomEvent = {
          type: "period_started",
          timestamp: Date.now(),
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        getAmbientBloomCopy(decision, event);

        expect(Object.keys(storage).length).toBe(0);
      } finally {
        globalThis.window = origWindow;
      }
    });
  });
});
