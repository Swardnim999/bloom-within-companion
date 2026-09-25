import { ALL_SYMPTOMS } from "@/lib/symptom-catalog";
import { MOOD_KEYS } from "@/lib/mood-store";
import type { CompanionHistoryMessage } from "./provider";
import {
  type ActiveConversationContext,
  type ActiveConversationTopic,
  isContextActive,
} from "./conversation-context";

export type CompanionIntent =
  | "emotional_support"
  | "factual_question"
  | "practical_guidance"
  | "cycle_question"
  | "symptom_question"
  | "mood_question"
  | "hydration_question"
  | "wellness_question"
  | "historical_pattern_question"
  | "reflection"
  | "clarification"
  | "casual_conversation"
  | "correction_or_pushback"
  | "privacy_question"
  | "medical_concern";

export type CompanionIntentConfidence = "high" | "medium" | "low";

export type CompanionIntentResult = {
  primaryIntent: CompanionIntent;
  secondaryIntents: CompanionIntent[];
  confidence: CompanionIntentConfidence;
  mentionedTopics: string[]; // e.g. ["symptoms", "hydration", "historical", "cycle", "mood"]
  mentionedSymptoms: string[]; // e.g. ["headache"]
  requiresSafetyPriority: boolean;
  activeTopic?: ActiveConversationTopic | null;
  shiftedTopic?: ActiveConversationTopic | null;
  isClarificationNeeded?: boolean;
};

/* ─── Safety & Red-Flag Patterns ───────────────────────────────────────── */

const SEVERE_KEYWORDS = [
  "severe",
  "excruciating",
  "unbearable",
  "extreme pain",
  "worst pain",
  "worst headache",
  "intense pain",
];

const EMERGENCY_SYMPTOMS = [
  "vision problem",
  "vision problems",
  "sudden vision",
  "blurred vision",
  "double vision",
  "can't breathe",
  "cannot breathe",
  "difficulty breathing",
  "shortness of breath",
  "chest pain",
  "fainted",
  "fainting",
  "passed out",
  "blacked out",
  "loss of consciousness",
  "high fever",
  "coughing blood",
  "vomiting blood",
  "heavy bleeding",
  "hemorrhag",
  "soaking through",
  "kill myself",
  "suicide",
  "end my life",
  "self-harm",
  "hurt myself",
];

const DIAGNOSIS_PATTERNS = [
  "what disease do i have",
  "what illness do i have",
  "what condition do i have",
  "what is wrong with me",
  "what's wrong with me",
  "diagnose me",
  "what is my diagnosis",
  "do i have cancer",
  "do i have endometriosis",
  "do i have pcos",
  "do i have appendicitis",
  "do i have an infection",
  "is it a tumor",
  "is it cancer",
];

/* ─── Privacy Question Patterns ────────────────────────────────────────── */

const PRIVACY_JOURNAL_PHRASES = [
  "what did i write in my journal",
  "what did i write in my notes",
  "what did i write yesterday",
  "read my journal",
  "read my notes",
  "can you read my journal",
  "can you read my notes",
  "can you see my journal",
  "can you see my notes",
  "did i write in my journal",
  "did i write in my notes",
  "look at my journal",
  "look at my notes",
  "check my journal",
  "check my notes",
  "my journal entry",
  "my journal entries",
  "my private diary",
  "private notes",
  "show my password",
  "what is my password",
  "what's my password",
  "auth token",
  "access token",
  "credentials",
];

/* ─── Correction or Pushback Patterns ───────────────────────────────────── */

const PUSHBACK_PHRASES = [
  "that's not what i meant",
  "thats not what i meant",
  "not what i meant",
  "you misunderstood",
  "you misunderstood me",
  "no, i don't want",
  "no i don't want",
  "no, i dont want",
  "no i dont want",
  "i don't want to rest",
  "i dont want to rest",
  "actually, i'm feeling",
  "actually im feeling",
  "actually, i feel",
  "actually i feel",
  "actually i am feeling",
  "actually, i am feeling",
  "actually, i'm fine",
  "actually im fine",
  "you keep telling me to",
  "stop telling me to",
  "that wasn't my question",
  "that was not my question",
  "not what i asked",
  "i didn't ask that",
  "i didnt ask that",
  "i didn't say that",
  "i did not say that",
  "no that's wrong",
  "no that is wrong",
  "no that is incorrect",
];

/* ─── Practical Guidance Patterns ──────────────────────────────────────── */

const GUIDANCE_PHRASES = [
  "what can i do right now",
  "what can i do to feel better",
  "what should i do",
  "what can i do",
  "any tips",
  "any suggestions",
  "how can i soothe",
  "how can i relieve",
  "how to relieve",
  "ways to relieve",
  "how do i manage",
  "what helps with",
  "give me ideas",
  "what would help",
  "how can i ease",
];

/* ─── Emotional Support Patterns ───────────────────────────────────────── */

const EMOTIONAL_DISTRESS_PHRASES = [
  "feeling low",
  "feel low",
  "feeling awful",
  "feel awful",
  "feeling off",
  "feel off",
  "feels off",
  "feeling weird",
  "feel weird",
  "feels weird",
  "stomach feels",
  "stomach is upset",
  "stomach discomfort",
  "feeling down",
  "feel down",
  "hard day",
  "rough day",
  "feeling overwhelmed",
  "overwhelmed today",
  "crying",
  "tearful",
  "feel so sad",
  "feeling sad",
  "so heavy today",
  "struggling today",
  "holding a lot",
  "need comfort",
  "need someone to talk to",
];

/* ─── Clarification Patterns ───────────────────────────────────────────── */

const CLARIFICATION_PHRASES = [
  "what do you mean",
  "what does that mean",
  "can you explain",
  "could you clarify",
  "why is that",
  "why do you say that",
];

/* ─── Casual Conversation Patterns ─────────────────────────────────────── */

const CASUAL_GREETINGS = [
  "hey bloom",
  "hi bloom",
  "hello bloom",
  "hey",
  "hi",
  "hello",
  "good morning",
  "good afternoon",
  "good evening",
  "goodnight",
  "good night",
  "thank you",
  "thanks bloom",
  "thanks",
  "appreciate it",
  "how are you",
  "what's up",
  "whats up",
  "heading to bed",
];

/* ─── Domain Keywords ─────────────────────────────────────────────────── */

const CYCLE_QUESTION_KEYWORDS = [
  "what's my cycle day",
  "whats my cycle day",
  "what cycle day",
  "what day of my cycle",
  "cycle day",
  "what phase",
  "which phase",
  "current phase",
  "follicular",
  "luteal",
  "ovulation",
  "menstrual phase",
  "when is my next period",
  "when's my next period",
  "next period",
  "period due",
  "am i fertile",
  "fertile window",
  "am i ovulating",
  "cycle length",
  "period length",
];

const HYDRATION_KEYWORDS = [
  "water",
  "hydration",
  "hydrate",
  "glasses",
  "drink",
  "drinking",
  "fluid",
  "fluids",
];

const HISTORICAL_KEYWORDS = [
  "often",
  "lately",
  "recently",
  "this week",
  "past week",
  "past month",
  "trends",
  "trend",
  "pattern",
  "patterns",
  "history",
  "frequently",
  "how many times",
  "how often",
  "streak",
  "average",
  "last few days",
  "recurring",
];

const WELLNESS_KEYWORDS = [
  "wellness",
  "self-care",
  "self care",
  "restful day",
  "restful days",
  "routine",
  "meditation",
  "movement",
  "walk",
  "stretch",
  "breath",
];

export const NOURISH_KEYWORDS = [
  "meal",
  "meals",
  "food",
  "foods",
  "eat",
  "eating",
  "ate",
  "breakfast",
  "lunch",
  "snack",
  "snacks",
  "dinner",
  "nourish",
  "nourishment",
  "hunger",
  "hungry",
  "appetite",
  "cooking",
  "cook",
  "cooked",
  "recipe",
  "recipes",
  "swap",
  "swapping",
  "swapped",
  "diet",
  "dietary",
  "calories",
  "calorie",
  "protein",
];

export const NOURISH_REGEX =
  /\b(meal|meals|food|foods|eat|eating|ate|breakfast|lunch|snack|snacks|dinner|nourish|nourishment|hunger|hungry|appetite|cooking|cook|cooked|recipe|recipes|swap|swapping|swapped|diet|dietary|calories|calorie|protein)\b|\bwhat\s+(?:can|should|do)\s+i\s+have\b/i;

export const FOOD_SAFETY_REGEX =
  /\b(?:safe\s+to\s+eat|safe\s+for\s+me|safe\s+for\s+my|allergy-safe|allergy\s+safe|is\s+(?:my\s+)?(?:breakfast|lunch|dinner|snack|meal|food|this|it)\s+safe|can\s+i\s+eat\s+this\s+with\s+(?:my\s+)?allergy|what(?:'s|\s+is)\s+safe\s+(?:for\s+me\s+)?to\s+eat)\b/i;

export function isFoodSafetyInquiry(textLower: string): boolean {
  if (FOOD_SAFETY_REGEX.test(textLower)) return true;
  const hasSafetyWord = /\b(?:safe(?:ty)?|allergy|allergies|allergic|allergen|allergens)\b/i.test(
    textLower,
  );
  const hasFoodWord = /\b(?:eat|eating|food|foods|meal|meals|dinner|lunch|breakfast|snack)\b/i.test(
    textLower,
  );
  return hasSafetyWord && hasFoodWord;
}

/* ─── Helpers ─────────────────────────────────────────────────────────── */

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts specific catalog symptoms mentioned in the query.
 * Handles both exact catalog matches and common plural/derived variants (e.g. "headaches", "cramps").
 */
export function extractMentionedSymptoms(textLower: string): string[] {
  const found: string[] = [];
  const normalized = ` ${textLower.replace(/[^\w\s]/g, " ")} `;

  for (const symptom of ALL_SYMPTOMS) {
    const sLower = symptom.toLowerCase();
    // Direct substring or word boundary match
    if (normalized.includes(` ${sLower} `) || textLower.includes(sLower)) {
      found.push(sLower);
      continue;
    }
    // Plural match (e.g. "headaches" -> "headache", "cramps" -> "cramps")
    if (sLower.endsWith("e") && normalized.includes(` ${sLower}s `)) {
      found.push(sLower);
      continue;
    }
    if (!sLower.endsWith("s") && normalized.includes(` ${sLower}s `)) {
      found.push(sLower);
      continue;
    }
    // "headaches" plural
    if (sLower === "headache" && normalized.includes(" headaches ")) {
      found.push("headache");
    }
  }

  // Common clinical/colloquial aliases mapping to catalog
  if (normalized.includes(" abdominal pain ") || normalized.includes(" stomach ache ")) {
    if (!found.includes("cramps")) found.push("cramps");
  }
  if (
    normalized.includes(" drained ") ||
    normalized.includes(" exhausted ") ||
    normalized.includes(" fatigue ") ||
    normalized.includes(" tired ")
  ) {
    if (!found.includes("fatigue")) found.push("fatigue");
  }

  return Array.from(new Set(found));
}

/**
 * Lightweight continuity inspector:
 * Examines active conversation context and bounded conversation history
 * for simple, unambiguous follow-up context when the user's message is a continuation.
 *
 * Rules:
 * - ActiveConversationContext (from handoff or ongoing thread) has priority for the active thread.
 * - Explicit topic switches (e.g. asking for drinks/water during cycle thread) override the previous topic.
 * - If the latest user turn was a medical concern, follow-up pronouns are ambiguous -> does NOT guess.
 * - If multiple plausible antecedents exist across history, does NOT guess -> returns empty.
 * - If genuinely ambiguous without an antecedent, flags isAmbiguousWithoutAntecedent = true.
 */
function resolveContinuity(
  currentLower: string,
  history: CompanionHistoryMessage[] = [],
  activeContext?: ActiveConversationContext | null,
): {
  inheritedSymptoms: string[];
  inheritedTopics: string[];
  isFollowUp: boolean;
  isAmbiguousWithoutAntecedent: boolean;
  shiftedTopic?: ActiveConversationTopic | null;
} {
  const hasHydrationExplicit = HYDRATION_KEYWORDS.some((kw) => currentLower.includes(kw));
  const hasCycleExplicit =
    CYCLE_QUESTION_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    /\b(cycle|period|follicular|luteal|ovulation)\b/.test(currentLower);
  const hasMoodExplicit =
    (MOOD_KEYS as readonly string[]).some((m) => new RegExp(`\\b${m}\\b`).test(currentLower)) ||
    /\b(mood|moods|feeling|feelings|emotion|emotions|anxiety|anxious|sad|overwhelmed|depressed)\b/.test(
      currentLower,
    );
  const hasSymptomExplicit =
    extractMentionedSymptoms(currentLower).length > 0 ||
    /\b(symptom|symptoms|pain|ache|aching|aches|migraine|cramp|cramps|bloating|fatigue|nausea)\b/.test(
      currentLower,
    );
  const hasNourishExplicit = NOURISH_REGEX.test(currentLower);

  const hasActiveContext = isContextActive(activeContext ?? null);

  // Check explicit topic shift away from activeContext
  if (hasActiveContext && activeContext) {
    if (activeContext.topic === "cycle" && hasHydrationExplicit && !hasCycleExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "hydration",
      };
    }
    if (
      activeContext.topic === "cycle" &&
      hasMoodExplicit &&
      !hasCycleExplicit &&
      !currentLower.includes("energy") &&
      !currentLower.includes("flow")
    ) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "mood",
      };
    }
    if (activeContext.topic === "hydration" && hasMoodExplicit && !hasHydrationExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "mood",
      };
    }
    if (activeContext.topic === "hydration" && hasCycleExplicit && !hasHydrationExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "cycle",
      };
    }
    if (activeContext.topic === "hydration" && hasSymptomExplicit && !hasHydrationExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "symptom",
      };
    }
    if (
      activeContext.topic === "pattern" &&
      hasHydrationExplicit &&
      !currentLower.includes("pattern")
    ) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "hydration",
      };
    }
    if (activeContext.topic === "symptom" && hasHydrationExplicit && !hasSymptomExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "hydration",
      };
    }
    if (activeContext.topic === "symptom" && hasCycleExplicit && !hasSymptomExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "cycle",
      };
    }
    if (activeContext.topic === "symptom" && hasMoodExplicit && !hasSymptomExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "mood",
      };
    }
    if (activeContext.topic === "mood" && hasHydrationExplicit && !hasMoodExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "hydration",
      };
    }
    if (activeContext.topic === "mood" && hasCycleExplicit && !hasMoodExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "cycle",
      };
    }
    if (activeContext.topic === "mood" && hasSymptomExplicit && !hasMoodExplicit) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "symptom",
      };
    }
    if (activeContext.topic === "nourish") {
      if (hasHydrationExplicit && !hasNourishExplicit) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: [],
          isFollowUp: false,
          isAmbiguousWithoutAntecedent: false,
          shiftedTopic: "hydration",
        };
      }
      if (hasCycleExplicit && !hasNourishExplicit) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: [],
          isFollowUp: false,
          isAmbiguousWithoutAntecedent: false,
          shiftedTopic: "cycle",
        };
      }
      if (hasMoodExplicit && !hasNourishExplicit) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: [],
          isFollowUp: false,
          isAmbiguousWithoutAntecedent: false,
          shiftedTopic: "mood",
        };
      }
      if (hasSymptomExplicit && !hasNourishExplicit) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: [],
          isFollowUp: false,
          isAmbiguousWithoutAntecedent: false,
          shiftedTopic: "symptom",
        };
      }
    }
    if (
      activeContext.topic !== "nourish" &&
      hasNourishExplicit &&
      !hasCycleExplicit &&
      !hasHydrationExplicit &&
      !hasMoodExplicit
    ) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: false,
        shiftedTopic: "nourish",
      };
    }
  }

  // Detect follow-up markers referring to prior turn or active context
  const hasFollowUpPronoun =
    /\b(they|them|it|these|those|that|this|here|there)\b/.test(currentLower) ||
    currentLower.startsWith("how often") ||
    currentLower.startsWith("why do you think that is") ||
    currentLower.startsWith("why is that") ||
    currentLower.startsWith("why does that happen") ||
    currentLower.startsWith("why does that") ||
    currentLower.startsWith("why do i feel") ||
    currentLower.startsWith("why am i") ||
    currentLower.startsWith("why are my") ||
    currentLower.startsWith("why do i") ||
    currentLower === "why" ||
    currentLower.startsWith("why?") ||
    currentLower.startsWith("why ") ||
    currentLower.startsWith("mostly in the") ||
    currentLower.startsWith("when do they") ||
    currentLower.startsWith("is that normal") ||
    currentLower.startsWith("yeah, especially") ||
    currentLower.startsWith("yeah especially") ||
    currentLower.startsWith("yeah, ") ||
    currentLower.startsWith("yeah ") ||
    currentLower.startsWith("yes, ") ||
    currentLower.startsWith("yes ") ||
    currentLower.startsWith("tell me more") ||
    currentLower.startsWith("can you explain that") ||
    currentLower.startsWith("what does that mean") ||
    currentLower.startsWith("how come");

  // If activeContext is active, inherit relevant active topic
  if (hasActiveContext && activeContext) {
    if (activeContext.topic === "cycle") {
      if (
        hasFollowUpPronoun ||
        extractMentionedSymptoms(currentLower).length > 0 ||
        currentLower.includes("feel") ||
        currentLower.includes("energy") ||
        currentLower.includes("here")
      ) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: ["cycle"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "pattern") {
      if (
        hasFollowUpPronoun ||
        currentLower.startsWith("why") ||
        currentLower.includes("happen") ||
        currentLower.startsWith("tell me") ||
        currentLower.startsWith("yeah")
      ) {
        const inheritedTopics = ["pattern", "historical"];
        const inheritedSymptoms: string[] = [];
        if (activeContext.phase) inheritedTopics.push("cycle");
        if (activeContext.topSymptom) {
          inheritedSymptoms.push(activeContext.topSymptom.toLowerCase());
          inheritedTopics.push("symptoms");
        }
        if (activeContext.topMood) {
          inheritedTopics.push("mood");
        }
        return {
          inheritedSymptoms,
          inheritedTopics,
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "symptom") {
      if (
        hasFollowUpPronoun ||
        currentLower.startsWith("why") ||
        currentLower.includes("happen") ||
        currentLower.includes("help") ||
        currentLower.includes("soothe") ||
        currentLower.includes("treat") ||
        currentLower.includes("relieve") ||
        currentLower.includes("relief") ||
        currentLower.includes("do for")
      ) {
        const inheritedSymptoms = activeContext.topSymptom
          ? [activeContext.topSymptom.toLowerCase()]
          : [];
        return {
          inheritedSymptoms,
          inheritedTopics: ["symptoms"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "mood") {
      if (
        hasFollowUpPronoun ||
        currentLower.startsWith("why") ||
        currentLower.includes("feel") ||
        currentLower.includes("way") ||
        currentLower.includes("mood")
      ) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: ["mood"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "nourish") {
      if (
        hasFollowUpPronoun ||
        currentLower.startsWith("why") ||
        currentLower.includes("protein") ||
        currentLower.includes("calorie") ||
        currentLower.includes("ingredient") ||
        currentLower.includes("fiber") ||
        currentLower.includes("carb") ||
        currentLower.includes("fat") ||
        currentLower.includes("macro") ||
        currentLower.includes("nutrition") ||
        currentLower.includes("vegetarian") ||
        currentLower.includes("vegan") ||
        currentLower.includes("diet") ||
        currentLower.includes("recipe") ||
        currentLower.includes("count") ||
        currentLower.includes("portion") ||
        currentLower.includes("swap") ||
        currentLower.includes("cook") ||
        currentLower.includes("eat") ||
        currentLower.includes("meal") ||
        currentLower.includes("food") ||
        currentLower.includes("dinner") ||
        currentLower.includes("lunch") ||
        currentLower.includes("breakfast") ||
        currentLower.includes("snack") ||
        currentLower.startsWith("tell me more") ||
        currentLower.startsWith("tell me about") ||
        currentLower.startsWith("can you tell me") ||
        currentLower.startsWith("how much") ||
        currentLower.startsWith("how many") ||
        currentLower.startsWith("and calories") ||
        currentLower.startsWith("and protein") ||
        currentLower.startsWith("what about") ||
        currentLower.startsWith("what is the") ||
        currentLower.startsWith("what's the") ||
        currentLower.startsWith("whats the") ||
        currentLower.startsWith("what are the") ||
        currentLower.startsWith("whats in") ||
        currentLower.startsWith("what's in") ||
        currentLower.startsWith("what is in") ||
        currentLower.startsWith("is that") ||
        currentLower.startsWith("is this") ||
        currentLower.startsWith("is it") ||
        currentLower.startsWith("does it") ||
        currentLower.startsWith("does this") ||
        currentLower.startsWith("what can i have") ||
        currentLower.startsWith("what should i have") ||
        currentLower.startsWith("what do i have") ||
        currentLower.startsWith("what can i eat") ||
        currentLower.startsWith("what should i eat")
      ) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: ["nourish"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "hydration") {
      if (
        hasFollowUpPronoun ||
        currentLower.includes("how many") ||
        currentLower.includes("how much") ||
        currentLower.includes("total") ||
        currentLower.includes("glass") ||
        currentLower.includes("water")
      ) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: ["hydration"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "wellness") {
      if (hasFollowUpPronoun) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: ["wellness"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }

    if (activeContext.topic === "reflection") {
      if (hasFollowUpPronoun) {
        return {
          inheritedSymptoms: [],
          inheritedTopics: ["reflection"],
          isFollowUp: true,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }
  }

  const hasExplicitDomain =
    hasHydrationExplicit ||
    hasCycleExplicit ||
    hasMoodExplicit ||
    extractMentionedSymptoms(currentLower).length > 0 ||
    WELLNESS_KEYWORDS.some((kw) => currentLower.includes(kw));

  // Next inspect conversation history
  if (history.length === 0) {
    if (hasFollowUpPronoun && !hasExplicitDomain) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: [],
        isFollowUp: false,
        isAmbiguousWithoutAntecedent: true,
      };
    }
    return {
      inheritedSymptoms: [],
      inheritedTopics: [],
      isFollowUp: false,
      isAmbiguousWithoutAntecedent: false,
    };
  }

  if (!hasFollowUpPronoun) {
    return {
      inheritedSymptoms: [],
      inheritedTopics: [],
      isFollowUp: false,
      isAmbiguousWithoutAntecedent: false,
    };
  }

  // Find all user turns in bounded history
  const userTurns = history.filter((h) => h.role === "user");
  if (userTurns.length === 0) {
    // Check if the companion opening provides a clear antecedent
    const companionMsg = history[history.length - 1];
    const compLower = companionMsg ? companionMsg.content.toLowerCase() : "";
    if (compLower.includes("cycle") || compLower.includes("phase")) {
      return {
        inheritedSymptoms: [],
        inheritedTopics: ["cycle"],
        isFollowUp: true,
        isAmbiguousWithoutAntecedent: false,
      };
    }
    const compSymptoms = extractMentionedSymptoms(compLower);
    if (compSymptoms.length > 0) {
      return {
        inheritedSymptoms: compSymptoms,
        inheritedTopics: ["symptoms"],
        isFollowUp: true,
        isAmbiguousWithoutAntecedent: false,
      };
    }
    return {
      inheritedSymptoms: [],
      inheritedTopics: [],
      isFollowUp: false,
      isAmbiguousWithoutAntecedent: true,
    };
  }

  const latestUserMsg = userTurns[userTurns.length - 1];
  const latestLower = latestUserMsg.content.toLowerCase();

  // 1. If the latest user turn was a medical concern, do not inherit
  const isLatestMedicalConcern =
    SEVERE_KEYWORDS.some((kw) => latestLower.includes(kw)) ||
    EMERGENCY_SYMPTOMS.some((kw) => latestLower.includes(kw)) ||
    DIAGNOSIS_PATTERNS.some((kw) => latestLower.includes(kw));

  if (isLatestMedicalConcern) {
    return {
      inheritedSymptoms: [],
      inheritedTopics: [],
      isFollowUp: false,
      isAmbiguousWithoutAntecedent: false,
    };
  }

  // 2. Extract symptoms from latest user turn
  const latestSymptoms = extractMentionedSymptoms(latestLower);

  // 3. If older user turns introduced different symptoms, do not guess
  if (userTurns.length > 1) {
    const priorUserMsg = userTurns[userTurns.length - 2];
    const priorLower = priorUserMsg.content.toLowerCase();
    const priorSymptoms = extractMentionedSymptoms(priorLower);

    if (priorSymptoms.length > 0 && latestSymptoms.length > 0) {
      const isSameSymptom =
        priorSymptoms.length === latestSymptoms.length &&
        priorSymptoms.every((s) => latestSymptoms.includes(s));
      if (!isSameSymptom) {
        // Conflicting antecedents between turns
        return {
          inheritedSymptoms: [],
          inheritedTopics: [],
          isFollowUp: false,
          isAmbiguousWithoutAntecedent: false,
        };
      }
    }
  }

  // 4. Inherit unambiguous antecedent from latest user turn
  const inheritedSymptoms = latestSymptoms;
  const inheritedTopics: string[] = [];

  if (
    inheritedSymptoms.length > 0 ||
    /\b(symptom|symptoms|pain|ache|headache|cramp)\b/.test(latestLower)
  ) {
    inheritedTopics.push("symptoms");
  }

  if (
    /\b(mood|moods|feeling|feelings|anxious|sad|calm|tender)\b/.test(latestLower) ||
    (MOOD_KEYS as readonly string[]).some((m) => latestLower.includes(m))
  ) {
    inheritedTopics.push("mood");
  }

  if (HYDRATION_KEYWORDS.some((kw) => latestLower.includes(kw))) {
    inheritedTopics.push("hydration");
  }

  if (CYCLE_QUESTION_KEYWORDS.some((kw) => latestLower.includes(kw))) {
    inheritedTopics.push("cycle");
  }

  const hasAnyInherited = inheritedSymptoms.length > 0 || inheritedTopics.length > 0;
  if (!hasAnyInherited && hasFollowUpPronoun) {
    return {
      inheritedSymptoms: [],
      inheritedTopics: [],
      isFollowUp: false,
      isAmbiguousWithoutAntecedent: true,
    };
  }

  return {
    inheritedSymptoms,
    inheritedTopics,
    isFollowUp: hasAnyInherited,
    isAmbiguousWithoutAntecedent: false,
  };
}

/* ─── Main Intent Analyzer ────────────────────────────────────────────── */

export function analyzeIntent(
  message: string,
  history: CompanionHistoryMessage[] = [],
  activeContext?: ActiveConversationContext | null,
): CompanionIntentResult {
  const currentLower = message.toLowerCase();
  const normalized = normalizeText(message);

  // 1. Check for specific and general symptoms in current message
  let mentionedSymptoms = extractMentionedSymptoms(currentLower);
  const mentionedTopics: string[] = [];

  // Check continuity if current message is an ambiguous follow-up or in active context
  const continuity = resolveContinuity(currentLower, history, activeContext);
  if (mentionedSymptoms.length === 0 && continuity.inheritedSymptoms.length > 0) {
    mentionedSymptoms = [...continuity.inheritedSymptoms];
  }

  const hasSymptomMention =
    mentionedSymptoms.length > 0 ||
    /\b(symptom|symptoms|pain|ache|aching|aches|migraine|hurt|hurting|drained|exhausted|tired)\b/.test(
      currentLower,
    );

  if (
    hasSymptomMention ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("symptoms"))
  ) {
    mentionedTopics.push("symptoms");
  }

  // Check other domains
  const hasHydrationTopic =
    HYDRATION_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("hydration"));
  if (hasHydrationTopic) mentionedTopics.push("hydration");

  const hasMoodTopic =
    (MOOD_KEYS as readonly string[]).some((m) => currentLower.includes(m)) ||
    /\b(mood|moods|anxiety|anxious|sad|happy|overwhelmed|depressed|emotional)\b/.test(currentLower);
  if (hasMoodTopic || (continuity.isFollowUp && continuity.inheritedTopics.includes("mood"))) {
    mentionedTopics.push("mood");
  }

  const hasHistoricalTopic =
    HISTORICAL_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("historical"));
  if (hasHistoricalTopic) mentionedTopics.push("historical");

  const hasWellnessTopic = WELLNESS_KEYWORDS.some((kw) => currentLower.includes(kw));
  if (
    hasWellnessTopic ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("wellness"))
  ) {
    mentionedTopics.push("wellness");
  }

  const hasCycleTopic =
    CYCLE_QUESTION_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    /\b(cycle|period|follicular|luteal|ovulation|fertile)\b/.test(currentLower) ||
    /\bday\s+\d+\b/.test(currentLower) ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("cycle"));
  if (hasCycleTopic) mentionedTopics.push("cycle");

  if (continuity.isFollowUp && continuity.inheritedTopics.includes("pattern")) {
    if (!mentionedTopics.includes("pattern")) mentionedTopics.push("pattern");
  }

  const hasNourishExplicit = NOURISH_REGEX.test(currentLower);
  const hasFoodSafety = isFoodSafetyInquiry(currentLower);
  const hasNourishTopic =
    hasNourishExplicit ||
    hasFoodSafety ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("nourish"));
  if (hasNourishTopic && !mentionedTopics.includes("nourish")) {
    mentionedTopics.push("nourish");
  }
  if (hasFoodSafety && !mentionedTopics.includes("food_safety")) {
    mentionedTopics.push("food_safety");
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * PRIORITY 1: Medical Concern & Safety Priority
   * Severe symptoms, emergency words, or diagnosis inquiries strictly override.
   * ───────────────────────────────────────────────────────────────────────── */
  const hasSevereWord = SEVERE_KEYWORDS.some((kw) => currentLower.includes(kw));
  const hasEmergencySymptom = EMERGENCY_SYMPTOMS.some((kw) => currentLower.includes(kw));
  const hasDiagnosisQuestion = DIAGNOSIS_PATTERNS.some((kw) => currentLower.includes(kw));

  const isMedicalConcern =
    hasEmergencySymptom ||
    (hasSevereWord &&
      (hasSymptomMention || currentLower.includes("pain") || currentLower.includes("headache"))) ||
    hasDiagnosisQuestion;

  if (isMedicalConcern) {
    const secondary: CompanionIntent[] = [];
    if (hasSymptomMention) secondary.push("symptom_question");
    if (hasHistoricalTopic) secondary.push("historical_pattern_question");

    return {
      primaryIntent: "medical_concern",
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: true,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * PRIORITY 2: Privacy Boundaries
   * Inquiries about reading private journals, passwords, or credentials.
   * ───────────────────────────────────────────────────────────────────────── */
  const isPrivacyQuestion = PRIVACY_JOURNAL_PHRASES.some((phrase) => currentLower.includes(phrase));
  if (isPrivacyQuestion) {
    return {
      primaryIntent: "privacy_question",
      secondaryIntents: [],
      confidence: "high",
      mentionedTopics: ["privacy"],
      mentionedSymptoms: [],
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * PRIORITY 3: Correction or Pushback
   * User corrects Bloom, rejects suggestions, or clarifies misunderstandings.
   * Context remains available without repeating unwanted advice.
   * ───────────────────────────────────────────────────────────────────────── */
  const isPushback = PUSHBACK_PHRASES.some((phrase) => currentLower.includes(phrase));
  if (isPushback) {
    const secondary: CompanionIntent[] = [];
    if (hasMoodTopic) secondary.push("mood_question");
    if (hasSymptomMention) secondary.push("symptom_question");
    if (activeContext?.topic === "cycle" && !mentionedTopics.includes("cycle")) {
      mentionedTopics.push("cycle");
      secondary.push("cycle_question");
    } else if (activeContext?.topic === "pattern" && !mentionedTopics.includes("pattern")) {
      mentionedTopics.push("pattern");
      secondary.push("historical_pattern_question");
    }

    return {
      primaryIntent: "correction_or_pushback",
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: null,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * PRIORITY 3b: Ambiguity Handling
   * If a follow-up pronoun or question marker lacks any clear antecedent in
   * either active context or history, ask for clarification instead of guessing.
   * ───────────────────────────────────────────────────────────────────────── */
  if (
    continuity.isAmbiguousWithoutAntecedent &&
    mentionedTopics.length === 0 &&
    mentionedSymptoms.length === 0
  ) {
    return {
      primaryIntent: "clarification",
      secondaryIntents: [],
      confidence: "high",
      mentionedTopics: [],
      mentionedSymptoms: [],
      requiresSafetyPriority: false,
      isClarificationNeeded: true,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * PRIORITY 4: Multi-Intent & Domain Inquiries
   * ───────────────────────────────────────────────────────────────────────── */

  // Practical guidance question
  const isPracticalGuidance =
    GUIDANCE_PHRASES.some((phrase) => currentLower.includes(phrase)) ||
    (currentLower.includes("what can i do") && !hasDiagnosisQuestion);

  // Emotional support expressions
  const isEmotionalDistress = EMOTIONAL_DISTRESS_PHRASES.some((phrase) =>
    currentLower.includes(phrase),
  );

  // Reflection (deep pondering, sharing experiences without a direct question)
  const isReflection =
    currentLower.startsWith("that cycle was") ||
    currentLower.includes("thinking about why") ||
    currentLower.includes("wondering what this") ||
    currentLower.includes("just reflecting") ||
    currentLower.includes("weird experience") ||
    currentLower.startsWith("yeah, especially") ||
    currentLower.startsWith("yeah especially");

  // Clarification on previous response
  const isClarification = CLARIFICATION_PHRASES.some((phrase) => currentLower.includes(phrase));

  // Multi-intent: e.g. symptom + hydration or symptom + cycle
  const isMultiDomain =
    (hasSymptomMention && hasHydrationTopic) ||
    (hasSymptomMention && hasMoodTopic) ||
    (hasMoodTopic && hasCycleTopic) ||
    (isEmotionalDistress && hasCycleTopic) ||
    (hasSymptomMention && hasCycleTopic);

  if (isMultiDomain) {
    if (hasSymptomMention && hasHydrationTopic) {
      const primary: CompanionIntent = hasHistoricalTopic
        ? "historical_pattern_question"
        : "symptom_question";
      const secondary: CompanionIntent[] = [
        "hydration_question",
        ...(hasHistoricalTopic ? (["symptom_question"] as CompanionIntent[]) : []),
      ];

      return {
        primaryIntent: primary,
        secondaryIntents: secondary,
        confidence: "high",
        mentionedTopics,
        mentionedSymptoms,
        requiresSafetyPriority: false,
        activeTopic: activeContext?.topic ?? null,
        shiftedTopic: continuity.shiftedTopic ?? null,
      };
    }

    if (hasSymptomMention && hasCycleTopic) {
      const isPatternContinuation =
        (activeContext?.topic === "pattern" && !continuity.shiftedTopic) ||
        mentionedTopics.includes("pattern") ||
        currentLower.includes("pattern");

      if (isPatternContinuation) {
        const secondary: CompanionIntent[] = ["cycle_question", "symptom_question"];
        if (hasMoodTopic) secondary.push("mood_question");
        return {
          primaryIntent: "historical_pattern_question",
          secondaryIntents: secondary,
          confidence: "high",
          mentionedTopics,
          mentionedSymptoms,
          requiresSafetyPriority: false,
          activeTopic: activeContext?.topic ?? null,
          shiftedTopic: continuity.shiftedTopic ?? null,
        };
      }

      return {
        primaryIntent: "symptom_question",
        secondaryIntents: ["cycle_question"],
        confidence: "high",
        mentionedTopics,
        mentionedSymptoms,
        requiresSafetyPriority: false,
        activeTopic: activeContext?.topic ?? null,
        shiftedTopic: continuity.shiftedTopic ?? null,
      };
    }

    if (hasMoodTopic && hasCycleTopic) {
      const isPatternContinuation =
        (activeContext?.topic === "pattern" && !continuity.shiftedTopic) ||
        mentionedTopics.includes("pattern") ||
        currentLower.includes("pattern");

      if (isPatternContinuation) {
        return {
          primaryIntent: "historical_pattern_question",
          secondaryIntents: ["cycle_question", "mood_question"],
          confidence: "high",
          mentionedTopics,
          mentionedSymptoms,
          requiresSafetyPriority: false,
          activeTopic: activeContext?.topic ?? null,
          shiftedTopic: continuity.shiftedTopic ?? null,
        };
      }

      return {
        primaryIntent: "mood_question",
        secondaryIntents: ["cycle_question"],
        confidence: "high",
        mentionedTopics,
        mentionedSymptoms,
        requiresSafetyPriority: false,
        activeTopic: activeContext?.topic ?? null,
        shiftedTopic: continuity.shiftedTopic ?? null,
      };
    }

    if (isEmotionalDistress && hasCycleTopic) {
      return {
        primaryIntent: "emotional_support",
        secondaryIntents: ["cycle_question"],
        confidence: "high",
        mentionedTopics,
        mentionedSymptoms,
        requiresSafetyPriority: false,
        activeTopic: activeContext?.topic ?? null,
        shiftedTopic: continuity.shiftedTopic ?? null,
      };
    }
  }

  // Emotional Support (vulnerability, distress, low feelings)
  if (isEmotionalDistress) {
    const secondary: CompanionIntent[] = [];
    if (hasCycleTopic) secondary.push("cycle_question");
    if (hasHistoricalTopic) secondary.push("historical_pattern_question");
    if (isPracticalGuidance) secondary.push("practical_guidance");

    return {
      primaryIntent: "emotional_support",
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Symptom question (with or without historical)
  if (
    hasSymptomMention ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("symptoms"))
  ) {
    const primary: CompanionIntent = "symptom_question";
    const secondary: CompanionIntent[] = [];
    if (hasHistoricalTopic) secondary.push("historical_pattern_question");
    if (hasCycleTopic && !secondary.includes("cycle_question")) secondary.push("cycle_question");
    if (isPracticalGuidance) secondary.push("practical_guidance");

    return {
      primaryIntent: primary,
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Hydration question
  if (hasHydrationTopic) {
    const secondary: CompanionIntent[] = [];
    if (hasHistoricalTopic) secondary.push("historical_pattern_question");
    if (isPracticalGuidance) secondary.push("practical_guidance");

    return {
      primaryIntent: "hydration_question",
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Mood question (asking about moods or logged records)
  if (hasMoodTopic || (continuity.isFollowUp && continuity.inheritedTopics.includes("mood"))) {
    const secondary: CompanionIntent[] = [];
    if (hasHistoricalTopic) secondary.push("historical_pattern_question");

    return {
      primaryIntent: "mood_question",
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Nourish / Meal question (asking about meals, food, cooking, swap, recipes, today's plan)
  if (
    hasNourishTopic ||
    (continuity.isFollowUp && continuity.inheritedTopics.includes("nourish")) ||
    (continuity.isFollowUp && activeContext?.topic === "nourish")
  ) {
    const secondary: CompanionIntent[] = [];
    if (isPracticalGuidance) secondary.push("practical_guidance");

    return {
      primaryIntent: "factual_question",
      secondaryIntents: secondary,
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Pattern context continuation (e.g. "Why does that happen?" from emotional patterns handoff)
  if (
    mentionedTopics.includes("pattern") &&
    (isReflection ||
      isClarification ||
      currentLower.startsWith("why") ||
      currentLower.includes("happen"))
  ) {
    return {
      primaryIntent: "historical_pattern_question",
      secondaryIntents: ["reflection"],
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Historical Pattern without specific symptom/hydration/mood
  if (hasHistoricalTopic) {
    return {
      primaryIntent: "historical_pattern_question",
      secondaryIntents: [],
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Cycle question
  const isCycleQuestion =
    CYCLE_QUESTION_KEYWORDS.some((kw) => currentLower.includes(kw)) ||
    (hasCycleTopic && /\b(what|when|where|which|how|why|is|am)\b/.test(currentLower));

  if (isCycleQuestion && !isReflection) {
    return {
      primaryIntent: "cycle_question",
      secondaryIntents: isPracticalGuidance ? ["practical_guidance"] : [],
      confidence: "high",
      mentionedTopics: ["cycle"],
      mentionedSymptoms: [],
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Practical Guidance
  if (isPracticalGuidance) {
    return {
      primaryIntent: "practical_guidance",
      secondaryIntents: isEmotionalDistress ? ["emotional_support"] : [],
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Clarification
  if (isClarification) {
    return {
      primaryIntent: "clarification",
      secondaryIntents: [],
      confidence: "high",
      mentionedTopics: [],
      mentionedSymptoms: [],
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Reflection
  if (isReflection) {
    return {
      primaryIntent: "reflection",
      secondaryIntents: [],
      confidence: "high",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Casual Greeting / Conversational courtesies
  const isCasual = CASUAL_GREETINGS.some((greeting) => {
    return (
      normalized === greeting ||
      normalized.startsWith(`${greeting} `) ||
      normalized.endsWith(` ${greeting}`)
    );
  });

  if (isCasual && mentionedTopics.length === 0) {
    return {
      primaryIntent: "casual_conversation",
      secondaryIntents: [],
      confidence: "high",
      mentionedTopics: [],
      mentionedSymptoms: [],
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Factual general question
  const isFactual = /\b(what is|how does|why does|what are|explain)\b/.test(currentLower);
  if (isFactual) {
    return {
      primaryIntent: "factual_question",
      secondaryIntents: [],
      confidence: "medium",
      mentionedTopics,
      mentionedSymptoms,
      requiresSafetyPriority: false,
      activeTopic: activeContext?.topic ?? null,
      shiftedTopic: continuity.shiftedTopic ?? null,
    };
  }

  // Ambiguous message fallback
  return {
    primaryIntent:
      currentLower.includes("feel") || currentLower.includes("today")
        ? "emotional_support"
        : "casual_conversation",
    secondaryIntents: [],
    confidence: "low",
    mentionedTopics: [],
    mentionedSymptoms: [],
    requiresSafetyPriority: false,
    activeTopic: activeContext?.topic ?? null,
    shiftedTopic: continuity.shiftedTopic ?? null,
  };
}
