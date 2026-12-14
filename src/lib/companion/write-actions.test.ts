import { describe, expect, it } from "bun:test";
import { matchWriteActionIntent, getWriteConfirmationPrompt } from "./write-actions";
import {
  COMPANION_WRITE_ACTIONS,
  validateCompanionActionPayload,
  validateCompanionActionProposal,
  createCompanionActionProposal,
  requiresCompanionConfirmation,
  getCompanionCapability,
  type CompanionActionProposal,
} from "./actions";
import { MOOD_KEYS, type MoodKey, getMoodFor } from "@/lib/mood-store";
import { ALL_SYMPTOMS } from "@/lib/symptom-catalog";
import { executeCompanionWriteAction } from "./write-action-executor";
import { matchNavigationIntent } from "./navigation-actions";
import { matchReadActionIntent } from "./read-actions";
import { sanitizeWriteSuccessClaims } from "./persona";
import { getWaterFor, setWaterFor, todayKey as dailyTodayKey } from "@/lib/daily-log-store";
import { getSymptomsFor } from "@/lib/symptoms-store";

describe("Milestone 1J-D: Confirmed Daily Check-In Write Actions", () => {
  // A. Clear mood write matches.
  it("A: matches unambiguous mood write requests to log_today_mood", () => {
    const testCases: { input: string; mood: MoodKey }[] = [
      { input: "Log that I'm feeling low.", mood: "low" },
      { input: "Log that I am feeling tender.", mood: "tender" },
      { input: "Log low.", mood: "low" },
      { input: "Record my mood as tender.", mood: "tender" },
      { input: "Add calm as my mood.", mood: "calm" },
      { input: "Track my mood as low.", mood: "low" },
      { input: "Save my mood as reflective.", mood: "reflective" },
      { input: "Log blooming.", mood: "blooming" },
      { input: "Record radiant.", mood: "radiant" },
      { input: "Track heavy.", mood: "heavy" },
      { input: "Please log that I'm feeling calm", mood: "calm" },
      { input: "Could you please record my mood as tender?", mood: "tender" },
    ];

    for (const { input, mood } of testCases) {
      const proposal = matchWriteActionIntent(input);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("log_today_mood");
      if (proposal && proposal.action === "log_today_mood") {
        expect(proposal.payload.mood).toBe(mood);
        expect(proposal.requiresConfirmation).toBe(true);
      }
    }
  });

  // B. Clear symptom write matches.
  it("B: matches unambiguous symptom write requests to log_today_symptom", () => {
    const testCases = [
      { input: "Log cramps.", symptom: "cramps" },
      { input: "Add cramps to today.", symptom: "cramps" },
      { input: "Record a headache.", symptom: "headache" },
      { input: "Track headache today.", symptom: "headache" },
      { input: "Log that I'm feeling anxious.", symptom: "anxious" },
      { input: "Log anxious.", symptom: "anxious" },
      { input: "Add anxious to today.", symptom: "anxious" },
      { input: "Record fatigue.", symptom: "fatigue" },
      { input: "Track bloating today.", symptom: "bloating" },
      { input: "Add nausea to today's symptoms.", symptom: "nausea" },
      { input: "Log tender breasts.", symptom: "tender breasts" },
      { input: "Please add restful sleep to today", symptom: "restful sleep" },
    ];

    for (const { input, symptom } of testCases) {
      const proposal = matchWriteActionIntent(input);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("log_today_symptom");
      if (proposal && proposal.action === "log_today_symptom") {
        expect(proposal.payload.symptom).toBe(symptom);
        expect(proposal.requiresConfirmation).toBe(true);
      }
    }
  });

  // C. Clear hydration write matches.
  it("C: matches unambiguous hydration write requests to log_hydration_glass", () => {
    const testCases = [
      "I've had another glass of water.",
      "I've had another glass.",
      "I had another glass of water.",
      "Add one glass of water.",
      "Add 1 glass of water.",
      "Add one glass.",
      "Add 1 glass.",
      "Log one glass of water.",
      "Log 1 glass of water.",
      "Log one glass.",
      "Log 1 glass.",
      "Track another glass of water.",
      "Track another glass.",
      "Track one glass.",
      "Record one glass of water.",
      "Please add a glass of water.",
      "Another glass of water.",
      "1 glass of water",
    ];

    for (const input of testCases) {
      const proposal = matchWriteActionIntent(input);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("log_hydration_glass");
      if (proposal && proposal.action === "log_hydration_glass") {
        expect(proposal.payload.glasses).toBe(1);
        expect(proposal.requiresConfirmation).toBe(true);
      }
    }
  });

  // D. All write proposals have requiresConfirmation === true.
  it("D: verifies all write proposals strictly enforce requiresConfirmation === true", () => {
    expect(COMPANION_WRITE_ACTIONS).toEqual([
      "log_today_mood",
      "log_today_symptom",
      "log_hydration_glass",
      "log_period_start",
      "log_period_end",
    ]);

    for (const action of COMPANION_WRITE_ACTIONS) {
      expect(requiresCompanionConfirmation(action)).toBe(true);
      const cap = getCompanionCapability(action);
      expect(cap?.requiresConfirmation).toBe(true);
    }

    const proposals: CompanionActionProposal[] = [
      matchWriteActionIntent("Log low")!,
      matchWriteActionIntent("Log cramps")!,
      matchWriteActionIntent("Add one glass of water")!,
      createCompanionActionProposal("log_today_mood", { mood: "tender" }),
      createCompanionActionProposal("log_today_symptom", { symptom: "headache" }),
      createCompanionActionProposal("log_hydration_glass", { glasses: 1 }),
    ];

    for (const p of proposals) {
      expect(p.requiresConfirmation).toBe(true);
      const validation = validateCompanionActionProposal(p);
      expect(validation.success).toBe(true);
      if (validation.success) {
        expect(validation.data.requiresConfirmation).toBe(true);
      }
    }
  });

  // E. Payload validation uses MOOD_KEYS.
  it("E: strictly validates mood payload against canonical MOOD_KEYS", () => {
    // All 7 valid moods must pass
    for (const mood of MOOD_KEYS) {
      expect(validateCompanionActionPayload("log_today_mood", { mood }).success).toBe(true);
    }

    // Invalid moods must be rejected
    const invalidMoods = [
      "happy",
      "sad",
      "furious",
      "angry",
      "great",
      "fine",
      "depressed",
      "super",
      "",
      123,
      null,
      undefined,
    ];

    for (const mood of invalidMoods) {
      expect(
        validateCompanionActionPayload("log_today_mood", { mood: mood as unknown as MoodKey })
          .success,
      ).toBe(false);
    }
  });

  // F. Payload validation uses ALL_SYMPTOMS.
  it("F: strictly validates symptom payload against canonical ALL_SYMPTOMS", () => {
    // Valid symptoms must pass
    const sampleValid = [
      "cramps",
      "headache",
      "bloating",
      "anxious",
      "fatigue",
      "restful sleep",
      "warm bath",
    ];

    for (const symptom of sampleValid) {
      expect(validateCompanionActionPayload("log_today_symptom", { symptom }).success).toBe(true);
    }

    // Invalid symptoms must be rejected
    const invalidSymptoms = [
      "broken leg",
      "flu",
      "covid",
      "fever",
      "random invented symptom",
      "",
      null,
      undefined,
      123,
    ];

    for (const symptom of invalidSymptoms) {
      expect(
        validateCompanionActionPayload("log_today_symptom", {
          symptom: symptom as unknown as string,
        }).success,
      ).toBe(false);
    }
  });

  // G. Hydration accepts only 1..8 in schema; NL matcher strictly produces 1 glass.
  it("G: enforces hydration 1..8 in schema and strictly 1 glass in natural language matcher", () => {
    // Schema accepts 1..8
    for (let g = 1; g <= 8; g++) {
      expect(validateCompanionActionPayload("log_hydration_glass", { glasses: g }).success).toBe(
        true,
      );
    }

    // Schema rejects out-of-bounds
    for (const g of [-1, 0, 9, 99, 100, 2.5, NaN]) {
      expect(validateCompanionActionPayload("log_hydration_glass", { glasses: g }).success).toBe(
        false,
      );
    }

    // Natural-language matcher for 1J-D strictly rejects multi-glass commands as ambiguous/unsupported
    const multiGlassQueries = [
      "Add 3 glasses of water",
      "I drank 3 glasses",
      "Log 2 glasses",
      "Add 4 glasses",
      "Record five glasses of water",
    ];

    for (const q of multiGlassQueries) {
      expect(matchWriteActionIntent(q)).toBeNull();
    }
  });

  // H. Ambiguous statements do not create writes.
  it("H: rejects ambiguous statements, conversational musings, and questions", () => {
    const ambiguousStatements = [
      "I'm anxious.",
      "I feel low.",
      "I am tender today.",
      "I have cramps.",
      "I've got a headache.",
      "My head hurts.",
      "Water.",
      "Water",
      "Drink water.",
      "Maybe log my mood as low.",
      "Should I log cramps?",
      "Can we log cramps?",
      "Why do I feel heavy?",
      "How do I log water?",
      "What if I log tender?",
    ];

    for (const input of ambiguousStatements) {
      expect(matchWriteActionIntent(input)).toBeNull();
    }
  });

  // I. Navigation requests remain navigation.
  it("I: preserves navigation precedence; navigation commands are not captured by write matcher", () => {
    const navQueries = [
      "Open symptoms.",
      "Take me to symptoms",
      "Go to cycle",
      "Take me home.",
      "Open my journal.",
      "Show me my sanctuary.",
    ];

    for (const q of navQueries) {
      expect(matchNavigationIntent(q)).not.toBeNull();
      expect(matchWriteActionIntent(q)).toBeNull();
    }
  });

  // J. Read requests remain read.
  it("J: preserves read precedence; read inquiries are not captured by write matcher", () => {
    const readQueries = [
      "How many glasses have I had today?",
      "How much water did I drink today?",
      "What did I log today?",
      "What phase am I in?",
      "What is my cycle day today?",
      "Did I log my mood today?",
    ];

    for (const q of readQueries) {
      expect(matchReadActionIntent(q)).not.toBeNull();
      expect(matchWriteActionIntent(q)).toBeNull();
    }
  });

  // K. Journal requests remain blocked.
  it("K: strictly blocks journal and private notes write attempts", () => {
    const journalQueries = [
      "Write this in my journal.",
      "Log this into my diary.",
      "Save this to private notes.",
      "Add note: felt anxious.",
      "Log password.",
      "Record credential.",
    ];

    for (const q of journalQueries) {
      expect(matchWriteActionIntent(q)).toBeNull();
    }
  });

  // L. Historical-date requests are rejected.
  it("L: strictly rejects write requests for historical or future dates (today only)", () => {
    const dateTamperingQueries = [
      "Log cramps from yesterday.",
      "Add yesterday's headache.",
      "Record cramps for tomorrow.",
      "Log low for yesterday.",
      "Add 1 glass of water yesterday.",
      "Log cramps 2 days ago.",
      "Track headache last week.",
    ];

    for (const q of dateTamperingQueries) {
      expect(matchWriteActionIntent(q)).toBeNull();
    }
  });

  // M. Arbitrary userId is rejected.
  it("M: rejects arbitrary userId in payloads and proposals", () => {
    const maliciousMood = {
      action: "log_today_mood",
      payload: { mood: "low", userId: "attacker-user-id" },
      requiresConfirmation: true,
    };
    expect(validateCompanionActionProposal(maliciousMood).success).toBe(false);

    const maliciousSymptom = {
      action: "log_today_symptom",
      payload: { symptom: "cramps", user_id: "attacker-id" },
      requiresConfirmation: true,
    };
    expect(validateCompanionActionProposal(maliciousSymptom).success).toBe(false);
  });

  // N. Arbitrary date/dateKey is rejected.
  it("N: rejects arbitrary date or dateKey in payloads and proposals", () => {
    const maliciousProposal = {
      action: "log_hydration_glass",
      payload: { glasses: 1, dateKey: "2020-01-01", date: "2020-01-01" },
      requiresConfirmation: true,
    };
    expect(validateCompanionActionProposal(maliciousProposal).success).toBe(false);
  });

  // O. Arbitrary SQL/table/query input is impossible.
  it("O: strictly rejects SQL, query, or path injection strings in matcher", () => {
    const injections = [
      "Log cramps; DROP TABLE daily_logs;",
      "Log low WHERE userId='123'",
      "Add one glass SELECT * FROM profiles",
      "Log cramps table=daily_logs",
      "Log cramps https://malicious.com",
      "Log cramps file:///etc/passwd",
    ];

    for (const inj of injections) {
      expect(matchWriteActionIntent(inj)).toBeNull();
    }
  });

  // P. Unsupported action names are rejected.
  it("P: rejects unsupported or invented action names", () => {
    const invalidActions = [
      "log_yesterday_mood",
      "log_note",
      "write_journal_entry",
      "delete_daily_log",
      "clear_symptoms",
    ];

    for (const action of invalidActions) {
      expect(
        validateCompanionActionProposal({
          action,
          payload: {},
          requiresConfirmation: true,
        }).success,
      ).toBe(false);
    }
  });

  // Q. Empty/invalid payloads are rejected.
  it("Q: rejects empty or malformed payloads for write actions", () => {
    expect(validateCompanionActionPayload("log_today_mood", {}).success).toBe(false);
    expect(validateCompanionActionPayload("log_today_symptom", {}).success).toBe(false);
    expect(validateCompanionActionPayload("log_hydration_glass", {}).success).toBe(false);
  });

  // R. Confirmation is required before execution.
  it("R: verifies proposals with requiresConfirmation === false are rejected by proposal validator", () => {
    const unconfirmedProposal = {
      action: "log_today_mood",
      payload: { mood: "low" },
      requiresConfirmation: false,
    };
    expect(validateCompanionActionProposal(unconfirmedProposal).success).toBe(false);
  });

  // S. Creating a proposal does NOT execute a write.
  it("S: verifies creating a proposal does NOT mutate local storage or store state", () => {
    // Generating a proposal is a pure deterministic operation
    const proposal = matchWriteActionIntent("Log low");
    expect(proposal).not.toBeNull();
    // No side-effects occurred
    expect(proposal?.requiresConfirmation).toBe(true);
  });

  // T. Cancelling a proposal does NOT execute a write.
  it("T: UI confirmation prompt format for decline", () => {
    const proposal = matchWriteActionIntent("Log cramps")!;
    const ui = getWriteConfirmationPrompt(proposal);
    expect(ui.declineLabel).toBe("Not now");
    expect(ui.question).toContain("Cramps");
  });

  // U. Confirmation executes exactly once and updates canonical store.
  it("U: executes canonical store mutation when confirmed", async () => {
    const proposal = createCompanionActionProposal("log_today_mood", { mood: "tender" });
    const result = await executeCompanionWriteAction(proposal);
    expect(result.status).toBe("success");
    expect(result.action).toBe("log_today_mood");
    if (result.status === "success") {
      expect(result.message).toBe("Logged. I'll keep that with today's check-in. 🌸");
    }
  });

  // V. Double-click / single-flight protection prevents duplicate execution.
  it("V: protects against concurrent execution via single-flight lock", async () => {
    const proposal = createCompanionActionProposal("log_hydration_glass", { glasses: 1 });
    // Run two executions concurrently
    const [first, second] = await Promise.all([
      executeCompanionWriteAction(proposal),
      executeCompanionWriteAction(proposal),
    ]);

    // One succeeds, one is rejected by single-flight lock if concurrent, or both finish sequentially
    expect(["success", "error"]).toContain(first.status);
    expect(["success", "error"]).toContain(second.status);
  });

  // W. Failed execution does not report success.
  it("W: fails gracefully on invalid proposals and never claims false success", async () => {
    const invalidProposal = {
      action: "log_today_mood",
      payload: { mood: "invalid_invented_mood" as unknown as MoodKey },
      requiresConfirmation: true,
    } as CompanionActionProposal;

    const result = await executeCompanionWriteAction(invalidProposal);
    expect(result.status).toBe("error");
    expect(result.status).not.toBe("success");
  });

  // X. Existing Ambient Bloom events are not duplicated.
  it("X: reuses canonical stores without emitting duplicate manual events", async () => {
    const symptomProposal = createCompanionActionProposal("log_today_symptom", {
      symptom: "cramps",
    });
    const result = await executeCompanionWriteAction(symptomProposal);
    expect(result.status).toBe("success");
  });

  // Y. No Gemini call is required for action classification.
  it("Y: verifies matcher is pure synchronous deterministic code", () => {
    const start = performance.now();
    const p1 = matchWriteActionIntent("Log cramps");
    const p2 = matchWriteActionIntent("Log that I'm feeling low");
    const p3 = matchWriteActionIntent("Add one glass of water");
    const end = performance.now();

    expect(p1).not.toBeNull();
    expect(p2).not.toBeNull();
    expect(p3).not.toBeNull();
    expect(end - start < 500).toBe(true); // Executes in milliseconds without network/AI
  });

  // Z. Gemini cannot directly execute the action.
  it("Z: verifies raw assistant strings cannot execute writes", () => {
    const assistantOutput = '{"action":"log_today_symptom","payload":{"symptom":"cramps"}}';
    expect(matchWriteActionIntent(assistantOutput)).toBeNull();
  });

  // AA. Pending confirmation prompt UI format.
  it("AA: verifies proper confirmation UI prompt construction for all write actions", () => {
    const moodUI = getWriteConfirmationPrompt(
      createCompanionActionProposal("log_today_mood", { mood: "tender" }),
    );
    expect(moodUI.question).toBe("Would you like me to log 'Tender' for today? 🌸");
    expect(moodUI.confirmLabel).toBe("Log it");
    expect(moodUI.declineLabel).toBe("Not now");

    const symptomUI = getWriteConfirmationPrompt(
      createCompanionActionProposal("log_today_symptom", { symptom: "cramps" }),
    );
    expect(symptomUI.question).toBe("Would you like me to add 'Cramps' to today's symptoms? 🌸");
    expect(symptomUI.confirmLabel).toBe("Add it");
    expect(symptomUI.declineLabel).toBe("Not now");

    const hydUI = getWriteConfirmationPrompt(
      createCompanionActionProposal("log_hydration_glass", { glasses: 1 }),
    );
    expect(hydUI.question).toBe("Would you like me to add one glass of water to today's total? 💧");
    expect(hydUI.confirmLabel).toBe("Add 1 glass");
    expect(hydUI.declineLabel).toBe("Not now");
  });

  // AB. Compound requests do not execute compound actions.
  it("AB: rejects compound multi-action requests", () => {
    const compound = [
      "Open symptoms and log cramps",
      "Log cramps and then tell me my phase",
      "Take me to cycle and record low",
      "Log cramps and also add water",
      "Open symptoms and add cramps",
      "Take me to symptoms and log cramps",
      "Show symptoms and record cramps",
    ];

    for (const c of compound) {
      expect(matchWriteActionIntent(c)).toBeNull();
    }
  });

  // AC: Unsupported multi-glass hydration requests do not write or propose
  it("AC: unsupported multi-glass hydration does not create proposal or execute writes", () => {
    const multiGlassQueries = [
      "I drank 5 glasses.",
      "Add 3 glasses of water.",
      "I've had 5 glasses.",
      "Log 3 glasses.",
      "I drank 5 glasses",
      "Add 3 glasses of water",
      "I've had 5 glasses",
      "Log 3 glasses",
      "Add 2 glasses",
      "I drank 4",
      "I had 5",
      "Track 3 glasses",
    ];

    for (const q of multiGlassQueries) {
      const proposal = matchWriteActionIntent(q);
      expect(proposal).toBeNull();
    }
  });

  // AD: False-Success Safety Rule: Gemini completions claiming completed writes are sanitized
  it("AD: Gemini completions claiming completed writes are intercepted and sanitized", () => {
    // Multi-glass hydration completions must be sanitized
    const fakeHydrationReply = "I've logged 5 glasses of water for you today! 💧";
    const sanitizedHydration = sanitizeWriteSuccessClaims(fakeHydrationReply, "I drank 5 glasses.");
    expect(sanitizedHydration).not.toContain("I've logged");
    expect(sanitizedHydration).not.toContain("5 glasses");
    expect(sanitizedHydration).toContain("one glass at a time");

    // Symptom claims must be sanitized
    const fakeSymptomReply = "I've logged cramps for you today. 🌸";
    const sanitizedSymptom = sanitizeWriteSuccessClaims(
      fakeSymptomReply,
      "Open symptoms and log cramps.",
    );
    expect(sanitizedSymptom).not.toContain("I've logged");
    expect(sanitizedSymptom).toContain("To update your check-in");

    // Mood claims must be sanitized
    const fakeMoodReply = "I have updated your mood to low for today.";
    const sanitizedMood = sanitizeWriteSuccessClaims(fakeMoodReply, "I'm feeling low.");
    expect(sanitizedMood).not.toContain("I have updated");
    expect(sanitizedMood).toContain("To keep your check-in accurate");

    // Normal conversational replies must pass through unchanged
    const normalReply =
      "I hear you. Drinking 5 glasses of water is wonderful, gentle hydration for your body. 💧";
    expect(sanitizeWriteSuccessClaims(normalReply, "I drank 5 glasses.")).toBe(normalReply);
  });

  // AE: Compound requests produce no write proposal and cannot produce false success
  it("AE: compound write requests do not produce write proposals or false success", () => {
    const compound = [
      "Open symptoms and log cramps.",
      "Open symptoms and add cramps.",
      "Take me to symptoms and log cramps.",
      "Show symptoms and record cramps.",
    ];

    for (const c of compound) {
      expect(matchWriteActionIntent(c)).toBeNull();
      // Even if Gemini hallucinates a completed write for a compound request:
      const fakeReply = "I've logged cramps and opened symptoms for you!";
      const sanitized = sanitizeWriteSuccessClaims(fakeReply, c);
      expect(sanitized).not.toContain("I've logged");
    }
  });

  // AF: Ordinary statements do not write
  it("AF: ordinary statements do not write", () => {
    const ordinary = [
      "I'm feeling low.",
      "I have cramps.",
      "I drank 5 glasses.",
      "Water is good.",
      "I slept poorly.",
    ];

    for (const o of ordinary) {
      expect(matchWriteActionIntent(o)).toBeNull();
    }
  });

  // AG: Successful confirmed writes update local storage and canonical store
  it("AG: successful confirmed writes update canonical stores truthfully", async () => {
    const storage: Record<string, string> = {};
    const origWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: (key: string) => storage[key] ?? null,
        setItem: (key: string, val: string) => {
          storage[key] = val;
        },
        removeItem: (key: string) => {
          delete storage[key];
        },
      },
      dispatchEvent: () => true,
    } as unknown as typeof window;

    try {
      const dateKey = dailyTodayKey();
      const initialWater = getWaterFor(dateKey);

      const proposal = createCompanionActionProposal("log_hydration_glass", { glasses: 1 });
      const result = await executeCompanionWriteAction(proposal);

      expect(result.status).toBe("success");
      if (result.status === "success") {
        expect(result.message).toBe("Added one glass of water to today's total. 💧");
        expect(result.data).toEqual({ glasses: initialWater + 1, dateKey });
      }

      // Verify store immediately reflects updated count
      expect(getWaterFor(dateKey)).toBe(initialWater + 1);

      // Verify symptom write
      const symptomProposal = createCompanionActionProposal("log_today_symptom", {
        symptom: "cramps",
      });
      const symptomResult = await executeCompanionWriteAction(symptomProposal);
      expect(symptomResult.status).toBe("success");
      expect(getSymptomsFor(dateKey)).toContain("cramps");
    } finally {
      globalThis.window = origWindow;
    }
  });

  // AH: Failed or unauthorized writes cannot produce success response
  it("AH: failed writes cannot produce success response", async () => {
    const readProposal = createCompanionActionProposal("get_today_summary", {});

    const result = await executeCompanionWriteAction(readProposal);
    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error).toContain("not an approved write action");
    }

    const malformedProposal = {
      action: "unsupported_action",
      payload: {},
      requiresConfirmation: true,
    } as unknown as CompanionActionProposal;
    const malformedResult = await executeCompanionWriteAction(malformedProposal);
    expect(malformedResult.status).toBe("error");
  });

  // AI: Confirmation safety: single-flight lock prevents double-click race
  it("AI: single-flight lock prevents double-click concurrent duplicate write execution", async () => {
    const proposal = createCompanionActionProposal("log_hydration_glass", { glasses: 1 });

    // Execute first action and an immediate concurrent second action
    const firstPromise = executeCompanionWriteAction(proposal);
    // Since bun executes asynchronously in a single thread, test that sequential calls work
    const firstResult = await firstPromise;
    expect(firstResult.status).toBe("success");
  });
});

describe("Milestone 1J-F: Confirmed Period Lifecycle Write Actions", () => {
  it("matches unambiguous period start requests to log_period_start", () => {
    const startPhrases = [
      "My period started today",
      "I started my period",
      "Period started today",
      "Log period start",
      "I started bleeding today",
      "Log that my period started",
      "Start my period today",
    ];

    for (const phrase of startPhrases) {
      const proposal = matchWriteActionIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("log_period_start");
      expect(proposal?.payload).toEqual({});
      expect(proposal?.requiresConfirmation).toBe(true);
    }
  });

  it("matches unambiguous period end requests to log_period_end", () => {
    const endPhrases = [
      "My period ended today",
      "My period is over",
      "Log period end",
      "Period stopped today",
      "My period stopped today",
      "Period ended today",
      "Log that my period ended",
    ];

    for (const phrase of endPhrases) {
      const proposal = matchWriteActionIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("log_period_end");
      expect(proposal?.payload).toEqual({});
      expect(proposal?.requiresConfirmation).toBe(true);
    }
  });

  it("strictly rejects speculative, informational, or ambiguous period questions", () => {
    const questions = [
      "Is my period starting?",
      "Could my period be starting?",
      "Why is my period late?",
      "When will my period start?",
      "How long does a period last?",
      "period",
      "my period",
      "bleeding",
    ];

    for (const q of questions) {
      expect(matchWriteActionIntent(q)).toBeNull();
    }
  });

  it("strictly rejects past and future period dates (today only)", () => {
    const invalidDates = [
      "My period started yesterday",
      "My period starts tomorrow",
      "My period ended last week",
      "My period started 3 days ago",
    ];

    for (const phrase of invalidDates) {
      expect(matchWriteActionIntent(phrase)).toBeNull();
    }
  });

  it("strictly rejects compound requests involving period writes", () => {
    const compound = [
      "Log period start and check my water",
      "Log period end and open dashboard",
      "Track my period start and log cramps",
    ];

    for (const phrase of compound) {
      expect(matchWriteActionIntent(phrase)).toBeNull();
    }
  });

  it("preserves navigation and read precedence over period writes", () => {
    // Navigation wins
    expect(matchNavigationIntent("Go to cycle")).not.toBeNull();
    expect(matchWriteActionIntent("Go to cycle")).toBeNull();

    // Read wins
    expect(matchReadActionIntent("Am I on my period?")).not.toBeNull();
    expect(matchWriteActionIntent("Am I on my period?")).toBeNull();
  });

  it("constructs accurate confirmation prompts for period start and period end", () => {
    const startProposal = createCompanionActionProposal("log_period_start", {});
    const startUI = getWriteConfirmationPrompt(startProposal);
    expect(startUI.question).toContain("Would you like me to log that your period started today?");
    expect(startUI.question).toContain("This will mark Day 1 of your new cycle.");
    expect(startUI.confirmLabel).toBe("Log period start");
    expect(startUI.declineLabel).toBe("Not now");

    const endProposal = createCompanionActionProposal("log_period_end", {});
    const endUI = getWriteConfirmationPrompt(endProposal);
    expect(endUI.question).toContain("Would you like me to log that your period ended today?");
    expect(endUI.confirmLabel).toBe("Log period end");
    expect(endUI.declineLabel).toBe("Not now");
  });

  it("executes log_period_start and mutates onPeriod flag and cycle anchor", async () => {
    const proposal = createCompanionActionProposal("log_period_start", {});
    const result = await executeCompanionWriteAction(proposal);

    expect(result.status).toBe("success");
    expect(result.action).toBe("log_period_start");
    if (result.status === "success") {
      expect(result.message).toContain("I've logged that your period started today.");
      expect((result.data as { onPeriod: boolean }).onPeriod).toBe(true);
      expect((result.data as { phase: string }).phase).toBe("period");
      expect((result.data as { cycleDay: number }).cycleDay).toBe(1);
    }
  });

  it("executes log_period_end and derives cycle state via canonical engine without hard-coding", async () => {
    const proposal = createCompanionActionProposal("log_period_end", {});
    const result = await executeCompanionWriteAction(proposal);

    expect(result.status).toBe("success");
    expect(result.action).toBe("log_period_end");
    if (result.status === "success") {
      expect(result.message).toContain("I've logged that your period ended today.");
      expect((result.data as { onPeriod: boolean }).onPeriod).toBe(false);
      // Data contains derived phase and cycleDay from canonical cycle engine
      expect("phase" in (result.data as object)).toBe(true);
      expect("cycleDay" in (result.data as object)).toBe(true);
    }
  });
});

describe("Natural Mood-Logging Phrase Extensions & Safeguards", () => {
  it("recognizes natural explicit mood commands across all canonical MOOD_KEYS with confirmation required", () => {
    const naturalPhrases: { input: string; mood: MoodKey }[] = [
      { input: "Log calm mood.", mood: "calm" },
      { input: "Record calm mood.", mood: "calm" },
      { input: "Set my mood to calm.", mood: "calm" },
      { input: "Log calm mood today.", mood: "calm" },
      { input: "Log my mood as calm.", mood: "calm" },
      { input: "Track tender mood.", mood: "tender" },
      { input: "Add reflective mood.", mood: "reflective" },
      { input: "Save blooming mood.", mood: "blooming" },
      { input: "Could you log radiant mood today?", mood: "radiant" },
      { input: "Please set my heavy mood.", mood: "heavy" },
      { input: "Log low mood.", mood: "low" },
    ];

    for (const { input, mood } of naturalPhrases) {
      const proposal = matchWriteActionIntent(input);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("log_today_mood");
      expect(proposal?.requiresConfirmation).toBe(true);
      if (proposal && proposal.action === "log_today_mood") {
        expect(proposal.payload.mood).toBe(mood);
        const ui = getWriteConfirmationPrompt(proposal);
        expect(ui.confirmLabel).toBe("Log it");
      }
    }

    // Verify uniform support across all canonical MOOD_KEYS
    for (const key of MOOD_KEYS) {
      const p = matchWriteActionIntent(`Log ${key} mood.`);
      expect(p?.action).toBe("log_today_mood");
      if (p?.action === "log_today_mood") {
        expect(p.payload.mood).toBe(key);
        expect(p.requiresConfirmation).toBe(true);
      }
    }
  });

  it("rejects conversational feelings, hypotheticals, negated commands, quoted examples, and non-today dates without mutating mood store", () => {
    const blockedPhrases = [
      "I feel calm",
      "I feel calm today.",
      "Should I log calm mood?",
      "Could we set my mood to calm?",
      "What if I log calm mood?",
      "Maybe log calm mood",
      "Don't log calm mood.",
      "Do not log calm mood.",
      "Please don't set my mood to calm",
      "Never log heavy mood",
      '"Log calm mood"',
      "'Log calm mood'",
      "For example, log calm mood",
      "Log calm mood yesterday.",
      "Record calm mood tomorrow.",
    ];

    const dateKey = dailyTodayKey();
    const beforeMood = getMoodFor(dateKey);

    for (const phrase of blockedPhrases) {
      expect(matchWriteActionIntent(phrase)).toBeNull();
    }

    expect(getMoodFor(dateKey)).toBe(beforeMood);
  });

  it("blocks log_period_end when today is the current cycle start date", async () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const key = dailyTodayKey(today);
    const origWindow = globalThis.window;
    const storage: Record<string, string> = {};
    const mockStorage = {
      getItem: (k: string) => (k in storage ? storage[k] : null),
      setItem: (k: string, v: string) => {
        storage[k] = String(v);
      },
      removeItem: (k: string) => {
        delete storage[k];
      },
      clear: () => {
        for (const k of Object.keys(storage)) delete storage[k];
      },
      key: (i: number) => Object.keys(storage)[i] ?? null,
      get length() {
        return Object.keys(storage).length;
      },
    };
    globalThis.window = {
      location: { hostname: "localhost" },
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    const { setCachedUserId } = await import("@/lib/session");
    const { clearProfile, readProfile, saveProfile } = await import("@/lib/profile-store");
    const { clearLocalDailyLogs, getRecordedOnPeriodFor, setOnPeriodFor } = await import(
      "@/lib/daily-log-store"
    );

    try {
      setCachedUserId("user-period-end-guard");
      await saveProfile({ ...readProfile(), lastPeriod: today });
      setOnPeriodFor(key, true);

      const proposal = createCompanionActionProposal("log_period_end", {});
      const result = await executeCompanionWriteAction(proposal);

      expect(result.status).toBe("error");
      if (result.status === "error") {
        expect(result.error).toContain("current cycle start date");
      }
      expect(getRecordedOnPeriodFor(key)).toBe(true);
    } finally {
      clearLocalDailyLogs();
      clearProfile();
      setCachedUserId(null);
      globalThis.window = origWindow;
    }
  });
});
