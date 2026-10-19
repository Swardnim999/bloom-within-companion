import { describe, expect, it } from "bun:test";
import {
  matchNavigationIntent,
  resolveNavigationRoute,
  getNavigationLabel,
  SCREEN_TO_ROUTE,
  SCREEN_LABELS,
} from "./navigation-actions";
import { validateCompanionActionProposal } from "./actions";

describe("Milestone 1J-B: Safe Navigation Actions", () => {
  // A. Dashboard navigation phrases.
  it("A: correctly matches dashboard / home navigation phrases", () => {
    const dashboardPhrases = [
      "take me home",
      "go home",
      "open dashboard",
      "take me to dashboard",
      "go to dashboard",
      "show dashboard",
      "open home",
      "open home screen",
      "please take me home",
      "can you take me to dashboard",
      "I want to go home",
      "take me back to home",
      "view dashboard",
    ];

    for (const phrase of dashboardPhrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("navigate_to_screen");
      if (proposal && proposal.action === "navigate_to_screen") {
        expect(proposal.payload.screen).toBe("dashboard");
        expect(resolveNavigationRoute(proposal)).toBe("/dashboard");
      }
    }
  });

  // B. Cycle navigation phrases.
  it("B: correctly matches cycle navigation phrases", () => {
    const cyclePhrases = [
      "take me to my cycle",
      "open cycle",
      "show my cycle",
      "go to cycle",
      "open my cycle calendar",
      "take me to cycle",
      "show cycle",
      "open calendar",
      "go to calendar",
      "please open my cycle",
      "can you take me to my cycle?",
      "view cycle",
      "switch to cycle",
      "head to cycle",
    ];

    for (const phrase of cyclePhrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("navigate_to_screen");
      if (proposal && proposal.action === "navigate_to_screen") {
        expect(proposal.payload.screen).toBe("cycle");
        expect(resolveNavigationRoute(proposal)).toBe("/cycle");
      }
    }
  });

  // C. Journal navigation phrases.
  it("C: correctly matches journal navigation phrases", () => {
    const journalPhrases = [
      "open my journal",
      "open journal",
      "take me to my journal",
      "show my journal",
      "go to journal",
      "take me to journal",
      "show journal",
      "open diary",
      "please open my journal",
      "could you take me to my journal?",
      "view my journal",
    ];

    for (const phrase of journalPhrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("navigate_to_screen");
      if (proposal && proposal.action === "navigate_to_screen") {
        expect(proposal.payload.screen).toBe("journal");
        expect(resolveNavigationRoute(proposal)).toBe("/journal");
      }
    }
  });

  // D. Me/Sanctuary navigation phrases.
  it("D: correctly matches Me / Sanctuary navigation phrases", () => {
    const mePhrases = [
      "open my sanctuary",
      "open sanctuary",
      "take me to my sanctuary",
      "go to sanctuary",
      "open me",
      "take me to me",
      "take me to my profile",
      "open profile",
      "go to my profile",
      "show my sanctuary",
      "please open sanctuary",
      "view my sanctuary",
    ];

    for (const phrase of mePhrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("navigate_to_screen");
      if (proposal && proposal.action === "navigate_to_screen") {
        expect(proposal.payload.screen).toBe("me");
        expect(resolveNavigationRoute(proposal)).toBe("/me");
      }
    }
  });

  // E. Symptoms navigation phrases.
  it("E: correctly matches symptoms navigation phrases", () => {
    const symptomsPhrases = [
      "show me my symptoms",
      "open symptoms",
      "show my symptoms",
      "take me to symptoms",
      "take me to my symptoms",
      "go to symptoms",
      "open my symptoms",
      "open symptom checklist",
      "show symptoms",
      "please show my symptoms",
      "view symptoms",
    ];

    for (const phrase of symptomsPhrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("navigate_to_screen");
      if (proposal && proposal.action === "navigate_to_screen") {
        expect(proposal.payload.screen).toBe("symptoms");
        expect(resolveNavigationRoute(proposal)).toBe("/symptoms");
      }
    }
  });

  // F. Clear navigation requests produce valid 1J-A proposals.
  it("F: produces proposals that strictly pass 1J-A validation", () => {
    const phrases = [
      "take me home",
      "take me to my cycle",
      "open my journal",
      "open my sanctuary",
      "show me my symptoms",
    ];

    for (const phrase of phrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      const validation = validateCompanionActionProposal(proposal);
      expect(validation.success).toBe(true);
    }
  });

  // G. Navigation proposals have: requiresConfirmation: false
  it("G: guarantees navigation proposals enforce requiresConfirmation: false", () => {
    const phrases = ["go home", "open cycle", "open journal", "open sanctuary", "open symptoms"];

    for (const phrase of phrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal?.requiresConfirmation).toBe(false);
    }
  });

  // H. Ambiguous conversational requests do NOT navigate.
  it("H: rejects ambiguous or informational conversational requests", () => {
    const ambiguousPhrases = [
      "Can you help me with my cycle?",
      "Can you tell me what's happening in my cycle?",
      "I want to write something.",
      "What is my cycle day?",
      "Why am I feeling tired today?",
      "How do I use the journal?",
      "Tell me about symptoms",
      "Is my period coming soon?",
      "I feel like my cycle is irregular.",
      "Where can I find my profile?",
      "Hello Bloom 🌸",
      "Good morning!",
      "",
      "   ",
      null,
      undefined,
      12345,
    ];

    for (const phrase of ambiguousPhrases) {
      expect(matchNavigationIntent(phrase)).toBeNull();
    }
  });

  // I. Arbitrary URLs are rejected.
  it("I: strictly rejects arbitrary URLs and web protocol injection", () => {
    const urlPhrases = [
      "Open https://example.com",
      "Go to http://evil.com",
      "Take me to www.google.com",
      "open javascript:alert(1)",
      "show file:///etc/passwd",
      "open data:text/html,test",
    ];

    for (const phrase of urlPhrases) {
      expect(matchNavigationIntent(phrase)).toBeNull();
    }
  });

  // J. Arbitrary route strings are rejected.
  it("J: strictly rejects arbitrary paths and directory traversal attempts", () => {
    const pathPhrases = [
      "Go to /admin",
      "take me to /dashboard/secret",
      "open /api/users",
      "navigate to ../me",
      "open /settings",
      "go to /etc/shadow",
    ];

    for (const phrase of pathPhrases) {
      expect(matchNavigationIntent(phrase)).toBeNull();
    }
  });

  // K. Unsupported screens are rejected.
  it("K: rejects navigation attempts to unsupported screens", () => {
    const unsupportedScreens = [
      "open settings",
      "take me to settings",
      "go to settings",
      "open onboarding",
      "take me to moments kept",
      "open help",
      "take me to login",
    ];

    for (const phrase of unsupportedScreens) {
      expect(matchNavigationIntent(phrase)).toBeNull();
    }
  });

  // L. Navigation cannot trigger a write action.
  it("L: strictly ignores write commands and compound write requests", () => {
    const writePhrases = [
      "Log cramps.",
      "Record headache",
      "Track water",
      "Save mood as calm",
      "Write entry about my day",
      "Add glass of water",
      "Open symptoms and log cramps",
      "Go to journal and write entry",
      "Open cycle and log period",
    ];

    for (const phrase of writePhrases) {
      expect(matchNavigationIntent(phrase)).toBeNull();
    }
  });

  // Metadata helpers verification
  it("resolves static labels and routes safely", () => {
    expect(SCREEN_TO_ROUTE.dashboard).toBe("/dashboard");
    expect(SCREEN_TO_ROUTE.cycle).toBe("/cycle");
    expect(SCREEN_TO_ROUTE.journal).toBe("/journal");
    expect(SCREEN_TO_ROUTE.me).toBe("/me");
    expect(SCREEN_TO_ROUTE.symptoms).toBe("/symptoms");
    expect(SCREEN_TO_ROUTE.move).toBe("/move");

    expect(SCREEN_LABELS.dashboard).toBe("Home");
    expect(SCREEN_LABELS.cycle).toBe("Cycle");
    expect(SCREEN_LABELS.journal).toBe("Journal");
    expect(SCREEN_LABELS.me).toBe("Sanctuary");
    expect(SCREEN_LABELS.symptoms).toBe("Symptoms");
    expect(SCREEN_LABELS.move).toBe("Move & Flow");

    expect(getNavigationLabel("dashboard")).toBe("Home");
    expect(getNavigationLabel("cycle")).toBe("Cycle");
    expect(getNavigationLabel("move")).toBe("Move & Flow");
  });

  // Move & Flow navigation phrases
  it("correctly matches Move & Flow navigation phrases", () => {
    const movePhrases = [
      "Take me to Move",
      "Open Move",
      "Go to Move & Flow",
      "Show me the Move screen",
      "take me to move",
      "open move",
      "go to move",
      "open move screen",
      "show move screen",
      "view move",
      "take me to move and flow",
      "go to move & flow",
      "open move & flow",
      "can you take me to move?",
      "please open move",
    ];

    for (const phrase of movePhrases) {
      const proposal = matchNavigationIntent(phrase);
      expect(proposal).not.toBeNull();
      expect(proposal?.action).toBe("navigate_to_screen");
      if (proposal && proposal.action === "navigate_to_screen") {
        expect(proposal.payload.screen).toBe("move");
        expect(resolveNavigationRoute(proposal)).toBe("/move");
      }
    }
  });
});
