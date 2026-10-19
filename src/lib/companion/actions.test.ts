import { describe, expect, it } from "bun:test";
import {
  COMPANION_ACTION_TYPES,
  COMPANION_NAV_ACTIONS,
  COMPANION_READ_ACTIONS,
  COMPANION_WRITE_ACTIONS,
  COMPANION_NAV_SCREENS,
  COMPANION_CAPABILITIES,
  isAllowedCompanionAction,
  getCompanionCapability,
  requiresCompanionConfirmation,
  validateCompanionActionPayload,
  validateCompanionActionProposal,
  createCompanionActionProposal,
  type CompanionActionType,
  type CompanionNavScreen,
} from "./actions";

describe("Milestone 1J-A: Action Contract & Capability Registry", () => {
  // A. Every allowed action is accepted.
  it("A: accepts and validates every allowed action ID and valid proposal", () => {
    expect(COMPANION_ACTION_TYPES).toEqual([
      "navigate_to_screen",
      "get_today_summary",
      "get_cycle_phase",
      "get_hydration_status",
      "get_cycle_predictions",
      "get_recent_patterns",
      "get_phase_patterns",
      "get_cycle_history",
      "get_wellness_summary",
      "get_move_recommendations",
      "log_today_mood",
      "log_today_symptom",
      "log_hydration_glass",
      "log_period_start",
      "log_period_end",
    ]);

    for (const action of COMPANION_ACTION_TYPES) {
      expect(isAllowedCompanionAction(action)).toBe(true);
      const cap = getCompanionCapability(action);
      expect(cap).not.toBeNull();
      expect(cap?.id).toBe(action);
    }

    // Valid proposals for all actions
    const validProposals = [
      createCompanionActionProposal("navigate_to_screen", { screen: "cycle" }),
      createCompanionActionProposal("get_today_summary", {}),
      createCompanionActionProposal("get_cycle_phase", {}),
      createCompanionActionProposal("get_hydration_status", {}),
      createCompanionActionProposal("get_cycle_predictions", {}),
      createCompanionActionProposal("get_recent_patterns", {}),
      createCompanionActionProposal("get_phase_patterns", {}),
      createCompanionActionProposal("get_phase_patterns", { phase: "luteal" }),
      createCompanionActionProposal("get_cycle_history", {}),
      createCompanionActionProposal("get_cycle_history", { subtype: "last_period_date" }),
      createCompanionActionProposal("get_cycle_history", { subtype: "cycle_parameters" }),
      createCompanionActionProposal("get_cycle_history", { subtype: "period_duration" }),
      createCompanionActionProposal("get_cycle_history", { subtype: "cycle_observations" }),
      createCompanionActionProposal("get_cycle_history", { subtype: "general" }),
      createCompanionActionProposal("get_wellness_summary", {}),
      createCompanionActionProposal("get_wellness_summary", { subtype: "restful_day" }),
      createCompanionActionProposal("get_wellness_summary", { subtype: "self_care" }),
      createCompanionActionProposal("get_wellness_summary", { subtype: "criteria" }),
      createCompanionActionProposal("get_wellness_summary", { subtype: "general" }),
      createCompanionActionProposal("get_move_recommendations", {}),
      createCompanionActionProposal("get_move_recommendations", { category: "yoga" }),
      createCompanionActionProposal("get_move_recommendations", {
        category: "stretching",
        durationMinutes: 10,
        symptom: "cramps",
      }),
      createCompanionActionProposal("log_today_mood", { mood: "calm" }),
      createCompanionActionProposal("log_today_symptom", { symptom: "headache" }),
      createCompanionActionProposal("log_hydration_glass", { glasses: 4 }),
      createCompanionActionProposal("log_period_start", {}),
      createCompanionActionProposal("log_period_end", {}),
    ];

    for (const proposal of validProposals) {
      const validation = validateCompanionActionProposal(proposal);
      expect(validation.success).toBe(true);
    }
  });

  // B. Unknown action is rejected.
  it("B: rejects unknown or unauthorized action IDs", () => {
    const unknownActions = [
      "read_journal",
      "write_journal_entry",
      "delete_journal",
      "set_notes",
      "start_period",
      "update_profile",
      "clear_local_storage",
      "eval_code",
      "open_url",
      "arbitrary_action",
      "",
      null,
      undefined,
      123,
    ];

    for (const action of unknownActions) {
      expect(isAllowedCompanionAction(action)).toBe(false);
      expect(getCompanionCapability(action)).toBeNull();

      const validation = validateCompanionActionPayload(
        action as unknown as CompanionActionType,
        {},
      );
      expect(validation.success).toBe(false);

      const proposalValidation = validateCompanionActionProposal({
        action,
        payload: {},
        requiresConfirmation: false,
      });
      expect(proposalValidation.success).toBe(false);
    }
  });

  // C. Unknown payload fields are rejected.
  it("C: strictly rejects payloads with unknown or injected fields", () => {
    // Extra field on navigation
    expect(
      validateCompanionActionPayload("navigate_to_screen", {
        screen: "dashboard",
        extraField: "malicious_payload",
      }).success,
    ).toBe(false);

    // Extra field on empty read action
    expect(
      validateCompanionActionPayload("get_today_summary", {
        query: "all",
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("get_cycle_predictions", {
        subtype: "ovulation",
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("get_recent_patterns", {
        invalidField: "anything",
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("get_phase_patterns", {
        invalidField: "anything",
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("get_phase_patterns", {
        phase: "invalid_phase" as unknown as "follicular",
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("get_phase_patterns", {
        phase: "luteal",
      }).success,
    ).toBe(true);

    expect(validateCompanionActionPayload("get_phase_patterns", {}).success).toBe(true);

    // get_cycle_history payload validation
    expect(validateCompanionActionPayload("get_cycle_history", {}).success).toBe(true);
    expect(
      validateCompanionActionPayload("get_cycle_history", { subtype: "last_period_date" }).success,
    ).toBe(true);
    expect(
      validateCompanionActionPayload("get_cycle_history", { subtype: "cycle_parameters" }).success,
    ).toBe(true);
    expect(
      validateCompanionActionPayload("get_cycle_history", { subtype: "period_duration" }).success,
    ).toBe(true);
    expect(
      validateCompanionActionPayload("get_cycle_history", { subtype: "cycle_observations" })
        .success,
    ).toBe(true);
    expect(
      validateCompanionActionPayload("get_cycle_history", { subtype: "general" }).success,
    ).toBe(true);
    expect(
      validateCompanionActionPayload("get_cycle_history", {
        subtype: "invalid_subtype" as unknown as "general",
      }).success,
    ).toBe(false);
    expect(
      validateCompanionActionPayload("get_cycle_history", {
        extraField: "hack",
      }).success,
    ).toBe(false);

    // get_wellness_summary payload validation
    expect(validateCompanionActionPayload("get_wellness_summary", {}).success).toBe(true);
    expect(
      validateCompanionActionPayload("get_wellness_summary", { subtype: "restful_day" }).success,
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
    expect(
      validateCompanionActionPayload("get_wellness_summary", {
        subtype: "invalid_subtype" as unknown as "general",
      }).success,
    ).toBe(false);
    expect(
      validateCompanionActionPayload("get_wellness_summary", {
        extraField: "hack",
      }).success,
    ).toBe(false);

    // Extra field on mood
    expect(
      validateCompanionActionPayload("log_today_mood", {
        mood: "tender",
        note: "sneak a note in",
      }).success,
    ).toBe(false);

    // Extra field on symptom
    expect(
      validateCompanionActionPayload("log_today_symptom", {
        symptom: "cramps",
        severity: "high",
      }).success,
    ).toBe(false);

    // Extra field on hydration
    expect(
      validateCompanionActionPayload("log_hydration_glass", {
        glasses: 2,
        timestamp: Date.now(),
      }).success,
    ).toBe(false);
  });

  // D. Invalid navigation screen is rejected.
  it("D: rejects invalid or unauthorized navigation targets", () => {
    for (const screen of COMPANION_NAV_SCREENS) {
      expect(validateCompanionActionPayload("navigate_to_screen", { screen }).success).toBe(true);
    }

    const invalidScreens = [
      "admin",
      "external",
      "http://evil.com",
      "https://example.com/login",
      "/api/keys",
      "../settings",
      "settings", // not in canonical companion navigation targets
      "unknown_screen",
      "",
    ];

    for (const screen of invalidScreens) {
      expect(validateCompanionActionPayload("navigate_to_screen", { screen }).success).toBe(false);
    }
  });

  // E. Invalid mood is rejected.
  it("E: rejects moods outside canonical MOOD_KEYS", () => {
    const validMoods = ["blooming", "radiant", "calm", "tender", "reflective", "heavy", "low"];

    for (const mood of validMoods) {
      expect(validateCompanionActionPayload("log_today_mood", { mood }).success).toBe(true);
    }

    const invalidMoods = [
      "happy",
      "sad",
      "angry",
      "furious",
      "anxious", // anxious is a symptom in Bloom Within, not a mood key
      "depressed",
      "great",
      "",
      123,
    ];

    for (const mood of invalidMoods) {
      expect(validateCompanionActionPayload("log_today_mood", { mood }).success).toBe(false);
    }
  });

  // F. Invalid symptom is rejected.
  it("F: rejects symptoms outside the canonical ALL_SYMPTOMS catalog", () => {
    const sampleValidSymptoms = [
      "cramps",
      "bloating",
      "headache",
      "anxious",
      "irritable",
      "gentle movement",
      "restful sleep",
      "mindful breath",
    ];

    for (const symptom of sampleValidSymptoms) {
      expect(validateCompanionActionPayload("log_today_symptom", { symptom }).success).toBe(true);
    }

    const invalidSymptoms = [
      "flu",
      "broken arm",
      "covid",
      "cough",
      "random symptom",
      "today I felt sad and wrote in my journal",
      "",
      null,
    ];

    for (const symptom of invalidSymptoms) {
      expect(
        validateCompanionActionPayload("log_today_symptom", {
          symptom: symptom as unknown as string,
        }).success,
      ).toBe(false);
    }
  });

  // G. Invalid hydration values are rejected.
  it("G: rejects invalid hydration values (non-integers, out of bounds)", () => {
    for (let glasses = 1; glasses <= 8; glasses++) {
      expect(validateCompanionActionPayload("log_hydration_glass", { glasses }).success).toBe(true);
    }

    const invalidHydration = [-1, 0, 9, 10, 100, 2.5, NaN, Infinity, "3", null, undefined];

    for (const glasses of invalidHydration) {
      expect(
        validateCompanionActionPayload("log_hydration_glass", {
          glasses: glasses as unknown as number,
        }).success,
      ).toBe(false);
    }
  });

  // H. Read/navigation actions do not require confirmation.
  it("H: verifies navigation and read actions do not require confirmation", () => {
    for (const action of COMPANION_NAV_ACTIONS) {
      const cap = getCompanionCapability(action);
      expect(cap.kind).toBe("navigation");
      expect(cap.requiresConfirmation).toBe(false);
      expect(requiresCompanionConfirmation(action)).toBe(false);
    }

    for (const action of COMPANION_READ_ACTIONS) {
      const cap = getCompanionCapability(action);
      expect(cap.kind).toBe("read");
      expect(cap.requiresConfirmation).toBe(false);
      expect(requiresCompanionConfirmation(action)).toBe(false);
    }

    // Proposal schema fails if requiresConfirmation is set to true for navigation/read
    expect(
      validateCompanionActionProposal({
        action: "navigate_to_screen",
        payload: { screen: "dashboard" },
        requiresConfirmation: true, // illegally marked as requiring confirmation
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "get_today_summary",
        payload: {},
        requiresConfirmation: true, // illegally marked as requiring confirmation
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "get_cycle_predictions",
        payload: {},
        requiresConfirmation: true, // illegally marked as requiring confirmation
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "get_recent_patterns",
        payload: {},
        requiresConfirmation: true, // illegally marked as requiring confirmation
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "get_cycle_history",
        payload: {},
        requiresConfirmation: true, // illegally marked as requiring confirmation
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "get_wellness_summary",
        payload: {},
        requiresConfirmation: true, // illegally marked as requiring confirmation
      }).success,
    ).toBe(false);
  });

  // I. All write actions require confirmation.
  it("I: verifies all write actions strictly require confirmation", () => {
    for (const action of COMPANION_WRITE_ACTIONS) {
      const cap = getCompanionCapability(action);
      expect(cap.kind).toBe("write");
      expect(cap.requiresConfirmation).toBe(true);
      expect(requiresCompanionConfirmation(action)).toBe(true);
    }

    // Proposal schema fails if requiresConfirmation is falsely set to false for writes
    expect(
      validateCompanionActionProposal({
        action: "log_today_mood",
        payload: { mood: "blooming" },
        requiresConfirmation: false, // dangerous: write action attempting auto-exec
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "log_today_symptom",
        payload: { symptom: "cramps" },
        requiresConfirmation: false, // dangerous: write action attempting auto-exec
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionProposal({
        action: "log_hydration_glass",
        payload: { glasses: 2 },
        requiresConfirmation: false, // dangerous: write action attempting auto-exec
      }).success,
    ).toBe(false);
  });

  // J. Journal text cannot appear as an accepted payload.
  it("J: prevents journal text from appearing in any action payload", () => {
    const journalText = "Dear journal, today I felt overwhelmed and had a long day at work.";

    // Attempting to send journal text to any allowed action
    expect(
      validateCompanionActionPayload("navigate_to_screen", {
        screen: "journal",
        text: journalText,
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("get_today_summary", {
        journalText,
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("log_today_mood", {
        mood: "tender",
        journal: journalText,
      }).success,
    ).toBe(false);

    expect(
      validateCompanionActionPayload("log_today_symptom", {
        symptom: journalText,
      }).success,
    ).toBe(false);
  });

  // K. Arbitrary URLs cannot appear as an accepted payload.
  it("K: prevents arbitrary URLs in action payloads", () => {
    const arbitraryUrls = [
      "https://attacker.com",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
    ];

    for (const url of arbitraryUrls) {
      expect(
        validateCompanionActionPayload("navigate_to_screen", {
          screen: url as unknown as CompanionNavScreen,
        }).success,
      ).toBe(false);
      expect(validateCompanionActionPayload("log_today_symptom", { symptom: url }).success).toBe(
        false,
      );
    }
  });

  // L. Arbitrary function names cannot appear as an accepted payload.
  it("L: prevents arbitrary function names from appearing as actions or in payloads", () => {
    const maliciousFunctionNames = [
      "eval",
      "exec",
      "deleteDatabase",
      "fetchCredentials",
      "window.alert",
      "supabase.from",
    ];

    for (const fn of maliciousFunctionNames) {
      expect(isAllowedCompanionAction(fn)).toBe(false);
      expect(getCompanionCapability(fn)).toBeNull();
      expect(
        validateCompanionActionProposal({
          action: fn,
          payload: {},
          requiresConfirmation: false,
        }).success,
      ).toBe(false);
    }
  });

  // M. Malformed proposals are rejected.
  it("M: rejects malformed proposals", () => {
    const malformed = [
      null,
      undefined,
      {},
      { action: "log_today_mood" }, // missing payload & requiresConfirmation
      { action: "log_today_mood", payload: { mood: "calm" } }, // missing requiresConfirmation
      { action: "log_today_mood", requiresConfirmation: true }, // missing payload
      { action: "log_today_mood", payload: "invalid", requiresConfirmation: true },
      {
        action: "log_today_mood",
        payload: { mood: "calm" },
        requiresConfirmation: true,
        extraTopLevelProp: true, // proposal schema is strict
      },
      "not an object",
      12345,
    ];

    for (const item of malformed) {
      expect(validateCompanionActionProposal(item).success).toBe(false);
    }
  });

  // N. Registry remains deterministic and side-effect free.
  it("N: guarantees registry is frozen, immutable, and side-effect free", () => {
    expect(Object.isFrozen(COMPANION_CAPABILITIES)).toBe(true);

    for (const action of COMPANION_ACTION_TYPES) {
      const cap1 = getCompanionCapability(action);
      const cap2 = getCompanionCapability(action);
      expect(cap1).toBe(cap2);
      expect(Object.isFrozen(cap1)).toBe(true);
    }

    // Attempting mutation should fail or throw in strict mode
    try {
      (COMPANION_CAPABILITIES as unknown as Record<string, unknown>).new_action = {};
    } catch {
      // Expected in strict mode
    }
    expect(
      (COMPANION_CAPABILITIES as unknown as Record<string, unknown>).new_action,
    ).toBeUndefined();
  });
});
