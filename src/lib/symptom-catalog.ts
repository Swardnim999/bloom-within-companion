// Single source of truth for symptom options across the app.
// Every screen (Dashboard, Cycle, Daily Reflection, Calendar day details,
// and any symptom picker) MUST read from these lists — do not hardcode
// symptoms elsewhere.

export type SymptomCategory = "physical" | "emotional" | "wellness";

export type SymptomGroup = {
  key: SymptomCategory;
  label: string;
  whisper: string;
  items: string[];
};

export const SYMPTOM_GROUPS: SymptomGroup[] = [
  {
    key: "physical",
    label: "Physical",
    whisper: "What your body is whispering",
    items: [
      "cramps",
      "bloating",
      "headache",
      "tender breasts",
      "acne",
      "fatigue",
      "cravings",
      "lower back ache",
      "nausea",
      "dizziness",
    ],
  },
  {
    key: "emotional",
    label: "Emotional",
    whisper: "What your heart is holding",
    items: [
      "anxious",
      "irritable",
      "tearful",
      "joyful",
      "overwhelmed",
      "hopeful",
      "lonely",
      "grateful",
    ],
  },
  {
    key: "wellness",
    label: "Wellness",
    whisper: "How you are caring for yourself",
    items: [
      "restful sleep",
      "hydrated",
      "gentle movement",
      "nourished",
      "mindful breath",
      "screen-free time",
      "time outdoors",
      "warm bath",
    ],
  },
];

export const ALL_SYMPTOMS: string[] = SYMPTOM_GROUPS.flatMap((g) => g.items);

const CATEGORY_OF = new Map<string, SymptomCategory>(
  SYMPTOM_GROUPS.flatMap((g) => g.items.map((s) => [s.toLowerCase(), g.key] as const)),
);

// Retired options that may still exist in historical logs. They are no longer
// offered in the pickers, but keep their original category so past entries
// continue to render and group correctly.
const LEGACY_CATEGORY_OF = new Map<string, SymptomCategory>([
  ["calm", "emotional"],
  ["tender", "emotional"],
]);

/**
 * Explicit aliases mapping legacy or alternative symptom names to canonical catalog identifiers.
 * Strictly deterministic naming consistency mappings without medical interpretation.
 */
export const SYMPTOM_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  backache: "lower back ache",
  "lower back pain": "lower back ache",
  "back pain": "lower back ache",
});

const CANONICAL_SYMPTOMS = new Map<string, string>(ALL_SYMPTOMS.map((s) => [s.toLowerCase(), s]));

/**
 * Deterministic normalizer resolving symptom aliases and casing variations
 * to their canonical catalog identifiers.
 *
 * Guarantees:
 * - Canonical catalog items remain canonical ("lower back ache" -> "lower back ache").
 * - Approved aliases map to canonical catalog values ("backache" -> "lower back ache").
 * - Unknown symptoms remain completely unchanged ("some unknown symptom" -> "some unknown symptom").
 * - Pure function, deterministic, side-effect free, zero mutation.
 * - Zero fuzzy matching, zero LLM calls, zero medical interpretations.
 */
export function normalizeSymptom(symptom: string): string {
  if (typeof symptom !== "string") return symptom;
  const trimmed = symptom.trim();
  const lower = trimmed.toLowerCase();

  const aliasMatch = SYMPTOM_ALIASES[lower];
  if (aliasMatch) {
    return aliasMatch;
  }

  const canonicalMatch = CANONICAL_SYMPTOMS.get(lower);
  if (canonicalMatch) {
    return canonicalMatch;
  }

  return symptom;
}

export function categorizeSymptom(s: string): SymptomCategory {
  const key = normalizeSymptom(s).toLowerCase();
  return CATEGORY_OF.get(key) ?? LEGACY_CATEGORY_OF.get(key) ?? "physical";
}
