// Single source of truth for symptom options across the app.
// Mirrors the Dashboard catalogue exactly.

export type SymptomCategory = "physical" | "emotional" | "self-care";

export const SYMPTOM_GROUPS: {
  key: SymptomCategory;
  label: string;
  items: string[];
}[] = [
  {
    key: "physical",
    label: "Physical",
    items: [
      "cramps",
      "bloating",
      "headache",
      "tender breasts",
      "acne",
      "fatigue",
      "cravings",
    ],
  },
  {
    key: "emotional",
    label: "Emotional",
    items: [
      "calm",
      "tender",
      "anxious",
      "irritable",
      "tearful",
      "joyful",
      "hopeful",
    ],
  },
  {
    key: "self-care",
    label: "Self-Care",
    items: [
      "restful sleep",
      "hydrated",
      "gentle movement",
      "nourished",
      "mindful breath",
      "time outdoors",
    ],
  },
];

export const ALL_SYMPTOMS: string[] = SYMPTOM_GROUPS.flatMap((g) => g.items);

const CATEGORY_OF = new Map<string, SymptomCategory>(
  SYMPTOM_GROUPS.flatMap((g) =>
    g.items.map((s) => [s.toLowerCase(), g.key] as const),
  ),
);

export function categorizeSymptom(s: string): SymptomCategory {
  return CATEGORY_OF.get(s.toLowerCase()) ?? "physical";
}
