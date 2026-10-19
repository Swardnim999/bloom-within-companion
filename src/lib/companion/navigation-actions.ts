/**
 * Milestone 1J-B — Safe Navigation Actions
 *
 * Deterministic natural-language navigation matcher for Bloom Companion.
 * Maps unambiguous user navigation commands to the 1J-A `navigate_to_screen` action.
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Pure pattern matching without AI / Gemini calls.
 * 2. ZERO AMBIGUITY GUESSING: Returns null when intent is conversational, exploratory, or unclear.
 * 3. ZERO WRITE INVOCATIONS: Strict disqualifiers prevent check-in or write actions from being interpreted as navigation.
 * 4. CLOSED TARGETS ONLY: Restricted strictly to the 5 canonical screens ("dashboard", "cycle", "journal", "me", "symptoms").
 * 5. CONTROLLED EXECUTION: Routes are looked up from an immutable static mapping; no user string is ever passed to navigation.
 * 6. PRIVACY & SECURITY: Arbitrary URLs, protocols, and path traversal strings are strictly rejected.
 */

import {
  type CompanionActionProposal,
  type CompanionNavScreen,
  COMPANION_NAV_SCREENS,
  createCompanionActionProposal,
  validateCompanionActionProposal,
} from "./actions";

/* ─── 1. Controlled Route Mapping ──────────────────────────────────────── */

export type CompanionAppRoute =
  | "/dashboard"
  | "/cycle"
  | "/journal"
  | "/me"
  | "/symptoms"
  | "/move";

export const SCREEN_TO_ROUTE: Readonly<Record<CompanionNavScreen, CompanionAppRoute>> =
  Object.freeze({
    dashboard: "/dashboard",
    cycle: "/cycle",
    journal: "/journal",
    me: "/me",
    symptoms: "/symptoms",
    move: "/move",
  });

export const SCREEN_LABELS: Readonly<Record<CompanionNavScreen, string>> = Object.freeze({
  dashboard: "Home",
  cycle: "Cycle",
  journal: "Journal",
  me: "Sanctuary",
  symptoms: "Symptoms",
  move: "Move & Flow",
});

/* ─── 2. Strict Negative Disqualifiers ─────────────────────────────────── */

/**
 * Patterns that disqualify a message from being treated as a navigation action.
 * If any of these match, the message must fall back to normal conversational handling.
 */
const URL_OR_PATH_INJECTION = /(?:https?:\/\/|javascript:|file:\/\/|data:|www\.|\/|\.[a-z]{2,})/i;

const WRITE_ACTION_TRIGGERS =
  /\b(?:log|record|track|save|write\s+(?:down|about|entry|a\s+note)|add|note\s+down)\b/i;

const INFORMATIONAL_QUESTION_TRIGGERS =
  /\b(?:what|why|when|who|where|how|tell\s+me|explain|help\s+me\s+with|is\s+it\s+normal|what's\s+happening)\b/i;

/* ─── 3. Target Screen Patterns ────────────────────────────────────────── */

// Lead-in polite prefixes: "please", "can you", "could you", "i want to", "i'd like to", etc.
const PREFIX =
  "^(?:(?:please\\s+)?(?:can|could)\\s+you\\s+(?:please\\s+)?|(?:i(?:'d|\\s+would)?\\s+(?:like|want)\\s+to\\s+)|please\\s+)?";

// Navigation action verbs
const VERB =
  "(?:take\\s+me\\s+(?:back\\s+)?to|go\\s+to|open|show\\s+me|show|navigate\\s+to|switch\\s+to|head\\s+to|bring\\s+me\\s+to|view)";

// Optional determiners: "the", "my", "our"
const DET = "(?:\\s+(?:the|my|our))?\\s+";

// Compiled regexes for each closed canonical screen
const PATTERNS: { screen: CompanionNavScreen; regex: RegExp }[] = [
  // Dashboard / Home
  {
    screen: "dashboard",
    regex: new RegExp(
      `(?:${PREFIX}${VERB}${DET}(?:dashboard|home|home\\s+screen|dashboard\\s+screen)$|^${PREFIX}(?:take\\s+me\\s+home|go\\s+home)$)`,
      "i",
    ),
  },
  // Cycle
  {
    screen: "cycle",
    regex: new RegExp(
      `${PREFIX}${VERB}${DET}(?:cycle|cycle\\s+calendar|period\\s+calendar|menstrual\\s+calendar|cycle\\s+screen|calendar)$`,
      "i",
    ),
  },
  // Journal
  {
    screen: "journal",
    regex: new RegExp(
      `${PREFIX}${VERB}${DET}(?:journal|diary|journal\\s+screen|my\\s+journal)$`,
      "i",
    ),
  },
  // Me / Sanctuary
  {
    screen: "me",
    regex: new RegExp(
      `${PREFIX}${VERB}${DET}(?:sanctuary|me|profile|sanctuary\\s+screen|me\\s+screen|my\\s+sanctuary|my\\s+profile)$`,
      "i",
    ),
  },
  // Symptoms
  {
    screen: "symptoms",
    regex: new RegExp(
      `${PREFIX}${VERB}${DET}(?:symptoms|symptom\\s+checklist|symptoms\\s+screen|symptom\\s+screen|my\\s+symptoms)$`,
      "i",
    ),
  },
  // Move & Flow
  {
    screen: "move",
    regex: new RegExp(
      `${PREFIX}${VERB}${DET}(?:move|move\\s+(?:and|&)\\s+flow|movement|move\\s+screen|movement\\s+screen|move\\s+(?:and|&)\\s+flow\\s+screen)$`,
      "i",
    ),
  },
];

/* ─── 4. Matcher Function ──────────────────────────────────────────────── */

/**
 * Deterministically checks whether a user message represents an unambiguous navigation command.
 *
 * If clear navigation is detected, returns a validated 1J-A CompanionActionProposal.
 * If intent is ambiguous, exploratory, or contains write/URL triggers, returns null.
 */
export function matchNavigationIntent(message: unknown): CompanionActionProposal | null {
  if (typeof message !== "string") return null;

  const trimmed = message.trim();
  // Navigation commands are concise; reject oversized messages or empty input
  if (!trimmed || trimmed.length > 120) return null;

  // Clean trailing punctuation
  const cleaned = trimmed.replace(/[.,!?;:]+$/, "").trim();

  // 1. Disqualify URLs, path traversal, or protocols
  if (URL_OR_PATH_INJECTION.test(cleaned)) {
    return null;
  }

  // 2. Disqualify write actions ("log cramps", "open symptoms and log cramps")
  if (WRITE_ACTION_TRIGGERS.test(cleaned)) {
    return null;
  }

  // 3. Disqualify informational/exploratory questions ("Can you tell me what's happening in my cycle?")
  if (INFORMATIONAL_QUESTION_TRIGGERS.test(cleaned)) {
    return null;
  }

  // 4. Test against canonical screen navigation patterns
  for (const { screen, regex } of PATTERNS) {
    if (regex.test(cleaned)) {
      // Ensure the screen is an approved canonical screen from 1J-A
      if (!COMPANION_NAV_SCREENS.includes(screen)) {
        return null;
      }

      // Construct and validate through the canonical 1J-A action layer
      try {
        const proposal = createCompanionActionProposal("navigate_to_screen", { screen });
        const validation = validateCompanionActionProposal(proposal);
        if (validation.success) {
          return proposal;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Resolves an approved navigation proposal to an internal application route.
 * Guarantees zero user-controlled route construction.
 */
export function resolveNavigationRoute(proposal: CompanionActionProposal): string | null {
  if (proposal.action !== "navigate_to_screen") return null;
  return SCREEN_TO_ROUTE[proposal.payload.screen] ?? null;
}

/**
 * Returns the human-readable display label for a canonical navigation target.
 */
export function getNavigationLabel(screen: CompanionNavScreen): string {
  return SCREEN_LABELS[screen] ?? screen;
}
