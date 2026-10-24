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
  type WellnessSummaryReadData,
} from "./read-action-executor";
import {
  buildCompanionContext,
  getMovementHistoryWindow,
  resolveCompanionReferenceDate,
} from "./context";
import { companionInputSchema } from "@/lib/api/companion.functions";
import { readCurrentCompanionContext } from "./client-context";
import {
  readAllMoveSessions,
  recordMoveSession,
  clearLocalMoveSessions,
} from "@/lib/move/move-session-store";
import {
  buildMoveContextFromCompanionContext,
  MOVE_ACTIVITY_CATALOG,
  type ActivityCategory,
} from "@/lib/move";
import { sanitizeCompanionSafety } from "./persona";
import {
  mergeMovementSessions,
  deriveTodayMovement,
  type MergedMovementSession,
} from "./historical-context";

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

  /* ─── 11. Phase 4: Companion Awareness of Completed Movement ─────────── */
  describe("11. Phase 4: Companion Awareness of Completed Movement & Intent Routing", () => {
    const pastMovementQueries = [
      "What movement did I complete today?",
      "Have I done any gentle movement today?",
      "Which activity did I finish?",
      "How much movement have I done today?",
      "What movement did I do today?",
      "Did I complete any movement today?",
      "Did I finish a flow today?",
      "Did I finish any activity today?",
      "What did I complete in Move & Flow today?",
      "Show my completed movement today",
    ];

    it("routes past-movement questions to get_wellness_summary with subtype completed_movement", () => {
      for (const query of pastMovementQueries) {
        const proposal = matchReadActionIntent(query);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_wellness_summary");
        expect((proposal?.payload as { subtype?: string })?.subtype).toBe("completed_movement");
      }
    });

    it("NEVER hijacks past-movement questions into new movement recommendations", () => {
      for (const query of pastMovementQueries) {
        expect(isMovementRecommendationRequest(query)).toBe(false);
        const proposal = matchReadActionIntent(query);
        expect(proposal?.action).not.toBe("get_move_recommendations");
      }
    });

    it("continues routing new recommendation requests to get_move_recommendations", () => {
      const recQueries = [
        "Recommend a gentle stretch",
        "Suggest a gentle flow",
        "What movement should I do today?",
        "Recommend some exercises for cramps",
        "What stretches should I do today?",
      ];

      for (const query of recQueries) {
        expect(isMovementRecommendationRequest(query)).toBe(true);
        const proposal = matchReadActionIntent(query);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_move_recommendations");
      }
    });

    it("truthfully reports 0 completed sessions when none exist", () => {
      const ctx = buildCompanionContext({
        todayMovement: {
          completedCount: 0,
          totalDurationMinutes: 0,
          sessions: [],
        },
      });

      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: "What movement did I complete today?",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage: "What movement did I complete today?",
        });
        expect(reply).toContain("No completed Move & Flow sessions are recorded for today.");
      }
    });

    it("does not confuse the general 'gentle movement' wellness tag with a completed session", () => {
      const ctx = buildCompanionContext({
        todaySymptoms: ["gentle movement", "warm bath"],
        todayMovement: {
          completedCount: 0,
          totalDurationMinutes: 0,
          sessions: [],
        },
      });

      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: "What movement did I complete today?",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage: "What movement did I complete today?",
        });
        expect(reply).toContain("No completed Move & Flow sessions are recorded for today.");
        expect(reply).toContain("While you noted gentle movement in your daily check-in");
        expect(reply).toContain("no guided Move & Flow activities have been completed");
      }
    });

    it("truthfully summarizes a single completed session with canonical name and recorded duration", () => {
      const today = new Date();
      const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 1,
          totalDurationMinutes: 5,
          sessions: [
            {
              activityId: "move-neck-shoulder-unwind",
              activityName: "Neck & Shoulder Gentle Unwind",
              category: "stretching",
              durationMinutes: 5,
              completedAt: Date.now(),
              dateKey: todayISO,
            },
          ],
        },
      });

      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: "What movement did I complete today?",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage: "What movement did I complete today?",
        });
        expect(reply).toContain("Neck & Shoulder Gentle Unwind");
        expect(reply).toContain("5 minutes");
        expect(reply).not.toContain("0 completed");
      }
    });

    it("truthfully summarizes multiple completed sessions (at most three) with concise total duration", () => {
      const today = new Date();
      const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 2,
          totalDurationMinutes: 15,
          sessions: [
            {
              activityId: "move-neck-shoulder-unwind",
              activityName: "Neck & Shoulder Gentle Unwind",
              category: "stretching",
              durationMinutes: 5,
              completedAt: Date.now() - 3000,
              dateKey: todayISO,
            },
            {
              activityId: "move-evening-restorative",
              activityName: "Evening Restorative Flow",
              category: "yoga",
              durationMinutes: 10,
              completedAt: Date.now() - 1000,
              dateKey: todayISO,
            },
          ],
        },
      });

      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: "How much movement have I done today?",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage: "How much movement have I done today?",
        });
        expect(reply).toContain("2 movement sessions (15 minutes total)");
        expect(reply).toContain("Neck & Shoulder Gentle Unwind (5 minutes)");
        expect(reply).toContain("Evening Restorative Flow (10 minutes)");
      }
    });

    it("caps session list at 3 when more than 3 sessions exist while preserving total count", () => {
      const today = new Date();
      const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 4,
          totalDurationMinutes: 30,
          sessions: [
            {
              activityId: "move-neck-shoulder-unwind",
              activityName: "Neck & Shoulder Gentle Unwind",
              durationMinutes: 5,
              completedAt: Date.now() - 4000,
              dateKey: todayISO,
            },
            {
              activityId: "move-evening-restorative",
              activityName: "Evening Restorative Flow",
              durationMinutes: 10,
              completedAt: Date.now() - 3000,
              dateKey: todayISO,
            },
            {
              activityId: "move-crescent-side-stretch",
              activityName: "Standing Crescent Side Bend",
              durationMinutes: 5,
              completedAt: Date.now() - 2000,
              dateKey: todayISO,
            },
            {
              activityId: "move-pelvic-tilt",
              activityName: "Gentle Pelvic Tilts",
              durationMinutes: 10,
              completedAt: Date.now() - 1000,
              dateKey: todayISO,
            },
          ],
        },
      });

      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: "What movement did I complete today?",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage: "What movement did I complete today?",
        });
        expect(reply).toContain("4 movement sessions (30 minutes total)");
        const bulletCount = (reply.match(/•/g) || []).length;
        expect(bulletCount).toBe(3);
      }
    });
  });

  /* ─── 12. Phase 5: Historical Movement Retrieval ──────────────────────── */
  describe("12. Phase 5: Historical Movement Retrieval", () => {
    const testDate = new Date("2026-10-23T12:00:00");
    const todayISO = "2026-10-23";
    const yesterdayISO = "2026-10-22";

    it("deterministically routes historical and duration movement questions to get_wellness_summary", () => {
      const queries = [
        { msg: "What movement did I complete today?", expectedDate: "today" },
        { msg: "What movement did I complete yesterday?", expectedDate: "yesterday" },
        { msg: "Did I exercise yesterday?", expectedDate: "yesterday" },
        { msg: "What movement did I complete on 2026-10-22?", expectedDate: "2026-10-22" },
        {
          msg: "How many minutes of movement did I complete yesterday?",
          expectedDate: "yesterday",
        },
        { msg: "What movement did I complete on 2026-9-5?", expectedDate: "2026-9-5" },
      ];

      for (const { msg, expectedDate } of queries) {
        const proposal = matchReadActionIntent(msg);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_wellness_summary");
        const payload = proposal?.payload as { subtype?: string; dateKey?: string } | undefined;
        expect(payload?.subtype).toBe("completed_movement");
        expect(payload?.dateKey).toBe(expectedDate);
      }
    });

    it("strictly prevents historical movement questions from triggering exercise recommendations", () => {
      const historicalQueries = [
        "Did I exercise yesterday?",
        "What movement did I complete yesterday?",
        "How many minutes of movement did I complete yesterday?",
        "What movement did I complete on 2026-10-22?",
        "What movement did I complete on 2026-9-5?",
      ];

      for (const q of historicalQueries) {
        expect(isMovementRecommendationRequest(q)).toBe(false);
        const proposal = matchReadActionIntent(q);
        expect(proposal?.action).not.toBe("get_move_recommendations");
      }
    });

    it("truthfully retrieves yesterday's single completed session", () => {
      const ctx = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [
          {
            id: "sess-yest-1",
            activityId: "move-morning-energy",
            activityName: "Morning Energy Flow",
            category: "gentle_movement",
            durationSeconds: 600,
            completedAt: Date.now() - 86400000,
            dateKey: yesterdayISO,
          },
        ],
      });

      const userMessage = "What movement did I complete yesterday?";
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const data = execResult.data as WellnessSummaryReadData;
        expect(data.targetDate).toBe("yesterday");
        expect(data.targetDateISO).toBe(yesterdayISO);
        expect(data.movement?.completedCount).toBe(1);
        expect(data.movement?.totalDurationMinutes).toBe(10);

        const reply = formatReadActionResponse("get_wellness_summary", data, { userMessage });
        expect(reply).toContain("Yesterday you completed Morning Energy Flow (10 minutes)");
        expect(reply).not.toContain("Today");
      }
    });

    it("truthfully retrieves multiple completed sessions for yesterday with duration totals", () => {
      const ctx = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [
          {
            id: "sess-yest-1",
            activityId: "move-morning-energy",
            activityName: "Morning Energy Flow",
            durationSeconds: 600,
            completedAt: Date.now() - 86400000,
            dateKey: yesterdayISO,
          },
          {
            id: "sess-yest-2",
            activityId: "move-neck-shoulder-unwind",
            activityName: "Neck & Shoulder Gentle Unwind",
            durationSeconds: 300,
            completedAt: Date.now() - 86000000,
            dateKey: yesterdayISO,
          },
        ],
      });

      const userMessage = "What movement did I complete yesterday?";
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const data = execResult.data as WellnessSummaryReadData;
        expect(data.movement?.completedCount).toBe(2);
        expect(data.movement?.totalDurationMinutes).toBe(15);

        const reply = formatReadActionResponse("get_wellness_summary", data, { userMessage });
        expect(reply).toContain("Yesterday you completed 2 movement sessions (15 minutes total)");
        expect(reply).toContain("Morning Energy Flow (10 minutes)");
        expect(reply).toContain("Neck & Shoulder Gentle Unwind (5 minutes)");
      }
    });

    it("truthfully reports 0 completed sessions when yesterday had no recorded movement", () => {
      const ctx = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [],
      });

      const userMessage = "Did I exercise yesterday?";
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage,
        });
        expect(reply).toBe(
          "No completed Move & Flow sessions were recorded for yesterday. Take things gently and move whenever you feel ready. 🌿",
        );
      }
    });

    it("honestly answers specific duration queries for yesterday with exact recorded minutes", () => {
      const ctxWithSessions = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [
          {
            id: "sess-1",
            activityId: "move-cat-cow",
            activityName: "Gentle Cat-Cow Flow",
            durationSeconds: 900,
            completedAt: Date.now() - 86400000,
            dateKey: yesterdayISO,
          },
        ],
      });

      const durMsg = "How many minutes of movement did I complete yesterday?";
      const exec1 = executeCompanionReadAction("get_wellness_summary", ctxWithSessions, {
        userMessage: durMsg,
      });
      expect(exec1.status).toBe("success");
      if (exec1.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", exec1.data, {
          userMessage: durMsg,
        });
        expect(reply).toContain(
          "Yesterday you completed 15 minutes of movement (Gentle Cat-Cow Flow)",
        );
      }

      // 0 minutes case
      const ctxEmpty = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [],
      });
      const exec0 = executeCompanionReadAction("get_wellness_summary", ctxEmpty, {
        userMessage: durMsg,
      });
      expect(exec0.status).toBe("success");
      if (exec0.status === "success") {
        const reply0 = formatReadActionResponse("get_wellness_summary", exec0.data, {
          userMessage: durMsg,
        });
        expect(reply0).toBe(
          "No completed movement was recorded for yesterday (0 minutes). Take things gently! 🌿",
        );
      }
    });

    it("retrieves movement for an explicit valid calendar date", () => {
      const explicitDate = "2026-10-15";
      const ctx = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [
          {
            id: "sess-exp-1",
            activityId: "move-pelvic-tilt",
            activityName: "Gentle Pelvic Tilts",
            durationSeconds: 600,
            completedAt: 1792065600000,
            dateKey: explicitDate,
          },
        ],
      });

      const userMessage = "What movement did I complete on 2026-10-15?";
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage,
        });
        expect(reply).toContain("On 2026-10-15, you completed Gentle Pelvic Tilts (10 minutes)");
      }
    });

    it("matches sessions across padded and unpadded date keys seamlessly", () => {
      const SeptemberRefDate = new Date("2026-09-20T12:00:00");
      const ctx = buildCompanionContext({
        todayDate: SeptemberRefDate,
        movementHistory: [
          {
            id: "sess-unpadded-1",
            activityId: "move-gentle-walk",
            activityName: "Mindful Nature Walk",
            durationSeconds: 1200,
            completedAt: 1788610000000,
            dateKey: "2026-9-5", // unpadded
          },
        ],
      });

      // User asks using unpadded key
      const userMessageUnpadded = "What movement did I complete on 2026-9-5?";
      const exec1 = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: userMessageUnpadded,
      });
      expect(exec1.status).toBe("success");
      if (exec1.status === "success") {
        const reply1 = formatReadActionResponse("get_wellness_summary", exec1.data, {
          userMessage: userMessageUnpadded,
        });
        expect(reply1).toContain("On 2026-09-05, you completed Mindful Nature Walk (20 minutes)");
      }

      // User asks using padded key
      const userMessagePadded = "What movement did I complete on 2026-09-05?";
      const exec2 = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: userMessagePadded,
      });
      expect(exec2.status).toBe("success");
      if (exec2.status === "success") {
        const reply2 = formatReadActionResponse("get_wellness_summary", exec2.data, {
          userMessage: userMessagePadded,
        });
        expect(reply2).toContain("On 2026-09-05, you completed Mindful Nature Walk (20 minutes)");
      }
    });

    it("returns a safe, truthful response when queried with an invalid calendar date", () => {
      const ctx = buildCompanionContext({
        todayDate: testDate,
        movementHistory: [],
      });

      // Non-leap-year Feb 29
      const userMessage = "What movement did I complete on 2026-02-29?";
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage,
        });
        expect(reply).toBe(
          "I couldn't recognize a valid calendar date in that request. Please share the date as YYYY-MM-DD so I can check your recorded movement. 🌿",
        );
      }
    });

    it("distinguishes local storage read errors from empty movement history", () => {
      const errorData: WellnessSummaryReadData = {
        isRestfulDay: false,
        subtype: "completed_movement",
        wellnessActivities: [],
        qualifyingFactors: {
          hasRestfulMood: false,
          moodLabel: null,
          hasWellnessActivities: false,
          activityCount: 0,
          hasRestfulHydration: false,
          waterGlasses: null,
          hasJournalEntry: false,
        },
        restfulDaysPastMonth: 0,
        targetDate: "yesterday",
        targetDateISO: yesterdayISO,
        storageError: "storage_access_error",
      };

      const reply = formatReadActionResponse("get_wellness_summary", errorData, {
        userMessage: "What movement did I complete yesterday?",
      });

      expect(reply).toBe(
        "I ran into an issue reading your saved movement records from local storage. Your history may be unavailable right now. 🌿",
      );
    });

    it("preserves identical same-day movement query behavior", () => {
      const ctx = buildCompanionContext({
        todayDate: testDate,
        todayMovement: {
          completedCount: 1,
          totalDurationMinutes: 5,
          sessions: [
            {
              activityId: "move-neck-shoulder-unwind",
              activityName: "Neck & Shoulder Gentle Unwind",
              durationMinutes: 5,
              completedAt: Date.now(),
              dateKey: todayISO,
            },
          ],
        },
      });

      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage: "What movement did I complete today?",
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", execResult.data, {
          userMessage: "What movement did I complete today?",
        });
        expect(reply).toBe(
          "Today you completed Neck & Shoulder Gentle Unwind (5 minutes). A little intentional care goes a long way. 🌸",
        );
      }
    });

    it("only includes the recent 30-day window in transmitted Companion context, preserving older sessions in storage", () => {
      let storage: Record<string, string> = {};
      const origWindow = globalThis.window;
      globalThis.window = {
        localStorage: {
          getItem: (key: string) => storage[key] ?? null,
          setItem: (key: string, val: string) => {
            storage[key] = String(val);
          },
          removeItem: (key: string) => {
            delete storage[key];
          },
          clear: () => {
            storage = {};
          },
        },
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as typeof window;

      try {
        clearLocalMoveSessions();

        // Today is 2026-10-23.
        // 30-day window is 2026-09-24 to 2026-10-23 (inclusive).
        // Record 4 sessions directly in storage:
        // 1. Today (2026-10-23)
        // 2. 10 days ago (2026-10-13)
        // 3. Cutoff date, 29 days ago (2026-09-24)
        // 4. Older than cutoff, 45 days ago (2026-09-08)
        recordMoveSession({
          activityId: "move-walk-today",
          activityName: "Today Walk",
          durationSeconds: 600,
          dateKey: "2026-10-23",
        });
        recordMoveSession({
          activityId: "move-stretch-recent",
          activityName: "Recent Stretch",
          durationSeconds: 600,
          dateKey: "2026-10-13",
        });
        recordMoveSession({
          activityId: "move-pelvic-cutoff",
          activityName: "Cutoff Pelvic Tilts",
          durationSeconds: 600,
          dateKey: "2026-09-24",
        });
        recordMoveSession({
          activityId: "move-older-outside",
          activityName: "Older Walk Outside Window",
          durationSeconds: 600,
          dateKey: "2026-09-08",
        });

        // 1. Read context for target date 2026-10-23
        const currentCtx = readCurrentCompanionContext({
          date: new Date("2026-10-23T12:00:00"),
        });

        // Check transmitted movementHistory:
        // Must contain today, recent, and cutoff date
        expect(currentCtx.movementHistory?.["2026-10-23"]).toBeDefined();
        expect(currentCtx.movementHistory?.["2026-10-13"]).toBeDefined();
        expect(currentCtx.movementHistory?.["2026-09-24"]).toBeDefined();

        // Must NOT contain older date (outside 30-day window)
        expect(currentCtx.movementHistory?.["2026-09-08"]).toBeUndefined();

        // 2. Local storage verification: older session must remain intact and NOT be deleted
        const allStored = readAllMoveSessions();
        expect(allStored.length).toBe(4);
        const olderSession = allStored.find((s) => s.dateKey === "2026-09-08");
        expect(olderSession).toBeDefined();
        expect(olderSession?.activityName).toBe("Older Walk Outside Window");
      } finally {
        globalThis.window = origWindow;
      }
    });

    it("requests for dates outside the available 30-day context do not invent a zero-session result", () => {
      const ctx = buildCompanionContext({
        todayDate: testDate, // 2026-10-23
        movementHistory: [],
      });

      // Query for date 45 days ago: 2026-09-08 (outside 30-day window)
      const userMessage = "What movement did I complete on 2026-09-08?";
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const data = execResult.data as WellnessSummaryReadData;
        expect(data.isOutsideHistoryWindow).toBe(true);

        const reply = formatReadActionResponse("get_wellness_summary", data, {
          userMessage,
        });

        // Must report truthful bounded-history message
        expect(reply).toBe(
          "I only have access to movement records from the past 30 days, so I can't check recorded movement for 2026-09-08. 🌿",
        );
        // Must NOT falsely claim 0 sessions were recorded
        expect(reply).not.toContain("0 minutes");
        expect(reply).not.toContain("No completed Move & Flow sessions were recorded");
      }
    });

    it("requests on the exact cutoff date (29 days ago) succeed within the supported history window", () => {
      const cutoffDateISO = "2026-09-24";
      const ctx = buildCompanionContext({
        todayDate: testDate, // 2026-10-23
        movementHistory: [
          {
            id: "sess-cutoff-1",
            activityId: "move-pelvic-tilt",
            activityName: "Gentle Pelvic Tilts",
            durationSeconds: 600,
            completedAt: new Date("2026-09-24T12:00:00").getTime(),
            dateKey: cutoffDateISO,
          },
        ],
      });

      const userMessage = `What movement did I complete on ${cutoffDateISO}?`;
      const execResult = executeCompanionReadAction("get_wellness_summary", ctx, {
        userMessage,
      });

      expect(execResult.status).toBe("success");
      if (execResult.status === "success") {
        const data = execResult.data as WellnessSummaryReadData;
        expect(data.isOutsideHistoryWindow).toBe(false);
        expect(data.movement?.completedCount).toBe(1);

        const reply = formatReadActionResponse("get_wellness_summary", data, {
          userMessage,
        });
        expect(reply).toContain("On 2026-09-24, you completed Gentle Pelvic Tilts (10 minutes)");
      }
    });

    it("validates canonical clientDate in companionInputSchema and rejects malformed/impossible dates", () => {
      const baseInput = {
        message: "Hello Companion",
        activeContext: null,
      };

      // 1. Valid canonical dates
      const valid1 = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "2026-10-23" },
      });
      expect(valid1.success).toBe(true);

      const validLeapYear = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "2024-02-29" }, // 2024 is a leap year
      });
      expect(validLeapYear.success).toBe(true);

      // 2. Backward compatibility: omitted or null clientDate
      const withoutDate = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { todayMood: "calm" },
      });
      expect(withoutDate.success).toBe(true);

      const withNullDate = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: null },
      });
      expect(withNullDate.success).toBe(true);

      // 3. Impossible dates rejected
      const nonLeapFeb29 = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "2026-02-29" }, // 2026 is NOT a leap year
      });
      expect(nonLeapFeb29.success).toBe(false);

      const feb31 = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "2026-02-31" },
      });
      expect(feb31.success).toBe(false);

      const april31 = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "2026-04-31" },
      });
      expect(april31.success).toBe(false);

      // 4. Malformed date format rejected (unpadded or non-canonical)
      const unpadded = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "2026-9-5" },
      });
      expect(unpadded.success).toBe(false);

      const randomStr = companionInputSchema.safeParse({
        ...baseInput,
        clientCheckIn: { clientDate: "not-a-date" },
      });
      expect(randomStr.success).toBe(false);
    });

    it("synchronizes calendar date when server clock is 1 day ahead of client, preserving today's movement and 30-day window", () => {
      // Scenario:
      // Client is at 11:00 PM on 2026-10-23 in US/Pacific.
      // Server is running in UTC, where the time is already 06:00 AM on 2026-10-24.
      const clientLocalDate = "2026-10-23";
      const simulatedServerDate = new Date("2026-10-24T06:00:00Z");

      // 1. Server resolves reference date using clientDate
      const { referenceDate, referenceDateISO } = resolveCompanionReferenceDate(
        clientLocalDate,
        simulatedServerDate,
      );
      expect(referenceDateISO).toBe("2026-10-23");

      // 2. Server builds context with the resolved client reference date
      const cutoffDateISO = "2026-09-24"; // 29 days before 2026-10-23
      const outsideCutoffISO = "2026-09-23"; // 30 days before 2026-10-23
      const yesterdayDateISO = "2026-10-22";

      const serverCtx = buildCompanionContext({
        todayDate: referenceDate,
        todayMovement: {
          completedCount: 1,
          totalDurationMinutes: 15,
          sessions: [
            {
              activityId: "move-evening-unwind",
              activityName: "Evening Unwind Stretch",
              durationMinutes: 15,
              completedAt: new Date("2026-10-23T22:30:00").getTime(),
              dateKey: clientLocalDate,
            },
          ],
        },
        movementHistory: [
          {
            id: "sess-yesterday",
            activityId: "move-walk-yesterday",
            activityName: "Brisk Park Walk",
            durationSeconds: 1200,
            completedAt: new Date("2026-10-22T15:00:00").getTime(),
            dateKey: yesterdayDateISO,
          },
          {
            id: "sess-cutoff",
            activityId: "move-cutoff-flow",
            activityName: "Cutoff Mobility Flow",
            durationSeconds: 600,
            completedAt: new Date("2026-09-24T10:00:00").getTime(),
            dateKey: cutoffDateISO,
          },
          {
            id: "sess-outside",
            activityId: "move-too-old",
            activityName: "Too Old Flow",
            durationSeconds: 600,
            completedAt: new Date("2026-09-23T10:00:00").getTime(),
            dateKey: outsideCutoffISO,
          },
        ],
      });

      // Verification A: Client's "today" movement was NOT discarded despite server clock being Oct 24
      expect(serverCtx.today.date).toBe("2026-10-23");
      expect(serverCtx.today.movement.completedCount).toBe(1);
      expect(serverCtx.today.movement.sessions[0].activityName).toBe("Evening Unwind Stretch");

      const todayAction = executeCompanionReadAction("get_wellness_summary", serverCtx, {
        userMessage: "What movement did I complete today?",
      });
      expect(todayAction.status).toBe("success");
      if (todayAction.status === "success") {
        const reply = formatReadActionResponse("get_wellness_summary", todayAction.data, {
          userMessage: "What movement did I complete today?",
        });
        expect(reply).toContain("Today you completed Evening Unwind Stretch (15 minutes)");
      }

      // Verification B: "yesterday" query resolves to 2026-10-22 (client's yesterday), NOT 2026-10-23 (server's yesterday)
      const yesterdayAction = executeCompanionReadAction("get_wellness_summary", serverCtx, {
        userMessage: "What movement did I do yesterday?",
      });
      expect(yesterdayAction.status).toBe("success");
      if (yesterdayAction.status === "success") {
        const data = yesterdayAction.data as WellnessSummaryReadData;
        expect(data.targetDateISO).toBe("2026-10-22");
        const reply = formatReadActionResponse("get_wellness_summary", data, {
          userMessage: "What movement did I do yesterday?",
        });
        expect(reply).toContain("Yesterday you completed Brisk Park Walk (20 minutes)");
      }

      // Verification C: Cutoff date (2026-09-24) is retained in the 30-day window
      expect(serverCtx.movementHistory?.[cutoffDateISO]).toBeDefined();
      const cutoffAction = executeCompanionReadAction("get_wellness_summary", serverCtx, {
        userMessage: `What movement did I do on ${cutoffDateISO}?`,
      });
      expect(cutoffAction.status).toBe("success");
      if (cutoffAction.status === "success") {
        const data = cutoffAction.data as WellnessSummaryReadData;
        expect(data.isOutsideHistoryWindow).toBe(false);
        const reply = formatReadActionResponse("get_wellness_summary", data, {
          userMessage: `What movement did I do on ${cutoffDateISO}?`,
        });
        expect(reply).toContain("On 2026-09-24, you completed Cutoff Mobility Flow (10 minutes)");
      }

      // Verification D: Date outside window (2026-09-23) returns bounded-history message
      expect(serverCtx.movementHistory?.[outsideCutoffISO]).toBeUndefined();
      const outsideAction = executeCompanionReadAction("get_wellness_summary", serverCtx, {
        userMessage: `What movement did I do on ${outsideCutoffISO}?`,
      });
      expect(outsideAction.status).toBe("success");
      if (outsideAction.status === "success") {
        const data = outsideAction.data as WellnessSummaryReadData;
        expect(data.isOutsideHistoryWindow).toBe(true);
        const reply = formatReadActionResponse("get_wellness_summary", data, {
          userMessage: `What movement did I do on ${outsideCutoffISO}?`,
        });
        expect(reply).toBe(
          `I only have access to movement records from the past 30 days, so I can't check recorded movement for ${outsideCutoffISO}. 🌿`,
        );
      }
    });
  });

  /* ─── 11. Phase 6: Server-Authoritative Movement History & Error Truthfulness ─── */
  describe("11. Phase 6: Server-Authoritative Movement History & Error Truthfulness", () => {
    const referenceDate = new Date("2026-10-24T12:00:00Z");
    const todayISO = "2026-10-24";
    const yesterdayISO = "2026-10-23";
    const twoDaysAgoISO = "2026-10-22";

    it("mergeMovementSessions treats server database records as authoritative for historical dates and rejects unauthoritative client historical data", () => {
      const serverRecords: MergedMovementSession[] = [
        {
          id: "server-sess-1",
          activityId: "move-pilates",
          activityName: "Core Pilates",
          durationSeconds: 1200,
          completedAt: new Date("2026-10-23T10:00:00Z").getTime(),
          dateKey: yesterdayISO,
          category: "strength",
        },
      ];

      // Client attempts to claim it did a fabricated workout yesterday
      const clientRecords = [
        {
          id: "client-fabricated-yesterday",
          activityId: "move-fake",
          activityName: "Fabricated 60-min Flow",
          durationSeconds: 3600,
          completedAt: new Date("2026-10-23T14:00:00Z").getTime(),
          dateKey: yesterdayISO,
        },
      ];

      const merged = mergeMovementSessions(serverRecords, clientRecords, todayISO);
      expect(merged).not.toBeNull();
      if (merged) {
        // Only the authoritative server record for yesterday must be present
        expect(merged.length).toBe(1);
        expect(merged[0].id).toBe("server-sess-1");
        expect(merged[0].activityName).toBe("Core Pilates");
      }
    });

    it("mergeMovementSessions bridges today's unsynced client session without duplicates against server records", () => {
      const serverRecords: MergedMovementSession[] = [
        {
          id: "sess-today-synced",
          activityId: "move-morning-yoga",
          activityName: "Morning Sunrise Yoga",
          durationSeconds: 900,
          completedAt: new Date("2026-10-24T08:00:00Z").getTime(),
          dateKey: todayISO,
          category: "yoga",
        },
      ];

      const clientRecords = [
        // Duplicate of already synced session
        {
          id: "sess-today-synced",
          activityId: "move-morning-yoga",
          activityName: "Morning Sunrise Yoga",
          durationSeconds: 900,
          completedAt: new Date("2026-10-24T08:00:00Z").getTime(),
          dateKey: todayISO,
        },
        // Fresh local session just completed moments ago, not yet uploaded
        {
          id: "sess-today-fresh-local",
          activityId: "move-afternoon-stretch",
          activityName: "Afternoon Stretch",
          durationSeconds: 600,
          completedAt: new Date("2026-10-24T14:00:00Z").getTime(),
          dateKey: todayISO,
        },
      ];

      const merged = mergeMovementSessions(serverRecords, clientRecords, todayISO);
      expect(merged).not.toBeNull();
      if (merged) {
        expect(merged.length).toBe(2);
        expect(merged.some((s) => s.id === "sess-today-synced")).toBe(true);
        expect(merged.some((s) => s.id === "sess-today-fresh-local")).toBe(true);
      }
    });

    it("deriveTodayMovement aggregates multiple sessions on today's date accurately", () => {
      const merged: MergedMovementSession[] = [
        {
          id: "sess-1",
          activityId: "move-walk",
          activityName: "Morning Walk",
          durationSeconds: 1200, // 20m
          completedAt: 1000,
          dateKey: todayISO,
        },
        {
          id: "sess-2",
          activityId: "move-stretch",
          activityName: "Post-Walk Stretch",
          durationSeconds: 600, // 10m
          completedAt: 2000,
          dateKey: todayISO,
        },
      ];

      const summary = deriveTodayMovement(merged, todayISO);
      expect(summary.completedCount).toBe(2);
      expect(summary.totalDurationMinutes).toBe(30);
      expect(summary.sessions.length).toBe(2);
      expect(summary.sessions[0].activityName).toBe("Morning Walk");
      expect(summary.sessions[1].activityName).toBe("Post-Walk Stretch");
    });

    it("aggregates multiple movement sessions completed on a historical date with accurate total duration", () => {
      const context = buildCompanionContext({
        todayDate: referenceDate,
        movementHistory: [
          {
            id: "sess-hist-1",
            activityId: "move-gentle-flow",
            activityName: "Gentle Morning Flow",
            durationSeconds: 900, // 15 mins
            completedAt: new Date("2026-10-22T09:00:00Z").getTime(),
            dateKey: twoDaysAgoISO,
          },
          {
            id: "sess-hist-2",
            activityId: "move-brisk-walk",
            activityName: "Brisk Park Walk",
            durationSeconds: 1200, // 20 mins
            completedAt: new Date("2026-10-22T17:00:00Z").getTime(),
            dateKey: twoDaysAgoISO,
          },
        ],
      });

      const action = executeCompanionReadAction("get_wellness_summary", context, {
        userMessage: `What movement did I do on ${twoDaysAgoISO}?`,
      });

      expect(action.status).toBe("success");
      if (action.status === "success") {
        const data = action.data as WellnessSummaryReadData;
        expect(data.movement).toBeDefined();
        if (data.movement) {
          expect(data.movement.completedCount).toBe(2);
          expect(data.movement.totalDurationMinutes).toBe(35);
        }

        const response = formatReadActionResponse("get_wellness_summary", data, {
          userMessage: `What movement did I do on ${twoDaysAgoISO}?`,
        });
        expect(response).toContain("On 2026-10-22, you completed 2 movement sessions (35 minutes total)");
        expect(response).toContain("Gentle Morning Flow (15 minutes)");
        expect(response).toContain("Brisk Park Walk (20 minutes)");
      }
    });

    it("truthfully reports cloud database error without claiming user completed zero sessions", () => {
      const context = buildCompanionContext({
        todayDate: referenceDate,
        movementStorageError: "cloud_query_error",
      });

      const action = executeCompanionReadAction("get_wellness_summary", context, {
        userMessage: "What movement did I do yesterday?",
      });

      expect(action.status).toBe("success");
      if (action.status === "success") {
        const data = action.data as WellnessSummaryReadData;
        expect(data.storageError).toBe("cloud_query_error");

        const response = formatReadActionResponse("get_wellness_summary", data, {
          userMessage: "What movement did I do yesterday?",
        });
        // Must NOT falsely say "You haven't completed any movement sessions"
        expect(response).not.toContain("haven't completed any movement sessions");
        expect(response).toBe(
          "I ran into an issue retrieving your movement records from the cloud. Your history may be unavailable right now. 🌿",
        );
      }
    });

    it("cross-device simulation: client with empty localStorage retrieves historical records from server context", () => {
      // Scenario: User opens Companion on a second device or after clearing browser cache.
      // Server query populated movementHistory from public.movement_sessions in Supabase.
      const serverContext = buildCompanionContext({
        todayDate: referenceDate,
        movementHistory: [
          {
            id: "cloud-sess-yesterday",
            activityId: "move-evening-unwind",
            activityName: "Evening Unwind Stretch",
            durationSeconds: 600,
            completedAt: new Date("2026-10-23T20:00:00Z").getTime(),
            dateKey: yesterdayISO,
          },
        ],
      });

      const action = executeCompanionReadAction("get_wellness_summary", serverContext, {
        userMessage: "What movement did I do yesterday?",
      });

      expect(action.status).toBe("success");
      if (action.status === "success") {
        const data = action.data as WellnessSummaryReadData;
        expect(data.movement).toBeDefined();
        if (data.movement) {
          expect(data.movement.completedCount).toBe(1);
        }
        const response = formatReadActionResponse("get_wellness_summary", data, {
          userMessage: "What movement did I do yesterday?",
        });
        expect(response).toContain("Yesterday you completed Evening Unwind Stretch (10 minutes)");
      }
    });
  });
});
