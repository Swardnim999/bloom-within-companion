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
  type SymptomLoggedEvent,
  type MoodLoggedEvent,
  type HydrationLoggedEvent,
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
        "Fatigue noted. Be gentle with yourself today. 🌸",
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

      // Second event 5 seconds later is blocked by explicit global cooldown
      const event2: BloomEvent = {
        type: "mood_logged",
        timestamp: now + 5_000,
        mood: "low",
      };
      const decision2 = processBloomEvent(event2, { now: now + 5_000, globalCooldownMs: 30_000 });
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
        type: "symptom_logged",
        timestamp: now + 2_000,
        symptoms: ["headache"],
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

/* ═══════════════════════════════════════════════════════════════════════════ */
/* Milestone N8D — Ambient Bloom Copy Layer                                   */
/* ═══════════════════════════════════════════════════════════════════════════ */

describe("Milestone N8D — Ambient Bloom Copy Layer", () => {
  beforeEach(() => {
    clearBloomEventListeners();
    resetInterventionEngine();
  });

  afterEach(() => {
    clearBloomEventListeners();
    resetInterventionEngine();
  });

  /* ─── 1. Active Physical Symptoms ──────────────────────────────────────── */
  describe("1. Active Physical Symptoms (Microcopy)", () => {
    const activePhysicalSymptoms: Record<string, string> = {
      cramps: "Cramps noted. I hope today feels a little kinder to you. 🌸",
      headache: "Headache noted. Take care of yourself today. 🌸",
      "lower back ache": "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      nausea: "Nausea noted. Take things one moment at a time. 🌸",
      fatigue: "Fatigue noted. Be gentle with yourself today. 🌸",
      "tender breasts": "Tender breasts noted. Be gentle with yourself today. 🌸",
      bloating: "Bloating noted. Giving your body room to just be today. 🌸",
      dizziness: "Dizziness noted. Take things slowly and gently today. 🌸",
    };

    for (const [symptom, expectedMessage] of Object.entries(activePhysicalSymptoms)) {
      it(`acknowledges active physical symptom '${symptom}' directly`, () => {
        expect(getSymptomCallerMessage(symptom)).toBe(expectedMessage);
      });

      it(`generates copy via getAmbientBloomCopy for '${symptom}' with talk_it_through action`, () => {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: Date.now(),
          symptoms: [symptom],
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(expectedMessage);
        expect(copy?.actionLabel).toBe("Talk it through with Bloom");
        expect(copy?.actionId).toBe("talk_it_through");
      });
    }
  });

  /* ─── 2. Vulnerable Emotional Symptoms ──────────────────────────────────── */
  describe("2. Vulnerable Emotional Symptoms (Microcopy)", () => {
    const vulnerableEmotionalSymptoms: Record<string, string> = {
      anxious:
        "Your mind may be carrying a little more today. You don't have to sort it all out at once. 🌸",
      overwhelmed: "That's a lot to be carrying. You can take this one moment at a time. 🌸",
      tearful:
        "Holding gentle space for you today. Be kind to yourself through whatever is here. 🌸",
      lonely: "I'm right here with you today. You don't have to carry things alone. 🌸",
      irritable:
        "Some days carry a little more friction. Giving yourself room to take things slowly today. 🌸",
    };

    for (const [symptom, expectedMessage] of Object.entries(vulnerableEmotionalSymptoms)) {
      it(`acknowledges vulnerable emotional symptom '${symptom}' directly`, () => {
        expect(getSymptomCallerMessage(symptom)).toBe(expectedMessage);
      });

      it(`generates copy via getAmbientBloomCopy for '${symptom}' with talk_it_through action`, () => {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: Date.now(),
          symptoms: [symptom],
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(expectedMessage);
        expect(copy?.actionLabel).toBe("Talk it through with Bloom");
        expect(copy?.actionId).toBe("talk_it_through");
      });
    }
  });

  /* ─── 3. Positive Emotional Symptoms ──────────────────────────────────── */
  describe("3. Positive Emotional Symptoms (No Companion CTA)", () => {
    const positiveEmotionalSymptoms: Record<string, string> = {
      joyful: "A bright, joyful moment today. Glad there's some lightness with you. 🌸",
      grateful: "A quiet moment of gratitude noted. Glad there's something good with you today. 🌸",
    };

    for (const [symptom, expectedMessage] of Object.entries(positiveEmotionalSymptoms)) {
      it(`acknowledges positive emotional symptom '${symptom}' directly without gamification`, () => {
        expect(getSymptomCallerMessage(symptom)).toBe(expectedMessage);
      });

      it(`generates gentle copy via getAmbientBloomCopy for '${symptom}' with NO Companion CTA`, () => {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: Date.now(),
          symptoms: [symptom],
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(expectedMessage);
        expect(copy?.actionLabel).toBeUndefined();
        expect(copy?.actionId).toBeUndefined();
      });
    }
  });

  /* ─── 4. Vulnerable Moods ──────────────────────────────────────────────── */
  describe("4. Vulnerable Moods (Stay with it action)", () => {
    const vulnerableMoods: Record<string, string> = {
      low: "Looks like today feels a little heavy. I'm here if you want some company. 🌸",
      heavy: "Some days feel heavier than others. I'm here if you'd like to talk. 🌸",
      tender: "A tender kind of day? Be kind to yourself. 🌸",
    };

    for (const [mood, expectedMessage] of Object.entries(vulnerableMoods)) {
      it(`acknowledges vulnerable mood '${mood}' directly`, () => {
        expect(getMoodCallerMessage(mood)).toBe(expectedMessage);
      });

      it(`generates copy via getAmbientBloomCopy for '${mood}' with 'Stay with it' action`, () => {
        const event: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: Date.now(),
          mood,
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(expectedMessage);
        expect(copy?.actionLabel).toBe("Stay with it");
        expect(copy?.actionId).toBe("stay_with_it");
      });
    }
  });

  /* ─── 5. Positive Moods ────────────────────────────────────────────────── */
  describe("5. Positive Moods (No Companion CTA)", () => {
    const positiveMoods: Record<string, string> = {
      radiant: "A radiant kind of day. Glad you're feeling that brightness. 🌸",
      blooming: "In full bloom today. Glad things feel open and light. 🌸",
    };

    for (const [mood, expectedMessage] of Object.entries(positiveMoods)) {
      it(`acknowledges positive mood '${mood}' directly with gentle warmth`, () => {
        expect(getMoodCallerMessage(mood)).toBe(expectedMessage);
      });

      it(`generates copy via getAmbientBloomCopy for '${mood}' with NO Companion CTA`, () => {
        const event: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: Date.now(),
          mood,
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(expectedMessage);
        expect(copy?.actionLabel).toBeUndefined();
        expect(copy?.actionId).toBeUndefined();
      });
    }
  });

  /* ─── 6. Silent Moods ──────────────────────────────────────────────────── */
  describe("6. Silent Moods (No Ambient Copy)", () => {
    const silentMoods = ["calm", "reflective"];

    for (const mood of silentMoods) {
      it(`produces empty string directly for silent mood '${mood}'`, () => {
        expect(getMoodCallerMessage(mood)).toBe("");
      });

      it(`returns null from getAmbientBloomCopy for silent mood '${mood}'`, () => {
        const event: MoodLoggedEvent = {
          type: "mood_logged",
          timestamp: Date.now(),
          mood,
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(false);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).toBeNull();
      });
    }
  });

  /* ─── 7. Silent Physical Symptoms ──────────────────────────────────────── */
  describe("7. Silent Physical Symptoms (No Ambient Copy Individually)", () => {
    const silentPhysical = ["acne", "cravings"];

    for (const symptom of silentPhysical) {
      it(`produces empty string directly for silent physical symptom '${symptom}'`, () => {
        expect(getSymptomCallerMessage(symptom)).toBe("");
      });

      it(`returns null from getAmbientBloomCopy for silent physical symptom '${symptom}'`, () => {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: Date.now(),
          symptoms: [symptom],
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(false);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).toBeNull();
      });
    }
  });

  /* ─── 8. Hopeful ───────────────────────────────────────────────────────── */
  describe("8. Hopeful (Individually Silent)", () => {
    it("produces empty string directly for hopeful", () => {
      expect(getSymptomCallerMessage("hopeful")).toBe("");
    });

    it("returns null from getAmbientBloomCopy for hopeful symptom", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: Date.now(),
        symptoms: ["hopeful"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).toBeNull();
    });
  });

  /* ─── 9. Hydration Milestones 6/8/10 (No CTA) ─────────────────────────── */
  describe("9. Hydration Milestones 6/8/10 (No CTA)", () => {
    const milestones = [
      { glasses: 6, expected: "Six glasses today. Nice going. 💧" },
      { glasses: 8, expected: "Eight glasses today 💧 A little more if you're up for it." },
      { glasses: 10, expected: "Ten glasses today. Nice work staying on top of your water. 💧" },
    ];

    for (const { glasses, expected } of milestones) {
      it(`produces gentle acknowledgment directly for ${glasses} glasses`, () => {
        expect(getHydrationCallerMessage(glasses)).toBe(expected);
      });

      it(`returns copy via getAmbientBloomCopy for ${glasses} glasses with NO CTA`, () => {
        const event: HydrationLoggedEvent = {
          type: "hydration_logged",
          timestamp: Date.now(),
          glasses,
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(expected);
        expect(copy?.actionLabel).toBeUndefined();
        expect(copy?.actionId).toBeUndefined();
      });
    }
  });

  /* ─── 10. Canonical Lower Back Ache & Aliases ──────────────────────────── */
  describe("10. Canonical Lower Back Ache & Aliases", () => {
    it("canonical 'lower back ache' produces approved copy", () => {
      expect(getSymptomCallerMessage("lower back ache")).toBe(
        "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
    });

    it("aliases resolve through N8B normalization to canonical copy", () => {
      expect(getSymptomCallerMessage("lower back pain")).toBe(
        "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
      expect(getSymptomCallerMessage("back pain")).toBe(
        "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
      expect(getSymptomCallerMessage("backache")).toBe(
        "Backache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
    });

    it("getAmbientBloomCopy works for aliases with talk_it_through action", () => {
      for (const alias of ["lower back ache", "lower back pain", "back pain", "backache"]) {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: Date.now(),
          symptoms: [alias],
        };
        const decision = processBloomEvent(event, { ignoreCooldowns: true });
        expect(decision.shouldIntervene).toBe(true);

        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.actionLabel).toBe("Talk it through with Bloom");
        expect(copy?.actionId).toBe("talk_it_through");
      }
    });
  });

  /* ─── 11. Unsupported / Unknown Values ─────────────────────────────────── */
  describe("11. Unsupported / Unknown Values", () => {
    it("produces empty string for unknown symptoms directly", () => {
      expect(getSymptomCallerMessage("unknown_symptom")).toBe("");
      expect(getSymptomCallerMessage("mysterious_ache")).toBe("");
      expect(getSymptomCallerMessage("")).toBe("");
    });

    it("produces empty string for unknown moods directly", () => {
      expect(getMoodCallerMessage("unknown_mood")).toBe("");
      expect(getMoodCallerMessage("perplexed")).toBe("");
      expect(getMoodCallerMessage("")).toBe("");
    });

    it("returns null from getAmbientBloomCopy for unknown symptoms", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        timestamp: Date.now(),
        symptoms: ["unknown_symptom"],
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).toBeNull();
    });

    it("returns null from getAmbientBloomCopy for unknown moods", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        timestamp: Date.now(),
        mood: "unknown_mood",
      };
      const decision = processBloomEvent(event, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);

      const copy = getAmbientBloomCopy(decision, event);
      expect(copy).toBeNull();
    });
  });

  /* ─── 12. Copy Safety Rules Verification ───────────────────────────────── */
  describe("12. Copy Safety Rules Verification", () => {
    const allProducedMessages = [
      getSymptomCallerMessage("cramps"),
      getSymptomCallerMessage("headache"),
      getSymptomCallerMessage("lower back ache"),
      getSymptomCallerMessage("nausea"),
      getSymptomCallerMessage("fatigue"),
      getSymptomCallerMessage("tender breasts"),
      getSymptomCallerMessage("bloating"),
      getSymptomCallerMessage("dizziness"),
      getSymptomCallerMessage("anxious"),
      getSymptomCallerMessage("overwhelmed"),
      getSymptomCallerMessage("tearful"),
      getSymptomCallerMessage("lonely"),
      getSymptomCallerMessage("irritable"),
      getSymptomCallerMessage("joyful"),
      getSymptomCallerMessage("grateful"),
      getMoodCallerMessage("low"),
      getMoodCallerMessage("heavy"),
      getMoodCallerMessage("tender"),
      getMoodCallerMessage("radiant"),
      getMoodCallerMessage("blooming"),
      getHydrationCallerMessage(6),
      getHydrationCallerMessage(8),
      getHydrationCallerMessage(10),
    ];

    const forbiddenPhrases = [
      "your hormones are",
      "this means",
      "your body is telling you",
      "this is caused by",
      "you should take",
      "this is normal because",
      "doctor",
      "prescribe",
      "cure",
      "treatment",
      "diagnosis",
      "disease",
      "disorder",
      "deficiency",
      "calories",
      "diet",
    ];

    for (const msg of allProducedMessages) {
      it(`validates non-clinical and safe language for: "${msg}"`, () => {
        expect(msg.length).toBeGreaterThan(0);
        const lower = msg.toLowerCase();
        for (const phrase of forbiddenPhrases) {
          expect(lower).not.toContain(phrase);
        }
      });
    }
  });
});
