/**
 * Move & Flow Domain & Recommendation Engine Test Suite
 *
 * Validates:
 * 1. Dataset loads correctly.
 * 2. Recommendation engine is deterministic.
 * 3. Beginner context returns beginner-appropriate activities.
 * 4. Gentle/low-energy context prioritizes gentle activities.
 * 5. Period context can return period-supportive activities.
 * 6. Symptom context uses existing canonical symptom names.
 * 7. Equipment filtering works.
 * 8. Duration filtering works.
 * 9. Goal filtering works.
 * 10. Age is a personalization input but does not independently determine recommendations.
 * 11. Recommendation count remains bounded.
 * 12. No recommendation contains prohibited medical claims.
 * 13. Safety gating can reject an ineligible activity/context.
 * 14. Empty/insufficient context still produces safe general recommendations where appropriate.
 * 15. Unknown/unsupported context does not crash the recommendation engine.
 * 16. Context adapter translates existing app state without duplicated logic.
 * 17. Companion boundary returns structured summaries without AI dependencies.
 */

import { describe, it, expect } from "bun:test";
import {
  MOVE_ACTIVITY_CATALOG,
  recommendActivities,
  evaluateActivitySafety,
  evaluateContextSafety,
  isActivityEquipmentCompatible,
  buildMoveContext,
  deriveAgeGroup,
  deriveEnergyLevel,
  getMoveRecommendations,
  normalizeCyclePhaseToMove,
  selectRecentCompletedActivityIdsForUser,
  type Activity,
  type CompletedMoveSession,
  type MoveRecommendationContext,
} from "./index";
import type { DerivedProfile } from "@/lib/profile-store";

describe("Move & Flow — Foundation Domain & Recommendation Engine", () => {
  /* ─── 1. Dataset Validation ─────────────────────────────────────────────── */
  describe("1. Dataset loads correctly", () => {
    it("loads a curated catalog within the required 15 to 25 activity range", () => {
      expect(MOVE_ACTIVITY_CATALOG.length).toBeGreaterThanOrEqual(15);
      expect(MOVE_ACTIVITY_CATALOG.length).toBeLessThanOrEqual(25);
    });

    it("verifies every activity adheres strictly to domain schema", () => {
      const ids = new Set<string>();
      for (const item of MOVE_ACTIVITY_CATALOG) {
        expect(typeof item.id).toBe("string");
        expect(item.id.length).toBeGreaterThan(0);
        expect(ids.has(item.id)).toBe(false);
        ids.add(item.id);

        expect(typeof item.name).toBe("string");
        expect(typeof item.description).toBe("string");
        expect([
          "gentle_movement",
          "yoga",
          "stretching",
          "mobility",
          "period_supportive",
          "strength",
        ]).toContain(item.category);
        expect(["flow", "pose", "stretch", "walk", "bodyweight", "breath_movement"]).toContain(
          item.type,
        );
        expect(["beginner", "intermediate", "advanced"]).toContain(item.difficulty);
        expect(["gentle", "low", "moderate", "invigorating"]).toContain(item.intensity);
        expect(item.durationSeconds).toBeGreaterThanOrEqual(60);
        expect(Array.isArray(item.equipment)).toBe(true);
        expect(item.equipment.length).toBeGreaterThanOrEqual(1);
        expect(Array.isArray(item.goals)).toBe(true);
        expect(Array.isArray(item.cycleContexts)).toBe(true);
        expect(Array.isArray(item.instructions)).toBe(true);
        expect(item.instructions.length).toBeGreaterThan(0);
        expect(Array.isArray(item.safetyNotes)).toBe(true);
        expect(item.safetyNotes.length).toBeGreaterThan(0);

        // Media structure placeholder check
        expect(item.media.type).toBe("placeholder");
        expect(typeof item.media.altText).toBe("string");
      }
    });

    it("covers all key required categories: period-supportive, yoga, and general movement", () => {
      const categories = new Set(MOVE_ACTIVITY_CATALOG.map((a) => a.category));
      expect(categories.has("period_supportive")).toBe(true);
      expect(categories.has("yoga")).toBe(true);
      expect(categories.has("gentle_movement")).toBe(true);
      expect(categories.has("mobility")).toBe(true);
      expect(categories.has("stretching")).toBe(true);
      expect(categories.has("strength")).toBe(true);
    });
  });

  /* ─── 2. Determinism ────────────────────────────────────────────────────── */
  describe("2. Recommendation engine is deterministic", () => {
    it("produces identical recommendations and order across repeated runs with identical context", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "menstrual",
        cycleDay: 2,
        symptoms: ["cramps", "fatigue"],
        energyLevel: "low",
        fitnessLevel: "beginner",
        goals: ["ease_discomfort", "calm_mind"],
      };

      const run1 = recommendActivities(context);
      const run2 = recommendActivities(context);
      const run3 = recommendActivities(context);

      expect(run1.length).toBe(run2.length);
      expect(run2.length).toBe(run3.length);

      for (let i = 0; i < run1.length; i++) {
        expect(run1[i].activity.id).toBe(run2[i].activity.id);
        expect(run2[i].activity.id).toBe(run3[i].activity.id);
        expect(run1[i].score).toBe(run2[i].score);
        expect(run1[i].matchReasons).toEqual(run2[i].matchReasons);
      }
    });
  });

  /* ─── 3. Beginner Context ───────────────────────────────────────────────── */
  describe("3. Beginner context returns beginner-appropriate activities", () => {
    it("prioritizes beginner activities and tags them 'Beginner friendly'", () => {
      const context: MoveRecommendationContext = {
        fitnessLevel: "beginner",
        energyLevel: "steady",
      };

      const results = recommendActivities(context);
      expect(results.length).toBeGreaterThanOrEqual(3);

      for (const rec of results) {
        expect(rec.activity.difficulty).toBe("beginner");
        expect(rec.matchReasons).toContain("Beginner friendly");
      }
    });

    it("does not recommend intermediate/moderate flows to beginners when beginner alternatives exist", () => {
      const context: MoveRecommendationContext = {
        fitnessLevel: "beginner",
        energyLevel: "low",
      };

      const results = recommendActivities(context);
      const hasIntermediate = results.some((r) => r.activity.difficulty === "intermediate");
      expect(hasIntermediate).toBe(false);
    });
  });

  /* ─── 4. Gentle / Low-Energy Context ────────────────────────────────────── */
  describe("4. Gentle/low-energy context prioritizes gentle activities", () => {
    it("prioritizes gentle intensity and restorative activities when energy is low", () => {
      const context: MoveRecommendationContext = {
        energyLevel: "low",
        symptoms: ["fatigue"],
      };

      const results = recommendActivities(context);
      expect(results.length).toBeGreaterThanOrEqual(3);

      for (const rec of results) {
        expect(["gentle", "low"]).toContain(rec.activity.intensity);
      }

      const topResult = results[0];
      expect(topResult.activity.intensity).toBe("gentle");
      expect(topResult.matchReasons).toContain("Gentle option");
    });

    it("strictly excludes moderate or invigorating flows during low energy states", () => {
      const context: MoveRecommendationContext = {
        energyLevel: "low",
        mood: "heavy",
      };

      const results = recommendActivities(context);
      const moderateOrHigher = results.filter(
        (r) => r.activity.intensity === "moderate" || r.activity.intensity === "invigorating",
      );
      expect(moderateOrHigher.length).toBe(0);
    });
  });

  /* ─── 5. Period Context ─────────────────────────────────────────────────── */
  describe("5. Period context can return period-supportive activities", () => {
    it("returns period-supportive movement with 'Period supportive' tag during menstrual phase", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "menstrual",
        cycleDay: 1,
        symptoms: ["cramps"],
      };

      const results = recommendActivities(context);
      expect(results.length).toBeGreaterThanOrEqual(3);

      // Top recommendation should be period-supportive
      expect(results[0].activity.category).toBe("period_supportive");
      expect(results[0].matchReasons).toContain("Period supportive");
      expect(results[0].matchReasons).toContain("Symptom comfort");
    });

    it("correctly recognizes raw period string like 'On your period'", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "On your period",
      };

      const results = recommendActivities(context);
      expect(results[0].matchReasons).toContain("Period supportive");
    });
  });

  /* ─── 6. Canonical Symptoms & Normalization ──────────────────────────────── */
  describe("6. Symptom context uses existing canonical symptom names", () => {
    it("matches canonical symptoms such as cramps, lower back ache, and fatigue", () => {
      const context: MoveRecommendationContext = {
        symptoms: ["cramps", "lower back ache"],
      };

      const results = recommendActivities(context);
      expect(results[0].matchReasons).toContain("Symptom comfort");
      expect(
        results[0].activity.symptomContexts.some((s) => s === "cramps" || s === "lower back ache"),
      ).toBe(true);
    });

    it("transparently resolves alias 'lower back pain' to canonical 'lower back ache' via existing normalizer", () => {
      const contextWithAlias: MoveRecommendationContext = {
        symptoms: ["lower back pain"],
      };

      const results = recommendActivities(contextWithAlias);
      expect(results[0].matchReasons).toContain("Symptom comfort");
      expect(results[0].activity.symptomContexts).toContain("lower back ache");
    });
  });

  /* ─── 7. Equipment Filtering ────────────────────────────────────────────── */
  describe("7. Equipment filtering works", () => {
    it("filters out activities that require equipment user does not possess", () => {
      const context: MoveRecommendationContext = {
        availableEquipment: ["none"],
      };

      const results = recommendActivities(context);
      expect(results.length).toBeGreaterThanOrEqual(3);

      for (const rec of results) {
        expect(rec.activity.equipment).toContain("none");
      }
    });

    it("allows mat and chair when available in context", () => {
      const context: MoveRecommendationContext = {
        availableEquipment: ["chair", "none"],
      };

      const results = recommendActivities(context);
      for (const rec of results) {
        const needsWallOrCushion = rec.activity.equipment.some(
          (eq) => eq === "wall" || eq === "cushion",
        );
        expect(needsWallOrCushion).toBe(false);
      }
    });
  });

  /* ─── 8. Duration Filtering ─────────────────────────────────────────────── */
  describe("8. Duration filtering works", () => {
    it("favors activities matching preferred short duration (e.g. 5 minutes / 300s)", () => {
      const context: MoveRecommendationContext = {
        preferredDurationSeconds: 300,
      };

      const results = recommendActivities(context);
      expect(results[0].activity.durationSeconds).toBeLessThanOrEqual(360);
      expect(results[0].matchReasons).toContain("Short session");
    });
  });

  /* ─── 9. Goal Filtering ─────────────────────────────────────────────────── */
  describe("9. Goal filtering works", () => {
    it("boosts activities aligned with user's specific goals", () => {
      const contextWithCalm: MoveRecommendationContext = {
        goals: ["calm_mind", "restful_recovery"],
      };

      const results = recommendActivities(contextWithCalm);
      expect(results[0].activity.goals).toContain("calm_mind");
    });
  });

  /* ─── 10. Age Personalization ───────────────────────────────────────────── */
  describe("10. Age is a personalization input but does not independently determine recommendations", () => {
    it("does not exclude activities or treat age as a medical risk classifier", () => {
      const teenContext: MoveRecommendationContext = {
        ageGroup: "teens",
        fitnessLevel: "beginner",
        energyLevel: "steady",
      };

      const seniorContext: MoveRecommendationContext = {
        ageGroup: "sixties_plus",
        fitnessLevel: "beginner",
        energyLevel: "steady",
      };

      const teenRecs = recommendActivities(teenContext);
      const seniorRecs = recommendActivities(seniorContext);

      // Both age groups receive accessible, beginner-friendly options
      expect(teenRecs.length).toBeGreaterThanOrEqual(3);
      expect(seniorRecs.length).toBeGreaterThanOrEqual(3);

      // The core catalog is designed for all_ages, so overlap is high and appropriate
      const commonIds = teenRecs.filter((t) =>
        seniorRecs.some((s) => s.activity.id === t.activity.id),
      );
      expect(commonIds.length).toBeGreaterThan(0);
    });
  });

  /* ─── 11. Bounded Recommendations ───────────────────────────────────────── */
  describe("11. Recommendation count remains bounded", () => {
    it("returns between 3 and 5 recommendations by default", () => {
      const results = recommendActivities({});
      expect(results.length).toBeGreaterThanOrEqual(3);
      expect(results.length).toBeLessThanOrEqual(5);
    });

    it("respects custom limit within [1, 5] bounds", () => {
      const results1 = recommendActivities({}, MOVE_ACTIVITY_CATALOG, 2);
      expect(results1.length).toBe(2);

      const results10 = recommendActivities({}, MOVE_ACTIVITY_CATALOG, 10);
      expect(results10.length).toBe(5); // Clamped at 5
    });
  });

  /* ─── 12. Prohibited Medical Claims Audit ────────────────────────────────── */
  describe("12. No recommendation contains prohibited medical claims", () => {
    it("strictly verifies zero prohibited claims across all activity catalog text", () => {
      const PROHIBITED_WORDS = [
        "cure",
        "cures",
        "treats",
        "treatment",
        "heals",
        "healing disease",
        "fix hormonal",
        "fixes hormones",
        "reproductive system cure",
        "infertility",
        "pcos",
        "endometriosis",
        "pelvic disorder",
        "spot reduction",
        "burn belly fat",
        "cure cramps",
        "cure headache",
      ];

      for (const activity of MOVE_ACTIVITY_CATALOG) {
        const fullText = [
          activity.name,
          activity.description,
          ...activity.instructions,
          ...activity.safetyNotes,
        ]
          .join(" ")
          .toLowerCase();

        for (const term of PROHIBITED_WORDS) {
          expect(fullText.includes(term)).toBe(false);
        }
      }
    });

    it("verifies period wording is supportive rather than clinical", () => {
      const periodActivities = MOVE_ACTIVITY_CATALOG.filter(
        (a) => a.category === "period_supportive",
      );
      for (const a of periodActivities) {
        expect(a.description.toLowerCase()).toContain("may");
      }
    });
  });

  /* ─── 13. Safety Gating ─────────────────────────────────────────────────── */
  describe("13. Safety gating can reject an ineligible activity/context", () => {
    it("safely halts recommendations when an acute red-flag symptom is detected", () => {
      const acuteContext: MoveRecommendationContext = {
        symptoms: ["severe pain", "fever"],
      };

      const results = recommendActivities(acuteContext);
      expect(results.length).toBe(0);

      const safety = evaluateContextSafety(acuteContext);
      expect(safety.canRecommend).toBe(false);
      expect(safety.notice).toBeDefined();
    });

    it("rejects an activity when user has reported knee pain and activity loads knees", () => {
      const chairSitToStand = MOVE_ACTIVITY_CATALOG.find(
        (a) => a.id === "move-chair-sit-to-stand",
      )!;
      const contextWithKneePain: MoveRecommendationContext = {
        limitations: ["knee pain"],
      };

      const result = evaluateActivitySafety(chairSitToStand, contextWithKneePain);
      expect(result.isEligible).toBe(false);
      expect(result.rejectionReason).toContain("knee");
    });

    it("rejects moderate/invigorating activity when user is experiencing cramps or low energy", () => {
      const sunSalutation = MOVE_ACTIVITY_CATALOG.find(
        (a) => a.id === "move-classical-sun-flow-slow",
      )!;
      const lowEnergyContext: MoveRecommendationContext = {
        energyLevel: "low",
        symptoms: ["cramps"],
      };

      const result = evaluateActivitySafety(sunSalutation, lowEnergyContext);
      expect(result.isEligible).toBe(false);
    });
  });

  /* ─── 14. Empty / Insufficient Context ──────────────────────────────────── */
  describe("14. Empty/insufficient context still produces safe general recommendations", () => {
    it("returns safe, accessible recommendations when provided an empty context object", () => {
      const results = recommendActivities({});
      expect(results.length).toBeGreaterThanOrEqual(3);
      expect(results.length).toBeLessThanOrEqual(5);

      for (const r of results) {
        expect(r.activity.difficulty).toBe("beginner");
        expect(r.matchReasons.length).toBeGreaterThan(0);
      }
    });
  });

  /* ─── 15. Unknown / Unsupported Inputs ──────────────────────────────────── */
  describe("15. Unknown/unsupported context does not crash the recommendation engine", () => {
    it("handles nulls, unknown symptoms, and unmapped cycle phases gracefully", () => {
      const wackyContext: MoveRecommendationContext = {
        cyclePhase: "galactic superphase",
        cycleDay: -999,
        symptoms: ["unknown mystical aura", ""],
        mood: "interstellar",
        energyLevel: null,
        fitnessLevel: null,
      };

      expect(() => recommendActivities(wackyContext)).not.toThrow();
      const results = recommendActivities(wackyContext);
      expect(results.length).toBeGreaterThanOrEqual(3);
    });

    it("normalizeCyclePhaseToMove handles arbitrary strings safely", () => {
      expect(normalizeCyclePhaseToMove(null)).toBeNull();
      expect(normalizeCyclePhaseToMove(undefined)).toBeNull();
      expect(normalizeCyclePhaseToMove("")).toBeNull();
      expect(normalizeCyclePhaseToMove("alien phase")).toBeNull();
      expect(normalizeCyclePhaseToMove("Follicular phase")).toBe("follicular");
    });
  });

  /* ─── 16. Context Adapter Integration ───────────────────────────────────── */
  describe("16. Context Adapter (buildMoveContext)", () => {
    it("derives age group accurately from Date of Birth", () => {
      const now = new Date("2026-09-30T12:00:00Z");
      const dobTeen = new Date("2010-05-15T00:00:00Z"); // age 16
      const dob20s = new Date("1998-02-10T00:00:00Z"); // age 28
      const dob50s = new Date("1974-03-20T00:00:00Z"); // age 52
      const dobSenior = new Date("1955-08-01T00:00:00Z"); // age 71

      expect(deriveAgeGroup(dobTeen, now).group).toBe("teens");
      expect(deriveAgeGroup(dob20s, now).group).toBe("twenties_thirties");
      expect(deriveAgeGroup(dob50s, now).group).toBe("fourties_fifties");
      expect(deriveAgeGroup(dobSenior, now).group).toBe("sixties_plus");
      expect(deriveAgeGroup(null, now).group).toBeNull();
    });

    it("derives energy level from mood and symptoms", () => {
      expect(deriveEnergyLevel("low")).toBe("low");
      expect(deriveEnergyLevel("heavy")).toBe("low");
      expect(deriveEnergyLevel("tender")).toBe("low");
      expect(deriveEnergyLevel("calm")).toBe("steady");
      expect(deriveEnergyLevel("reflective")).toBe("steady");
      expect(deriveEnergyLevel("radiant")).toBe("radiant");
      expect(deriveEnergyLevel("blooming")).toBe("radiant");

      // Fatigue symptom always forces low energy
      expect(deriveEnergyLevel("radiant", ["fatigue"])).toBe("low");
    });

    it("adapts full Bloom profile and daily log into MoveRecommendationContext", () => {
      const mockProfile: DerivedProfile = {
        name: "Aria",
        dob: new Date("1995-06-15T00:00:00Z"),
        lastPeriod: new Date(Date.now() - 2 * 86400000),
        goals: ["Track my cycle"],
        cycleLengthDays: 28,
        periodLengthDays: 5,
        cycleDay: 3,
        daysToNextPeriod: 25,
        nextPeriodDate: new Date(Date.now() + 25 * 86400000),
      };

      const context = buildMoveContext({
        profile: mockProfile,
        symptoms: ["lower back pain", "bloating"], // contains alias
        mood: "tender",
        isOnPeriod: true,
      });

      expect(context.cyclePhase).toBe("period");
      expect(context.cycleDay).toBe(3);
      expect(context.energyLevel).toBe("low");
      expect(context.symptoms).toContain("lower back ache"); // normalized!
      expect(context.ageGroup).toBe("twenties_thirties");
    });
  });

  /* ─── 17. Companion Integration Boundary ────────────────────────────────── */
  describe("17. Companion Integration Boundary (getMoveRecommendations)", () => {
    it("returns structured activity summaries ready for Companion without Gemini involvement", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "menstrual",
        symptoms: ["cramps"],
        energyLevel: "low",
      };

      const summary = getMoveRecommendations(context, 3);
      expect(summary.recommendations.length).toBe(3);
      expect(summary.contextSummary.cyclePhase).toBe("menstrual");
      expect(summary.contextSummary.topSymptoms).toEqual(["cramps"]);
      expect(summary.safetyNotice).toBeUndefined();

      const first = summary.recommendations[0];
      expect(typeof first.id).toBe("string");
      expect(typeof first.name).toBe("string");
      expect(typeof first.durationMinutes).toBe("number");
      expect(first.matchReasons.length).toBeGreaterThan(0);
    });

    it("returns safety notice and empty recommendations if context is acute", () => {
      const acuteContext: MoveRecommendationContext = {
        symptoms: ["chest pain"],
      };

      const summary = getMoveRecommendations(acuteContext);
      expect(summary.recommendations.length).toBe(0);
      expect(summary.safetyNotice).toBeDefined();
    });
  });

  /* ─── 18. Fix 1 — Alternative & Required Equipment Semantics ──────────────── */
  describe("18. Fix 1 — Equipment Alternative & Required Semantics", () => {
    const supportedTreePose = MOVE_ACTIVITY_CATALOG.find(
      (a) => a.id === "move-supported-tree-pose",
    )!;
    const ankleCalfMobility = MOVE_ACTIVITY_CATALOG.find(
      (a) => a.id === "move-ankle-calf-mobility",
    )!;
    const childsPose = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-restorative-childs-pose")!;
    const chairSitToStand = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-chair-sit-to-stand")!;

    it("1. Activity requiring ['wall', 'chair'] alternatives is eligible when user has only ['wall']", () => {
      const result = evaluateActivitySafety(supportedTreePose, {
        availableEquipment: ["wall"],
      });
      expect(result.isEligible).toBe(true);
      expect(isActivityEquipmentCompatible(supportedTreePose, ["wall"])).toBe(true);
    });

    it("2. Activity requiring ['wall', 'chair'] alternatives is eligible when user has only ['chair']", () => {
      const result = evaluateActivitySafety(supportedTreePose, {
        availableEquipment: ["chair"],
      });
      expect(result.isEligible).toBe(true);
      expect(isActivityEquipmentCompatible(supportedTreePose, ["chair"])).toBe(true);
    });

    it("2b. Activity requiring ['wall', 'chair'] is NOT eligible when user has only ['mat']", () => {
      const result = evaluateActivitySafety(supportedTreePose, {
        availableEquipment: ["mat"],
      });
      expect(result.isEligible).toBe(false);
      expect(isActivityEquipmentCompatible(supportedTreePose, ["mat"])).toBe(false);
    });

    it("3. Activity allowing ['chair', 'none'] is eligible when user has only ['none']", () => {
      const result = evaluateActivitySafety(ankleCalfMobility, {
        availableEquipment: ["none"],
      });
      expect(result.isEligible).toBe(true);
      expect(isActivityEquipmentCompatible(ankleCalfMobility, ["none"])).toBe(true);
    });

    it("4. An activity genuinely requiring multiple pieces of equipment still requires all required items", () => {
      expect(childsPose.requiredEquipment).toEqual(["cushion", "mat"]);

      // Ineligible when user only has 'mat'
      const onlyMatResult = evaluateActivitySafety(childsPose, {
        availableEquipment: ["mat"],
      });
      expect(onlyMatResult.isEligible).toBe(false);
      expect(isActivityEquipmentCompatible(childsPose, ["mat"])).toBe(false);

      // Ineligible when user only has 'cushion'
      const onlyCushionResult = evaluateActivitySafety(childsPose, {
        availableEquipment: ["cushion"],
      });
      expect(onlyCushionResult.isEligible).toBe(false);
      expect(isActivityEquipmentCompatible(childsPose, ["cushion"])).toBe(false);

      // Eligible when user has both 'cushion' and 'mat'
      const bothResult = evaluateActivitySafety(childsPose, {
        availableEquipment: ["cushion", "mat"],
      });
      expect(bothResult.isEligible).toBe(true);
      expect(isActivityEquipmentCompatible(childsPose, ["cushion", "mat"])).toBe(true);
    });

    it("5. Does not accidentally make every equipment item optional (single required item is enforced)", () => {
      // chairSitToStand requires 'chair'
      const resultWithoutChair = evaluateActivitySafety(chairSitToStand, {
        availableEquipment: ["none"],
      });
      expect(resultWithoutChair.isEligible).toBe(false);
      expect(resultWithoutChair.rejectionReason).toContain("equipment");
      expect(isActivityEquipmentCompatible(chairSitToStand, ["none"])).toBe(false);

      const resultWithChair = evaluateActivitySafety(chairSitToStand, {
        availableEquipment: ["chair"],
      });
      expect(resultWithChair.isEligible).toBe(true);
      expect(isActivityEquipmentCompatible(chairSitToStand, ["chair"])).toBe(true);
    });
  });

  /* ─── 19. Fix 2 — Dizziness Safety Regression ────────────────────────────── */
  describe("19. Fix 2 — Dizziness Safety & Inversion Gating", () => {
    it("specifically excludes move-legs-up-the-wall when active dizziness is present", () => {
      const legsUpTheWall = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-legs-up-the-wall")!;
      expect(legsUpTheWall).toBeDefined();

      const contextWithDizziness: MoveRecommendationContext = {
        symptoms: ["dizziness"],
      };

      // 1. Direct safety gating evaluation
      const safetyResult = evaluateActivitySafety(legsUpTheWall, contextWithDizziness);
      expect(safetyResult.isEligible).toBe(false);
      expect(
        safetyResult.rejectionReason?.includes("dizziness") ||
          safetyResult.rejectionReason?.includes("Contraindicated"),
      ).toBe(true);

      // 2. Full recommendation engine verification
      const recommendations = recommendActivities(contextWithDizziness);
      const recommendedIds = recommendations.map((r) => r.activity.id);
      expect(recommendedIds).not.toContain("move-legs-up-the-wall");
    });
  });

  /* ─── 20. Fix 3 — Conservative Copy Verification ─────────────────────────── */
  describe("20. Fix 3 — Conservative Copy Verification", () => {
    it("verifies move-ankle-calf-mobility uses conservative wording without physiological claims", () => {
      const ankleActivity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-ankle-calf-mobility")!;
      expect(ankleActivity.description).toContain("encourage gentle movement in the lower legs");
      expect(ankleActivity.description.toLowerCase()).not.toContain("circulation");
    });
  });

  /* ─── 21. Fix 4 — Invalid Duration Handling & Multiple/Competing Goals ───── */
  describe("21. Fix 4 — Invalid Duration Handling & Multiple/Competing Goals", () => {
    it("handles preferredDurationSeconds = 0 without crashing or nonsensical ranking behavior", () => {
      const baseRecs = recommendActivities({});
      const zeroDurationRecs = recommendActivities({ preferredDurationSeconds: 0 });

      expect(zeroDurationRecs.length).toBeGreaterThanOrEqual(3);
      expect(zeroDurationRecs.length).toBeLessThanOrEqual(5);
      expect(zeroDurationRecs.map((r) => r.activity.id)).toEqual(
        baseRecs.map((r) => r.activity.id),
      );
    });

    it("handles negative preferredDurationSeconds without crashing or penalizing activities", () => {
      const baseRecs = recommendActivities({});
      const negativeDurationRecs = recommendActivities({ preferredDurationSeconds: -300 });

      expect(negativeDurationRecs.length).toBeGreaterThanOrEqual(3);
      expect(negativeDurationRecs.length).toBeLessThanOrEqual(5);
      expect(negativeDurationRecs.map((r) => r.activity.id)).toEqual(
        baseRecs.map((r) => r.activity.id),
      );
    });

    it("handles NaN preferredDurationSeconds without crashing or penalizing activities", () => {
      const baseRecs = recommendActivities({});
      const nanDurationRecs = recommendActivities({ preferredDurationSeconds: NaN });

      expect(nanDurationRecs.length).toBeGreaterThanOrEqual(3);
      expect(nanDurationRecs.length).toBeLessThanOrEqual(5);
      expect(nanDurationRecs.map((r) => r.activity.id)).toEqual(baseRecs.map((r) => r.activity.id));
    });

    it("deterministically boosts activities matching multiple goals without breaking bounded recommendations", () => {
      const multiGoalContext: MoveRecommendationContext = {
        goals: ["calm_mind", "boost_energy", "ease_discomfort"],
      };

      const run1 = recommendActivities(multiGoalContext);
      const run2 = recommendActivities(multiGoalContext);

      // Deterministic order and bounded count
      expect(run1.length).toBeGreaterThanOrEqual(3);
      expect(run1.length).toBeLessThanOrEqual(5);
      expect(run1.map((r) => r.activity.id)).toEqual(run2.map((r) => r.activity.id));
      expect(run1.map((r) => r.score)).toEqual(run2.map((r) => r.score));

      // Each recommended activity matches at least one of the requested goals
      for (const rec of run1) {
        const matches = rec.activity.goals.filter((g) => multiGoalContext.goals!.includes(g));
        expect(matches.length).toBeGreaterThan(0);
      }
    });

    it("handles potentially competing goals (e.g. calm_mind vs boost_energy) gracefully and deterministically", () => {
      const competingContext: MoveRecommendationContext = {
        goals: ["calm_mind", "boost_energy"],
      };

      const results = recommendActivities(competingContext);
      expect(results.length).toBeGreaterThanOrEqual(3);
      expect(results.length).toBeLessThanOrEqual(5);

      // Scores are sorted descending
      for (let i = 0; i < results.length - 1; i++) {
        expect(results[i].score).toBeGreaterThanOrEqual(results[i + 1].score);
      }
    });
  });

  /* ─── 22. Recommendation Calibration, Variety & Safety Invariants ───────── */
  describe("22. Recommendation Calibration, Variety & Safety Invariants", () => {
    it("responds meaningfully across all four feeling contexts under follicular, ovulation, luteal, menstrual, and unknown phases", () => {
      const phases = ["menstrual", "follicular", "ovulation", "luteal", null] as const;

      for (const phase of phases) {
        const crampsCtx: MoveRecommendationContext = {
          cyclePhase: phase,
          fitnessLevel: "beginner",
          symptoms: ["cramps"],
          rotationSeed: "2026-12-05",
        };
        const lowEnergyCtx: MoveRecommendationContext = {
          cyclePhase: phase,
          fitnessLevel: "beginner",
          energyLevel: "low",
          symptoms: ["fatigue"],
          rotationSeed: "2026-12-05",
        };
        const bloatingCtx: MoveRecommendationContext = {
          cyclePhase: phase,
          fitnessLevel: "beginner",
          symptoms: ["bloating"],
          rotationSeed: "2026-12-05",
        };
        const feelingGoodCtx: MoveRecommendationContext = {
          cyclePhase: phase,
          fitnessLevel: "beginner",
          energyLevel: "radiant",
          mood: "radiant",
          symptoms: [],
          rotationSeed: "2026-12-05",
        };

        const crampsRec = recommendActivities(crampsCtx, MOVE_ACTIVITY_CATALOG, 3);
        const lowEnergyRec = recommendActivities(lowEnergyCtx, MOVE_ACTIVITY_CATALOG, 3);
        const bloatingRec = recommendActivities(bloatingCtx, MOVE_ACTIVITY_CATALOG, 3);
        const feelingGoodRec = recommendActivities(feelingGoodCtx, MOVE_ACTIVITY_CATALOG, 3);

        expect(crampsRec[0].activity.symptomContexts).toContain("cramps");
        expect(lowEnergyRec[0].activity.intensity).toBe("gentle");
        expect(bloatingRec[0].activity.symptomContexts).toContain("bloating");
        expect(feelingGoodRec.length).toBeGreaterThanOrEqual(3);

        if (phase !== "menstrual") {
          // Non-menstrual feelings must not collapse feeling_good onto the exact same top stretch as low_energy and bloating
          expect(feelingGoodRec[0].activity.intensity).toBe("low");
          expect(feelingGoodRec[0].activity.difficulty).toBe("beginner");
          expect(feelingGoodRec[0].matchReasons).toContain("Energizing option");
          expect(feelingGoodRec[0].activity.id).not.toBe(lowEnergyRec[0].activity.id);
          expect(bloatingRec[0].activity.id).not.toBe(feelingGoodRec[0].activity.id);
        } else {
          // Menstrual phase preserves strong period_supportive priority across contexts
          expect(crampsRec[0].activity.category).toBe("period_supportive");
          expect(crampsRec[0].matchReasons).toContain("Period supportive");
        }
      }
    });

    it("weights explicit primary symptom relevance (+50) above secondary (+30) without assuming index-0 is primary", () => {
      const syntheticPrimaryFirst: Activity = {
        ...MOVE_ACTIVITY_CATALOG[0],
        id: "synthetic-a-secondary-only",
        name: "Secondary Symptom First",
        primarySymptomContexts: [],
        symptomContexts: ["bloating"],
      };
      const syntheticExplicitPrimary: Activity = {
        ...MOVE_ACTIVITY_CATALOG[0],
        id: "synthetic-b-explicit-primary",
        name: "Explicit Primary Symptom",
        primarySymptomContexts: ["bloating"],
        symptomContexts: ["cramps", "bloating"],
      };

      const recs = recommendActivities(
        { symptoms: ["bloating"], fitnessLevel: "beginner" },
        [syntheticPrimaryFirst, syntheticExplicitPrimary],
        2,
      );

      expect(recs.length).toBe(2);
      expect(recs[0].activity.id).toBe("synthetic-b-explicit-primary");
      expect(recs[0].score - recs[1].score).toBe(20); // +50 primary vs +30 secondary
    });

    it("distinguishes unknown availableEquipment (undefined) from explicitly empty ([]) or ['none'] without adding 'No equipment' bias", () => {
      const matActivity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-pelvic-clock-tilts")!;
      const noEquipActivity = MOVE_ACTIVITY_CATALOG.find(
        (a) => a.id === "move-crescent-side-stretch",
      )!;

      // Unknown equipment: neither activity gets a no-equipment bonus or 'No equipment' reason
      const unknownEquipRecs = recommendActivities(
        { cyclePhase: "luteal", energyLevel: "steady" },
        [matActivity, noEquipActivity],
        2,
      );
      expect(unknownEquipRecs[0].score).toBe(unknownEquipRecs[1].score);
      for (const rec of unknownEquipRecs) {
        expect(rec.matchReasons).not.toContain("No equipment");
      }

      // Explicitly empty [] or ['none']: no-equipment activity receives +10 bonus & 'No equipment' reason
      const emptyEquipRecs = recommendActivities(
        { cyclePhase: "luteal", energyLevel: "steady", availableEquipment: [] },
        [matActivity, noEquipActivity],
        2,
      );
      expect(emptyEquipRecs[0].activity.id).toBe("move-crescent-side-stretch");
      expect(emptyEquipRecs[0].score - emptyEquipRecs[1].score).toBe(10);
      expect(emptyEquipRecs[0].matchReasons).toContain("No equipment");

      const noneEquipRecs = recommendActivities(
        { cyclePhase: "luteal", energyLevel: "steady", availableEquipment: ["none"] },
        [matActivity, noEquipActivity],
        2,
      );
      expect(noneEquipRecs.length).toBe(1);
      expect(noneEquipRecs[0].activity.id).toBe("move-crescent-side-stretch");
      expect(noneEquipRecs[0].matchReasons).toContain("No equipment");
    });

    it("promotes beginner-friendly active exercises for Feeling good without relaxing fitness bounds", () => {
      // Unspecified or beginner fitnessLevel must NOT promote intermediate moderate flows
      for (const fitnessLevel of [undefined, null, "beginner"] as const) {
        const recs = recommendActivities({
          cyclePhase: "ovulation",
          energyLevel: "radiant",
          mood: "radiant",
          fitnessLevel,
          rotationSeed: "2026-12-05",
        });

        expect(recs.length).toBeGreaterThanOrEqual(3);
        expect(recs.every((r) => r.activity.difficulty === "beginner")).toBe(true);
        expect(recs.every((r) => r.activity.intensity === "low")).toBe(true);
        expect(recs.some((r) => r.activity.intensity === "moderate")).toBe(false);
      }

      // Intermediate fitnessLevel cleanly promotes already-eligible moderate flows
      const intermediateRecs = recommendActivities({
        cyclePhase: "ovulation",
        energyLevel: "radiant",
        mood: "radiant",
        fitnessLevel: "intermediate",
        rotationSeed: "2026-12-05",
      });
      expect(intermediateRecs[0].activity.intensity).toBe("moderate");
      expect(intermediateRecs[0].matchReasons).toContain("Energizing option");
    });

    it("preserves conservative safety and low-energy restrictions when fatigue was logged alongside Feeling good", () => {
      const ctx: MoveRecommendationContext = {
        cyclePhase: "ovulation",
        symptoms: ["fatigue"],
        energyLevel: "radiant",
        mood: "radiant",
        fitnessLevel: "intermediate",
      };

      const recs = recommendActivities(ctx);
      expect(recs.length).toBeGreaterThanOrEqual(3);
      expect(recs.every((r) => r.activity.intensity !== "moderate" && r.activity.intensity !== "invigorating")).toBe(true);
      expect(recs[0].activity.intensity).toBe("gentle");
    });

    it("uses deterministic date-seeded tie-breaking that rotates across dates while preserving identical-seed determinism and fallback ordering", () => {
      const baseCtx: MoveRecommendationContext = {
        cyclePhase: "ovulation",
        energyLevel: "radiant",
        mood: "radiant",
        fitnessLevel: "beginner",
      };

      // Identical seed produces exact identical ordering across repeated calls
      const day1A = recommendActivities({ ...baseCtx, rotationSeed: "2026-12-05" });
      const day1B = recommendActivities({ ...baseCtx, rotationSeed: "2026-12-05" });
      expect(day1A.map((r) => r.activity.id)).toEqual(day1B.map((r) => r.activity.id));

      // Different dates produce deterministic rotation among tied top activities
      const topIdsAcrossDates = new Set<string>();
      for (let d = 1; d <= 20; d++) {
        const recs = recommendActivities({
          ...baseCtx,
          rotationSeed: `2026-12-${String(d).padStart(2, "0")}`,
        });
        topIdsAcrossDates.add(recs[0].activity.id);
      }
      expect(topIdsAcrossDates.size).toBeGreaterThan(1);

      // Omitting seed preserves deterministic alphabetical fallback among equal scores
      const unseeded = recommendActivities(baseCtx);
      const topScore = unseeded[0].score;
      const tiedTopIds = unseeded.filter((r) => r.score === topScore).map((r) => r.activity.id);
      expect(tiedTopIds).toEqual([...tiedTopIds].sort((a, b) => a.localeCompare(b)));

      // Rotation never allows a lower-scored activity to outrank a higher-scored one
      const goalCtx: MoveRecommendationContext = {
        cyclePhase: "ovulation",
        goals: ["calm_mind"],
        rotationSeed: "2026-12-05",
      };
      const goalRecs = recommendActivities(goalCtx);
      for (let i = 0; i < goalRecs.length - 1; i++) {
        expect(goalRecs[i].score).toBeGreaterThanOrEqual(goalRecs[i + 1].score);
      }
    });

    it("applies mild recent-activity penalty (max 15 pts) without overriding symptom suitability, and enforces strict account isolation", () => {
      const now = Date.UTC(2026, 11, 5, 12, 0, 0);
      const sessions: CompletedMoveSession[] = [
        {
          id: "s-user-a-1",
          activityId: "move-seated-torso-twists",
          activityName: "Seated Gentle Torso Twists",
          durationSeconds: 300,
          completedAt: now - 3600_000, // 1h ago
          dateKey: "2026-12-5",
          userId: "user-A",
        },
        {
          id: "s-user-a-dup",
          activityId: "move-seated-torso-twists",
          activityName: "Seated Gentle Torso Twists",
          durationSeconds: 300,
          completedAt: now - 7200_000, // 2h ago duplicate
          dateKey: "2026-12-5",
          userId: "user-A",
        },
        {
          id: "s-user-b-1",
          activityId: "move-gentle-cat-cow",
          activityName: "Gentle Cat-Cow Flow",
          durationSeconds: 360,
          completedAt: now - 1800_000, // 30m ago, OTHER user
          dateKey: "2026-12-5",
          userId: "user-B",
        },
        {
          id: "s-legacy-unowned",
          activityId: "move-reclining-butterfly",
          activityName: "Reclining Butterfly with Support",
          durationSeconds: 480,
          completedAt: now - 1800_000, // unowned session
          dateKey: "2026-12-5",
        },
        {
          id: "s-invalid-ts",
          activityId: "move-pelvic-clock-tilts",
          activityName: "Supine Pelvic Tilts",
          durationSeconds: 360,
          completedAt: NaN,
          dateKey: "2026-12-5",
          userId: "user-A",
        },
        {
          id: "s-future-ts",
          activityId: "move-legs-up-the-wall",
          activityName: "Legs Up the Wall (Viparita Karani)",
          durationSeconds: 600,
          completedAt: now + 86_400_000, // corrupted future timestamp
          dateKey: "2026-12-6",
          userId: "user-A",
        },
      ];

      // Strict user scoping: only user-A's valid, deduplicated session is returned
      expect(selectRecentCompletedActivityIdsForUser(sessions, "user-A", now)).toEqual([
        "move-seated-torso-twists",
      ]);
      expect(selectRecentCompletedActivityIdsForUser(sessions, "user-B", now)).toEqual([
        "move-gentle-cat-cow",
      ]);
      expect(selectRecentCompletedActivityIdsForUser(sessions, null, now)).toEqual([]);

      // Mild recency penalty (-15) shifts an equally suited activity down without overriding symptom match
      const withoutHistory = recommendActivities({
        cyclePhase: "ovulation",
        symptoms: ["bloating"],
        fitnessLevel: "beginner",
      });
      const withHistory = recommendActivities({
        cyclePhase: "ovulation",
        symptoms: ["bloating"],
        fitnessLevel: "beginner",
        recentActivityIds: ["move-seated-torso-twists"],
      });

      const baseTopScore = withoutHistory.find(
        (r) => r.activity.id === "move-seated-torso-twists",
      )!.score;
      const penalizedEntry = withHistory.find(
        (r) => r.activity.id === "move-seated-torso-twists",
      );
      if (penalizedEntry) {
        expect(baseTopScore - penalizedEntry.score).toBe(15);
      }
      // Symptom-matched activities still outrank non-symptom activities
      expect(withHistory[0].activity.symptomContexts).toContain("bloating");
    });

    it("handles missing profile, null context fields, and preserves Bloom Companion compatibility", () => {
      const built = buildMoveContext({
        profile: null,
        mood: null,
        symptoms: undefined,
      });
      expect(built.cyclePhase).toBeNull();
      expect(built.energyLevel).toBe("steady");
      expect(built.fitnessLevel).toBe("beginner");

      const recs = recommendActivities(built);
      expect(recs.length).toBeGreaterThanOrEqual(3);

      const companion = getMoveRecommendations({ cyclePhase: "follicular", energyLevel: "radiant" }, 3);
      expect(companion.recommendations.length).toBe(3);
      expect(companion.safetyNotice).toBeUndefined();
    });
  });
});
