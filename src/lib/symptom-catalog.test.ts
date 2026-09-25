/**
 * Milestone N8B — Symptom Catalog Normalization & Alias Resolver Tests
 *
 * Verifies:
 * 1. Canonical value remains canonical ("lower back ache" -> "lower back ache")
 * 2. Legacy alias resolves ("backache" -> "lower back ache")
 * 3. Alternate alias resolves ("lower back pain" -> "lower back ache")
 * 4. Alternate alias resolves ("back pain" -> "lower back ache")
 * 5. Unknown symptom is unchanged ("some unknown symptom" -> "some unknown symptom")
 * 6. Normalization is deterministic (repeated calls produce identical results)
 * 7. Downstream lookup compatibility across intervention, ambient copy, and handoff
 * 8. Zero persistence mutation: input arrays and records are never modified
 * 9. Existing symptom catalog values remain unchanged
 * 10. Existing test suite continues passing
 */

import { describe, it, expect } from "bun:test";
import {
  normalizeSymptom,
  categorizeSymptom,
  SYMPTOM_ALIASES,
  SYMPTOM_GROUPS,
  ALL_SYMPTOMS,
} from "./symptom-catalog";
import { processBloomEvent } from "./companion/intervention";
import { getAmbientBloomCopy, getSymptomCallerMessage } from "./companion/ambient-messages";
import {
  createAmbientHandoff,
  getCompanionHandoffOpening,
  type CompanionHandoffContext,
} from "./companion/ambient-handoff";
import type { SymptomLoggedEvent } from "./companion/events";

describe("Milestone N8B — Catalog Normalization & Alias Resolver", () => {
  /* ── 1. Canonical Value Remains Canonical ── */
  it("1. canonical value remains canonical: 'lower back ache' -> 'lower back ache'", () => {
    expect(normalizeSymptom("lower back ache")).toBe("lower back ache");
    expect(normalizeSymptom("  lower back ache  ")).toBe("lower back ache");
    expect(normalizeSymptom("Lower Back Ache")).toBe("lower back ache");
  });

  /* ── 2. Legacy Alias Resolves ── */
  it("2. legacy alias resolves: 'backache' -> 'lower back ache'", () => {
    expect(normalizeSymptom("backache")).toBe("lower back ache");
    expect(normalizeSymptom("Backache")).toBe("lower back ache");
    expect(normalizeSymptom("  backache  ")).toBe("lower back ache");
  });

  /* ── 3. Alternate Alias Resolves (lower back pain) ── */
  it("3. alternate alias resolves: 'lower back pain' -> 'lower back ache'", () => {
    expect(normalizeSymptom("lower back pain")).toBe("lower back ache");
    expect(normalizeSymptom("Lower Back Pain")).toBe("lower back ache");
    expect(normalizeSymptom("  lower back pain  ")).toBe("lower back ache");
  });

  /* ── 4. Alternate Alias Resolves (back pain) ── */
  it("4. alternate alias resolves: 'back pain' -> 'lower back ache'", () => {
    expect(normalizeSymptom("back pain")).toBe("lower back ache");
    expect(normalizeSymptom("Back Pain")).toBe("lower back ache");
    expect(normalizeSymptom("  back pain  ")).toBe("lower back ache");
  });

  /* ── 5. Unknown Symptom is Unchanged ── */
  it("5. unknown symptom is unchanged: 'some unknown symptom' -> 'some unknown symptom'", () => {
    expect(normalizeSymptom("some unknown symptom")).toBe("some unknown symptom");
    expect(normalizeSymptom("unusual tingling")).toBe("unusual tingling");
    expect(normalizeSymptom("custom symptom 123")).toBe("custom symptom 123");
  });

  /* ── 6. Determinism ── */
  it("6. normalization is deterministic across repeated executions", () => {
    const inputs = [
      "lower back ache",
      "backache",
      "lower back pain",
      "back pain",
      "headache",
      "cramps",
      "some unknown symptom",
    ];

    for (const input of inputs) {
      const first = normalizeSymptom(input);
      for (let i = 0; i < 50; i++) {
        expect(normalizeSymptom(input)).toBe(first);
      }
    }
  });

  /* ── 7. Downstream Lookup Compatibility ── */
  describe("7. downstream lookup compatibility", () => {
    it("verify that 'backache', 'lower back pain', 'back pain' reach the same canonical path as 'lower back ache'", () => {
      const variations = ["lower back ache", "backache", "lower back pain", "back pain"];

      for (const symptom of variations) {
        const event: SymptomLoggedEvent = {
          type: "symptom_logged",
          timestamp: 1000,
          symptoms: [symptom],
          dateKey: "2026-09-26",
        };

        const decision = processBloomEvent(event, { now: 1000, ignoreCooldowns: true });
        // Must intervene with micro support
        expect(decision.shouldIntervene).toBe(true);
        expect(decision.level).toBe("micro");
        expect(decision.category).toBe("symptom_support");
        expect(decision.reason).toBe("challenging_symptoms_logged");
        // Canonical subType must be "lower back ache"
        expect(decision.metadata?.subType).toBe("lower back ache");

        // Copy generation consumes canonical subType
        const copy = getAmbientBloomCopy(decision, event);
        expect(copy).not.toBeNull();
        expect(copy?.message).toBe(
          "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
        );
        expect(copy?.actionLabel).toBe("Talk it through with Bloom");

        // Companion handoff opening resolves to canonical copy
        const handoff = createAmbientHandoff(event, decision);
        expect(handoff).not.toBeNull();
        if (handoff) {
          expect(handoff.subType).toBe("lower back ache");
          const companionOpening = getCompanionHandoffOpening(handoff as CompanionHandoffContext);
          expect(companionOpening).toBe(
            "I noticed you logged lower back ache today. 🌸\nHow are you feeling?",
          );
        }
      }
    });

    it("direct caller message lookup operates on canonical symptom", () => {
      expect(getSymptomCallerMessage("lower back ache")).toBe(
        "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
      expect(getSymptomCallerMessage("lower back pain")).toBe(
        "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
      expect(getSymptomCallerMessage("back pain")).toBe(
        "Lower back ache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
      // Legacy caller directly passing "backache" retains backward compatible message
      expect(getSymptomCallerMessage("backache")).toBe(
        "Backache noted. Hoping you find a comfortable rhythm today. 🌸",
      );
    });

    it("categorizeSymptom correctly categorizes aliases as physical", () => {
      expect(categorizeSymptom("lower back ache")).toBe("physical");
      expect(categorizeSymptom("backache")).toBe("physical");
      expect(categorizeSymptom("lower back pain")).toBe("physical");
      expect(categorizeSymptom("back pain")).toBe("physical");
    });
  });

  /* ── 8. No Persistence Mutation ── */
  it("8. no persistence mutation: normalization leaves input arrays and objects untouched", () => {
    const originalSymptoms = Object.freeze(["backache", "lower back pain"]);
    const originalRecord = Object.freeze({
      dateKey: "2026-09-26",
      symptoms: originalSymptoms,
    });

    // Normalizing elements should not mutate original array
    const normalized = originalRecord.symptoms.map(normalizeSymptom);
    expect(normalized).toEqual(["lower back ache", "lower back ache"]);

    // Verify original object and array remain completely unchanged
    expect(originalRecord.symptoms[0]).toBe("backache");
    expect(originalRecord.symptoms[1]).toBe("lower back pain");
    expect(originalRecord.dateKey).toBe("2026-09-26");
  });

  /* ── 9. Existing Catalog Invariants ── */
  it("9. existing symptom catalog values remain unchanged", () => {
    expect(SYMPTOM_GROUPS.length).toBe(3);
    expect(SYMPTOM_GROUPS[0].key).toBe("physical");
    expect(SYMPTOM_GROUPS[0].items).toContain("lower back ache");
    expect(SYMPTOM_GROUPS[0].items).not.toContain("backache");

    // All original physical symptoms present
    const expectedPhysical = [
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
    ];
    expect(SYMPTOM_GROUPS[0].items).toEqual(expectedPhysical);

    // Total symptoms count
    expect(ALL_SYMPTOMS.length).toBe(26);

    // Supported aliases exactly match approved contract
    expect(Object.keys(SYMPTOM_ALIASES).sort()).toEqual([
      "back pain",
      "backache",
      "lower back pain",
    ]);
  });

  /* ── 10. Does NOT Over-generalize (No unapproved synonyms) ── */
  it("10. does not over-generalize to unapproved synonyms", () => {
    // Unapproved synonyms must NOT be mapped; they must remain unchanged
    expect(normalizeSymptom("stomach pain")).toBe("stomach pain");
    expect(normalizeSymptom("period pain")).toBe("period pain");
    expect(normalizeSymptom("breast pain")).toBe("breast pain");
    expect(normalizeSymptom("belly ache")).toBe("belly ache");
  });
});
