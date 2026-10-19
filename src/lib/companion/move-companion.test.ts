import { describe, expect, it } from "bun:test";
import {
  COMPANION_ACTION_TYPES,
  COMPANION_READ_ACTIONS,
  createCompanionActionProposal,
  validateCompanionActionProposal,
} from "./actions";
import {
  matchReadActionIntent,
  detectMoveCategory,
  detectRequestedDurationMinutes,
  isMovementRecommendationRequest,
} from "./read-actions";
import { matchNavigationIntent, resolveNavigationRoute } from "./navigation-actions";
import {
  executeCompanionReadAction,
  formatReadActionResponse,
  type MoveRecommendationsReadData,
} from "./read-action-executor";
import { buildCompanionContext } from "./context";
import {
  buildMoveContextFromCompanionContext,
  MOVE_ACTIVITY_CATALOG,
  type ActivityCategory,
} from "@/lib/move";
import { sanitizeCompanionSafety } from "./persona";

describe("Bloom Companion × Move & Flow Integration (Phase 1)", () => {
  /* ─── 1. Action Contract & Registry ──────────────────────────────────── */
  describe("1. Action Contract & Registration", () => {
    it("registers get_move_recommendations in COMPANION_READ_ACTIONS and COMPANION_ACTION_TYPES", () => {
      expect(COMPANION_READ_ACTIONS).toContain("get_move_recommendations");
      expect(COMPANION_ACTION_TYPES).toContain("get_move_recommendations");
    });

    it("creates and validates valid get_move_recommendations proposals with requiresConfirmation === false", () => {
      const proposals = [
        createCompanionActionProposal("get_move_recommendations", {}),
        createCompanionActionProposal("get_move_recommendations", { category: "yoga" }),
        createCompanionActionProposal("get_move_recommendations", {
          category: "stretching",
          durationMinutes: 15,
          symptom: "cramps",
        }),
      ];

      for (const p of proposals) {
        const val = validateCompanionActionProposal(p);
        expect(val.success).toBe(true);
        if (val.success) {
          expect(val.data.requiresConfirmation).toBe(false);
          expect(val.data.action).toBe("get_move_recommendations");
        }
      }
    });

    it("rejects invalid payloads on get_move_recommendations", () => {
      const invalidProposal = {
        action: "get_move_recommendations",
        payload: {
          category: "invalid_extreme_crossfit",
        },
        requiresConfirmation: false,
      };
      const val = validateCompanionActionProposal(invalidProposal);
      expect(val.success).toBe(false);
    });
  });

  /* ─── 2. Intent Matching & Disqualification ──────────────────────────── */
  describe("2. Natural Language Intent Matching & Disqualification", () => {
    it("matches canonical movement recommendation requests", () => {
      const testCases: Array<{
        message: string;
        expectedCategory?: ActivityCategory;
        expectedMinutes?: number;
      }> = [
        { message: "Recommend a gentle movement", expectedCategory: "gentle_movement" },
        { message: "Can you recommend an exercise for today?" },
        { message: "What stretches should I do today?", expectedCategory: "stretching" },
        { message: "Recommend some exercises for cramps", expectedCategory: "period_supportive" },
        { message: "What yoga is good for low energy?", expectedCategory: "yoga" },
        { message: "Show me movement recommendations" },
        {
          message: "Give me a 10 minute stretch",
          expectedCategory: "stretching",
          expectedMinutes: 10,
        },
        { message: "Suggest an exercise for today" },
        { message: "What workout can I do today?" },
        { message: "Movement recommendations for today" },
        { message: "Show me some gentle mobility recommendations", expectedCategory: "mobility" },
      ];

      for (const tc of testCases) {
        const proposal = matchReadActionIntent(tc.message);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_move_recommendations");
        if (proposal && proposal.action === "get_move_recommendations") {
          if (tc.expectedCategory) {
            expect(proposal.payload.category).toBe(tc.expectedCategory);
          }
          if (tc.expectedMinutes) {
            expect(proposal.payload.durationMinutes).toBe(tc.expectedMinutes);
          }
        }
      }
    });

    it("extracts categories accurately via detectMoveCategory", () => {
      expect(detectMoveCategory("recommend some gentle yoga")).toBe("yoga");
      expect(detectMoveCategory("what stretches can i do?")).toBe("stretching");
      expect(detectMoveCategory("suggest a mobility routine")).toBe("mobility");
      expect(detectMoveCategory("exercises for period cramps")).toBe("period_supportive");
      expect(detectMoveCategory("gentle movement for today")).toBe("gentle_movement");
      expect(detectMoveCategory("bodyweight strength")).toBe("strength");
      expect(detectMoveCategory("something completely unrelated")).toBeUndefined();
    });

    it("extracts requested duration minutes via detectRequestedDurationMinutes", () => {
      expect(detectRequestedDurationMinutes("give me a 10 min stretch")).toBe(10);
      expect(detectRequestedDurationMinutes("suggest a 15 minute yoga session")).toBe(15);
      expect(detectRequestedDurationMinutes("5 mins of mobility")).toBe(5);
      expect(detectRequestedDurationMinutes("just some stretches")).toBeUndefined();
    });

    it("preserves navigation precedence and never hijacks navigation commands", () => {
      const navPhrases = [
        "Take me to dashboard",
        "Open cycle",
        "Go to journal",
        "Take me to me",
        "Open symptoms",
        "Take me to move",
        "Open move screen",
        "Go to move",
      ];

      for (const phrase of navPhrases) {
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).toBeNull();
      }
    });

    it("strictly ignores write actions and imperative tracking requests", () => {
      const writePhrases = [
        "Log 15 minutes of yoga",
        "Record my workout",
        "Track my stretching today",
        "Save 10 minutes of movement",
        "Log cramps",
      ];

      for (const phrase of writePhrases) {
        expect(matchReadActionIntent(phrase)).toBeNull();
      }
    });

    it("does not hijack ordinary conversational discussions about exercise", () => {
      const conversationalPhrases = [
        "Why do people stretch in the morning?",
        "Is exercise good during luteal phase?",
        "Tell me about yoga",
        "Can you explain mobility exercises?",
        "I walked 5 miles earlier today",
      ];

      for (const phrase of conversationalPhrases) {
        expect(matchReadActionIntent(phrase)).toBeNull();
      }
    });

    it("does not hijack existing read actions or Nourish inquiries", () => {
      expect(matchReadActionIntent("What phase am I in?")?.action).toBe("get_cycle_phase");
      expect(matchReadActionIntent("What did I log today?")?.action).toBe("get_today_summary");
      expect(matchReadActionIntent("How much water did I drink today?")?.action).toBe(
        "get_hydration_status",
      );
      expect(matchReadActionIntent("When is my next period?")?.action).toBe(
        "get_cycle_predictions",
      );
      expect(matchReadActionIntent("What should I eat for dinner?")).toBeNull();
    });

    it("reliably routes all Phase 1.1 movement benchmark phrases to get_move_recommendations", () => {
      const benchmarkPhrases = [
        "What exercises do you recommend?",
        "Give me an evening stretch.",
        "Neck and shoulder stretch.",
        "Can you suggest a stretch?",
        "What movement should I do today?",
        "Recommend a gentle movement for today.",
        "Suggest a 10-minute stretch.",
      ];

      for (const phrase of benchmarkPhrases) {
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_move_recommendations");
      }

      // Check duration parsing on hyphenated 10-minute stretch
      const tenMin = matchReadActionIntent("Suggest a 10-minute stretch.");
      expect(tenMin).not.toBeNull();
      if (tenMin && tenMin.action === "get_move_recommendations") {
        expect(tenMin.payload.durationMinutes).toBe(10);
      }
    });

    it("verifies Move navigation phrases are classified strictly as navigation, not movement recommendations", () => {
      const moveNavPhrases = [
        "Take me to Move",
        "Open Move",
        "Go to Move & Flow",
        "Show me the Move screen",
      ];

      for (const phrase of moveNavPhrases) {
        // 1. Navigation matcher must recognize them and map to screen 'move'
        const navProposal = matchNavigationIntent(phrase);
        expect(navProposal).not.toBeNull();
        expect(navProposal?.action).toBe("navigate_to_screen");
        if (navProposal && navProposal.action === "navigate_to_screen") {
          expect(navProposal.payload.screen).toBe("move");
        }
        expect(resolveNavigationRoute(navProposal!)).toBe("/move");

        // 2. Read action matcher must return null (strict navigation precedence)
        expect(matchReadActionIntent(phrase)).toBeNull();
      }
    });

    it("keeps workout logging and tracking requests strictly distinct from recommendations", () => {
      const loggingPhrases = [
        "Log my 20-minute workout",
        "Track today's stretch",
        "Log 15 min yoga",
        "Record my 30-minute walk",
        "Save today's workout",
      ];

      for (const phrase of loggingPhrases) {
        expect(matchReadActionIntent(phrase)).toBeNull();
        expect(isMovementRecommendationRequest(phrase)).toBe(false);
      }
    });

    it("catches unmatched exercise-selection requests via deterministic fallback to prevent Gemini hallucinations", () => {
      const fallbackPhrases = [
        "Can you find me an exercise?",
        "Any movement recommendations?",
        "What's a good stretch for today?",
      ];

      for (const phrase of fallbackPhrases) {
        expect(isMovementRecommendationRequest(phrase)).toBe(true);
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_move_recommendations");
      }
    });

    it("generates catalog-grounded recommendations for 'Neck and shoulder stretch' and 'Give me an evening stretch'", () => {
      const companionContext = buildCompanionContext({
        profile: {
          name: "Sara",
          goals: ["calm_mind"],
          lastPeriod: new Date("2026-10-01"),
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: new Date("2026-10-17"),
      });

      // 1. "Neck and shoulder stretch."
      const neckResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage: "Neck and shoulder stretch.",
      });
      expect(neckResult.status).toBe("success");
      if (neckResult.status === "success") {
        const data = neckResult.data as MoveRecommendationsReadData;
        expect(data.hasRecommendations).toBe(true);
        const catalogIds = MOVE_ACTIVITY_CATALOG.map((a) => a.id);
        for (const rec of data.recommendations) {
          expect(catalogIds).toContain(rec.id);
        }
        // Verify Neck & Shoulder Gentle Unwind is recommended with exact catalog details
        const neckActivity = data.recommendations.find((r) => r.id === "move-neck-shoulder-unwind");
        expect(neckActivity).toBeDefined();
        expect(neckActivity?.name).toBe("Neck & Shoulder Gentle Unwind");
        const formatted = formatReadActionResponse("get_move_recommendations", data, {
          userMessage: "Neck and shoulder stretch.",
        });
        expect(formatted).toContain(data.recommendations[0].name);
      }

      // 2. "Give me an evening stretch."
      const eveningResult = executeCompanionReadAction(
        "get_move_recommendations",
        companionContext,
        { userMessage: "Give me an evening stretch." },
      );
      expect(eveningResult.status).toBe("success");
      if (eveningResult.status === "success") {
        const data = eveningResult.data as MoveRecommendationsReadData;
        expect(data.hasRecommendations).toBe(true);
        const catalogIds = MOVE_ACTIVITY_CATALOG.map((a) => a.id);
        for (const rec of data.recommendations) {
          expect(catalogIds).toContain(rec.id);
        }
        const formatted = formatReadActionResponse("get_move_recommendations", data, {
          userMessage: "Give me an evening stretch.",
        });
        expect(formatted).toContain(data.recommendations[0].name);
      }
    });
  });

  /* ─── 3. Context Adapter (Zero Fabrication) ───────────────────────────── */
  describe("3. Move Context Adapter & Truthful Data Mapping", () => {
    it("faithfully maps available CompanionContext without fabricating missing data", () => {
      const companionContext = buildCompanionContext({
        profile: {
          name: "Maya",
          goals: ["calm_mind", "ease_discomfort"],
          lastPeriod: new Date("2026-10-01"),
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: new Date("2026-10-15"),
        todayMood: "tender",
        todaySymptoms: ["cramps", "fatigue"],
      });

      const moveContext = buildMoveContextFromCompanionContext(companionContext, {
        userMessage: "recommend a 10 min stretch",
        payload: {
          category: "stretching",
          durationMinutes: 10,
        },
      });

      // Truthful mappings
      expect(moveContext.cycleDay).toBe(15);
      expect(moveContext.symptoms).toContain("cramps");
      expect(moveContext.symptoms).toContain("fatigue");
      expect(moveContext.mood).toBe("tender");
      expect(moveContext.energyLevel).toBe("low"); // fatigue/tender -> low energy
      expect(moveContext.preferredDurationSeconds).toBe(600); // 10 minutes * 60
      expect(moveContext.goals).toEqual(["calm_mind", "ease_discomfort"]);

      // Unprovided fields MUST NOT be fabricated
      expect(moveContext.fitnessLevel).toBeNull();
      expect(moveContext.ageGroup).toBeNull();
      expect(moveContext.userAge).toBeNull();
      expect(moveContext.limitations).toBeUndefined();
      expect(moveContext.availableEquipment).toBeUndefined();
    });

    it("safely handles empty/partial companion context without crashing", () => {
      const emptyCompanion = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-17"),
      });

      const moveContext = buildMoveContextFromCompanionContext(emptyCompanion);
      expect(moveContext.cyclePhase).toBeNull();
      expect(moveContext.cycleDay).toBeNull();
      expect(moveContext.symptoms).toEqual([]);
      expect(moveContext.energyLevel).toBe("steady");
      expect(moveContext.fitnessLevel).toBeNull();
      expect(moveContext.userAge).toBeNull();
    });
  });

  /* ─── 4. Acute Health Safety Gating & Overrides ───────────────────────── */
  describe("4. Acute Health Safety Gating & Overrides", () => {
    const acuteFlags = [
      "chest pain",
      "shortness of breath",
      "fever",
      "fainting",
      "acute injury",
      "severe pain",
    ];

    for (const flag of acuteFlags) {
      it(`overrides recommendations and provides medical guidance when user mentions '${flag}'`, () => {
        const companionContext = buildCompanionContext({
          profile: null,
          todayDate: new Date("2026-10-17"),
        });

        const userMessage = `recommend an exercise, I have ${flag}`;
        const execResult = executeCompanionReadAction(
          "get_move_recommendations",
          companionContext,
          {
            userMessage,
          },
        );

        expect(execResult.status).toBe("success");
        if (execResult.status === "success") {
          const moveData = execResult.data as MoveRecommendationsReadData;
          expect(moveData.hasSafetyPause).toBe(true);
          expect(moveData.hasRecommendations).toBe(false);
          expect(moveData.recommendations.length).toBe(0);

          const reply = formatReadActionResponse("get_move_recommendations", moveData, {
            userMessage,
          });
          expect(reply).toContain("Your safety comes first");
          expect(reply).toContain("physical movement should be paused");
          expect(reply).toContain("consult a healthcare professional");
          expect(reply).not.toContain("🌸 **");
        }
      });
    }
  });

  /* ─── 5. Activity-Specific Contraindications ──────────────────────────── */
  describe("5. Activity-Specific Contraindications & Gating", () => {
    it("excludes inversions and elevated-leg postures when active dizziness is present", () => {
      const companionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-17"),
        todaySymptoms: ["dizziness"],
      });

      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage: "recommend some gentle movement",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.hasSafetyPause).toBe(false);

        // move-legs-up-the-wall is an inversion/elevated-leg posture and MUST be excluded
        const ids = moveData.recommendations.map((r) => r.id);
        expect(ids).not.toContain("move-legs-up-the-wall");

        // Any returned activity must be gentle intensity and not strength
        for (const r of moveData.recommendations) {
          expect(r.intensity).toBe("gentle");
          expect(r.category).not.toBe("strength");
        }
      }
    });

    it("rejects moderate and invigorating intensity during low energy or period discomfort", () => {
      const lowEnergyContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-17"),
        todayMood: "low",
        todaySymptoms: ["fatigue", "cramps"],
      });

      const execResult = executeCompanionReadAction("get_move_recommendations", lowEnergyContext, {
        userMessage: "recommend some exercises",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.hasSafetyPause).toBe(false);

        for (const r of moveData.recommendations) {
          expect(r.intensity).not.toBe("moderate");
          expect(r.intensity).not.toBe("invigorating");
        }
      }
    });
  });

  /* ─── 6. Catalog Grounding & Invariants ───────────────────────────────── */
  describe("6. Canonical Catalog Grounding & Invariants", () => {
    it("derives all recommendation IDs, names, durations, and instructions from MOVE_ACTIVITY_CATALOG", () => {
      const companionContext = buildCompanionContext({
        profile: {
          name: "Elena",
          goals: [],
          lastPeriod: new Date("2026-10-14"),
          cycleLength: "28",
          periodLength: "5",
        },
        todayDate: new Date("2026-10-17"),
        todaySymptoms: ["cramps"],
      });

      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage: "recommend a gentle movement for cramps",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.recommendations.length).toBeGreaterThan(0);

        const catalogMap = new Map(MOVE_ACTIVITY_CATALOG.map((a) => [a.id, a]));

        for (const rec of moveData.recommendations) {
          const catalogItem = catalogMap.get(rec.id);
          expect(catalogItem).toBeDefined();
          if (catalogItem) {
            expect(rec.name).toBe(catalogItem.name);
            expect(rec.category).toBe(catalogItem.category);
            expect(rec.durationMinutes).toBe(Math.round(catalogItem.durationSeconds / 60));
            expect(rec.intensity).toBe(catalogItem.intensity);
            expect(rec.description).toBe(catalogItem.description);
            expect(rec.instructions).toEqual([...catalogItem.instructions]);
            expect(rec.safetyNotes).toEqual([...catalogItem.safetyNotes]);
          }
        }

        const formatted = formatReadActionResponse("get_move_recommendations", moveData);
        expect(formatted).toContain("Here is a gentle, catalog-grounded movement");
        expect(formatted).toContain(moveData.recommendations[0].name);
        expect(formatted).toContain(moveData.recommendations[0].description);
        expect(formatted).toContain("How to begin");
        expect(formatted).toContain("Safety note");
      }
    });
  });

  /* ─── 7. Safe Fallback Handling ───────────────────────────────────────── */
  describe("7. Safe Non-Clinical Fallback When No Activity Is Suitable", () => {
    it("returns a warm, non-clinical fallback when no activities match", () => {
      const emptyData: MoveRecommendationsReadData = {
        hasSafetyPause: false,
        safetyNotice: null,
        hasRecommendations: false,
        recommendations: [],
        contextSummary: {
          topSymptoms: [],
        },
      };

      const reply = formatReadActionResponse("get_move_recommendations", emptyData);
      expect(reply).toContain(
        "I don't have a movement recommendation that feels like a safe and comfortable match right now",
      );
      expect(reply).toContain(
        "Please take things gently and give your body the rest it needs today",
      );
      // Must not sound like a medical determination
      expect(reply).not.toContain("diagnosis");
      expect(reply).not.toContain("clinical");
      expect(reply).not.toContain("medically contraindicated");
    });
  });

  /* ─── 8. Persona Defense-in-Depth & Sanitizer ─────────────────────────── */
  describe("8. Persona Defense-in-Depth & Sanitizer", () => {
    it("sanitizes ungrounded exercise prescription claims (reps and sets)", () => {
      const rawAIExtremeReply =
        "You should do 3 sets of 10 squats and 15 lunges to build leg strength.";
      const sanitized = sanitizeCompanionSafety(rawAIExtremeReply);
      expect(sanitized).not.toContain("3 sets of 10 squats");
      expect(sanitized).toContain("Move & Flow offers gentle, catalog-grounded sessions");
    });

    it("leaves safe conversational replies unaltered", () => {
      const safeReply =
        "Taking a gentle walk or resting with a warm tea can be wonderful today. 🌸";
      expect(sanitizeCompanionSafety(safeReply)).toBe(safeReply);
    });
  });

  /* ─── 9. Duration Honesty & Catalog Combinations ─────────────────────── */
  describe("9. Duration Honesty & Catalog Combinations", () => {
    it("recommends a safe combination of two canonical catalog activities for 'Suggest a 10-minute stretch'", () => {
      const companionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-18"),
      });

      const userMessage = "Suggest a 10-minute stretch";
      const proposal = matchReadActionIntent(userMessage);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("get_move_recommendations");

      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage,
        payload: proposal?.payload,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.hasRecommendations).toBe(true);
        expect(moveData.requestedDurationMinutes).toBe(10);

        const reply = formatReadActionResponse("get_move_recommendations", moveData, {
          userMessage,
        });

        // 1. Accurately explains total combined duration
        expect(reply).toContain(
          "safe combination of two catalog-grounded activities (~10 mins total)",
        );
        // 2. Both activities are canonical catalog items
        expect(reply).toContain("Neck & Shoulder Gentle Unwind");
        expect(reply).toContain("Seated Gentle Torso Twists");
        // 3. Accurately states individual durations (~5 mins each)
        expect(reply).toContain("~5 mins");
        // 4. Includes practical instructions and safety notes
        expect(reply).toContain("How to begin");
        expect(reply).toContain("Safety note");
        // 5. Does not invent a single 10-minute stretch activity
        const catalogNames = MOVE_ACTIVITY_CATALOG.map((a) => a.name);
        expect(catalogNames).toContain("Neck & Shoulder Gentle Unwind");
        expect(catalogNames).toContain("Seated Gentle Torso Twists");
      }
    });

    it("honestly explains when closest safe catalog activity is shorter than requested (e.g. 20-minute stretch)", () => {
      const companionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-18"),
      });

      const userMessage = "Suggest a 20-minute stretch";
      const proposal = matchReadActionIntent(userMessage);
      expect(proposal).not.toBeNull();

      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage,
        payload: proposal?.payload,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.hasRecommendations).toBe(true);

        const reply = formatReadActionResponse("get_move_recommendations", moveData, {
          userMessage,
        });

        // 1. Clearly states closest suitable option is shorter than requested
        expect(reply).toContain(
          "You requested a 20-minute session, but our closest safe catalog option is shorter",
        );
        // 2. Never implies a shorter activity fulfills a 20-minute request
        expect(reply).not.toContain("Here is a 20-minute stretch");
        expect(reply).not.toContain("(~20 mins");
        // 3. Grounded in catalog activity with its real duration
        expect(reply).toContain("Standing Crescent Side Bend");
        expect(reply).toContain("~4 mins");
      }
    });

    it("strictly prioritizes safety pause over duration requests during acute symptoms", () => {
      const companionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-18"),
      });

      const userMessage = "Suggest a 10-minute stretch, I have chest pain";
      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.hasSafetyPause).toBe(true);
        expect(moveData.hasRecommendations).toBe(false);

        const reply = formatReadActionResponse("get_move_recommendations", moveData, {
          userMessage,
        });

        // Medical assessment guidance, no activities recommended
        expect(reply).toContain("Your safety comes first");
        expect(reply).toContain("consult a healthcare professional");
        expect(reply).not.toContain("Neck & Shoulder Gentle Unwind");
        expect(reply).not.toContain("combination");
      }
    });
  });

  /* ─── 10. Evening Intent & Deterministic Ranking ─────────────────────── */
  describe("10. Evening Intent & Deterministic Ranking", () => {
    it("ranks calming unwind activities #1 for evening stretch requests via calm_mind goal", () => {
      const companionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-18"),
      });

      const eveningMessage = "Give me an evening stretch";
      const proposal = matchReadActionIntent(eveningMessage);
      expect(proposal).not.toBeNull();

      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage: eveningMessage,
        payload: proposal?.payload,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.recommendations.length).toBeGreaterThanOrEqual(1);

        // Neck & Shoulder Gentle Unwind ranks #1 because of calm_mind / restful_recovery goals
        const topRec = moveData.recommendations[0];
        expect(topRec.id).toBe("move-neck-shoulder-unwind");
        expect(topRec.name).toBe("Neck & Shoulder Gentle Unwind");
        expect(topRec.matchReasons).toContain("Calming unwind");

        const reply = formatReadActionResponse("get_move_recommendations", moveData, {
          userMessage: eveningMessage,
        });
        expect(reply).toContain("Neck & Shoulder Gentle Unwind");
        expect(reply).toContain("Calming unwind");
      }
    });

    it("ranks Standing Crescent Side Bend #1 for generic stretch requests without evening intent", () => {
      const companionContext = buildCompanionContext({
        profile: null,
        todayDate: new Date("2026-10-18"),
      });

      const genericMessage = "Suggest a stretch";
      const proposal = matchReadActionIntent(genericMessage);
      expect(proposal).not.toBeNull();

      const execResult = executeCompanionReadAction("get_move_recommendations", companionContext, {
        userMessage: genericMessage,
        payload: proposal?.payload,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const moveData = execResult.data as MoveRecommendationsReadData;
        expect(moveData.recommendations.length).toBeGreaterThanOrEqual(1);

        // Standing Crescent Side Bend ranks #1 for generic stretch
        const topRec = moveData.recommendations[0];
        expect(topRec.id).toBe("move-crescent-side-stretch");
        expect(topRec.name).toBe("Standing Crescent Side Bend");
        expect(topRec.matchReasons).not.toContain("Calming unwind");
      }
    });
  });
});
