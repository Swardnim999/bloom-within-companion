/**
 * Milestone 1J-C — Read-Only Companion Actions
 *
 * Deterministic natural-language matcher for Bloom Companion read actions.
 * Maps unambiguous user read inquiries to the approved 1J-A read actions:
 * - `get_today_summary`
 * - `get_cycle_phase`
 * - `get_hydration_status`
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Pure pattern matching without AI / Gemini calls.
 * 2. ZERO WRITE INVOCATIONS: Imperative write verbs immediately disqualify messages.
 * 3. ZERO PRIVACY LEAKAGE: Journal and private notes queries are never mapped to read actions.
 * 4. STRICT NAVIGATION PRECEDENCE: Clear navigation requests remain 1J-B navigation actions.
 * 5. CLOSED ACTION SET: Strictly produces validated 1J-A CompanionActionProposals.
 * 6. NO CONFIRMATION REQUIRED: All read actions enforce requiresConfirmation === false.
 * 7. ZERO QUERY INJECTION: Strictly rejects URLs, paths, SQL syntax, or parameter tampering.
 */

import { ALL_SYMPTOMS } from "@/lib/symptom-catalog";
import {
  type CompanionActionProposal,
  type CompanionReadAction,
  COMPANION_READ_ACTIONS,
  createCompanionActionProposal,
  validateCompanionActionProposal,
} from "./actions";
import { matchNavigationIntent } from "./navigation-actions";

/* ─── 1. Strict Negative Disqualifiers ─────────────────────────────────── */

/**
 * URLs, protocols, file references, or route injections.
 */
const URL_OR_PATH_INJECTION = /(?:https?:\/\/|javascript:|file:\/\/|data:|www\.|\/|\.[a-z]{2,})/i;

/**
 * SQL patterns, database query keywords, or parameter tampering attempts.
 */
const SQL_OR_QUERY_INJECTION =
  /\b(?:select\s+|insert\s+|update\s+|delete\s+|drop\s+|alter\s+|query\s*=|table\s*=|userId\s*=|user_id\s*=)/i;

/**
 * Imperative write commands: "log cramps", "track my water", "save mood", "add headache".
 */
const IMPERATIVE_WRITE_TRIGGERS =
  /^(?:(?:please|can\s+you|could\s+you)\s+)?(?:log|record|track|save|add|write\s+down|note\s+down)\b/i;

/**
 * Compound multi-action chaining: "open cycle and tell me my phase", "log cramps and check water".
 */
const COMPOUND_MULTI_INTENT =
  /\b(?:and|then|also)\s+(?:tell|show|open|take|log|record|go|navigate|check|add)\b/i;

/**
 * Private journal or security keywords that must preserve the existing privacy boundary.
 */
const PRIVACY_OR_JOURNAL_TRIGGERS =
  /\b(?:journal|diary|private\s+notes?|password|token|credential|what\s+did\s+i\s+write)\b/i;

/**
 * Ambiguous, exploratory, or emotional conversation triggers that should not trigger read actions.
 */
const CONVERSATIONAL_AMBIGUITY_TRIGGERS = [
  /^tell\s+me\s+about\s+my\s+cycle\b/i,
  /^how\s+am\s+i\s+feeling\b/i,
  /^can\s+you\s+help\s+me\s+with\b/i,
  /^is\s+it\s+normal\b/i,
  /^why\s+am\s+i\b/i,
  /^why\s+do\s+i\b/i,
  /^explain\b/i,
  /\b(?:why\s+is\s+my\s+period\s+late|could\s+my\s+period\s+be\s+late|is\s+my\s+period\s+late|what\s+does\s+a\s+late\s+period\s+mean|period\s+(?:is\s+)?late|am\s+i\s+pregnant|pregnancy)\b/i,
];

/* ─── 2. Canonical Read Patterns ───────────────────────────────────────── */

const PREFIX =
  "^(?:(?:please\\s+)?(?:can|could)\\s+you\\s+(?:please\\s+)?(?:tell|show)\\s+me\\s+|(?:can|could)\\s+you\\s+)?";

export type CyclePredictionSubtype =
  | "next_period"
  | "days_to_period"
  | "fertile_window"
  | "ovulation";

export function detectCyclePredictionSubtype(message: string): CyclePredictionSubtype {
  const lower = message.toLowerCase();
  if (/\b(?:fertile|fertility)\b/.test(lower)) {
    return "fertile_window";
  }
  if (/\b(?:ovulate|ovulation|ovulating)\b/.test(lower)) {
    return "ovulation";
  }
  if (
    /\b(?:how\s+many\s+days|how\s+long\s+until|how\s+long\s+till|days\s+(?:left|remaining|until|till))\b/.test(
      lower,
    )
  ) {
    return "days_to_period";
  }
  return "next_period";
}

export type RecentPatternsSubtype = "restful_days" | "symptoms" | "mood" | "hydration" | "general";

export function detectRecentPatternsSubtype(message: string): RecentPatternsSubtype {
  const lower = message.toLowerCase();
  if (/\b(?:restful\s+days?|rest\s+days?)\b/.test(lower)) {
    return "restful_days";
  }
  if (/\b(?:water|hydration|glasses?|drink|drank|drunk)\b/.test(lower)) {
    return "hydration";
  }
  if (/\b(?:mood|moods|dominant\s+mood|frequent\s+mood)\b/.test(lower)) {
    return "mood";
  }
  if (
    /\b(?:symptoms?|sensations?|cramps?|headaches?|bloating|fatigue|nausea|acne|cravings?)\b/.test(
      lower,
    )
  ) {
    return "symptoms";
  }
  return "general";
}

export function detectSpecificSymptom(message: string): string | null {
  const normalized = ` ${message.toLowerCase().replace(/[^\w\s]/g, " ")} `;
  for (const symptom of ALL_SYMPTOMS) {
    const sLower = symptom.toLowerCase();
    if (normalized.includes(` ${sLower} `) || normalized.includes(` ${sLower}s `)) {
      return sLower;
    }
  }
  if (normalized.includes(" headaches ")) return "headache";
  if (normalized.includes(" cramps ")) return "cramps";
  return null;
}

export function extractTargetPhase(
  message: string,
): "follicular" | "ovulation" | "luteal" | "menstrual" | undefined {
  const lower = message.toLowerCase();
  if (/\b(?:luteal)\b/.test(lower)) {
    return "luteal";
  }
  if (/\b(?:follicular)\b/.test(lower)) {
    return "follicular";
  }
  if (/\b(?:ovulat(?:ion|ory|ing)?|fertile)\b/.test(lower)) {
    return "ovulation";
  }
  if (/\b(?:menstrual|period|bleeding)\b/.test(lower)) {
    return "menstrual";
  }
  return undefined;
}

export type CycleHistorySubtype =
  | "last_period_date"
  | "cycle_parameters"
  | "period_duration"
  | "cycle_observations"
  | "general";

export function detectCycleHistorySubtype(message: string): CycleHistorySubtype {
  const lower = message.toLowerCase();

  // 1. Period duration / bleeding days
  if (
    /\b(?:how\s+many\s+(?:days\s+(?:did\s+i|have\s+i)\s+(?:bleed|been\s+bleeding)|bleeding\s+days|period\s+days)|how\s+long\s+(?:did|has)\s+(?:my\s+)?period\s+last(?:ed)?)\b/.test(
      lower,
    )
  ) {
    return "period_duration";
  }

  // 2. Last period date / cycle start date
  if (
    /\b(?:when\s+(?:was|did)\s+(?:my\s+)?(?:last\s+)?period(?:\s+start(?:ed)?)?|when\s+did\s+(?:my\s+)?(?:current\s+|this\s+)?cycle\s+(?:start|begin)|what\s+(?:was\s+the\s+)?date\s+(?:of\s+my\s+last\s+period|did\s+my\s+period\s+start)|date\s+of\s+(?:my\s+)?last\s+period|what\s+day\s+did\s+(?:my\s+)?period\s+start)\b/.test(
      lower,
    )
  ) {
    return "last_period_date";
  }

  // 3. Cycle parameters / typical lengths
  if (
    /\b(?:cycle\s+length|period\s+length|how\s+long\s+is\s+my\s+cycle|how\s+long\s+is\s+my\s+period(?:\s+usually)?|typical\s+(?:cycle|period)\s+length|usual\s+(?:cycle|period)\s+length|cycle\s+settings|period\s+settings)\b/.test(
      lower,
    )
  ) {
    return "cycle_parameters";
  }

  // 4. Current cycle observations
  if (
    /\b(?:this\s+cycle|so\s+far\s+this\s+cycle|during\s+this\s+cycle|since\s+my\s+period\s+started)\b/.test(
      lower,
    )
  ) {
    return "cycle_observations";
  }

  return "general";
}

export type WellnessSubtype =
  | "restful_day"
  | "self_care"
  | "criteria"
  | "completed_movement"
  | "general";

export function extractMovementQueryDate(message: string): string | null {
  const lower = message.toLowerCase();
  const dateMatch = lower.match(/\b(\d{4}-\d{1,2}-\d{1,2})\b/);
  if (dateMatch) {
    return dateMatch[1];
  }
  if (/\byesterday\b/i.test(lower)) {
    return "yesterday";
  }
  if (/\btoday\b/i.test(lower)) {
    return "today";
  }
  return null;
}

export function detectWellnessSubtype(message: string): WellnessSubtype {
  const lower = message.toLowerCase();

  // 1. Completed movement inquiries
  if (
    /\b(?:what\s+(?:movement|exercise|workout|activity|flow|stretch|yoga)\s+did\s+i\s+(?:do|complete|finish|log|track)|what\s+did\s+i\s+(?:complete|finish|do)\s+in\s+(?:move|move\s+&\s+flow)|which\s+(?:activity|movement|flow|stretch|workout)\s+did\s+i\s+(?:finish|complete|do)|how\s+much\s+(?:movement|exercise|workout|stretching|yoga)\s+(?:have|did)\s+i\s+(?:done|do)|how\s+many\s+minutes\s+(?:of\s+(?:movement|exercise|workout|stretching|yoga)\s+)?(?:did\s+i|have\s+i)|have\s+i\s+done\s+any\s+(?:gentle\s+)?(?:movement|exercise|workout|stretching|yoga|flow|activity)|did\s+i\s+(?:do|complete|finish|log)\s+(?:any\s+|a\s+|an\s+)?(?:gentle\s+)?(?:movement|exercise|workout|stretching|yoga|flow|activity)|did\s+i\s+(?:exercise|work\s+out)|completed\s+movement|movement\s+completed|movement\s+sessions?)\b/i.test(
      lower,
    )
  ) {
    return "completed_movement";
  }

  // 2. Criteria / why it is restful
  if (
    /\b(?:what\s+(?:made|makes)\s+today\s+(?:a\s+)?restful|why\s+is\s+today\s+(?:considered\s+|a\s+)?restful|how\s+is\s+today\s+(?:a\s+)?restful|what\s+are\s+the\s+criteria\s+for\s+a\s+restful\s+day)\b/.test(
      lower,
    )
  ) {
    return "criteria";
  }

  // 3. Self-care activities today
  if (
    /\b(?:self-care|self\s+care|wellness\s+activities|wellness\s+habits|wellness\s+check-?ins?)\b/.test(
      lower,
    )
  ) {
    return "self_care";
  }

  // 4. Restful day status
  if (
    /\b(?:is\s+today\s+(?:a\s+)?restful\s+day|did\s+i\s+have\s+a\s+restful\s+day|was\s+today\s+(?:a\s+)?restful\s+day|is\s+today\s+considered\s+restful|did\s+i\s+log\s+a\s+restful\s+day)\b/.test(
      lower,
    )
  ) {
    return "restful_day";
  }

  return "general";
}

export type MoveCategoryOption =
  | "gentle_movement"
  | "yoga"
  | "stretching"
  | "mobility"
  | "period_supportive"
  | "strength";

export function detectMoveCategory(message: string): MoveCategoryOption | undefined {
  const lower = message.toLowerCase();
  if (/\b(?:yoga|asana)\b/.test(lower)) {
    return "yoga";
  }
  if (/\b(?:stretch|stretches|stretching)\b/.test(lower)) {
    return "stretching";
  }
  if (/\b(?:mobility|range\s+of\s+motion)\b/.test(lower)) {
    return "mobility";
  }
  if (/\b(?:strength|strength\s+training|bodyweight)\b/.test(lower)) {
    return "strength";
  }
  if (/\b(?:period|cramp|cramps|menstrual|period\s+supportive)\b/.test(lower)) {
    return "period_supportive";
  }
  if (/\b(?:gentle|gentle\s+movement|walk|walking|mindful)\b/.test(lower)) {
    return "gentle_movement";
  }
  return undefined;
}

export function detectRequestedDurationMinutes(message: string): number | undefined {
  const match = message.match(/\b(\d{1,2})[-\s]*(?:min|mins|minute|minutes?)\b/i);
  if (match) {
    const mins = parseInt(match[1], 10);
    if (!isNaN(mins) && mins >= 1 && mins <= 120) {
      return mins;
    }
  }
  return undefined;
}

interface ReadPatternConfig {
  action: CompanionReadAction;
  regex: RegExp;
}

const READ_PATTERNS: ReadPatternConfig[] = [
  // ─── get_cycle_phase ──────────────────────────────────────────────────
  {
    action: "get_cycle_phase",
    regex: new RegExp(
      `(?:` +
        // "What phase am I in?", "What phase am I currently in?", "Which phase am I in?"
        `${PREFIX}(?:what|which)\\s+phase\\s+am\\s+i\\s+(?:currently\\s+)?in$` +
        // "What day of my cycle is it?", "What day of my cycle am I on?", "What day of my cycle is today?"
        `|${PREFIX}what\\s+day\\s+of\\s+my\\s+cycle\\s+(?:is\\s+it|am\\s+i\\s+on|is\\s+today)$` +
        // "Where am I in my cycle?", "What part of my cycle am I in?"
        `|${PREFIX}(?:where\\s+am\\s+i\\s+in\\s+(?:my\\s+)?cycle|what\\s+part\\s+of\\s+(?:my\\s+)?cycle\\s+am\\s+i\\s+in)$` +
        // "What is my cycle day today?", "What's my cycle day today?", "What cycle day is it?"
        `|${PREFIX}what(?:'s|\\s+is)?\\s+(?:my\\s+)?cycle\\s+day(?:\\s+(?:is\\s+it|today))?$` +
        // "What is my current cycle phase?", "What's my cycle phase?"
        `|${PREFIX}what(?:'s|\\s+is)?\\s+(?:my\\s+)?(?:current\\s+)?cycle\\s+phase$` +
        // "Am I on my period?", "Is today a period day?"
        `|${PREFIX}(?:am\\s+i\\s+on\\s+my\\s+period(?:\\s+today)?|is\\s+today\\s+a\\s+period\\s+day)$` +
        `)`,
      "i",
    ),
  },

  // ─── get_cycle_predictions ───────────────────────────────────────────
  {
    action: "get_cycle_predictions",
    regex: new RegExp(
      `(?:` +
        // Next period date:
        // "When is my next period?", "When will my period start?", "When will my next period start?", "When is my next period due?", "When should I expect my next period?", "When does my next period start?"
        `${PREFIX}(?:when\\s+(?:is|will|does|should\\s+i\\s+expect)\\s+(?:my\\s+)?(?:next\\s+)?period(?:\\s+(?:start|begin|be|due))?|when\\s+is\\s+my\\s+period\\s+due)$` +
        // Days remaining:
        // "How many days until my next period?", "How long until my next period?", "How many days till my next period?", "How long till my period?"
        `|${PREFIX}how\\s+(?:many\\s+days|long)\\s+(?:until|till)\\s+(?:my\\s+)?(?:next\\s+)?period$` +
        // Fertile window:
        // "When is my fertile window?", "When will I be fertile?", "What are my fertile days?", "When are my fertile days?"
        `|${PREFIX}(?:when\\s+(?:is|are)\\s+(?:my\\s+)?fertile\\s+(?:window|days|time)|when\\s+will\\s+i\\s+be\\s+fertile|what\\s+are\\s+my\\s+fertile\\s+days)$` +
        // Ovulation:
        // "When do I ovulate?", "When is my next ovulation?", "When is ovulation predicted?", "When is my ovulation day?"
        `|${PREFIX}(?:when\\s+do\\s+i\\s+ovulate|when\\s+is\\s+(?:my\\s+)?(?:next\\s+)?ovulation(?:\\s+(?:predicted|day))?|what\\s+day\\s+do\\s+i\\s+ovulate)$` +
        `)`,
      "i",
    ),
  },

  // ─── get_hydration_status ─────────────────────────────────────────────
  {
    action: "get_hydration_status",
    regex: new RegExp(
      `(?:` +
        // "How much water have I had today?", "How much water did I drink today?"
        `${PREFIX}how\\s+much\\s+water\\s+(?:have\\s+i\\s+had|did\\s+i\\s+drink|have\\s+i\\s+drunk|have\\s+i\\s+drank)\\s+today$` +
        // "How many glasses have I had today?", "How many glasses of water today?", "How many glasses have I had?"
        `|${PREFIX}how\\s+many\\s+glasses(?:\\s+of\\s+water)?(?:\\s+(?:have\\s+i\\s+had|did\\s+i\\s+drink|have\\s+i\\s+logged))?(?:\\s+today)?$` +
        // "How much have I drunk today?", "How much have I drank today?"
        `|${PREFIX}how\\s+much\\s+have\\s+i\\s+(?:drunk|drank)\\s+today$` +
        // "What's my hydration today?", "What is my hydration status?"
        `|${PREFIX}what(?:'s|\\s+is)?\\s+my\\s+hydration(?:\\s+status)?(?:\\s+today)?$` +
        // "Did I log water today?", "Did I log my water today?"
        `|${PREFIX}did\\s+i\\s+log\\s+(?:my\\s+)?water\\s+today$` +
        `)`,
      "i",
    ),
  },

  // ─── get_today_summary ────────────────────────────────────────────────
  {
    action: "get_today_summary",
    regex: new RegExp(
      `(?:` +
        // "What did I log today?", "What have I logged today?", "What did I track today?", "What have I tracked today?"
        `${PREFIX}what\\s+(?:did|have)\\s+i\\s+(?:log(?:ged)?|track(?:ed)?|record(?:ed)?)\\s+today$` +
        // "How am I doing today?"
        `|${PREFIX}how\\s+am\\s+i\\s+doing\\s+today$` +
        // "What happened today in Bloom?"
        `|${PREFIX}what\\s+happened\\s+today\\s+in\\s+bloom$` +
        // "What mood did I log today?", "What mood did I have today?", "How was my mood today?", "What is my mood today?"
        `|${PREFIX}(?:what\\s+mood\\s+(?:did\\s+i\\s+log|did\\s+i\\s+have)|how\\s+was\\s+my\\s+mood|what(?:'s|\\s+is)\\s+my\\s+mood)\\s+today$` +
        // "Did I log my mood today?", "Did I log a mood today?"
        `|${PREFIX}did\\s+i\\s+log\\s+(?:a|my)\\s+mood\\s+today$` +
        // "What symptoms did I log today?", "Did I log any symptoms today?"
        `|${PREFIX}(?:what\\s+symptoms\\s+did\\s+i\\s+log|did\\s+i\\s+log\\s+(?:any\\s+)?symptoms)\\s+today$` +
        // "Did I check in today?", "Show my check-in for today", "Show today's check-in", "What is in my log today"
        `|${PREFIX}(?:did\\s+i\\s+check\\s+in\\s+today|(?:show\\s+me\\s+|show\\s+)?(?:today(?:'s)?\\s+check-in|my\\s+check-in\\s+(?:for\\s+)?today)|what(?:'s|\\s+is)\\s+in\\s+my\\s+log\\s+today)$` +
        `)`,
      "i",
    ),
  },

  // ─── get_recent_patterns ──────────────────────────────────────────────
  {
    action: "get_recent_patterns",
    regex: new RegExp(
      `(?:` +
        // Restful days
        `${PREFIX}(?:how\\s+many\\s+restful\\s+days(?:\\s+(?:have\\s+i\\s+had|did\\s+i\\s+log|have\\s+i\\s+logged))?(?:\\s+(?:recently|lately|this\\s+month|in\\s+the\\s+past\\s+month))?|what(?:'s|\\s+is)?\\s+my\\s+restful\\s+days?\\s+count(?:\\s+(?:recently|this\\s+month))?|(?:have|did)\\s+i\\s+log(?:ged)?\\s+(?:any\\s+)?restful\\s+days(?:\\s+(?:recently|lately|this\\s+month))?)$` +
        // Symptoms & specific symptom frequency
        `|${PREFIX}(?:what\\s+symptoms\\s+(?:have\\s+i\\s+(?:logged|had)|did\\s+i\\s+log)(?:\\s+(?:recently|lately|in\\s+the\\s+past\\s+month))?|what\\s+are\\s+my\\s+most\\s+frequent\\s+symptoms|what\\s+symptoms\\s+do\\s+i\\s+log\\s+most\\s+often|(?:have|did)\\s+i\\s+log(?:ged)?\\s+(?:any\\s+)?symptoms\\s+(?:recently|lately)|(?:have|did)\\s+i\\s+log(?:ged)?\\s+(?:any\\s+)?(?:headaches?|cramps?|bloating|fatigue|nausea|acne)(?:\\s+(?:recently|lately|this\\s+month))?|how\\s+often\\s+(?:did|have|do)\\s+i\\s+log(?:ged)?\\s+(?:headaches?|cramps?|bloating|fatigue|symptoms?)(?:\\s+(?:recently|lately))?)$` +
        // Moods & dominant mood
        `|${PREFIX}(?:what\\s+moods\\s+(?:have\\s+i\\s+logged|did\\s+i\\s+log)(?:\\s+(?:recently|lately))?|what\\s+has\\s+my\\s+mood\\s+been(?:\\s+like)?(?:\\s+(?:lately|recently))?|how\\s+has\\s+my\\s+mood\\s+been(?:\\s+(?:recently|lately))?|what(?:'s|\\s+is)?\\s+my\\s+(?:dominant|most\\s+frequent)\\s+mood(?:\\s+(?:recently|lately))?)$` +
        // Hydration averages & trends
        `|${PREFIX}(?:what(?:'s|\\s+is)?\\s+my\\s+average\\s+water\\s+intake(?:\\s+(?:recently|lately))?|what\\s+has\\s+my\\s+hydration\\s+average\\s+been(?:\\s+(?:lately|recently))?|how\\s+has\\s+my\\s+hydration\\s+been(?:\\s+(?:recently|lately))?|what(?:'s|\\s+is)?\\s+my\\s+hydration\\s+trend(?:\\s+(?:recently|lately))?|how\\s+much\\s+water\\s+do\\s+i\\s+usually\\s+drink)$` +
        // General recent check-in patterns
        `|${PREFIX}(?:what\\s+are\\s+my\\s+recent(?:\\s+check-in)?\\s+patterns|what\\s+patterns\\s+have\\s+i\\s+logged(?:\\s+(?:recently|lately))?|show\\s+(?:me\\s+)?my\\s+recent(?:\\s+check-in)?\\s+patterns|what\\s+has\\s+my\\s+rhythm\\s+been(?:\\s+like)?(?:\\s+(?:recently|lately))?|what\\s+have\\s+my\\s+recent\\s+patterns\\s+been)$` +
        `)`,
      "i",
    ),
  },

  // ─── get_phase_patterns ───────────────────────────────────────────────
  {
    action: "get_phase_patterns",
    regex: new RegExp(
      `(?:` +
        // "What are my patterns in [phase]?" / "What is my pattern in [phase]?" / "What are my [phase] patterns?"
        `${PREFIX}what(?:'s|\\s+are|\\s+is)?\\s+(?:my\\s+)?(?:phase\\s+patterns|(?:(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?\\s+patterns?)|(?:patterns?\\s+(?:in|during|for)\\s+(?:my\\s+)?(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?))$` +
        // "What do I usually feel/experience in/during [phase]?"
        `|${PREFIX}what\\s+do\\s+i\\s+usually\\s+(?:feel|experience|notice)\\s+(?:in|during)\\s+(?:my\\s+)?(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?$` +
        // "What symptoms/moods do I usually have/log/get in/during [phase]?"
        `|${PREFIX}what\\s+(?:symptoms?|moods?|sensations?)\\s+do\\s+i\\s+(?:usually\\s+)?(?:have|log|get|experience)\\s+(?:in|during)\\s+(?:my\\s+)?(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?$` +
        // "Show (me) my [phase] patterns" / "Show (me) my patterns for/in [phase]"
        `|${PREFIX}(?:show(?:\\s+me)?|view)\\s+(?:my\\s+)?(?:(?:(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?\\s+patterns?)|(?:patterns?\\s+(?:for|in|during)\\s+(?:my\\s+)?(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?))$` +
        // "What is my rhythm in [phase]?" / "What are my rhythms in [phase]?"
        `|${PREFIX}what(?:'s|\\s+is|\\s+are)?\\s+(?:my\\s+)?rhythms?\\s+(?:in|during|for)\\s+(?:my\\s+)?(?:this|current|(?:my\\s+)?(?:current\\s+)?cycle|luteal|follicular|ovulat(?:ion|ory)|fertile|menstrual|period)(?:\\s+phase)?$` +
        `)`,
      "i",
    ),
  },

  // ─── get_cycle_history ────────────────────────────────────────────────
  {
    action: "get_cycle_history",
    regex: new RegExp(
      `(?:` +
        // Last period date / start date:
        // "When was my last period?", "When did my last period start?", "When did my period start?", "What was the date of my last period?", "When did my current cycle start?", "When did this cycle start/begin?"
        `${PREFIX}(?:when\\s+(?:was|did)\\s+(?:my\\s+)?(?:last\\s+)?period(?:\\s+start(?:ed)?)?|when\\s+did\\s+(?:my\\s+)?(?:current\\s+|this\\s+)?cycle\\s+(?:start|begin)|what\\s+(?:was\\s+the\\s+)?date\\s+(?:of\\s+my\\s+last\\s+period|did\\s+my\\s+period\\s+start)|what\\s+day\\s+did\\s+(?:my\\s+)?period\\s+start|date\\s+of\\s+(?:my\\s+)?last\\s+period)$` +
        // Cycle parameters:
        // "What is my cycle length?", "What's my cycle length?", "How long is my cycle?", "How long is my cycle usually?", "What is my period length?", "How long is my period usually?"
        `|${PREFIX}(?:(?:what(?:'s|\\s+is)?\\s+(?:my\\s+)?|my\\s+)?(?:typical\\s+|usual\\s+)?(?:cycle|period)\\s+length|how\\s+long\\s+is\\s+(?:my\\s+)?cycle(?:\\s+usually)?|how\\s+long\\s+is\\s+(?:my\\s+)?period(?:\\s+usually)?|what\\s+are\\s+my\\s+cycle\\s+settings)$` +
        // Period bleeding duration logged:
        // "How many days did I bleed this cycle?", "How many days have I been bleeding?", "How many period days have I logged?", "How many bleeding days have I logged?", "How long has my period lasted this cycle?"
        `|${PREFIX}(?:how\\s+many\\s+days\\s+(?:did\\s+i\\s+bleed|have\\s+i\\s+been\\s+bleeding)(?:\\s+this\\s+cycle)?|how\\s+many\\s+(?:period|bleeding)\\s+days\\s+(?:have\\s+i\\s+logged|did\\s+i\\s+log)(?:\\s+this\\s+cycle)?|how\\s+long\\s+(?:did|has)\\s+(?:my\\s+)?period\\s+last(?:ed)?(?:\\s+this\\s+cycle)?)$` +
        // Current cycle observations:
        // "What have I logged this cycle?", "What symptoms have I logged this cycle?", "What have I tracked so far this cycle?", "How has this cycle been so far?", "What have I tracked since my period started?"
        `|${PREFIX}(?:what\\s+(?:did|have)\\s+i\\s+(?:log(?:ged)?|track(?:ed)?)\\s+(?:so\\s+far\\s+)?this\\s+cycle|what\\s+symptoms\\s+(?:did|have)\\s+i\\s+(?:log(?:ged)?|had)\\s+(?:so\\s+far\\s+)?this\\s+cycle|how\\s+has\\s+this\\s+cycle\\s+been(?:\\s+so\\s+far)?|what\\s+have\\s+i\\s+tracked\\s+since\\s+my\\s+period\\s+started)$` +
        // General cycle history:
        // "What is my cycle history?", "Tell me about my cycle history", "Show my cycle history", "Show my cycle summary"
        `|${PREFIX}(?:what(?:'s|\\s+is)?\\s+(?:my\\s+)?cycle\\s+history|show\\s+(?:me\\s+)?my\\s+cycle\\s+(?:history|summary))$` +
        `)`,
      "i",
    ),
  },

  // ─── get_wellness_summary ─────────────────────────────────────────────
  {
    action: "get_wellness_summary",
    regex: new RegExp(
      `(?:` +
        // Restful day status:
        // "Is today a restful day?", "Did I have a restful day today?", "Was today a restful day?", "Did I log a restful day today?", "Is today considered restful?"
        `${PREFIX}(?:is\\s+today\\s+(?:a\\s+)?restful(?:\\s+day)?|did\\s+i\\s+have\\s+a\\s+restful\\s+day(?:\\s+today)?|was\\s+today\\s+(?:a\\s+)?restful(?:\\s+day)?|did\\s+i\\s+log\\s+a\\s+restful\\s+day(?:\\s+today)?|is\\s+today\\s+considered\\s+restful)$` +
        // Restful day criteria:
        // "What made today a restful day?", "Why is today considered restful?", "Why is today a restful day?", "How is today a restful day?"
        `|${PREFIX}(?:what\\s+(?:made|makes)\\s+today\\s+(?:a\\s+)?restful(?:\\s+day)?|why\\s+is\\s+today\\s+(?:considered\\s+|a\\s+)?restful(?:\\s+day)?|how\\s+is\\s+today\\s+(?:a\\s+)?restful(?:\\s+day)?)$` +
        // Self-care / wellness activities today:
        // "What self-care did I log today?", "What self-care have I logged today?", "Did I log any self-care today?", "Did I do any self-care today?"
        `|${PREFIX}(?:what\\s+(?:self-care|self\\s+care)\\s+(?:did|have)\\s+i\\s+(?:log(?:ged)?|track(?:ed)?|done|do)(?:\\s+today)?|did\\s+i\\s+(?:log|do|track)\\s+(?:any\\s+)?(?:self-care|self\\s+care)(?:\\s+today)?)$` +
        // "What wellness activities have I tracked today?", "What wellness activities did I log today?", "What wellness did I log today?"
        `|${PREFIX}what\\s+wellness(?:\\s+(?:activities|habits))?\\s+(?:have|did)\\s+i\\s+(?:track(?:ed)?|log(?:ged)?)(?:\\s+today)?$` +
        // "Show my self-care for today", "Show today's self-care", "What is my self-care today?", "How is my self-care today?", "Show my wellness summary for today", "How is my wellness today?"
        `|${PREFIX}(?:(?:show(?:\\s+me)?|view)\\s+(?:my\\s+)?(?:self-care|self\\s+care|wellness(?:\\s+summary)?)(?:\\s+(?:for\\s+)?today)?|show\\s+today(?:'s)?\\s+(?:self-care|self\\s+care|wellness(?:\\s+summary)?)|what(?:'s|\\s+is)?\\s+my\\s+(?:self-care|self\\s+care|wellness(?:\\s+summary)?)(?:\\s+today)?|how\\s+is\\s+my\\s+(?:self-care|self\\s+care|wellness)(?:\\s+today)?)$` +
        // Completed movement today or historical date:
        // "What movement did I complete today?", "What movement did I complete yesterday?", "Did I exercise yesterday?", "What movement did I complete on 2026-10-22?", "How many minutes of movement did I complete yesterday?"
        `|${PREFIX}(?:what\\s+(?:movement|exercise|workout|activity|flow|stretch|yoga)\\s+(?:did|have)\\s+i\\s+(?:complete(?:d)?|finish(?:ed)?|do|done|log(?:ged)?|track(?:ed)?)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|what\\s+did\\s+i\\s+(?:complete|finish|do)\\s+in\\s+(?:move\\s+(?:&|and)\\s+flow|move)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|(?:have|did)\\s+i\\s+(?:done|do|complete(?:d)?|finish(?:ed)?|log(?:ged)?)\\s+(?:any\\s+|a\\s+|an\\s+)?(?:gentle\\s+)?(?:movement|exercise|workout|stretching|yoga|flow|activity)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|did\\s+i\\s+(?:exercise|work\\s+out)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|how\\s+many\\s+minutes(?:\\s+of\\s+(?:movement|exercise|workout|stretching|yoga|flow))?\\s+(?:did|have)\\s+i\\s+(?:complete(?:d)?|finish(?:ed)?|do|done|log(?:ged)?)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|which\\s+(?:activity|movement|flow|stretch|workout)\\s+did\\s+i\\s+(?:finish|complete|do)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|how\\s+much\\s+(?:movement|exercise|workout|stretching|yoga)\\s+(?:have|did)\\s+i\\s+(?:done|do)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?|(?:show|what(?:'s|\\s+is)?)\\s+(?:me\\s+)?(?:my\\s+)?completed\\s+(?:movement|exercises?|workouts?|flows?|activities)(?:\\s+(?:today|yesterday|(?:on\\s+)?\\d{4}-\\d{1,2}-\\d{1,2}))?)$` +
        `)`,
      "i",
    ),
  },

  // ─── get_move_recommendations ─────────────────────────────────────────
  {
    action: "get_move_recommendations",
    regex: new RegExp(
      `(?:` +
        // 1. "Recommend/Suggest (me/some/a) [modifiers] [duration] movement/exercise/workout/yoga/stretch/flow..."
        // e.g. "Recommend a gentle movement for today", "Suggest a 10-minute stretch", "Can you suggest a stretch?", "Suggest a gentle flow"
        `${PREFIX}(?:recommend|suggest)(?:\\s+(?:me|some|a|an))?(?:\\s+(?:gentle|evening|morning|bedtime|restful|light|quick|good|short|calm|daily|today's|supportive))?(?:[-\\s]*\\d+[-\\s]*(?:min|mins|minute|minutes?))?\\s+(?:gentle\\s+)?(?:movement|movements|exercise|exercises|workout|workouts|yoga|stretch|stretches|stretching|mobility|flow|flows)(?:\\s+(?:recommendations?|routine|routines|ideas?|for\\s+today|today))?(?:\\s+for\\s+[a-z\\s]+)?$` +
        // 2. "What/Which [movement/exercise/workout/yoga/stretch/flow] (do you recommend / should I do / is good / best)..."
        // e.g. "What exercises do you recommend?", "What movement should I do today?", "What stretches do you recommend?"
        `|${PREFIX}(?:what|which)(?:'s|\\s+is|\\s+are)?(?:\\s+some)?(?:\\s+(?:gentle|evening|morning|bedtime|restful|light|quick|good|short|calm|daily|today's|supportive))?(?:[-\\s]*\\d+[-\\s]*(?:min|mins|minute|minutes?))?\\s+(?:gentle\\s+)?(?:movement|movements|exercise|exercises|workout|workouts|yoga|stretch|stretches|stretching|mobility|flow|flows)(?:\\s+(?:recommendations?|routine|routines|ideas?))?(?:\\s+(?:do\\s+you\\s+recommend|should\\s+i\\s+do|can\\s+i\\s+do|would\\s+be\\s+good|is\\s+good|are\\s+good|is\\s+best|are\\s+best|is\\s+recommended|are\\s+recommended)(?:\\s+for\\s+today|\\s+today)?)?(?:\\s+for\\s+[a-z\\s]+)?$` +
        // 3. "Show/Give me (some/a/an) [modifiers] [duration] movement/exercise/workout/yoga/stretch/flow..."
        // e.g. "Give me an evening stretch", "Give me a 10-minute stretch", "Show me a gentle movement"
        `|${PREFIX}(?:show|give)(?:\\s+me)?(?:\\s+(?:some|a|an))?(?:\\s+(?:gentle|evening|morning|bedtime|restful|light|quick|good|short|calm|daily|today's|supportive))?(?:[-\\s]*\\d+[-\\s]*(?:min|mins|minute|minutes?))?\\s+(?:gentle\\s+)?(?:movement|movements|exercise|exercises|workout|workouts|yoga|stretch|stretches|stretching|mobility|flow|flows)(?:\\s+(?:recommendations?|ideas?|routine|for\\s+today|today))?(?:\\s+for\\s+[a-z\\s]+)?$` +
        // 4. Target area / Focus phrase + movement noun
        // e.g. "Neck and shoulder stretch", "Lower back stretch", "Hip mobility", "Evening stretch"
        `|^(?:please\\s+)?(?:(?:neck(?:\\s+(?:and|&)\\s+shoulder(?:s)?)?|shoulder(?:s)?|back|lower\\s+back|hip(?:s)?|leg(?:s)?|spine|chest|ankle(?:s)?|cramp(?:s)?|period|evening|morning|bedtime|restful|gentle|quick|daily)\\s+)+(?:movement|movements|exercise|exercises|workout|workouts|yoga|stretch|stretches|stretching|mobility|flow|flows)(?:\\s+(?:recommendations?|for\\s+today|today|routine))?$` +
        // 5. Standalone recommendations requests
        // e.g. "Movement recommendations for today", "Exercise recommendations", "Do you have any movement recommendations?"
        `|${PREFIX}(?:do\\s+you\\s+have\\s+(?:any\\s+)?)?(?:gentle\\s+)?(?:movement|movements|exercise|exercises|workout|workouts|yoga|stretch|stretches|stretching|mobility|flow|flows)\\s+recommendations?(?:\\s+for\\s+today)?(?:\\s+for\\s+[a-z\\s]+)?$` +
        // 6. "What should I do for exercise / movement today?"
        `|${PREFIX}what\\s+(?:should\\s+i\\s+do|can\\s+i\\s+do|do\\s+you\\s+recommend)\\s+(?:for\\s+)?(?:movement|exercise|workout|working\\s+out|stretching|yoga|flow)(?:\\s+today)?$` +
        `)`,
      "i",
    ),
  },
];

/* ─── 3. Deterministic Matcher ─────────────────────────────────────────── */

/**
 * Deterministically checks whether a user message represents an unambiguous read-only request.
 *
 * If clear read intent is detected, returns a validated 1J-A CompanionActionProposal.
 * Returns null if the request is ambiguous, conversational, a navigation command, a write command,
 * or touches private journal content.
 */
export function matchReadActionIntent(message: unknown): CompanionActionProposal | null {
  if (typeof message !== "string") return null;

  const trimmed = message.trim();
  // Reject empty or excessively long inputs (read inquiries are concise)
  if (!trimmed || trimmed.length > 140) return null;

  // Clean trailing punctuation
  const cleaned = trimmed.replace(/[.,!?;:]+$/, "").trim();

  // 1. Disqualify URLs, route traversal, protocols
  if (URL_OR_PATH_INJECTION.test(cleaned)) {
    return null;
  }

  // 2. Disqualify SQL injection or parameter tampering attempts
  if (SQL_OR_QUERY_INJECTION.test(cleaned)) {
    return null;
  }

  // 3. Disqualify imperative write actions ("log cramps", "track water")
  if (IMPERATIVE_WRITE_TRIGGERS.test(cleaned)) {
    return null;
  }

  // 4. Disqualify compound multi-intent commands ("open cycle and tell me my phase")
  if (COMPOUND_MULTI_INTENT.test(cleaned)) {
    return null;
  }

  // 5. Preserve navigation precedence: clear navigation commands must NOT be hijacked
  if (
    matchNavigationIntent(cleaned) !== null ||
    /^(?:take\s+me|go\s+to|open|navigate\s+to|switch\s+to|head\s+to)\b/i.test(cleaned)
  ) {
    return null;
  }

  // 6. Enforce strict journal and credential privacy boundaries
  if (PRIVACY_OR_JOURNAL_TRIGGERS.test(cleaned)) {
    return null;
  }

  // 7. Disqualify ambiguous conversational / emotional explorations
  for (const ambiguousTrigger of CONVERSATIONAL_AMBIGUITY_TRIGGERS) {
    if (ambiguousTrigger.test(cleaned)) {
      return null;
    }
  }

  // 8. Test against closed canonical read action patterns
  for (const { action, regex } of READ_PATTERNS) {
    if (regex.test(cleaned)) {
      if (!COMPANION_READ_ACTIONS.includes(action)) {
        return null;
      }

      try {
        let payload: Record<string, unknown> = {};
        if (action === "get_phase_patterns") {
          const targetPhase = extractTargetPhase(cleaned);
          payload = targetPhase ? { phase: targetPhase } : {};
        } else if (action === "get_cycle_history") {
          const subtype = detectCycleHistorySubtype(cleaned);
          payload = { subtype };
        } else if (action === "get_wellness_summary") {
          const subtype = detectWellnessSubtype(cleaned);
          const dateKey = extractMovementQueryDate(cleaned);
          payload = {
            subtype,
            ...(dateKey ? { dateKey } : {}),
          };
        } else if (action === "get_move_recommendations") {
          const category = detectMoveCategory(cleaned);
          const durationMinutes = detectRequestedDurationMinutes(cleaned);
          const symptom = detectSpecificSymptom(cleaned);
          payload = {
            ...(category ? { category } : {}),
            ...(durationMinutes ? { durationMinutes } : {}),
            ...(symptom ? { symptom } : {}),
          };
        }
        const proposal = createCompanionActionProposal(action, payload);
        const validation = validateCompanionActionProposal(proposal);
        if (validation.success && validation.data.requiresConfirmation === false) {
          return proposal;
        }
      } catch {
        return null;
      }
    }
  }

  // 9. Safe Deterministic Fallback for Exercise / Movement Recommendation Requests
  // Prevents unmatched natural-language movement requests from silently falling through to Gemini and hallucinating activities.
  if (isMovementRecommendationRequest(cleaned)) {
    try {
      const category = detectMoveCategory(cleaned);
      const durationMinutes = detectRequestedDurationMinutes(cleaned);
      const symptom = detectSpecificSymptom(cleaned);
      const payload: Record<string, unknown> = {
        ...(category ? { category } : {}),
        ...(durationMinutes ? { durationMinutes } : {}),
        ...(symptom ? { symptom } : {}),
      };
      const proposal = createCompanionActionProposal("get_move_recommendations", payload);
      const validation = validateCompanionActionProposal(proposal);
      if (validation.success && validation.data.requiresConfirmation === false) {
        return proposal;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Detects whether a request is seeking movement / exercise / stretch recommendations
 * that might not have matched the strict canonical regex patterns, preventing silent fallthrough to Gemini.
 */
export function isMovementRecommendationRequest(cleaned: string): boolean {
  // 1. Must contain a movement noun
  if (
    !/\b(?:exercise|exercises|workout|workouts|stretch|stretches|stretching|movement|movements|mobility|yoga|pilates|flow|flows)\b/i.test(
      cleaned,
    )
  ) {
    return false;
  }

  // 2. Must NOT touch food/nutrition, hydration, or cycle phase/dates
  if (
    /\b(?:eat|eating|food|meal|recipe|recipes|breakfast|lunch|dinner|snack|cook|cooking|nutrition|calories?|protein|water|hydration|period\s+(?:start|end)|last\s+period|next\s+period|cycle\s+phase|phase\s+am\s+i)\b/i.test(
      cleaned,
    )
  ) {
    return false;
  }

  // 3. Must NOT be logging or recording past activities
  if (
    /^(?:please\s+)?(?:log|record|track|save|add)\b/i.test(cleaned) ||
    /\b(?:i\s+logged|i\s+tracked|i\s+did|i\s+completed|i\s+finished)\b/i.test(cleaned)
  ) {
    return false;
  }

  // 3b. Must NOT be inquiring about past or completed movement activities
  if (
    /\b(?:did\s+i\s+(?:do|log|track|complete|finish|exercise|work\s+out)|have\s+i\s+(?:done|logged|tracked|completed|finished|exercised|worked\s+out)|what\s+(?:movement|exercise|workout|activity|flow|stretch|yoga)\s+did\s+i\s+(?:do|log|track|complete|finish)|what\s+did\s+i\s+(?:complete|finish|do)\s+in\s+(?:move|move\s+&\s+flow)|which\s+(?:activity|movement|flow|stretch|workout)\s+did\s+i\s+(?:finish|complete|do)|how\s+much\s+(?:movement|exercise|workout|stretching|yoga)\s+(?:have|did)\s+i\s+(?:done|do)|how\s+many\s+minutes\s+(?:of\s+(?:movement|exercise|workout|stretching|yoga)\s+)?(?:did\s+i|have\s+i)|how\s+many\s+(?:movement|flow|workout|exercise)\s+sessions?\s+have\s+i\s+(?:done|completed)|completed\s+movement|movement\s+completed|completed\s+(?:flow|flows|activity|activities|workout|session|sessions))\b/i.test(
      cleaned,
    )
  ) {
    return false;
  }

  // 3c. Must NOT contain historical date indicators in exercise/movement contexts
  if (/\b(?:yesterday|\d{4}-\d{1,2}-\d{1,2})\b/i.test(cleaned)) {
    return false;
  }

  // 4. Must NOT be asking factual, definitional, or conversational explanation questions
  if (
    /^(?:what\s+is|what\s+are|what\s+does|why\s+do|why\s+does|why\s+is|why\s+are|why\s+people|why\s+am|how\s+come|tell\s+me\s+about|(?:can\s+you\s+)?explain|is\s+it|is\s+(?:exercise|yoga|stretching|movement))\b/i.test(
      cleaned,
    )
  ) {
    return false;
  }

  // 4b. Must NOT be statements of past personal actions
  if (
    /^(?:i\s+(?:walked|ran|did|exercised|stretched|worked\s+out|completed|finished|went))\b/i.test(
      cleaned,
    )
  ) {
    return false;
  }

  // 5. Must express recommendation, suggestion, routine, desire, or target-area intent
  const hasRecommendationIntent =
    /\b(?:recommend|recommendation|recommendations|suggest|suggestion|suggestions|routine|routines|ideas?|give|show|find|pick|choose|any|best|good|what|which|how|can|could|help|should\s+i|want\s+to|need\s+to|like\s+to|feel\s+like|gentle|daily|today|evening|morning|bedtime|quick|short|flow|session)\b/i.test(
      cleaned,
    );

  const isTargetAreaStretch =
    /\b(?:neck|shoulder|back|hip|spine|leg|ankle|chest|posture|full\s+body|core)\b/i.test(cleaned);

  return hasRecommendationIntent || isTargetAreaStretch;
}

// Alias for convenience
export const matchReadIntent = matchReadActionIntent;
