import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { setSymptomsFor, getSymptomsFor, clearLocalSymptoms } from "./symptoms-store";
import {
  subscribeAllBloomEvents,
  clearBloomEventListeners,
  type BloomEvent,
} from "@/lib/companion/events";
import { processBloomEvent, resetInterventionEngine } from "@/lib/companion/intervention";
import { getAmbientBloomCopy } from "@/lib/companion/ambient-messages";

describe("Milestone 1F Regression — Symptom and Self-Care Add vs Remove", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let capturedEvents: BloomEvent[] = [];
  let unsubscribe: (() => void) | null = null;

  beforeEach(() => {
    storage = {};
    capturedEvents = [];
    clearBloomEventListeners();
    resetInterventionEngine();

    origWindow = globalThis.window;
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

    unsubscribe = subscribeAllBloomEvents((e) => {
      capturedEvents.push(e);
    });
  });

  afterEach(() => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    clearBloomEventListeners();
    resetInterventionEngine();
    globalThis.window = origWindow;
  });

  // A. Adding Headache -> symptom_logged emitted
  it("A. Adding Headache -> symptom_logged emitted with Ambient Bloom support", () => {
    setSymptomsFor("2026-9-17", ["headache"], false);

    const symptomEvents = capturedEvents.filter((e) => e.type === "symptom_logged");
    expect(symptomEvents.length).toBe(1);
    expect(symptomEvents[0].type).toBe("symptom_logged");
    if (symptomEvents[0].type === "symptom_logged") {
      expect(symptomEvents[0].symptoms).toEqual(["headache"]);
      expect(symptomEvents[0].dateKey).toBe("2026-9-17");

      const decision = processBloomEvent(symptomEvents[0]);
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.category).toBe("symptom_support");
      expect(decision.metadata?.subType).toBe("headache");

      const copy = getAmbientBloomCopy(decision, symptomEvents[0]);
      expect(copy?.message).toBe("Headache noted. Take care of yourself today. 🌸");
    }
  });

  // B. Removing Headache -> no symptom_logged emitted
  it("B. Removing Headache -> no symptom_logged emitted and no ambient notification", () => {
    // 1. Initially log Headache
    setSymptomsFor("2026-9-17", ["headache"], false);
    expect(capturedEvents.some((e) => e.type === "symptom_logged")).toBe(true);

    // 2. Clear captured events
    capturedEvents = [];

    // 3. User unchecks/removes Headache
    setSymptomsFor("2026-9-17", [], false);

    const symptomEvents = capturedEvents.filter((e) => e.type === "symptom_logged");
    expect(symptomEvents.length).toBe(0);
    expect(capturedEvents.length).toBe(0);

    // Verify store state is empty
    expect(getSymptomsFor("2026-9-17")).toEqual([]);
  });

  // C. Adding Headache + Cramps -> one symptom event for the additions
  it("C. Adding Headache + Cramps -> one symptom event representing the additions", () => {
    setSymptomsFor("2026-9-17", ["headache", "cramps"], false);

    const symptomEvents = capturedEvents.filter((e) => e.type === "symptom_logged");
    expect(symptomEvents.length).toBe(1);
    if (symptomEvents[0].type === "symptom_logged") {
      expect(symptomEvents[0].symptoms).toEqual(["headache", "cramps"]);
    }

    // Now adding another symptom ("fatigue") to existing ["headache", "cramps"]
    capturedEvents = [];
    setSymptomsFor("2026-9-17", ["headache", "cramps", "fatigue"], false);

    const nextSymptomEvents = capturedEvents.filter((e) => e.type === "symptom_logged");
    expect(nextSymptomEvents.length).toBe(1);
    if (nextSymptomEvents[0].type === "symptom_logged") {
      // Must only contain newly added "fatigue", not pre-existing headache or cramps
      expect(nextSymptomEvents[0].symptoms).toEqual(["fatigue"]);
    }
  });

  // D. Removing one of several symptoms -> no symptom intervention
  it("D. Removing one of several symptoms -> no symptom intervention", () => {
    // 1. Initial state has headache and bloating
    setSymptomsFor("2026-9-17", ["headache", "bloating"], false);
    capturedEvents = [];

    // 2. User removes bloating, leaving headache
    setSymptomsFor("2026-9-17", ["headache"], false);

    // No symptom_logged event emitted because nothing was added
    const afterBloatingRemoval = capturedEvents.filter((e) => e.type === "symptom_logged");
    expect(afterBloatingRemoval.length).toBe(0);
    expect(capturedEvents.length).toBe(0);

    // 3. User removes headache, leaving empty
    setSymptomsFor("2026-9-17", [], false);
    const afterHeadacheRemoval = capturedEvents.filter((e) => e.type === "symptom_logged");
    expect(afterHeadacheRemoval.length).toBe(0);

    // 4. Test reverse case: initial cramps and fatigue, remove cramps
    setSymptomsFor("2026-9-17", ["cramps", "fatigue"], false);
    capturedEvents = [];
    setSymptomsFor("2026-9-17", ["fatigue"], false);
    expect(capturedEvents.filter((e) => e.type === "symptom_logged").length).toBe(0);
  });

  // E. Re-saving the exact same symptom set -> no new symptom event
  it("E. Re-saving the exact same symptom set -> no new symptom event", () => {
    setSymptomsFor("2026-9-17", ["headache", "bloating"], false);
    capturedEvents = [];

    // Re-saving exact same array
    setSymptomsFor("2026-9-17", ["headache", "bloating"], false);
    expect(capturedEvents.filter((e) => e.type === "symptom_logged").length).toBe(0);

    // Re-saving with case variation (e.g. "Headache", "Bloating")
    setSymptomsFor("2026-9-17", ["Headache", "Bloating"], false);
    expect(capturedEvents.filter((e) => e.type === "symptom_logged").length).toBe(0);
  });

  // F. Existing 1F-B duplicate/cooldown behavior still works
  it("F. Existing 1F-B duplicate/cooldown behavior still works", () => {
    // First symptom triggers micro intervention
    setSymptomsFor("2026-9-17", ["headache"], false);
    const firstEvent = capturedEvents.find((e) => e.type === "symptom_logged");
    expect(firstEvent).toBeDefined();
    const firstDecision = processBloomEvent(firstEvent!, { now: 1000 });
    expect(firstDecision.shouldIntervene).toBe(true);

    // Adding cramps triggers category cooldown suppression in 1F-B engine (after global cooldown, within category cooldown)
    capturedEvents = [];
    setSymptomsFor("2026-9-17", ["headache", "cramps"], false);
    const secondEvent = capturedEvents.find((e) => e.type === "symptom_logged");
    expect(secondEvent).toBeDefined();
    const secondDecision = processBloomEvent(secondEvent!, {
      now: 35_000,
      burstWindowMs: 0,
    });
    expect(secondDecision.shouldIntervene).toBe(false);
    expect(secondDecision.reason).toBe("category_cooldown_active");

    // Resetting engine clears cooldowns and allows intervention again
    resetInterventionEngine();
    const thirdDecision = processBloomEvent(secondEvent!, { now: 35_000 });
    expect(thirdDecision.shouldIntervene).toBe(true);
    expect(thirdDecision.category).toBe("symptom_support");
  });

  // G. Self-care removal does not trigger a positive ambient intervention
  it("G. Self-care removal does not trigger a positive ambient intervention", () => {
    // 1. Initial addition of two self-care items
    setSymptomsFor("2026-9-17", ["warm bath", "gentle movement"], false);
    expect(capturedEvents.some((e) => e.type === "self_care_logged")).toBe(true);

    // 2. Remove "gentle movement", leaving "warm bath"
    capturedEvents = [];
    setSymptomsFor("2026-9-17", ["warm bath"], false);

    expect(capturedEvents.filter((e) => e.type === "self_care_logged").length).toBe(0);
    expect(capturedEvents.filter((e) => e.type === "symptom_logged").length).toBe(0);

    // 3. Remove all self-care items
    setSymptomsFor("2026-9-17", [], false);
    expect(capturedEvents.filter((e) => e.type === "self_care_logged").length).toBe(0);
    expect(capturedEvents.filter((e) => e.type === "symptom_logged").length).toBe(0);

    // 4. Adding a new self-care item ("restful sleep") works as expected
    setSymptomsFor("2026-9-17", ["restful sleep"], false);
    const selfCareEvents = capturedEvents.filter((e) => e.type === "self_care_logged");
    expect(selfCareEvents.length).toBe(1);
    if (selfCareEvents[0].type === "self_care_logged") {
      expect(selfCareEvents[0].activities).toEqual(["restful sleep"]);
    }
  });
});
