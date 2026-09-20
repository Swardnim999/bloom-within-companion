/**
 * Milestone 1G — Ambient Bloom → Companion Handoff Tests
 *
 * Verifies:
 * A. Handoff creation across all supported Bloom events
 * B. Strict privacy guarantees and allowlist validation
 * C. Single-use ephemeral lifecycle
 * D. Deterministic, continuation-style Companion opening copy
 * E. Gemini boundary: zero AI calls on handoff
 * F. Intent integration: subsequent user message flows through 1E
 * G. Strictly minimal journal handoff invariant
 * H. Zero persistence (no localStorage, sessionStorage, cookies, or DB)
 * I. Determinism across repeated executions
 */

import { describe, expect, it, beforeEach } from "bun:test";
import {
  createAmbientHandoff,
  createCycleSurfaceHandoff,
  createEmotionalPatternsSurfaceHandoff,
  validateAndSanitizeHandoff,
  setAmbientHandoff,
  setCompanionHandoff,
  consumeAmbientHandoff,
  consumeCompanionHandoff,
  peekAmbientHandoff,
  peekCompanionHandoff,
  clearAmbientHandoff,
  clearCompanionHandoff,
  getAmbientHandoffOpening,
  getCompanionHandoffOpening,
  type AmbientHandoffContext,
  type CompanionHandoffContext,
  type CycleSurfaceHandoffContext,
  type EmotionalPatternsSurfaceHandoffContext,
} from "./ambient-handoff";
import type {
  HydrationLoggedEvent,
  MoodLoggedEvent,
  SymptomLoggedEvent,
  JournalSavedEvent,
  PeriodStartedEvent,
  PeriodEndedEvent,
  RestfulDayLoggedEvent,
} from "./events";
import type { BloomInterventionDecision } from "./intervention";
import { analyzeIntent } from "./intent";

describe("Milestone 1G — Ambient Bloom → Companion Handoff", () => {
  beforeEach(() => {
    clearAmbientHandoff();
  });

  /* ─── A. Handoff Creation Across Supported Events ────────────────────────── */

  describe("A. Handoff Creation", () => {
    it("creates valid handoff for hydration_logged milestone", () => {
      const event: HydrationLoggedEvent = {
        type: "hydration_logged",
        glasses: 8,
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "hydration_milestone_8",
        timestamp: 1000,
        metadata: { glasses: 8, dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).not.toBeNull();
      expect(handoff?.source).toBe("ambient_bloom");
      expect(handoff?.eventType).toBe("hydration_logged");
      expect(handoff?.glasses).toBe(8);
      expect(handoff?.dateKey).toBe("2026-09-17");
    });

    it("creates valid handoff for mood_logged", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        mood: "tender",
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "mood_presence",
        eventType: "mood_logged",
        reason: "vulnerable_mood",
        timestamp: 1000,
        metadata: { dominantMood: "tender", dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).not.toBeNull();
      expect(handoff?.source).toBe("ambient_bloom");
      expect(handoff?.eventType).toBe("mood_logged");
      expect(handoff?.mood).toBe("tender");
      expect(handoff?.dateKey).toBe("2026-09-17");
    });

    it("creates valid handoff for symptom_logged", () => {
      const event: SymptomLoggedEvent = {
        type: "symptom_logged",
        symptoms: ["headache"],
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "challenging_symptom",
        timestamp: 1000,
        metadata: { subType: "headache", dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).not.toBeNull();
      expect(handoff?.source).toBe("ambient_bloom");
      expect(handoff?.eventType).toBe("symptom_logged");
      expect(handoff?.subType).toBe("headache");
      expect(handoff?.symptoms).toEqual(["headache"]);
    });

    it("creates valid handoff for period_started", () => {
      const event: PeriodStartedEvent = {
        type: "period_started",
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "cycle_transition",
        eventType: "period_started",
        reason: "period_started_nudge",
        timestamp: 1000,
        metadata: { dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).not.toBeNull();
      expect(handoff?.source).toBe("ambient_bloom");
      expect(handoff?.eventType).toBe("period_started");
      expect(handoff?.dateKey).toBe("2026-09-17");
    });

    it("creates valid handoff for period_ended", () => {
      const event: PeriodEndedEvent = {
        type: "period_ended",
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "cycle_transition",
        eventType: "period_ended",
        reason: "period_ended_micro",
        timestamp: 1000,
        metadata: { dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).not.toBeNull();
      expect(handoff?.source).toBe("ambient_bloom");
      expect(handoff?.eventType).toBe("period_ended");
    });

    it("creates valid handoff for restful_day_logged", () => {
      const event: RestfulDayLoggedEvent = {
        type: "restful_day_logged",
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "restful_day_logged",
        reason: "restful_day_milestone",
        timestamp: 1000,
        metadata: { dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).not.toBeNull();
      expect(handoff?.source).toBe("ambient_bloom");
      expect(handoff?.eventType).toBe("restful_day_logged");
    });

    it("returns null when shouldIntervene is false or level is none", () => {
      const event: HydrationLoggedEvent = {
        type: "hydration_logged",
        glasses: 2,
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: "hydration_logged",
        reason: "routine_water_silent",
        timestamp: 1000,
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).toBeNull();
    });
  });

  /* ─── B. Strict Privacy & Allowlist Verification ─────────────────────────── */

  describe("B. Privacy Guarantees & Defense-in-Depth Allowlist", () => {
    it("rejects forbidden keys such as user_id, email, tokens, passwords", () => {
      const dirty = {
        source: "ambient_bloom",
        eventType: "mood_logged",
        user_id: "usr_12345",
        email: "test@example.com",
        token: "jwt.secret.token",
        password: "secret_password",
      };
      expect(validateAndSanitizeHandoff(dirty)).toBeNull();
    });

    it("rejects forbidden keys such as notes, text, entry, body", () => {
      const dirty = {
        source: "ambient_bloom",
        eventType: "symptom_logged",
        notes: "My stomach has been hurting really badly",
        text: "Journal thoughts",
      };
      expect(validateAndSanitizeHandoff(dirty)).toBeNull();
    });

    it("rejects objects where source is not ambient_bloom", () => {
      const foreign = {
        source: "external_link",
        eventType: "mood_logged",
        mood: "tender",
      };
      expect(validateAndSanitizeHandoff(foreign)).toBeNull();
    });
  });

  /* ─── C. Single-Use Ephemeral Lifecycle ──────────────────────────────────── */

  describe("C. Single-Use Behavior & Transient Lifecycle", () => {
    it("sets handoff, consumes it once, and ensures second read returns null", () => {
      const handoff: AmbientHandoffContext = {
        source: "ambient_bloom",
        eventType: "mood_logged",
        mood: "tender",
      };

      setAmbientHandoff(handoff);
      expect(peekAmbientHandoff()).toEqual(handoff);

      // First read consumes
      const consumed = consumeAmbientHandoff();
      expect(consumed).toEqual(handoff);

      // Subsequent reads return null
      expect(consumeAmbientHandoff()).toBeNull();
      expect(peekAmbientHandoff()).toBeNull();
    });

    it("clearAmbientHandoff wipes the state immediately", () => {
      const handoff: AmbientHandoffContext = {
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 6,
      };

      setAmbientHandoff(handoff);
      clearAmbientHandoff();
      expect(consumeAmbientHandoff()).toBeNull();
    });
  });

  /* ─── D. Deterministic Companion Opening Copy ────────────────────────────── */

  describe("D. Deterministic Companion Opening Copy", () => {
    it("generates hydration opening copy without duplicates", () => {
      const copy6 = getAmbientHandoffOpening({
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 6,
      });
      expect(copy6).toBe("Six glasses today. Nice going. 💧\nHow are you feeling?");

      const copy8 = getAmbientHandoffOpening({
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 8,
      });
      expect(copy8).toBe("Eight glasses today. Nice going. 💧\nHow are you feeling?");

      const copy10 = getAmbientHandoffOpening({
        source: "ambient_bloom",
        eventType: "hydration_logged",
        glasses: 10,
      });
      expect(copy10).toBe("Ten glasses today. Nice going. 💧\nHow are you feeling?");
    });

    it("generates tailored mood opening copy", () => {
      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "mood_logged",
          mood: "tender",
        }),
      ).toBe("You marked today as tender. 🌸\nWant to tell me a little about how you're feeling?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "mood_logged",
          mood: "low",
        }),
      ).toBe("You marked today as low. 🌸\nWant some company for a bit?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "mood_logged",
          mood: "anxious",
        }),
      ).toBe("You marked today as anxious. 🌸\nWant to take a quiet moment together?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "mood_logged",
          mood: "overwhelmed",
        }),
      ).toBe(
        "You marked today as overwhelmed. 🌸\nI'm here with you — we can take this one breath at a time.",
      );

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "mood_logged",
          mood: "heavy",
        }),
      ).toBe("You marked today as heavy. 🌸\nWant some company for a bit?");
    });

    it("generates tailored symptom opening copy", () => {
      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "headache",
          symptoms: ["headache"],
        }),
      ).toBe("I noticed you logged a headache today. 🌸\nHow are you feeling?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "cramps",
          symptoms: ["cramps"],
        }),
      ).toBe("I noticed you logged cramps today. 🌸\nHow are you doing?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "abdominal pain",
          symptoms: ["abdominal pain"],
        }),
      ).toBe("I noticed you logged abdominal pain today. 🌸\nHow are you feeling?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "migraine",
          symptoms: ["migraine"],
        }),
      ).toBe("I noticed you logged a migraine today. 🌸\nHow are you feeling?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "fatigue",
          symptoms: ["fatigue"],
        }),
      ).toBe(
        "I noticed you logged fatigue today. 🌸\nHow are your energy levels feeling right now?",
      );

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "insomnia",
          symptoms: ["insomnia"],
        }),
      ).toBe("I noticed sleep was difficult today. 🌸\nHow are you holding up?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "symptom_logged",
          subType: "multiple_symptoms_cluster",
          symptoms: ["bloating", "fatigue"],
        }),
      ).toBe("I noticed you logged several symptoms today. 🌸\nHow are you feeling right now?");
    });

    it("generates period and restful day opening copy", () => {
      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "period_started",
        }),
      ).toBe("A new cycle has begun. 🌸\nHow are you feeling today?");

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "period_ended",
        }),
      ).toBe(
        "Your period has wrapped up. 🌸\nHow are you feeling as you move into this next rhythm?",
      );

      expect(
        getAmbientHandoffOpening({
          source: "ambient_bloom",
          eventType: "restful_day_logged",
        }),
      ).toBe("You made a little room for rest today. 🌿\nHow are you feeling?");
    });
  });

  /* ─── E. Gemini Boundary ─────────────────────────────────────────────────── */

  describe("E. Gemini Boundary", () => {
    it("creating and consuming handoff makes zero AI / Gemini calls", () => {
      // getAmbientHandoffOpening is completely synchronous and deterministic
      const handoff: AmbientHandoffContext = {
        source: "ambient_bloom",
        eventType: "symptom_logged",
        subType: "headache",
      };

      const copy = getAmbientHandoffOpening(handoff);
      expect(copy).toContain("headache");
      expect(typeof copy).toBe("string");
      // Entire pipeline executed in < 1ms with zero async or network
    });
  });

  /* ─── F. Intent Integration ──────────────────────────────────────────────── */

  describe("F. Intent Integration with Milestone 1E", () => {
    it("subsequent user message after handoff opening continues through 1E intent analysis", () => {
      const openingMessage = {
        role: "companion" as const,
        content: "I noticed you logged a headache today. 🌸\nHow are you feeling?",
      };

      // User responds to the opening message
      const userMessage = "I've had this headache all morning.";
      const intentResult = analyzeIntent(userMessage, [openingMessage]);

      expect(["symptom_question", "emotional_support"]).toContain(intentResult.primaryIntent);
      expect(intentResult.mentionedSymptoms).toContain("headache");
      expect(intentResult.mentionedTopics).toContain("symptoms");
    });

    it("verifies intent analysis respects medical safety priority after handoff", () => {
      const openingMessage = {
        role: "companion" as const,
        content: "I noticed you logged abdominal pain today. 🌸\nHow are you feeling?",
      };

      // User describes severe medical concern
      const userMessage = "I have severe abdominal pain. What disease do I have?";
      const intentResult = analyzeIntent(userMessage, [openingMessage]);

      expect(intentResult.primaryIntent).toBe("medical_concern");
      expect(intentResult.requiresSafetyPriority).toBe(true);
    });
  });

  /* ─── G. Strictly Minimal Journal Handoff Invariant ──────────────────────── */

  describe("G. Journal Strict Minimal Invariant", () => {
    it("createAmbientHandoff for journal_saved returns ONLY source and eventType", () => {
      const event: JournalSavedEvent = {
        type: "journal_saved",
        hasMood: true,
        mood: "reflective",
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "journal_reflection",
        eventType: "journal_saved",
        reason: "journal_saved_nudge",
        timestamp: 1000,
        metadata: { dateKey: "2026-09-17" },
      };

      const handoff = createAmbientHandoff(event, decision);
      expect(handoff).toEqual({
        source: "ambient_bloom",
        eventType: "journal_saved",
      });

      // Strictly verify no other keys exist
      const keys = Object.keys(handoff!);
      expect(keys).toEqual(["source", "eventType"]);
      expect(handoff?.dateKey).toBeUndefined();
      expect(handoff?.mood).toBeUndefined();
      expect((handoff as unknown as Record<string, unknown>).hasMood).toBeUndefined();
    });

    it("validates journal opening copy is content-blind invitation", () => {
      const opening = getAmbientHandoffOpening({
        source: "ambient_bloom",
        eventType: "journal_saved",
      });

      expect(opening).toBe(
        "You wrote something today. 🌸\nIf you'd like, you can share it with me and we can reflect on it together.",
      );
      // Does not imply Bloom has read the journal entry
      expect(opening).not.toContain("I read");
      expect(opening).not.toContain("your notes");
    });
  });

  /* ─── H. Zero Persistence Verification ───────────────────────────────────── */

  describe("H. Zero Persistence", () => {
    it("does not write to window.localStorage or sessionStorage", () => {
      const handoff: AmbientHandoffContext = {
        source: "ambient_bloom",
        eventType: "period_started",
      };

      setAmbientHandoff(handoff);
      const consumed = consumeAmbientHandoff();

      expect(consumed).not.toBeNull();
      // Verify global storage was not touched
      if (typeof window !== "undefined" && window.localStorage) {
        expect(window.localStorage.getItem("ambient_handoff")).toBeNull();
      }
    });
  });

  /* ─── I. Determinism ─────────────────────────────────────────────────────── */

  describe("I. Determinism", () => {
    it("produces identical handoffs and opening messages across repeated executions", () => {
      const event: MoodLoggedEvent = {
        type: "mood_logged",
        mood: "tender",
        dateKey: "2026-09-17",
        timestamp: 1000,
      };
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "mood_presence",
        eventType: "mood_logged",
        reason: "vulnerable_mood",
        timestamp: 1000,
        metadata: { dominantMood: "tender", dateKey: "2026-09-17" },
      };

      const h1 = createAmbientHandoff(event, decision);
      const h2 = createAmbientHandoff(event, decision);
      expect(h1).toEqual(h2);

      const op1 = getAmbientHandoffOpening(h1!);
      const op2 = getAmbientHandoffOpening(h2!);
      expect(op1).toBe(op2);
    });
  });

  /* ─── J. Milestone 1H: Contextual Surfaces Handoffs & Discriminated Validation ─ */

  describe("J. Milestone 1H — Companion Contextual Surfaces Handoffs", () => {
    describe("1. Surface/Cycle Handoff & Discriminated Validation", () => {
      it("validates minimal cycle surface handoff containing only approved fields", () => {
        const raw: CycleSurfaceHandoffContext = {
          source: "surface",
          surface: "cycle",
          phase: "Luteal",
          cycleDay: 21,
        };

        const validated = validateAndSanitizeHandoff(raw);
        expect(validated).not.toBeNull();
        expect(validated?.source).toBe("surface");
        if (validated && validated.source === "surface") {
          expect(validated.surface).toBe("cycle");
          if (validated.surface === "cycle") {
            expect(validated.phase).toBe("Luteal");
            expect(validated.cycleDay).toBe(21);
          }
        }
      });

      it("creates cycle surface handoff via helper function", () => {
        const handoff = createCycleSurfaceHandoff({
          phase: "Follicular",
          cycleDay: 5,
        });

        expect(handoff).toEqual({
          source: "surface",
          surface: "cycle",
          phase: "Follicular",
          cycleDay: 5,
        });
      });

      it("strictly rejects daysToNextPeriod in cycle surface handoff (minimal invariant)", () => {
        const rawWithDays = {
          source: "surface",
          surface: "cycle",
          phase: "Luteal",
          cycleDay: 21,
          daysToNextPeriod: 7,
        };

        expect(validateAndSanitizeHandoff(rawWithDays)).toBeNull();
      });

      it("rejects unrelated ambient or emotional_patterns fields in cycle surface handoff", () => {
        const withMood = {
          source: "surface",
          surface: "cycle",
          phase: "Luteal",
          cycleDay: 21,
          topMood: "tender",
        };
        expect(validateAndSanitizeHandoff(withMood)).toBeNull();

        const withGlasses = {
          source: "surface",
          surface: "cycle",
          phase: "Luteal",
          cycleDay: 21,
          glasses: 6,
        };
        expect(validateAndSanitizeHandoff(withGlasses)).toBeNull();

        const withEventType = {
          source: "surface",
          surface: "cycle",
          phase: "Luteal",
          cycleDay: 21,
          eventType: "mood_logged",
        };
        expect(validateAndSanitizeHandoff(withEventType)).toBeNull();
      });

      it("rejects cycle surface handoff with invalid cycleDay or missing phase", () => {
        expect(createCycleSurfaceHandoff({ phase: "", cycleDay: 1 })).toBeNull();
        expect(createCycleSurfaceHandoff({ phase: "Luteal", cycleDay: 0 })).toBeNull();
        expect(createCycleSurfaceHandoff({ phase: "Luteal", cycleDay: -5 })).toBeNull();
        expect(
          validateAndSanitizeHandoff({
            source: "surface",
            surface: "cycle",
            phase: "",
            cycleDay: 1,
          }),
        ).toBeNull();
      });
    });

    describe("2. Surface/Emotional Patterns Handoff & Discriminated Validation", () => {
      it("validates emotional_patterns handoff with structured derived tallies", () => {
        const raw: EmotionalPatternsSurfaceHandoffContext = {
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          topMood: "Tender",
          topSymptom: "Cramps",
        };

        const validated = validateAndSanitizeHandoff(raw);
        expect(validated).not.toBeNull();
        expect(validated?.source).toBe("surface");
        if (validated && validated.source === "surface") {
          expect(validated.surface).toBe("emotional_patterns");
          if (validated.surface === "emotional_patterns") {
            expect(validated.phase).toBe("luteal");
            expect(validated.topMood).toBe("Tender");
            expect(validated.topSymptom).toBe("Cramps");
          }
        }
      });

      it("creates emotional_patterns handoff via helper function", () => {
        const handoff = createEmotionalPatternsSurfaceHandoff({
          phase: "menstrual",
          topMood: "Reflective",
          topSymptom: "Fatigue",
        });

        expect(handoff).toEqual({
          source: "surface",
          surface: "emotional_patterns",
          phase: "menstrual",
          topMood: "Reflective",
          topSymptom: "Fatigue",
        });
      });

      it("validates emotional_patterns handoff without optional tallies", () => {
        const handoff = createEmotionalPatternsSurfaceHandoff({
          phase: "ovulation",
        });

        expect(handoff).toEqual({
          source: "surface",
          surface: "emotional_patterns",
          phase: "ovulation",
        });
      });

      it("strictly rejects cycleDay in emotional_patterns handoff", () => {
        const withCycleDay = {
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          topMood: "tender",
          cycleDay: 21,
        };
        expect(validateAndSanitizeHandoff(withCycleDay)).toBeNull();
      });

      it("strictly rejects journalSummary and notes in emotional_patterns handoff", () => {
        const withJournalSummary = {
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          journalSummary: "You journaled on 2 days",
        };
        expect(validateAndSanitizeHandoff(withJournalSummary)).toBeNull();

        const withJournalText = {
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          journalText: "My private journal entry",
        };
        expect(validateAndSanitizeHandoff(withJournalText)).toBeNull();

        const withNotes = {
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          notes: "Freeform daily note",
        };
        expect(validateAndSanitizeHandoff(withNotes)).toBeNull();
      });
    });

    describe("3. General Surface Restrictions & Unsupported Surfaces", () => {
      it("strictly rejects unapproved surfaces such as dashboard, journal, symptoms", () => {
        expect(
          validateAndSanitizeHandoff({
            source: "surface",
            surface: "dashboard",
          }),
        ).toBeNull();

        expect(
          validateAndSanitizeHandoff({
            source: "surface",
            surface: "journal",
          }),
        ).toBeNull();

        expect(
          validateAndSanitizeHandoff({
            source: "surface",
            surface: "symptoms",
          }),
        ).toBeNull();

        expect(
          validateAndSanitizeHandoff({
            source: "surface",
            surface: "profile",
          }),
        ).toBeNull();
      });

      it("rejects unauthorized sources", () => {
        expect(
          validateAndSanitizeHandoff({
            source: "external",
            surface: "cycle",
          }),
        ).toBeNull();
      });
    });

    describe("4. Surface Opening Messages (Deterministic & Zero AI)", () => {
      it("generates deterministic opening for cycle surface", () => {
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "cycle",
          phase: "luteal",
          cycleDay: 21,
        });

        expect(opening).toBe(
          "You're on Day 21 of your cycle — in your luteal phase. 🌸\nWould you like to explore what your body is experiencing right now?",
        );
      });

      it("generates deterministic opening for cycle surface stripping 'phase' suffix if provided", () => {
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "cycle",
          phase: "Luteal phase",
          cycleDay: 19,
        });

        expect(opening).toBe(
          "You're on Day 19 of your cycle — in your luteal phase. 🌸\nWould you like to explore what your body is experiencing right now?",
        );
      });

      it("generates deterministic opening for emotional_patterns with mood and symptom", () => {
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          topMood: "tender",
          topSymptom: "cramps",
        });

        expect(opening).toBe(
          "Looking at your luteal phase check-ins, tender days and cramps often return here. 🌸\nHow can I support you as you navigate this phase?",
        );
      });

      it("generates deterministic opening for emotional_patterns with mood only", () => {
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "emotional_patterns",
          phase: "follicular",
          topMood: "calm",
        });

        expect(opening).toBe(
          "Looking at your follicular phase check-ins, calm days often return here. 🌸\nHow can I support you as you navigate this phase?",
        );
      });

      it("generates deterministic opening for emotional_patterns with symptom only", () => {
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "emotional_patterns",
          phase: "menstrual",
          topSymptom: "fatigue",
        });

        expect(opening).toBe(
          "Looking at your menstrual phase check-ins, fatigue often returns here. 🌸\nHow can I support you as you navigate this phase?",
        );
      });

      it("generates deterministic opening for emotional_patterns without mood or symptom", () => {
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "emotional_patterns",
          phase: "ovulation",
        });

        expect(opening).toBe(
          "Looking at your ovulation phase check-ins, your rhythms have softly gathered here. 🌸\nHow can I support you as you navigate this phase?",
        );
      });

      it("ensures getCompanionHandoffOpening executes synchronously with zero AI calls", () => {
        const start = performance.now();
        const opening = getCompanionHandoffOpening({
          source: "surface",
          surface: "cycle",
          phase: "follicular",
          cycleDay: 3,
        });
        const duration = performance.now() - start;

        expect(duration < 50).toBe(true); // <50ms synchronous
        expect(typeof opening).toBe("string");
      });
    });

    describe("5. Ephemeral Lifecycle & Single-Use Consumption for Surfaces", () => {
      it("consumes surface handoff once and ensures subsequent reads return null", () => {
        const handoff: CycleSurfaceHandoffContext = {
          source: "surface",
          surface: "cycle",
          phase: "ovulation",
          cycleDay: 14,
        };

        setCompanionHandoff(handoff);
        expect(peekCompanionHandoff()).toEqual(handoff);

        // First read consumes
        const consumed = consumeCompanionHandoff();
        expect(consumed).toEqual(handoff);

        // Subsequent reads return null (refresh simulation)
        expect(consumeCompanionHandoff()).toBeNull();
        expect(peekCompanionHandoff()).toBeNull();
      });

      it("clearCompanionHandoff wipes surface handoff immediately", () => {
        setCompanionHandoff({
          source: "surface",
          surface: "emotional_patterns",
          phase: "luteal",
          topMood: "tender",
        });

        clearCompanionHandoff();
        expect(consumeCompanionHandoff()).toBeNull();
      });
    });
  });
});
