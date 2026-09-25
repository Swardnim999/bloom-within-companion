import { SYMPTOM_GROUPS } from "@/lib/symptom-catalog";
import { MOOD_KEYS } from "@/lib/mood-store";
import type { CompanionHistoryMessage } from "./provider";
import {
  analyzeIntent,
  type CompanionIntentResult,
  isFoodSafetyInquiry,
  NOURISH_KEYWORDS,
  NOURISH_REGEX,
} from "./intent";
import {
  type ActiveConversationContext,
  type ActiveConversationTopic,
  isContextActive,
} from "./conversation-context";

export type RelevantContextPlan = {
  // Intent Analysis Result
  intent: CompanionIntentResult;

  // Active conversational continuity context
  activeContext?: ActiveConversationContext | null;
  shiftedTopic?: ActiveConversationTopic | null;

  // Today's immediate check-in & state
  includeCycle: boolean;
  includeTodayMood: boolean;
  includeTodaySymptoms: boolean;
  includeTodayHydration: boolean;
  includeTodaySelfCare: boolean;
  includeNourish: boolean;

  // Historical context flags (gated by relevance)
  includeHistorical: boolean;
  includeHistoricalMood: boolean;
  includeHistoricalSymptoms: boolean;
  specificSymptomFilter: string[]; // e.g. ["headache"]
  includeHistoricalHydration: boolean;
  includeHistoricalWellness: boolean;
  includeHistoricalCycle: boolean;

  // For testing, inspection & transparency
  matchedTopics: string[];
};

const ALL_CATALOG_SYMPTOMS: string[] = SYMPTOM_GROUPS.flatMap((g) => g.items);

const GENERIC_SYMPTOM_KEYWORDS = [
  "symptom",
  "symptoms",
  "pain",
  "ache",
  "aching",
  "aches",
  "migraine",
  "headache",
  "cramp",
  "cramps",
  "bloat",
  "bloating",
  "nausea",
  "fatigue",
  "tired",
  "tiredness",
  "dizzy",
  "dizziness",
  "tender",
  "acne",
  "cravings",
  "hurt",
  "hurting",
  "physical",
];

const GENERIC_MOOD_KEYWORDS = [
  "mood",
  "moods",
  "feeling",
  "feel",
  "feels",
  "emotion",
  "emotional",
  "emotions",
  "sad",
  "happy",
  "anxious",
  "anxiety",
  "crying",
  "tearful",
  "down",
  "overwhelmed",
  "mental",
  "heart",
  "spirit",
];

const HYDRATION_KEYWORDS = [
  "water",
  "hydrate",
  "hydration",
  "drink",
  "drinking",
  "glasses",
  "glass",
  "fluid",
  "fluids",
  "thirst",
  "thirsty",
  "intake",
];

const WELLNESS_KEYWORDS = [
  "wellness",
  "self-care",
  "self care",
  "rest",
  "restful",
  "routine",
  "bath",
  "walk",
  "walking",
  "movement",
  "stretch",
  "stretching",
  "breath",
  "breathing",
  "outdoor",
  "outdoors",
  "habit",
  "habits",
  "care",
];

const CYCLE_KEYWORDS = [
  "cycle",
  "period",
  "periods",
  "phase",
  "fertile",
  "fertility",
  "ovulation",
  "ovulating",
  "flow",
  "bleed",
  "bleeding",
  "follicular",
  "luteal",
  "menstrual",
  "menstruation",
  "pms",
  "next period",
  "cycle day",
];

const HISTORICAL_INTENT_KEYWORDS = [
  "often",
  "recently",
  "lately",
  "past",
  "history",
  "trend",
  "trends",
  "pattern",
  "patterns",
  "week",
  "weeks",
  "month",
  "months",
  "last few",
  "frequently",
  "frequent",
  "usual",
  "usually",
  "always",
  "recurring",
  "how have i",
  "have my",
  "has my",
  "how many times",
  "did i log",
  "what did i log",
  "what have i logged",
  "before",
  "average",
  "streak",
  "count",
];

/**
 * Deterministically analyzes user message and recent conversation turns
 * to extract intent, select relevant context facets, and suppress irrelevant ones.
 */
export function analyzeRelevance(
  message: string,
  history: CompanionHistoryMessage[] = [],
  activeContext?: ActiveConversationContext | null,
): RelevantContextPlan {
  const currentLower = message.toLowerCase();

  // 1. Run deterministic intent analysis with activeContext
  const intent = analyzeIntent(message, history, activeContext);

  // 2. Check Historical Intent from keywords, activeContext pattern topic, or intent result
  const hasHistoricalIntent =
    intent.primaryIntent === "historical_pattern_question" ||
    intent.secondaryIntents.includes("historical_pattern_question") ||
    HISTORICAL_INTENT_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    (isContextActive(activeContext ?? null) &&
      activeContext?.topic === "pattern" &&
      !intent.shiftedTopic);

  // 3. Collect specific symptom filter
  let specificSymptomFilter =
    intent.mentionedSymptoms.length > 0
      ? [...intent.mentionedSymptoms]
      : ALL_CATALOG_SYMPTOMS.filter((symptom) => currentLower.includes(symptom));

  if (
    specificSymptomFilter.length === 0 &&
    isContextActive(activeContext ?? null) &&
    activeContext?.topSymptom &&
    !intent.shiftedTopic
  ) {
    specificSymptomFilter = [activeContext.topSymptom.toLowerCase()];
  }

  const hasSymptomTopic =
    intent.mentionedTopics.includes("symptoms") ||
    specificSymptomFilter.length > 0 ||
    GENERIC_SYMPTOM_KEYWORDS.some((kw) => currentLower.includes(kw));

  // 4. Check Mood Topic
  const hasMoodTopic =
    intent.mentionedTopics.includes("mood") ||
    (MOOD_KEYS as readonly string[]).some((m) => currentLower.includes(m)) ||
    GENERIC_MOOD_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    (isContextActive(activeContext ?? null) &&
      Boolean(activeContext?.topMood) &&
      !intent.shiftedTopic);

  // 5. Check Hydration Topic
  const hasHydrationTopic =
    intent.mentionedTopics.includes("hydration") ||
    HYDRATION_KEYWORDS.some((kw) => currentLower.includes(kw));

  // 6. Check Wellness Topic
  const hasWellnessTopic =
    intent.mentionedTopics.includes("wellness") ||
    WELLNESS_KEYWORDS.some((kw) => currentLower.includes(kw));

  // 7. Check Cycle Topic
  const hasCycleTopic =
    intent.mentionedTopics.includes("cycle") ||
    CYCLE_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    /\bday\s+\d+\b/.test(currentLower) ||
    (isContextActive(activeContext ?? null) &&
      Boolean(activeContext?.phase || activeContext?.cycleDay) &&
      !intent.shiftedTopic);

  // 8. Check Nourish / Meal Topic
  const hasFoodSafety =
    isFoodSafetyInquiry(currentLower) || intent.mentionedTopics.includes("food_safety");
  const hasNourishTopic =
    intent.mentionedTopics.includes("nourish") ||
    hasFoodSafety ||
    NOURISH_REGEX.test(currentLower) ||
    (isContextActive(activeContext ?? null) &&
      activeContext?.topic === "nourish" &&
      !intent.shiftedTopic);

  // Synchronize matched topics
  const matchedTopics: string[] = [];
  if (hasHistoricalIntent) matchedTopics.push("historical");
  if (hasSymptomTopic) matchedTopics.push("symptoms");
  if (hasMoodTopic) matchedTopics.push("mood");
  if (hasHydrationTopic) matchedTopics.push("hydration");
  if (hasWellnessTopic) matchedTopics.push("wellness");
  if (hasCycleTopic) matchedTopics.push("cycle");
  if (hasNourishTopic) matchedTopics.push("nourish");
  if (hasFoodSafety) matchedTopics.push("food_safety");
  if (intent.mentionedTopics.includes("pattern")) matchedTopics.push("pattern");

  // Determine Historical Inclusion
  const includeHistorical = hasHistoricalIntent;
  let includeHistoricalMood = false;
  let includeHistoricalSymptoms = false;
  let includeHistoricalHydration = false;
  let includeHistoricalWellness = false;
  let includeHistoricalCycle = false;

  if (includeHistorical) {
    if (hasSymptomTopic) includeHistoricalSymptoms = true;
    if (hasMoodTopic) includeHistoricalMood = true;
    if (hasHydrationTopic) includeHistoricalHydration = true;
    if (hasWellnessTopic) includeHistoricalWellness = true;
    if (hasCycleTopic) includeHistoricalCycle = true;

    // Fallback: If user asked "what are my recent patterns?" generally without domain:
    if (
      !hasSymptomTopic &&
      !hasMoodTopic &&
      !hasHydrationTopic &&
      !hasWellnessTopic &&
      !hasCycleTopic
    ) {
      includeHistoricalMood = true;
      includeHistoricalSymptoms = true;
      includeHistoricalCycle = true;
    }
  }

  // Over-personalization prevention:
  // For casual greetings without health topics or privacy queries,
  // suppress unprompted cycle and personal check-in dumps.
  const isCasualGreeting =
    intent.primaryIntent === "casual_conversation" && intent.mentionedTopics.length === 0;

  const isPrivacyQuery = intent.primaryIntent === "privacy_question";

  if (isCasualGreeting || isPrivacyQuery) {
    return {
      intent,
      activeContext,
      shiftedTopic: intent.shiftedTopic ?? null,
      includeCycle: false,
      includeTodayMood: false,
      includeTodaySymptoms: false,
      includeTodayHydration: false,
      includeTodaySelfCare: false,
      includeNourish: false,

      includeHistorical: false,
      includeHistoricalMood: false,
      includeHistoricalSymptoms: false,
      specificSymptomFilter: [],
      includeHistoricalHydration: false,
      includeHistoricalWellness: false,
      includeHistoricalCycle: false,

      matchedTopics,
    };
  }

  const isSpecificDomainQuery =
    (hasSymptomTopic || hasHydrationTopic || hasHistoricalIntent || hasNourishTopic) &&
    !hasCycleTopic;

  const isGeneralSupportQuery =
    intent.primaryIntent === "emotional_support" || intent.primaryIntent === "reflection";

  const includeCycle = hasCycleTopic || (!isSpecificDomainQuery && isGeneralSupportQuery);

  return {
    intent,
    activeContext,
    shiftedTopic: intent.shiftedTopic ?? null,
    includeCycle,
    includeTodayMood: hasMoodTopic || (!isSpecificDomainQuery && isGeneralSupportQuery),
    includeTodaySymptoms: hasSymptomTopic || (!isSpecificDomainQuery && isGeneralSupportQuery),
    includeTodayHydration:
      hasHydrationTopic || (!isSpecificDomainQuery && !hasSymptomTopic && !hasMoodTopic),
    includeTodaySelfCare: hasWellnessTopic || (!isSpecificDomainQuery && isGeneralSupportQuery),
    includeNourish: hasNourishTopic,

    includeHistorical,
    includeHistoricalMood,
    includeHistoricalSymptoms,
    specificSymptomFilter,
    includeHistoricalHydration,
    includeHistoricalWellness,
    includeHistoricalCycle,

    matchedTopics,
  };
}
