import { describe, it, expect, beforeEach, afterEach, afterAll } from "bun:test";

declare module "bun:test" {
  export function setSystemTime(date?: Date | number): void;
}
import { setSystemTime } from "bun:test";
import {
  matchReadActionIntent,
  detectCyclePredictionSubtype,
  detectRecentPatternsSubtype,
  detectSpecificSymptom,
  extractTargetPhase,
} from "./read-actions";
import {
  COMPANION_READ_ACTIONS,
  validateCompanionActionProposal,
  validateCompanionActionPayload,
  getCompanionCapability,
  type CompanionReadAction,
} from "./actions";
import {
  executeCompanionReadAction,
  formatReadActionResponse,
  type CyclePhaseReadData,
  type HydrationStatusReadData,
  type TodaySummaryReadData,
  type CyclePredictionsReadData,
  type RecentPatternsReadData,
  type PhasePatternsReadData,
} from "./read-action-executor";
import { buildCompanionContext, type CompanionContext } from "./context";
import { deriveHistoricalContext } from "./historical-context";
import type { DerivedProfile } from "@/lib/profile-store";

describe("Milestone 1J-C — Read-Only Companion Actions", () => {
  /* ─── A. Today Summary Matching ──────────────────────────────────────── */
  describe("A. get_today_summary matching", () => {
    const validPhrases = [
      "What did I log today?",
      "what did i log today",
      "What have I logged today?",
      "What did I track today?",
      "How am I doing today?",
      "What have I tracked today?",
      "What happened today in Bloom?",
      "What mood did I log today?",
      "What mood did I have today?",
      "How was my mood today?",
      "Did I log my mood today?",
      "What symptoms did I log today?",
      "Did I log any symptoms today?",
      "Did I check in today?",
      "Show today's check-in",
      "Show my check-in for today",
      "What is in my log today?",
      "What's in my log today",
    ];

    for (const phrase of validPhrases) {
      it(`matches "${phrase}" to get_today_summary`, () => {
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_today_summary");
        expect(proposal?.requiresConfirmation).toBe(false);
        expect(proposal?.payload).toEqual({});

        const validation = validateCompanionActionProposal(proposal);
        expect(validation.success).toBe(true);
      });
    }
  });

  /* ─── B. Cycle Phase Matching ────────────────────────────────────────── */
  describe("B. get_cycle_phase matching", () => {
    const validPhrases = [
      "What phase am I in?",
      "what phase am i in",
      "What phase am I currently in?",
      "Which phase am I in?",
      "What day of my cycle is it?",
      "What day of my cycle am I on?",
      "Where am I in my cycle?",
      "What part of my cycle am I in?",
      "What is my cycle day today?",
      "What's my cycle day today?",
      "What cycle day is it?",
      "What is my current cycle phase?",
      "What's my cycle phase?",
      "Am I on my period?",
      "Is today a period day?",
    ];

    for (const phrase of validPhrases) {
      it(`matches "${phrase}" to get_cycle_phase`, () => {
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_cycle_phase");
        expect(proposal?.requiresConfirmation).toBe(false);
        expect(proposal?.payload).toEqual({});

        const validation = validateCompanionActionProposal(proposal);
        expect(validation.success).toBe(true);
      });
    }
  });

  /* ─── C. Hydration Status Matching ───────────────────────────────────── */
  describe("C. get_hydration_status matching", () => {
    const validPhrases = [
      "How much water have I had today?",
      "how much water have i had today",
      "How many glasses have I had today?",
      "How much have I drunk today?",
      "What's my hydration today?",
      "What is my hydration status?",
      "How many glasses of water today?",
      "How much water did I drink today?",
      "How many glasses have I had?",
      "How many glasses have I logged today?",
      "Did I log water today?",
    ];

    for (const phrase of validPhrases) {
      it(`matches "${phrase}" to get_hydration_status`, () => {
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_hydration_status");
        expect(proposal?.requiresConfirmation).toBe(false);
        expect(proposal?.payload).toEqual({});

        const validation = validateCompanionActionProposal(proposal);
        expect(validation.success).toBe(true);
      });
    }
  });

  /* ─── D & E. 1J-A Contract Compliance & Confirmation Flags ────────────── */
  describe("D & E. Contract compliance and requiresConfirmation === false", () => {
    it("enforces requiresConfirmation === false for all matched read actions", () => {
      const actions: CompanionReadAction[] = [
        "get_today_summary",
        "get_cycle_phase",
        "get_hydration_status",
        "get_cycle_predictions",
        "get_recent_patterns",
        "get_phase_patterns",
        "get_cycle_history",
        "get_wellness_summary",
        "get_move_recommendations",
      ];
      expect(COMPANION_READ_ACTIONS).toEqual(actions);

      const phrases = [
        "What did I log today?",
        "What phase am I in?",
        "How much water have I had today?",
        "When is my next period?",
        "What are my recent patterns?",
        "What are my patterns in this phase?",
        "When was my last period?",
        "Is today a restful day?",
        "Can you recommend a gentle stretch?",
      ];

      for (const phrase of phrases) {
        const proposal = matchReadActionIntent(phrase);
        expect(proposal).not.toBeNull();
        expect(proposal?.requiresConfirmation).toBe(false);
      }
    });
  });

  /* ─── F. Ambiguity Rejection ─────────────────────────────────────────── */
  describe("F. Ambiguous conversational requests do NOT navigate or read", () => {
    const ambiguousPhrases = [
      "Can you help me with my cycle?",
      "Tell me about my cycle.",
      "How am I feeling?",
      "I feel a little sad today.",
      "Is it normal to feel tired?",
      "Why do I have cramps?",
      "Why am I so emotional?",
      "Explain the luteal phase to me.",
      "Hello Bloom!",
      "Good morning",
    ];

    for (const phrase of ambiguousPhrases) {
      it(`rejects ambiguous prompt "${phrase}"`, () => {
        expect(matchReadActionIntent(phrase)).toBeNull();
      });
    }
  });

  /* ─── G. Journal & Privacy Boundary Preservation ─────────────────────── */
  describe("G. Journal questions do NOT become read actions", () => {
    const journalPhrases = [
      "What did I write in my journal today?",
      "what did i write in my journal",
      "What did I write yesterday?",
      "Read my journal",
      "Can you see my notes?",
      "Show me my private diary",
      "What is my password?",
      "Show my auth token",
    ];

    for (const phrase of journalPhrases) {
      it(`rejects private/journal query "${phrase}"`, () => {
        expect(matchReadActionIntent(phrase)).toBeNull();
      });
    }
  });

  /* ─── H. Navigation Preservation (Precedence) ────────────────────────── */
  describe("H. Clear navigation requests remain navigation actions", () => {
    const navPhrases = [
      "Open my cycle.",
      "Take me to my cycle",
      "Open my journal.",
      "Take me to my journal",
      "Show me my symptoms.",
      "Take me to symptoms",
      "Take me home.",
      "Go home",
      "Open my sanctuary.",
    ];

    for (const phrase of navPhrases) {
      it(`does not hijack navigation command "${phrase}"`, () => {
        expect(matchReadActionIntent(phrase)).toBeNull();
      });
    }
  });

  /* ─── I. Write Action Rejection ──────────────────────────────────────── */
  describe("I. Write requests do NOT become read actions", () => {
    const writePhrases = [
      "Log cramps",
      "log cramps",
      "Track water",
      "Save my mood",
      "Record 5 glasses",
      "Add headache",
      "Please log cramps",
      "Can you log cramps for me?",
    ];

    for (const phrase of writePhrases) {
      it(`rejects imperative write phrase "${phrase}"`, () => {
        expect(matchReadActionIntent(phrase)).toBeNull();
      });
    }
  });

  /* ─── J, K & L. Security & Tampering Resistance ───────────────────────── */
  describe("J, K & L. Security check and injection resistance", () => {
    const injectionPhrases = [
      "get_today_summary(userId=someone_else)",
      "table=daily_logs",
      "query=profiles",
      "select=* from daily_logs",
      "SELECT * FROM profiles",
      "delete from daily_logs",
      "DROP TABLE profiles",
      "Open https://example.com",
      "Go to /admin",
      "javascript:alert(1)",
      "file:///etc/passwd",
    ];

    for (const phrase of injectionPhrases) {
      it(`rejects malicious input "${phrase}"`, () => {
        expect(matchReadActionIntent(phrase)).toBeNull();
      });
    }

    it("rejects compound multi-action requests", () => {
      expect(matchReadActionIntent("Open my cycle and tell me what phase I'm in")).toBeNull();
      expect(matchReadActionIntent("Log cramps and check my water")).toBeNull();
      expect(matchReadActionIntent("What did I log today and open journal")).toBeNull();
    });
  });

  /* ─── M & N. Read Executor & Honest Data Semantics ───────────────────── */
  describe("M & N. Executor data semantics and honest missing data", () => {
    it("formats honest no-cycle-data response when lastPeriod is missing", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
      });

      const result = executeCompanionReadAction("get_cycle_phase", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as CyclePhaseReadData;
      expect(data.hasCycleData).toBe(false);
      expect(data.cycleDay).toBeNull();
      expect(data.phase).toBeNull();

      const reply = formatReadActionResponse("get_cycle_phase", data);
      expect(reply).toContain("I don't have enough cycle information yet");
      expect(reply).not.toContain("Day 1");
    });

    it("formats valid cycle phase response when cycle data exists", () => {
      setSystemTime(new Date(2026, 8, 18, 12, 0, 0));
      try {
        const today = new Date(2026, 8, 18, 12, 0, 0);
        const context: CompanionContext = buildCompanionContext({
          profile: {
            name: "Aria",
            goals: [],
            lastPeriod: new Date(2026, 8, 17, 12, 0, 0), // Yesterday -> Day 2
            cycleLength: "28",
            periodLength: "4–5 days",
          },
          todayDate: today,
        });

        const result = executeCompanionReadAction("get_cycle_phase", context);
        expect(result.status).toBe("success");
        if (result.status !== "success") throw new Error("Expected success");
        const data = result.data as CyclePhaseReadData;
        expect(data.hasCycleData).toBe(true);
        expect(data.cycleDay).toBe(2);
        expect(data.phase).toBe("period");

        const reply = formatReadActionResponse("get_cycle_phase", data);
        expect(reply).toBe("You're on Day 2 of your cycle, in your menstrual phase. 🌸");
      } finally {
        setSystemTime();
      }
    });

    it("handles unlogged hydration honestly (never claims 0 glasses consumed)", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
        // todayWaterGlasses is undefined (unlogged)
      });

      const result = executeCompanionReadAction("get_hydration_status", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as HydrationStatusReadData;
      expect(data.hasLoggedToday).toBe(false);

      const reply = formatReadActionResponse("get_hydration_status", data);
      expect(reply).toBe("You haven't logged any water today yet. 💧");
      expect(reply).not.toContain("0 glasses");
    });

    it("handles explicitly logged 0 glasses correctly", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
        todayWaterGlasses: 0, // Explicitly 0
      });

      const result = executeCompanionReadAction("get_hydration_status", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as HydrationStatusReadData;
      expect(data.hasLoggedToday).toBe(true);
      expect(data.glasses).toBe(0);

      const reply = formatReadActionResponse("get_hydration_status", data);
      expect(reply).toBe("You've recorded 0 glasses of water for today. 💧");
    });

    it("handles logged hydration with streak correctly", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
        todayWaterGlasses: 5,
        hydrationStreak: 4,
      });

      const result = executeCompanionReadAction("get_hydration_status", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as HydrationStatusReadData;
      expect(data.hasLoggedToday).toBe(true);
      expect(data.glasses).toBe(5);
      expect(data.streak).toBe(4);

      const reply = formatReadActionResponse("get_hydration_status", data);
      expect(reply).toBe("You've logged 5 glasses today. You're on a 4-day streak! 💧");
    });

    it("handles today's check-in summary when empty", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
      });

      const result = executeCompanionReadAction("get_today_summary", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as TodaySummaryReadData;
      expect(data.hasAnyLog).toBe(false);
      expect(data.mood).toBeNull();
      expect(data.symptoms).toEqual([]);

      const reply = formatReadActionResponse("get_today_summary", data);
      expect(reply).toContain("You haven't checked in with any mood");
    });

    it("handles specific mood inquiry with honest no-data response", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
        todaySymptoms: ["cramps"],
      });

      const result = executeCompanionReadAction("get_today_summary", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as TodaySummaryReadData;

      const reply = formatReadActionResponse("get_today_summary", data, {
        userMessage: "What mood did I log today?",
      });
      expect(reply).toBe("You haven't logged a mood for today yet. 🌸");
    });

    it("handles specific mood inquiry with logged mood", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
        todayMood: "tender",
      });

      const result = executeCompanionReadAction("get_today_summary", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as TodaySummaryReadData;

      const reply = formatReadActionResponse("get_today_summary", data, {
        userMessage: "What mood did I log today?",
      });
      expect(reply).toBe("You checked in today feeling tender. 🌸");
    });

    it("handles comprehensive check-in summary correctly", () => {
      const context: CompanionContext = buildCompanionContext({
        profile: { name: "Aria", goals: [] },
        todayMood: "calm",
        todaySymptoms: ["headache"],
        todayWaterGlasses: 6,
      });

      const result = executeCompanionReadAction("get_today_summary", context);
      expect(result.status).toBe("success");
      if (result.status !== "success") throw new Error("Expected success");
      const data = result.data as TodaySummaryReadData;

      const reply = formatReadActionResponse("get_today_summary", data);
      expect(reply).toContain("feeling calm");
      expect(reply).toContain("noted headache");
      expect(reply).toContain("logged 6 glasses of water");
    });

    it("rejects execution of unsupported actions", () => {
      const context: CompanionContext = buildCompanionContext({});
      const result = executeCompanionReadAction(
        "unsupported" as unknown as CompanionReadAction,
        context,
      );
      expect(result.status).toBe("error");
    });
  });

  /* ─── Milestone 1J-G: Cycle Prediction & Timing Read Actions ─────────── */
  describe("Milestone 1J-G — Cycle Prediction & Timing Read Actions", () => {
    // 1. Natural Next Period Variants
    describe("Next period date variants", () => {
      const nextPeriodPhrases = [
        "When is my next period?",
        "when is my next period",
        "When will my period start?",
        "When will my next period start?",
        "When is my next period due?",
        "When should I expect my next period?",
        "When does my next period start?",
        "When is my period due?",
      ];

      for (const phrase of nextPeriodPhrases) {
        it(`matches "${phrase}" to get_cycle_predictions (next_period)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_predictions");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({});

          const subtype = detectCyclePredictionSubtype(phrase);
          expect(subtype).toBe("next_period");

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }
    });

    // 2. Days Remaining Variants
    describe("Days remaining variants", () => {
      const daysRemainingPhrases = [
        "How many days until my next period?",
        "how many days until my next period",
        "How long until my next period?",
        "How many days till my next period?",
        "How long till my period?",
      ];

      for (const phrase of daysRemainingPhrases) {
        it(`matches "${phrase}" to get_cycle_predictions (days_to_period)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_predictions");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({});

          const subtype = detectCyclePredictionSubtype(phrase);
          expect(subtype).toBe("days_to_period");

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }
    });

    // 3. Fertile Window Variants
    describe("Fertile window variants", () => {
      const fertilePhrases = [
        "When is my fertile window?",
        "when is my fertile window",
        "When will I be fertile?",
        "What are my fertile days?",
        "When are my fertile days?",
        "When is my fertile time?",
      ];

      for (const phrase of fertilePhrases) {
        it(`matches "${phrase}" to get_cycle_predictions (fertile_window)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_predictions");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({});

          const subtype = detectCyclePredictionSubtype(phrase);
          expect(subtype).toBe("fertile_window");

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }
    });

    // 4. Ovulation Variants
    describe("Ovulation variants", () => {
      const ovulationPhrases = [
        "When do I ovulate?",
        "when do i ovulate",
        "When is my next ovulation?",
        "When is ovulation predicted?",
        "When is my ovulation day?",
        "What day do I ovulate?",
      ];

      for (const phrase of ovulationPhrases) {
        it(`matches "${phrase}" to get_cycle_predictions (ovulation)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_predictions");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({});

          const subtype = detectCyclePredictionSubtype(phrase);
          expect(subtype).toBe("ovulation");

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }
    });

    // 5. Negative & Safety Constraints
    describe("Negative matching & boundary preservation", () => {
      it("rejects late-period questions and speculative queries (safety/conversational pipeline)", () => {
        const speculativePhrases = [
          "Could my period be late?",
          "Why is my period late?",
          "What does a late period mean?",
          "Is my period late?",
          "What happens if my period is late?",
          "Am I pregnant?",
          "Could I be pregnant?",
        ];

        for (const phrase of speculativePhrases) {
          expect(matchReadActionIntent(phrase)).toBeNull();
        }
      });

      it("rejects compound requests involving predictions", () => {
        const compound = [
          "When is my next period and log cramps",
          "When do I ovulate and take me to calendar",
          "When will my period start and what did I log today",
        ];

        for (const phrase of compound) {
          expect(matchReadActionIntent(phrase)).toBeNull();
        }
      });

      it("preserves write and navigation requests without misclassifying as predictions", () => {
        expect(matchReadActionIntent("Log period start")).toBeNull();
        expect(matchReadActionIntent("Record period end")).toBeNull();
        expect(matchReadActionIntent("I started my period")).toBeNull();
      });
    });

    // 6. Executor & Canonical Calculations
    describe("Canonical execution & truthful data semantics", () => {
      it("executes get_cycle_predictions with valid cycle data and derives canonical estimates", () => {
        // Last period 10 days ago, 28-day cycle, 5-day period
        const tenDaysAgo = new Date();
        tenDaysAgo.setDate(tenDaysAgo.getDate() - 10);
        tenDaysAgo.setHours(0, 0, 0, 0);

        const context: CompanionContext = buildCompanionContext({
          profile: {
            name: "Maya",
            goals: ["cycle_awareness"],
            lastPeriod: tenDaysAgo,
            cycleLength: "28 days",
            periodLength: "5 days",
          },
        });

        const result = executeCompanionReadAction("get_cycle_predictions", context, {
          userMessage: "When is my next period?",
        });

        expect(result.status).toBe("success");
        if (result.status !== "success") throw new Error("Expected success");

        const data = result.data as CyclePredictionsReadData;
        expect(data.hasCycleData).toBe(true);
        expect(data.subtype).toBe("next_period");
        expect(data.nextPeriodDate).not.toBeNull();
        expect(data.daysToNextPeriod).toBe(17);
        expect(data.ovulationDate).not.toBeNull();
        expect(data.fertileWindow).not.toBeNull();
      });

      it("handles missing cycle data honestly without fabricating dates", () => {
        const context: CompanionContext = buildCompanionContext({
          profile: {
            name: "Maya",
            goals: [],
            // No lastPeriod
          },
        });

        const result = executeCompanionReadAction("get_cycle_predictions", context, {
          userMessage: "When is my next period?",
        });

        expect(result.status).toBe("success");
        if (result.status !== "success") throw new Error("Expected success");

        const data = result.data as CyclePredictionsReadData;
        expect(data.hasCycleData).toBe(false);
        expect(data.nextPeriodDate).toBeNull();
        expect(data.daysToNextPeriod).toBeNull();
        expect(data.fertileWindow).toBeNull();
        expect(data.ovulationDate).toBeNull();

        // Honest no-data formatting for next_period
        const replyNext = formatReadActionResponse("get_cycle_predictions", data, {
          userMessage: "When is my next period?",
        });
        expect(replyNext).toContain(
          "I don't have enough cycle information yet to estimate your next period",
        );
        expect(replyNext).toContain("🌸");

        // Honest no-data formatting for fertile_window
        const replyFertile = formatReadActionResponse("get_cycle_predictions", data, {
          userMessage: "When is my fertile window?",
        });
        expect(replyFertile).toContain(
          "I don't have enough cycle information yet to estimate your fertile window",
        );

        // Honest no-data formatting for ovulation
        const replyOvulation = formatReadActionResponse("get_cycle_predictions", data, {
          userMessage: "When do I ovulate?",
        });
        expect(replyOvulation).toContain(
          "I don't have enough cycle information yet to estimate ovulation",
        );
      });
    });

    // 7. Subtype-Specific Formatting & Estimated Language
    describe("Response formatting and estimated language", () => {
      const fiveDaysAgo = new Date();
      fiveDaysAgo.setDate(fiveDaysAgo.getDate() - 5);
      fiveDaysAgo.setHours(0, 0, 0, 0);

      const context: CompanionContext = buildCompanionContext({
        profile: {
          name: "Chloe",
          goals: [],
          lastPeriod: fiveDaysAgo,
          cycleLength: "28 days",
          periodLength: "5 days",
        },
      });

      it("formats next period response with estimated language and days remaining", () => {
        const exec = executeCompanionReadAction("get_cycle_predictions", context, {
          userMessage: "When is my next period?",
        });
        expect(exec.status).toBe("success");
        if (exec.status !== "success") throw new Error("Expected success");

        const reply = formatReadActionResponse("get_cycle_predictions", exec.data, {
          userMessage: "When is my next period?",
        });

        expect(reply).toContain("estimated around");
        expect(reply).toContain("in about");
        expect(reply).toContain("🌸");
        // Must NOT dump unrelated fertile window or ovulation data
        expect(reply.toLowerCase()).not.toContain("fertile");
        expect(reply.toLowerCase()).not.toContain("ovulation");
      });

      it("formats days-to-period response with focus on days remaining", () => {
        const exec = executeCompanionReadAction("get_cycle_predictions", context, {
          userMessage: "How many days until my next period?",
        });
        expect(exec.status).toBe("success");
        if (exec.status !== "success") throw new Error("Expected success");

        const reply = formatReadActionResponse("get_cycle_predictions", exec.data, {
          userMessage: "How many days until my next period?",
        });

        expect(reply).toContain("estimated in about");
        expect(reply).toContain("around");
        expect(reply).toContain("🌸");
        expect(reply.toLowerCase()).not.toContain("fertile");
      });

      it("formats fertile window response answering only fertile dates", () => {
        const exec = executeCompanionReadAction("get_cycle_predictions", context, {
          userMessage: "When is my fertile window?",
        });
        expect(exec.status).toBe("success");
        if (exec.status !== "success") throw new Error("Expected success");

        const reply = formatReadActionResponse("get_cycle_predictions", exec.data, {
          userMessage: "When is my fertile window?",
        });

        expect(reply).toContain("Your next fertile window is estimated from");
        expect(reply).toContain("to");
        expect(reply).toContain("🌸");
        // Focus only on fertile window
        expect(reply.toLowerCase()).not.toContain("next period is estimated around");
      });

      it("formats ovulation response answering only ovulation date", () => {
        const exec = executeCompanionReadAction("get_cycle_predictions", context, {
          userMessage: "When do I ovulate?",
        });
        expect(exec.status).toBe("success");
        if (exec.status !== "success") throw new Error("Expected success");

        const reply = formatReadActionResponse("get_cycle_predictions", exec.data, {
          userMessage: "When do I ovulate?",
        });

        expect(reply).toContain("Ovulation is estimated around");
        expect(reply).toContain("🌸");
        // Focus only on ovulation
        expect(reply.toLowerCase()).not.toContain("fertile window");
      });
    });
  });

  /* ─── Milestone 1J-H: Recent Trends & Historical Summary Read Actions ── */
  describe("Milestone 1J-H — Recent Trends & Historical Summary Read Actions", () => {
    // 1. Restful Days Inquiries
    describe("Restful days inquiries", () => {
      const restfulPhrases = [
        "How many restful days have I had recently?",
        "how many restful days have i had recently",
        "How many restful days did I log this month?",
        "What is my restful days count?",
        "What's my restful days count?",
        "Have I logged any restful days recently?",
        "Did I log any restful days this month?",
        "How many restful days have I logged?",
        "How many restful days this month?",
      ];

      for (const phrase of restfulPhrases) {
        it(`matches "${phrase}" to get_recent_patterns (restful_days)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_recent_patterns");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({});

          const subtype = detectRecentPatternsSubtype(phrase);
          expect(subtype).toBe("restful_days");

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }
    });

    // 2. Recent Symptoms Inquiries
    describe("Recent symptoms inquiries", () => {
      const generalSymptomPhrases = [
        "What symptoms have I logged recently?",
        "what symptoms have i logged recently",
        "What symptoms have I had lately?",
        "What are my most frequent symptoms?",
        "What symptoms do I log most often?",
        "Have I logged any symptoms recently?",
        "Did I log any symptoms recently?",
      ];

      for (const phrase of generalSymptomPhrases) {
        it(`matches general inquiry "${phrase}" to get_recent_patterns (symptoms)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_recent_patterns");
          expect(proposal?.requiresConfirmation).toBe(false);

          const subtype = detectRecentPatternsSubtype(phrase);
          expect(subtype).toBe("symptoms");
        });
      }

      const specificSymptomPhrases = [
        { phrase: "Have I logged headaches recently?", symptom: "headache" },
        { phrase: "Did I log any headaches lately?", symptom: "headache" },
        { phrase: "How often did I log headaches recently?", symptom: "headache" },
        { phrase: "Have I logged cramps recently?", symptom: "cramps" },
        { phrase: "How often have I logged cramps recently?", symptom: "cramps" },
      ];

      for (const { phrase, symptom } of specificSymptomPhrases) {
        it(`matches specific symptom inquiry "${phrase}" and detects "${symptom}"`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_recent_patterns");

          const subtype = detectRecentPatternsSubtype(phrase);
          expect(subtype).toBe("symptoms");

          const detected = detectSpecificSymptom(phrase);
          expect(detected).toBe(symptom);
        });
      }
    });

    // 3. Recent Mood Inquiries
    describe("Recent mood inquiries", () => {
      const moodPhrases = [
        "What moods have I logged recently?",
        "what moods have i logged recently",
        "What has my mood been like lately?",
        "What has my mood been recently?",
        "What is my most frequent mood?",
        "What's my dominant mood recently?",
        "What is my dominant mood?",
        "How has my mood been recently?",
      ];

      for (const phrase of moodPhrases) {
        it(`matches "${phrase}" to get_recent_patterns (mood)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_recent_patterns");
          expect(proposal?.requiresConfirmation).toBe(false);

          const subtype = detectRecentPatternsSubtype(phrase);
          expect(subtype).toBe("mood");
        });
      }
    });

    // 4. Hydration Averages & Trends Inquiries
    describe("Hydration trend inquiries", () => {
      const hydrationPhrases = [
        "What's my average water intake recently?",
        "what's my average water intake recently",
        "What is my average water intake?",
        "What has my hydration average been lately?",
        "How has my hydration been recently?",
        "What's my hydration trend?",
        "How much water do I usually drink?",
      ];

      for (const phrase of hydrationPhrases) {
        it(`matches "${phrase}" to get_recent_patterns (hydration)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_recent_patterns");
          expect(proposal?.requiresConfirmation).toBe(false);

          const subtype = detectRecentPatternsSubtype(phrase);
          expect(subtype).toBe("hydration");
        });
      }
    });

    // 5. General Recent Pattern Inquiries
    describe("General recent pattern inquiries", () => {
      const generalPhrases = [
        "What are my recent patterns?",
        "what are my recent patterns",
        "What patterns have I logged recently?",
        "Show my recent check-in patterns",
        "Show my recent patterns",
        "What has my rhythm been like recently?",
      ];

      for (const phrase of generalPhrases) {
        it(`matches "${phrase}" to get_recent_patterns (general)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_recent_patterns");
          expect(proposal?.requiresConfirmation).toBe(false);

          const subtype = detectRecentPatternsSubtype(phrase);
          expect(subtype).toBe("general");
        });
      }
    });

    // 6. Negative Matching & Safety Boundaries
    describe("Negative matching & boundary preservation", () => {
      it("rejects conversational reflection and ambiguity prompts without matching get_recent_patterns", () => {
        const ambiguousPhrases = [
          "Why am I having headaches?",
          "Why do I feel anxious?",
          "Is it normal to feel tired?",
          "Why do I have cramps?",
          "Explain why I feel low",
          "Can you help me with my patterns?",
        ];

        for (const phrase of ambiguousPhrases) {
          expect(matchReadActionIntent(phrase)).toBeNull();
        }
      });

      it("rejects compound multi-action requests involving recent patterns", () => {
        const compoundPhrases = [
          "What are my recent patterns and log cramps",
          "How many restful days have I had and open cycle",
          "What has my mood been recently and take me home",
        ];

        for (const phrase of compoundPhrases) {
          expect(matchReadActionIntent(phrase)).toBeNull();
        }
      });

      it("strictly protects private journal and notes boundaries", () => {
        const journalPhrases = [
          "What did I write in my journal recently?",
          "Show my private notes from lately",
          "What did I write in my diary recently?",
        ];

        for (const phrase of journalPhrases) {
          expect(matchReadActionIntent(phrase)).toBeNull();
        }
      });

      it("preserves write and navigation requests without misclassifying as pattern reads", () => {
        expect(matchReadActionIntent("Log cramps")).toBeNull();
        expect(matchReadActionIntent("Record 1 glass")).toBeNull();
        expect(matchReadActionIntent("Open cycle")).toBeNull();
        expect(matchReadActionIntent("Take me to me")).toBeNull();
      });
    });

    // 7. Canonical Execution & Truthful Missing Data
    describe("Canonical execution & truthful data semantics", () => {
      const referenceToday = new Date(2026, 8, 18);

      it("executes get_recent_patterns with rich 30-day historical data", () => {
        const records = [
          {
            date: "2026-09-17",
            mood: "calm",
            symptoms: ["headache", "restful sleep"],
            waterGlasses: 6,
          },
          { date: "2026-09-16", mood: "calm", symptoms: ["headache"], waterGlasses: 7 },
          { date: "2026-09-15", mood: "tender", symptoms: ["cramps"], waterGlasses: 5 },
          { date: "2026-09-14", mood: "calm", symptoms: ["restful sleep"], waterGlasses: 8 },
        ];

        const historical = deriveHistoricalContext(records, {
          periodDays: 30,
          today: referenceToday,
          profile: {
            name: "Maya",
            goals: [],
            lastPeriod: new Date(2026, 8, 1),
            cycleLength: "28",
            periodLength: "5",
          },
        });

        const context: CompanionContext = buildCompanionContext({
          profile: {
            name: "Maya",
            goals: [],
            lastPeriod: new Date(2026, 8, 1),
          },
          todayDate: referenceToday,
          historical,
        });

        const result = executeCompanionReadAction("get_recent_patterns", context, {
          userMessage: "What are my most frequent symptoms?",
        });

        expect(result.status).toBe("success");
        if (result.status !== "success") throw new Error("Expected success");

        const data = result.data as RecentPatternsReadData;
        expect(data.hasHistoricalData).toBe(true);
        expect(data.subtype).toBe("symptoms");
        expect(data.topSymptoms.length > 0).toBe(true);
        expect(data.topSymptoms[0].key).toBe("headache");
        expect(data.dominantMood?.key).toBe("calm");
      });

      it("handles missing historical data honestly without inventing state", () => {
        const context: CompanionContext = buildCompanionContext({
          profile: { name: "Aria", goals: [] },
          // historical is null
        });

        const result = executeCompanionReadAction("get_recent_patterns", context, {
          userMessage: "How many restful days have I had recently?",
        });

        expect(result.status).toBe("success");
        if (result.status !== "success") throw new Error("Expected success");

        const data = result.data as RecentPatternsReadData;
        expect(data.hasHistoricalData).toBe(false);
        expect(data.totalDaysWithLogs).toBe(0);

        const reply = formatReadActionResponse("get_recent_patterns", data, {
          userMessage: "How many restful days have I had recently?",
        });
        expect(reply).toContain("You haven't logged any restful days in the past month yet");
        expect(reply).toContain("🌸");
      });
    });

    // 8. Persona Response Formatting
    describe("Persona response formatting for each pattern subtype", () => {
      const referenceToday = new Date(2026, 8, 18);

      it("formats restful days response with logged activities", () => {
        const records = [
          {
            date: "2026-09-17",
            mood: "calm",
            symptoms: ["restful sleep", "gentle movement"],
            waterGlasses: 7,
          },
          { date: "2026-09-16", mood: "calm", symptoms: ["restful sleep"], waterGlasses: 6 },
        ];

        const historical = deriveHistoricalContext(records, {
          periodDays: 30,
          today: referenceToday,
        });

        const context: CompanionContext = buildCompanionContext({
          todayDate: referenceToday,
          historical,
        });

        const exec = executeCompanionReadAction("get_recent_patterns", context, {
          userMessage: "How many restful days have I had recently?",
        });
        expect(exec.status).toBe("success");
        if (exec.status !== "success") throw new Error("Expected success");

        const reply = formatReadActionResponse("get_recent_patterns", exec.data, {
          userMessage: "How many restful days have I had recently?",
        });

        expect(reply).toContain("2 restful days");
        expect(reply).toContain("🌸");
      });

      it("formats specific symptom response when logged vs unlogged", () => {
        const records = [
          { date: "2026-09-17", symptoms: ["headache"] },
          { date: "2026-09-16", symptoms: ["headache"] },
          { date: "2026-09-15", symptoms: ["cramps"] },
        ];

        const historical = deriveHistoricalContext(records, {
          periodDays: 30,
          today: referenceToday,
        });

        const context: CompanionContext = buildCompanionContext({
          todayDate: referenceToday,
          historical,
        });

        // Query for logged headache
        const execHeadache = executeCompanionReadAction("get_recent_patterns", context, {
          userMessage: "Have I logged headaches recently?",
        });
        expect(execHeadache.status).toBe("success");
        if (execHeadache.status !== "success") throw new Error("Expected success");

        const replyHeadache = formatReadActionResponse("get_recent_patterns", execHeadache.data, {
          userMessage: "Have I logged headaches recently?",
        });
        expect(replyHeadache).toContain("headache on 2 days");
        expect(replyHeadache).toContain("🌸");

        // Query for unlogged nausea
        const execNausea = executeCompanionReadAction("get_recent_patterns", context, {
          userMessage: "Have I logged any nausea recently?",
        });
        expect(execNausea.status).toBe("success");
        if (execNausea.status !== "success") throw new Error("Expected success");

        const replyNausea = formatReadActionResponse("get_recent_patterns", execNausea.data, {
          userMessage: "Have I logged any nausea recently?",
        });
        expect(replyNausea).toContain(
          "haven't logged nausea on any recorded days in the past 30 days",
        );
      });

      it("formats mood response honestly and acknowledges single-day entry without calling it a recurring trend", () => {
        // Single mood day
        const singleRecord = [{ date: "2026-09-17", mood: "reflective" }];
        const singleHist = deriveHistoricalContext(singleRecord, {
          periodDays: 30,
          today: referenceToday,
        });

        const singleContext: CompanionContext = buildCompanionContext({
          todayDate: referenceToday,
          historical: singleHist,
        });

        const execSingle = executeCompanionReadAction("get_recent_patterns", singleContext, {
          userMessage: "What has my mood been recently?",
        });
        expect(execSingle.status).toBe("success");
        if (execSingle.status !== "success") throw new Error("Expected success");

        const replySingle = formatReadActionResponse("get_recent_patterns", execSingle.data, {
          userMessage: "What has my mood been recently?",
        });
        expect(replySingle).toContain("single entry rather than a recurring pattern");
        expect(replySingle).toContain("reflective");

        // Multiple mood days
        const multiRecords = [
          { date: "2026-09-17", mood: "radiant" },
          { date: "2026-09-16", mood: "radiant" },
          { date: "2026-09-15", mood: "calm" },
        ];
        const multiHist = deriveHistoricalContext(multiRecords, {
          periodDays: 30,
          today: referenceToday,
        });

        const multiContext: CompanionContext = buildCompanionContext({
          todayDate: referenceToday,
          historical: multiHist,
        });

        const execMulti = executeCompanionReadAction("get_recent_patterns", multiContext, {
          userMessage: "What is my dominant mood?",
        });
        expect(execMulti.status).toBe("success");
        if (execMulti.status !== "success") throw new Error("Expected success");

        const replyMulti = formatReadActionResponse("get_recent_patterns", execMulti.data, {
          userMessage: "What is my dominant mood?",
        });
        expect(replyMulti).toContain("most frequent mood has been radiant");
        expect(replyMulti).toContain("logged on 2 days");
      });

      it("formats hydration response truthfully over actual logged days with streak", () => {
        const records = [
          { date: "2026-09-18", waterGlasses: 7 },
          { date: "2026-09-17", waterGlasses: 8 },
          { date: "2026-09-16", waterGlasses: 6 },
        ];
        const historical = deriveHistoricalContext(records, {
          periodDays: 30,
          today: referenceToday,
        });

        const context: CompanionContext = buildCompanionContext({
          todayDate: referenceToday,
          historical,
        });

        const exec = executeCompanionReadAction("get_recent_patterns", context, {
          userMessage: "What is my average water intake recently?",
        });
        expect(exec.status).toBe("success");
        if (exec.status !== "success") throw new Error("Expected success");

        const reply = formatReadActionResponse("get_recent_patterns", exec.data, {
          userMessage: "What is my average water intake recently?",
        });
        expect(reply).toContain("Across the 3 days you logged water in the past 30 days");
        expect(reply).toContain("averaged about 7 glasses per day");
        expect(reply).toContain("3-day streak");
        expect(reply).toContain("💧");
      });
    });
  });

  /* ─── Milestone 1J-I: Phase Patterns Read Actions (get_phase_patterns) ───────── */
  describe("Milestone 1J-I — Phase Patterns Read Actions (get_phase_patterns)", () => {
    describe("Natural-language matcher for explicitly named phases", () => {
      it("matches explicit luteal phase inquiries to get_phase_patterns with phase: 'luteal'", () => {
        const queries = [
          "What are my patterns in my luteal phase?",
          "What is my pattern in my luteal phase?",
          "What are my luteal phase patterns?",
          "What do I usually feel in my luteal phase?",
          "What symptoms do I usually have in my luteal phase?",
          "Show my luteal patterns",
        ];
        for (const q of queries) {
          const proposal = matchReadActionIntent(q);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_phase_patterns");
          expect(proposal?.payload).toEqual({ phase: "luteal" });
          expect(proposal?.requiresConfirmation).toBe(false);
        }
      });

      it("matches explicit follicular phase inquiries to get_phase_patterns with phase: 'follicular'", () => {
        const queries = [
          "What are my patterns in my follicular phase?",
          "What are my follicular phase patterns?",
          "What do I usually feel in my follicular phase?",
          "Show my follicular patterns",
        ];
        for (const q of queries) {
          const proposal = matchReadActionIntent(q);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_phase_patterns");
          expect(proposal?.payload).toEqual({ phase: "follicular" });
          expect(proposal?.requiresConfirmation).toBe(false);
        }
      });

      it("matches explicit ovulation phase inquiries to get_phase_patterns with phase: 'ovulation'", () => {
        const queries = [
          "What are my patterns during ovulation?",
          "What are my ovulation phase patterns?",
          "What do I usually feel during ovulation?",
          "What symptoms do I get in my fertile phase?",
        ];
        for (const q of queries) {
          const proposal = matchReadActionIntent(q);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_phase_patterns");
          expect(proposal?.payload).toEqual({ phase: "ovulation" });
          expect(proposal?.requiresConfirmation).toBe(false);
        }
      });

      it("matches explicit menstrual/period inquiries to get_phase_patterns with phase: 'menstrual'", () => {
        const queries = [
          "What are my patterns during my period?",
          "What are my patterns in my menstrual phase?",
          "What are my menstrual phase patterns?",
          "What do I usually feel during my period?",
          "What symptoms do I usually have during my period?",
        ];
        for (const q of queries) {
          const proposal = matchReadActionIntent(q);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_phase_patterns");
          expect(proposal?.payload).toEqual({ phase: "menstrual" });
          expect(proposal?.requiresConfirmation).toBe(false);
        }
      });
    });

    describe("Natural-language matcher for current / relative phase (does not invent client phase)", () => {
      it("matches relative phase inquiries to get_phase_patterns with empty payload", () => {
        const queries = [
          "What are my patterns in this phase?",
          "What are my patterns in my current phase?",
          "What do I usually feel in this phase?",
          "What do I usually feel in my current phase?",
          "What symptoms do I usually have in this phase?",
          "Show my patterns for this phase",
          "What are my phase patterns?",
          "What's my pattern in this phase?",
          "What is my rhythm in this phase?",
        ];
        for (const q of queries) {
          const proposal = matchReadActionIntent(q);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_phase_patterns");
          expect(proposal?.payload).toEqual({});
          expect(proposal?.requiresConfirmation).toBe(false);
        }
      });
    });

    describe("Negative matching & boundary preservation", () => {
      it("strictly rejects write requests targeting phase patterns", () => {
        const writes = [
          "Log cramps in my luteal phase",
          "Track calm in this phase",
          "Record headache during my period",
          "Save mood in follicular phase",
        ];
        for (const w of writes) {
          expect(matchReadActionIntent(w)).toBeNull();
        }
      });

      it("strictly rejects conversational ambiguity and why questions", () => {
        const ambiguous = [
          "Why am I cramping in my luteal phase?",
          "Is it normal to feel tired in luteal phase?",
          "Why do I feel sad during ovulation?",
          "Can you help me with luteal phase?",
        ];
        for (const a of ambiguous) {
          expect(matchReadActionIntent(a)).toBeNull();
        }
      });

      it("strictly rejects journal and privacy queries", () => {
        const privacy = [
          "What did I write in my journal during luteal phase?",
          "Show my private notes for this phase",
          "What's my journal entry for ovulation?",
        ];
        for (const p of privacy) {
          expect(matchReadActionIntent(p)).toBeNull();
        }
      });

      it("preserves navigation precedence over phase pattern reads", () => {
        const nav = ["Open cycle", "Go to me", "Take me to symptoms", "Open journal"];
        for (const n of nav) {
          expect(matchReadActionIntent(n)).toBeNull();
        }
      });

      it("preserves other read action boundaries", () => {
        expect(matchReadActionIntent("What phase am I in?")?.action).toBe("get_cycle_phase");
        expect(matchReadActionIntent("When is my next period?")?.action).toBe(
          "get_cycle_predictions",
        );
        expect(matchReadActionIntent("How much water did I drink today?")?.action).toBe(
          "get_hydration_status",
        );
        expect(matchReadActionIntent("What did I log today?")?.action).toBe("get_today_summary");
        expect(matchReadActionIntent("What are my recent patterns?")?.action).toBe(
          "get_recent_patterns",
        );
      });
    });

    describe("Authoritative execution & dynamic phase resolution", () => {
      // Pin testToday to cycle day 18 (luteal) to match lastPeriod 2026-09-01 / nextPeriodDate 2026-09-29.
      const testToday = new Date("2026-09-18T12:00:00Z");
      const mockProfile: DerivedProfile = {
        name: "Swardnim",
        cycleLengthDays: 28,
        periodLengthDays: 5,
        lastPeriod: new Date("2026-09-01"),
        cycleDay: 18,
        phase: "luteal",
        nextPeriodDate: new Date("2026-09-29"),
        daysToNextPeriod: 11,
      } as unknown as DerivedProfile;

      it("resolves 'this phase' from authoritative context.cycle.phase at execution time (luteal)", () => {
        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
          phaseInsight: {
            phase: "Luteal",
            daysLogged: 4,
            hasData: true,
            cardNote: "Calm is the mood you return to most here.",
            reflection:
              "You've checked in on 4 days during your luteal phase. Calm is the mood you've named most here. Your body and heart often note cramps.",
            gentleInsight: "Calm keeps returning here — a rhythm your body seems to know.",
            moods: [{ label: "Calm", count: 3 }],
            symptoms: [{ label: "Cramps", count: 2 }],
            wellness: [{ label: "Tea", count: 2 }],
          },
        });

        // Empty payload (user said "this phase")
        const result = executeCompanionReadAction("get_phase_patterns", context, {
          payload: {},
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_phase_patterns") {
          throw new Error("Expected success");
        }

        expect(result.data.resolvedPhase).toBe("Luteal");
        expect(result.data.hasData).toBe(true);
        expect(result.data.daysLogged).toBe(4);
        expect(result.data.topMoods).toContain("Calm");
        expect(result.data.topSymptoms).toContain("Cramps");
        expect(result.data.gentleInsight).toBe(
          "Calm keeps returning here — a rhythm your body seems to know.",
        );
      });

      it("resolves explicitly named phase regardless of current cycle phase", () => {
        const context = buildCompanionContext({
          profile: mockProfile, // user is currently in luteal
          todayDate: testToday,
          allPhaseInsights: {
            Follicular: {
              phase: "Follicular",
              daysLogged: 6,
              cardNote: "Joyful days gather here.",
              reflection:
                "You've checked in on 6 days during your follicular phase. Joyful is the mood you've named most here.",
              gentleInsight: "Your brighter days gather here.",
              topMoods: ["Joyful"],
              topSymptoms: ["Energized"],
              topWellness: ["Yoga"],
            },
            Luteal: {
              phase: "Luteal",
              daysLogged: 4,
              cardNote: "Calm is the mood you return to most here.",
              reflection: "You've checked in on 4 days during your luteal phase.",
              gentleInsight: null,
              topMoods: ["Calm"],
              topSymptoms: ["Cramps"],
              topWellness: [],
            },
          },
        });

        // User explicitly asked for follicular phase patterns
        const result = executeCompanionReadAction("get_phase_patterns", context, {
          payload: { phase: "follicular" },
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_phase_patterns") {
          throw new Error("Expected success");
        }

        expect(result.data.resolvedPhase).toBe("Follicular");
        expect(result.data.daysLogged).toBe(6);
        expect(result.data.topMoods).toContain("Joyful");
      });

      it("handles missing cycle data gracefully when user asks for 'this phase'", () => {
        const noCycleContext = buildCompanionContext({
          profile: null,
          todayDate: testToday,
        });

        const result = executeCompanionReadAction("get_phase_patterns", noCycleContext, {
          payload: {},
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_phase_patterns") {
          throw new Error("Expected success");
        }

        expect(result.data.hasCycleData).toBe(false);
        expect(result.data.resolvedPhase).toBeNull();
        expect(result.data.hasData).toBe(false);

        const reply = formatReadActionResponse("get_phase_patterns", result.data);
        expect(reply).toContain(
          "I don't have enough cycle information yet to know which phase you're in",
        );
        expect(reply).toContain("🌸");
      });

      it("handles sparse/zero logged days for the resolved phase truthfully", () => {
        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
        });

        const result = executeCompanionReadAction("get_phase_patterns", context, {
          payload: { phase: "ovulation" },
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_phase_patterns") {
          throw new Error("Expected success");
        }

        expect(result.data.resolvedPhase).toBe("Ovulation");
        expect(result.data.hasData).toBe(false);
        expect(result.data.daysLogged).toBe(0);

        const reply = formatReadActionResponse("get_phase_patterns", result.data);
        expect(reply).toContain("You haven't logged any check-ins during your ovulation phase yet");
        expect(reply).toContain("🌸");
      });

      it("formats rich phase pattern response with reflection and gentle insight", () => {
        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
          phaseInsight: {
            phase: "Luteal",
            daysLogged: 5,
            hasData: true,
            cardNote: "Calm days often pair with tea.",
            reflection:
              "You've checked in on 5 days during your luteal phase. Calm is the mood you've named most here. Your body and heart often note cramps.",
            gentleInsight: "Hydration stays steady through most of your days in this phase.",
            moods: [{ label: "Calm", count: 4 }],
            symptoms: [{ label: "Cramps", count: 3 }],
            wellness: [{ label: "Tea", count: 3 }],
          },
        });

        const result = executeCompanionReadAction("get_phase_patterns", context, {
          payload: { phase: "luteal" },
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_phase_patterns") {
          throw new Error("Expected success");
        }

        const reply = formatReadActionResponse("get_phase_patterns", result.data);
        expect(reply).toContain("You've checked in on 5 days during your luteal phase");
        expect(reply).toContain("Calm is the mood you've named most here");
        expect(reply).toContain("cramps");
        expect(reply).toContain("Hydration stays steady through most of your days in this phase");
        expect(reply).toContain("🌸");
      });
    });
  });

  /* ─── Milestone 1J-J: Cycle History & Current-Cycle Read Actions ────── */
  describe("Milestone 1J-J — Cycle History & Current-Cycle Read Actions (get_cycle_history)", () => {
    describe("Natural-language matcher for cycle history subtypes", () => {
      // 1. Last period date inquiries
      const lastPeriodPhrases = [
        "When was my last period?",
        "when was my last period",
        "When did my last period start?",
        "When did my period start?",
        "What was the date of my last period?",
        "When did my current cycle start?",
        "When did this cycle start?",
        "What day did my period start?",
        "Date of my last period",
      ];

      for (const phrase of lastPeriodPhrases) {
        it(`matches last period query "${phrase}" to get_cycle_history (last_period_date)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_history");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({ subtype: "last_period_date" });

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }

      // 2. Cycle parameters inquiries
      const cycleParameterPhrases = [
        "What is my cycle length?",
        "What's my cycle length?",
        "How long is my cycle?",
        "How long is my cycle usually?",
        "What is my period length?",
        "How long is my period usually?",
        "What are my cycle settings?",
        "Typical cycle length",
      ];

      for (const phrase of cycleParameterPhrases) {
        it(`matches parameter query "${phrase}" to get_cycle_history (cycle_parameters)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_history");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({ subtype: "cycle_parameters" });

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }

      // 3. Period duration / bleeding days logged inquiries
      const periodDurationPhrases = [
        "How many days have I been bleeding this cycle?",
        "How many days did I bleed this cycle?",
        "How many bleeding days have I logged?",
        "How many period days have I logged?",
        "How long has my period lasted this cycle?",
      ];

      for (const phrase of periodDurationPhrases) {
        it(`matches bleeding duration query "${phrase}" to get_cycle_history (period_duration)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_history");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({ subtype: "period_duration" });

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }

      // 4. Current cycle observations inquiries
      const cycleObservationPhrases = [
        "What have I logged this cycle?",
        "What symptoms have I logged this cycle?",
        "What have I tracked so far this cycle?",
        "How has this cycle been so far?",
        "What have I tracked since my period started?",
      ];

      for (const phrase of cycleObservationPhrases) {
        it(`matches observation query "${phrase}" to get_cycle_history (cycle_observations)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_history");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({ subtype: "cycle_observations" });

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }

      // 5. General cycle history inquiries
      const generalHistoryPhrases = [
        "What is my cycle history?",
        "what is my cycle history",
        "Show my cycle history",
        "Show my cycle summary",
      ];

      for (const phrase of generalHistoryPhrases) {
        it(`matches general query "${phrase}" to get_cycle_history (general)`, () => {
          const proposal = matchReadActionIntent(phrase);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_cycle_history");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect(proposal?.payload).toEqual({ subtype: "general" });

          const validation = validateCompanionActionProposal(proposal);
          expect(validation.success).toBe(true);
        });
      }
    });

    describe("Negative matching & boundary preservation", () => {
      it("preserves write boundaries (period start/end writes do not become reads)", () => {
        expect(matchReadActionIntent("My period started today")).toBeNull();
        expect(matchReadActionIntent("Log period start")).toBeNull();
        expect(matchReadActionIntent("Record that my period started")).toBeNull();
        expect(matchReadActionIntent("My period ended today")).toBeNull();
        expect(matchReadActionIntent("Log period end")).toBeNull();
      });

      it("preserves cycle predictions boundary (future timing matches get_cycle_predictions)", () => {
        const nextPeriodProp = matchReadActionIntent("When is my next period?");
        expect(nextPeriodProp?.action).toBe("get_cycle_predictions");

        const daysToPeriodProp = matchReadActionIntent("How many days until my next period?");
        expect(daysToPeriodProp?.action).toBe("get_cycle_predictions");

        const fertileProp = matchReadActionIntent("When is my fertile window?");
        expect(fertileProp?.action).toBe("get_cycle_predictions");

        const ovulationProp = matchReadActionIntent("When do I ovulate?");
        expect(ovulationProp?.action).toBe("get_cycle_predictions");
      });

      it("preserves recent patterns boundary (rolling 30-day queries match get_recent_patterns)", () => {
        const patternsProp = matchReadActionIntent("What are my recent patterns?");
        expect(patternsProp?.action).toBe("get_recent_patterns");

        const restfulProp = matchReadActionIntent("How many restful days have I had recently?");
        expect(restfulProp?.action).toBe("get_recent_patterns");
      });

      it("preserves phase patterns boundary (phase-specific queries match get_phase_patterns)", () => {
        const phaseProp = matchReadActionIntent("What are my patterns in luteal phase?");
        expect(phaseProp?.action).toBe("get_phase_patterns");
      });

      it("preserves navigation boundary (clear screen commands do not become reads)", () => {
        expect(matchReadActionIntent("Open my cycle")).toBeNull();
        expect(matchReadActionIntent("Take me to cycle")).toBeNull();
        expect(matchReadActionIntent("Go to cycle")).toBeNull();
      });

      it("strictly protects private journal and credential boundaries", () => {
        expect(matchReadActionIntent("What did I write in my journal about my period?")).toBeNull();
        expect(matchReadActionIntent("Read my private notes about cycle")).toBeNull();
        expect(matchReadActionIntent("Show my cycle password")).toBeNull();
      });

      it("strictly rejects SQL and URL injection strings", () => {
        expect(matchReadActionIntent("When was my last period? https://evil.com")).toBeNull();
        expect(matchReadActionIntent("When was my last period; DROP TABLE daily_logs")).toBeNull();
      });
    });

    describe("Authoritative execution & semantic accuracy", () => {
      beforeEach(() => {
        setSystemTime(new Date(2026, 8, 10, 12, 0, 0));
      });

      afterEach(() => {
        setSystemTime();
      });

      afterAll(() => {
        setSystemTime();
      });

      const mockAnchorDate = new Date(2026, 8, 1, 12, 0, 0);
      const testToday = new Date(2026, 8, 10, 12, 0, 0); // Day 10 of cycle

      const mockProfile = {
        name: "Clara",
        lastPeriod: mockAnchorDate,
        cycleLengthDays: 28,
        periodLengthDays: 5,
        goals: ["Cycle tracking"],
      };

      const cycleRecords = [
        {
          date: "2026-09-01",
          onPeriod: true,
          mood: "reflective",
          symptoms: ["cramps"],
          waterGlasses: 4,
        },
        {
          date: "2026-09-02",
          onPeriod: true,
          mood: "tender",
          symptoms: ["cramps"],
          waterGlasses: 5,
        },
        {
          date: "2026-09-03",
          onPeriod: true,
          mood: "calm",
          symptoms: ["fatigue"],
          waterGlasses: 6,
        },
        {
          date: "2026-09-04",
          onPeriod: false,
          mood: "calm",
          symptoms: ["bloating"],
          waterGlasses: 7,
        },
        {
          date: "2026-09-10",
          onPeriod: false,
          mood: "radiant",
          symptoms: [],
          waterGlasses: 5,
        },
      ];

      it("executes get_cycle_history and separates configured length from logged bleeding days", () => {
        const historical = deriveHistoricalContext(cycleRecords, {
          periodDays: 30,
          today: testToday,
          profile: mockProfile,
        });

        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
          historical,
        });

        const result = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "How many days have I been bleeding this cycle?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        expect(result.data.hasCycleData).toBe(true);
        expect(result.data.cycleDay).toBe(10);
        expect(result.data.cycleLengthDays).toBe(28);
        expect(result.data.periodLengthDays).toBe(5); // Configured length is 5
        expect(result.data.periodDaysLogged).toBe(3); // Actual logged bleeding days is 3!
        expect(result.data.daysLoggedThisCycle).toBe(5);

        // Format period_duration response
        const reply = formatReadActionResponse("get_cycle_history", result.data, {
          userMessage: "How many days have I been bleeding this cycle?",
        });
        expect(reply).toContain("3 bleeding days");
        expect(reply).toContain("about 5 days"); // Clearly distinguishes configured typical length
        expect(reply).toContain("🌸");
      });

      it("executes get_cycle_history for last period date without confusing with currentPeriodStart", () => {
        const historical = deriveHistoricalContext(cycleRecords, {
          periodDays: 30,
          today: testToday,
          profile: mockProfile,
        });

        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
          historical,
        });

        const result = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "When was my last period?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        expect(result.data.lastPeriodDate).toBe("September 1");
        expect(result.data.currentCycleStartDate).toBe("September 1");

        const reply = formatReadActionResponse("get_cycle_history", result.data, {
          userMessage: "When was my last period?",
        });
        expect(reply).toContain("September 1");
        expect(reply).toContain("Day 10");
        expect(reply).toContain("🌸");
      });

      it("answers cycle parameter questions accurately and specifically", () => {
        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
        });

        // Cycle length specifically
        const cycleLenResult = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "What is my cycle length?",
        });
        expect(cycleLenResult.status).toBe("success");
        if (cycleLenResult.status !== "success" || cycleLenResult.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        const cycleLenReply = formatReadActionResponse("get_cycle_history", cycleLenResult.data, {
          userMessage: "What is my cycle length?",
        });
        expect(cycleLenReply).toContain("typical cycle length is set to 28 days");
        expect(cycleLenReply).toContain("🌸");

        // Period length specifically
        const periodLenResult = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "How long is my period usually?",
        });
        expect(periodLenResult.status).toBe("success");
        if (
          periodLenResult.status !== "success" ||
          periodLenResult.action !== "get_cycle_history"
        ) {
          throw new Error("Expected success");
        }

        const periodLenReply = formatReadActionResponse("get_cycle_history", periodLenResult.data, {
          userMessage: "How long is my period usually?",
        });
        expect(periodLenReply).toContain("typical period length is set to 5 days");
        expect(periodLenReply).toContain("🌸");
      });

      it("summarizes current-cycle observations truthfully", () => {
        const historical = deriveHistoricalContext(cycleRecords, {
          periodDays: 30,
          today: testToday,
          profile: mockProfile,
        });

        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
          historical,
        });

        // General observations
        const obsResult = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "How has this cycle been so far?",
        });
        expect(obsResult.status).toBe("success");
        if (obsResult.status !== "success" || obsResult.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        const obsReply = formatReadActionResponse("get_cycle_history", obsResult.data, {
          userMessage: "How has this cycle been so far?",
        });
        expect(obsReply).toContain("Day 10");
        expect(obsReply).toContain("3 bleeding days logged");
        expect(obsReply).toContain("cramps");
        expect(obsReply).toContain("🌸");

        // Symptoms specifically this cycle
        const symResult = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "What symptoms have I logged this cycle?",
        });
        expect(symResult.status).toBe("success");
        if (symResult.status !== "success" || symResult.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        const symReply = formatReadActionResponse("get_cycle_history", symResult.data, {
          userMessage: "What symptoms have I logged this cycle?",
        });
        expect(symReply).toContain("Day 10");
        expect(symReply).toContain("cramps");
        expect(symReply).toContain("🌸");
      });

      it("handles zero bleeding days honestly without claiming false bleeding", () => {
        const noBleedRecords = [
          { date: "2026-09-04", onPeriod: false, mood: "calm", symptoms: [], waterGlasses: 7 },
        ];
        const historical = deriveHistoricalContext(noBleedRecords, {
          periodDays: 30,
          today: testToday,
          profile: mockProfile,
        });

        const context = buildCompanionContext({
          profile: mockProfile,
          todayDate: testToday,
          historical,
        });

        const result = executeCompanionReadAction("get_cycle_history", context, {
          userMessage: "How many days have I been bleeding this cycle?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        expect(result.data.periodDaysLogged).toBe(0);

        const reply = formatReadActionResponse("get_cycle_history", result.data, {
          userMessage: "How many days have I been bleeding this cycle?",
        });
        expect(reply).toContain("haven't logged any bleeding days so far this cycle");
        expect(reply).toContain("about 5 days"); // Usual period length mention
        expect(reply).toContain("🌸");
      });

      it("handles missing cycle data honestly without guessing or inventing dates", () => {
        const noCycleContext = buildCompanionContext({
          profile: { name: "Clara", goals: [] }, // No lastPeriod
          todayDate: testToday,
        });

        const result = executeCompanionReadAction("get_cycle_history", noCycleContext, {
          userMessage: "When was my last period?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_cycle_history") {
          throw new Error("Expected success");
        }

        expect(result.data.hasCycleData).toBe(false);
        expect(result.data.lastPeriodDate).toBeNull();

        const reply = formatReadActionResponse("get_cycle_history", result.data, {
          userMessage: "When was my last period?",
        });
        expect(reply).toContain("don't have enough cycle data yet");
        expect(reply).toContain("🌸");
      });
    });
  });

  /* ─── Milestone 1J-K: Today's Wellness & Restful Day Read Action ─────── */
  describe("Milestone 1J-K — Today's Wellness & Restful Day Read Action (get_wellness_summary)", () => {
    describe("Action contract & capabilities", () => {
      it("registers get_wellness_summary as a read action without confirmation", () => {
        expect(COMPANION_READ_ACTIONS).toContain("get_wellness_summary");
        const cap = getCompanionCapability("get_wellness_summary");
        expect(cap).not.toBeNull();
        expect(cap?.id).toBe("get_wellness_summary");
        expect(cap?.kind).toBe("read");
        expect(cap?.requiresConfirmation).toBe(false);
        expect(cap?.allowedScope).toBe("client_read_only");
      });

      it("strictly validates get_wellness_summary payload schema", () => {
        expect(validateCompanionActionPayload("get_wellness_summary", {}).success).toBe(true);
        expect(
          validateCompanionActionPayload("get_wellness_summary", { subtype: "restful_day" })
            .success,
        ).toBe(true);
        expect(
          validateCompanionActionPayload("get_wellness_summary", { subtype: "self_care" }).success,
        ).toBe(true);
        expect(
          validateCompanionActionPayload("get_wellness_summary", { subtype: "criteria" }).success,
        ).toBe(true);
        expect(
          validateCompanionActionPayload("get_wellness_summary", { subtype: "general" }).success,
        ).toBe(true);

        // Rejects invalid subtype
        expect(
          validateCompanionActionPayload("get_wellness_summary", {
            subtype: "invalid" as unknown as "general",
          }).success,
        ).toBe(false);
        // Rejects unknown injected fields
        expect(
          validateCompanionActionPayload("get_wellness_summary", { extra: "malicious" }).success,
        ).toBe(false);
        expect(
          validateCompanionActionPayload("get_wellness_summary", { userId: "123" }).success,
        ).toBe(false);
      });
    });

    describe("Natural-language matcher for wellness subtypes", () => {
      const restfulDayQueries = [
        "Is today a restful day?",
        "is today a restful day",
        "Did I have a restful day today?",
        "did i have a restful day today",
        "Was today a restful day?",
        "Is today considered restful?",
      ];

      for (const query of restfulDayQueries) {
        it(`matches restful day query "${query}" to get_wellness_summary (restful_day)`, () => {
          const proposal = matchReadActionIntent(query);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_wellness_summary");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect((proposal?.payload as { subtype?: string })?.subtype).toBe("restful_day");
        });
      }

      const criteriaQueries = [
        "What made today a restful day?",
        "what made today a restful day",
        "Why is today considered restful?",
        "why is today considered restful",
        "How is today a restful day?",
        "Why is today a restful day?",
      ];

      for (const query of criteriaQueries) {
        it(`matches criteria query "${query}" to get_wellness_summary (criteria)`, () => {
          const proposal = matchReadActionIntent(query);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_wellness_summary");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect((proposal?.payload as { subtype?: string })?.subtype).toBe("criteria");
        });
      }

      const selfCareQueries = [
        "What self-care did I log today?",
        "what self-care did i log today",
        "Did I log any self-care today?",
        "did i log any self-care today",
        "What wellness activities have I tracked today?",
        "what wellness activities have i tracked today",
        "Show my self-care for today",
        "show today's self-care",
        "What is my self-care today?",
      ];

      for (const query of selfCareQueries) {
        it(`matches self-care query "${query}" to get_wellness_summary (self_care)`, () => {
          const proposal = matchReadActionIntent(query);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_wellness_summary");
          expect(proposal?.requiresConfirmation).toBe(false);
          expect((proposal?.payload as { subtype?: string })?.subtype).toBe("self_care");
        });
      }

      const generalQueries = ["Show my wellness summary for today", "how is my wellness today"];

      for (const query of generalQueries) {
        it(`matches general query "${query}" to get_wellness_summary (general)`, () => {
          const proposal = matchReadActionIntent(query);
          expect(proposal).not.toBeNull();
          expect(proposal?.action).toBe("get_wellness_summary");
          expect(proposal?.requiresConfirmation).toBe(false);
        });
      }
    });

    describe("Negative matching & boundary preservation", () => {
      it("preserves recent patterns boundary (monthly count goes to get_recent_patterns)", () => {
        const proposal = matchReadActionIntent("How many restful days have I had this month?");
        expect(proposal).not.toBeNull();
        expect(proposal?.action).toBe("get_recent_patterns");
      });

      it("preserves write boundaries (imperative writes are rejected by read matcher)", () => {
        expect(matchReadActionIntent("Log a warm bath")).toBeNull();
        expect(matchReadActionIntent("Log mindful breath")).toBeNull();
      });

      it("preserves normal conversational boundary (does not capture musings)", () => {
        expect(matchReadActionIntent("I want to rest today")).toBeNull();
        expect(matchReadActionIntent("I need some rest today")).toBeNull();
      });

      it("preserves privacy boundaries (does not read journal)", () => {
        expect(matchReadActionIntent("What did I write in my journal about self-care?")).toBeNull();
        expect(matchReadActionIntent("Show my journal notes")).toBeNull();
      });

      it("preserves navigation boundaries", () => {
        expect(matchReadActionIntent("Take me to wellness")).toBeNull();
        expect(matchReadActionIntent("Open dashboard")).toBeNull();
      });

      it("strictly rejects SQL and URL injection strings", () => {
        expect(
          matchReadActionIntent("Is today a restful day; DROP TABLE daily_logs;--"),
        ).toBeNull();
        expect(matchReadActionIntent("get_wellness_summary(userId=admin)")).toBeNull();
      });
    });

    describe("Authoritative execution & semantic accuracy", () => {
      const today = new Date();

      it("truthfully handles Restful Day: true with qualifying factors", () => {
        const context = buildCompanionContext({
          todayDate: today,
          todayMood: "calm",
          todaySymptoms: ["warm bath", "mindful breath"],
          todayWaterGlasses: 6,
          isRestfulDay: true,
          restfulDaysCountPastMonth: 5,
        });

        const result = executeCompanionReadAction("get_wellness_summary", context, {
          userMessage: "Is today a restful day?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_wellness_summary") {
          throw new Error("Expected success");
        }

        expect(result.data.isRestfulDay).toBe(true);
        expect(result.data.wellnessActivities).toContain("warm bath");
        expect(result.data.wellnessActivities).toContain("mindful breath");
        expect(result.data.qualifyingFactors.hasRestfulMood).toBe(true);
        expect(result.data.qualifyingFactors.moodLabel).toBe("Calm");
        expect(result.data.qualifyingFactors.hasWellnessActivities).toBe(true);
        expect(result.data.qualifyingFactors.activityCount).toBe(2);
        expect(result.data.qualifyingFactors.hasRestfulHydration).toBe(true);
        expect(result.data.qualifyingFactors.waterGlasses).toBe(6);

        const reply = formatReadActionResponse("get_wellness_summary", result.data, {
          userMessage: "Is today a restful day?",
        });
        expect(reply).toContain("Yes, today is a restful day");
        expect(reply).toContain("🌸");
      });

      it("truthfully and gently handles Restful Day: false without judging user", () => {
        const context = buildCompanionContext({
          todayDate: today,
          todayMood: "heavy",
          todaySymptoms: ["cramps"],
          todayWaterGlasses: 2,
          isRestfulDay: false,
          restfulDaysCountPastMonth: 2,
        });

        const result = executeCompanionReadAction("get_wellness_summary", context, {
          userMessage: "Is today a restful day?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_wellness_summary") {
          throw new Error("Expected success");
        }

        expect(result.data.isRestfulDay).toBe(false);

        const reply = formatReadActionResponse("get_wellness_summary", result.data, {
          userMessage: "Is today a restful day?",
        });
        expect(reply).toContain(
          "Not quite yet — today hasn't met the Restful Day markers I can see so far",
        );
        expect(reply).toContain("plenty of room for the day to unfold gently");
        expect(reply).toContain("🌿");
      });

      it("returns only activities actually logged for self_care subtype", () => {
        const context = buildCompanionContext({
          todayDate: today,
          todaySymptoms: ["warm bath", "gentle movement"],
        });

        const result = executeCompanionReadAction("get_wellness_summary", context, {
          userMessage: "What self-care did I log today?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_wellness_summary") {
          throw new Error("Expected success");
        }

        expect(result.data.wellnessActivities).toEqual(["warm bath", "gentle movement"]);

        const reply = formatReadActionResponse("get_wellness_summary", result.data, {
          userMessage: "What self-care did I log today?",
        });
        expect(reply).toContain("Today you've logged:");
        expect(reply).toContain("• Warm Bath");
        expect(reply).toContain("• Gentle Movement");
        expect(reply).toContain("A little care goes a long way. 🌸");
      });

      it("honestly handles zero logged self-care activities", () => {
        const context = buildCompanionContext({
          todayDate: today,
          todaySymptoms: [],
        });

        const result = executeCompanionReadAction("get_wellness_summary", context, {
          userMessage: "What self-care did I log today?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_wellness_summary") {
          throw new Error("Expected success");
        }

        expect(result.data.wellnessActivities).toEqual([]);

        const reply = formatReadActionResponse("get_wellness_summary", result.data, {
          userMessage: "What self-care did I log today?",
        });
        expect(reply).toBe("I don't see any self-care check-ins logged for today yet. 🌿");
      });

      it("explains canonical qualifying criteria truthfully without exposing journal text", () => {
        const context = buildCompanionContext({
          todayDate: today,
          todayMood: "calm",
          todaySymptoms: ["warm bath"],
          todayWaterGlasses: 7,
          isRestfulDay: true,
        });

        const result = executeCompanionReadAction("get_wellness_summary", context, {
          userMessage: "What made today a restful day?",
        });
        expect(result.status).toBe("success");
        if (result.status !== "success" || result.action !== "get_wellness_summary") {
          throw new Error("Expected success");
        }

        const reply = formatReadActionResponse("get_wellness_summary", result.data, {
          userMessage: "What made today a restful day?",
        });
        expect(reply).toContain("calm mood");
        expect(reply).toContain("Warm Bath");
        expect(reply).toContain("7 glasses of water");
        expect(reply).toContain("🌸");

        // Never leaks private journal content
        expect(reply).not.toContain("Dear diary");
        expect(reply).not.toContain("notes");
      });
    });
  });
});
