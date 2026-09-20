import { describe, it, expect, beforeEach } from "bun:test";
import {
  BLOOM_EVENT_TYPES,
  isValidBloomEventType,
  sanitizeBloomEvent,
  containsForbiddenKeys,
  emitBloomEvent,
  subscribeBloomEvent,
  subscribeAllBloomEvents,
  clearBloomEventListeners,
  getRecentBloomEvents,
  emitHydrationLogged,
  emitMoodLogged,
  emitSymptomLogged,
  emitSelfCareLogged,
  emitRestfulDayLogged,
  emitJournalSaved,
  emitPeriodStarted,
  emitPeriodEnded,
  type BloomEvent,
} from "./events";
import { setWaterFor, setOnPeriodFor } from "@/lib/daily-log-store";
import { setMoodFor } from "@/lib/mood-store";
import { setSymptomsFor } from "@/lib/symptoms-store";

describe("Milestone 1F-A — Bloom Event System", () => {
  beforeEach(() => {
    clearBloomEventListeners();
  });

  /* ── 1. Event Type Validation ── */
  describe("1. Event Type Validation", () => {
    it("validates all supported BloomEventType variants", () => {
      expect(BLOOM_EVENT_TYPES).toEqual([
        "hydration_logged",
        "mood_logged",
        "symptom_logged",
        "self_care_logged",
        "restful_day_logged",
        "journal_saved",
        "period_started",
        "period_ended",
      ]);

      for (const type of BLOOM_EVENT_TYPES) {
        expect(isValidBloomEventType(type)).toBe(true);
      }
    });

    it("rejects unknown, empty, or malicious event types", () => {
      expect(isValidBloomEventType("unknown_event")).toBe(false);
      expect(isValidBloomEventType("user_login")).toBe(false);
      expect(isValidBloomEventType("read_journal")).toBe(false);
      expect(isValidBloomEventType("gemini_call")).toBe(false);
      expect(isValidBloomEventType("")).toBe(false);
      expect(isValidBloomEventType(null)).toBe(false);
      expect(isValidBloomEventType(undefined)).toBe(false);
      expect(isValidBloomEventType(123)).toBe(false);
      expect(isValidBloomEventType({})).toBe(false);
    });

    it("sanitizeBloomEvent returns null for invalid event objects", () => {
      expect(sanitizeBloomEvent(null)).toBeNull();
      expect(sanitizeBloomEvent(undefined)).toBeNull();
      expect(sanitizeBloomEvent("not an object")).toBeNull();
      expect(sanitizeBloomEvent({ type: "fake_type" })).toBeNull();
      expect(sanitizeBloomEvent({ type: "mood_logged", mood: "" })).toBeNull();
    });
  });

  /* ── 2. Event Emission ── */
  describe("2. Event Emission", () => {
    it("emits hydration_logged with minimal metadata", () => {
      const received: BloomEvent[] = [];
      subscribeBloomEvent("hydration_logged", (e) => received.push(e));

      emitHydrationLogged(6, "2026-9-16");

      expect(received.length).toBe(1);
      const e = received[0];
      expect(e.type).toBe("hydration_logged");
      if (e.type === "hydration_logged") {
        expect(e.glasses).toBe(6);
        expect(e.dateKey).toBe("2026-9-16");
        expect(typeof e.timestamp).toBe("number");
      }
    });

    it("emits mood_logged with minimal metadata", () => {
      const received: BloomEvent[] = [];
      subscribeBloomEvent("mood_logged", (e) => received.push(e));

      emitMoodLogged("calm", "2026-9-16");

      expect(received.length).toBe(1);
      const e = received[0];
      expect(e.type).toBe("mood_logged");
      if (e.type === "mood_logged") {
        expect(e.mood).toBe("calm");
        expect(e.dateKey).toBe("2026-9-16");
      }
    });

    it("emits symptom_logged and self_care_logged with string array payloads", () => {
      const symptomsReceived: BloomEvent[] = [];
      const selfCareReceived: BloomEvent[] = [];

      subscribeBloomEvent("symptom_logged", (e) => symptomsReceived.push(e));
      subscribeBloomEvent("self_care_logged", (e) => selfCareReceived.push(e));

      emitSymptomLogged(["headache", "fatigue"], "2026-9-16");
      emitSelfCareLogged(["warm bath", "gentle movement"], "2026-9-16");

      expect(symptomsReceived.length).toBe(1);
      if (symptomsReceived[0].type === "symptom_logged") {
        expect(symptomsReceived[0].symptoms).toEqual(["headache", "fatigue"]);
      }

      expect(selfCareReceived.length).toBe(1);
      if (selfCareReceived[0].type === "self_care_logged") {
        expect(selfCareReceived[0].activities).toEqual(["warm bath", "gentle movement"]);
      }
    });

    it("emits restful_day_logged, period_started, and period_ended", () => {
      const events: string[] = [];
      subscribeAllBloomEvents((e) => events.push(e.type));

      emitRestfulDayLogged("2026-9-16");
      emitPeriodStarted("2026-9-16");
      emitPeriodEnded("2026-9-20");

      expect(events).toEqual(["restful_day_logged", "period_started", "period_ended"]);
    });
  });

  /* ── 3. Multiple Listeners ── */
  describe("3. Multiple Listeners & Type Isolation", () => {
    it("notifies all subscribers registered for the same event type", () => {
      let listener1Called = false;
      let listener2Called = false;

      subscribeBloomEvent("hydration_logged", () => {
        listener1Called = true;
      });
      subscribeBloomEvent("hydration_logged", () => {
        listener2Called = true;
      });

      emitHydrationLogged(4);

      expect(listener1Called).toBe(true);
      expect(listener2Called).toBe(true);
    });

    it("notifies wildcard listeners for every event type", () => {
      const wildcardReceived: BloomEvent[] = [];
      subscribeAllBloomEvents((e) => wildcardReceived.push(e));

      emitMoodLogged("tender");
      emitHydrationLogged(5);

      expect(wildcardReceived.length).toBe(2);
      expect(wildcardReceived[0].type).toBe("mood_logged");
      expect(wildcardReceived[1].type).toBe("hydration_logged");
    });

    it("isolates specific event listeners so they only receive their designated event type", () => {
      let moodCount = 0;
      let hydrationCount = 0;

      subscribeBloomEvent("mood_logged", () => moodCount++);
      subscribeBloomEvent("hydration_logged", () => hydrationCount++);

      emitHydrationLogged(3);
      emitHydrationLogged(4);

      expect(moodCount).toBe(0);
      expect(hydrationCount).toBe(2);
    });
  });

  /* ── 4. Listener Cleanup / Unsubscribe ── */
  describe("4. Listener Cleanup & Unsubscribe", () => {
    it("stops delivering events to a listener once unsubscribed", () => {
      let count = 0;
      const unsubscribe = subscribeBloomEvent("hydration_logged", () => count++);

      emitHydrationLogged(1);
      expect(count).toBe(1);

      unsubscribe();

      emitHydrationLogged(2);
      expect(count).toBe(1);
    });

    it("stops delivering events to wildcard listener once unsubscribed", () => {
      let count = 0;
      const unsubscribe = subscribeAllBloomEvents(() => count++);

      emitMoodLogged("calm");
      expect(count).toBe(1);

      unsubscribe();

      emitMoodLogged("radiant");
      expect(count).toBe(1);
    });

    it("clearBloomEventListeners removes all listeners and resets in-memory history", () => {
      let called = false;
      subscribeAllBloomEvents(() => (called = true));

      emitHydrationLogged(8);
      expect(getRecentBloomEvents().length).toBe(1);

      clearBloomEventListeners();
      expect(getRecentBloomEvents().length).toBe(0);

      called = false;
      emitHydrationLogged(5);
      expect(called).toBe(false); // Listener was removed
      expect(getRecentBloomEvents().length).toBe(1); // New event recorded
    });
  });

  /* ── 5. Journal Events Never Carry Raw Journal Text ── */
  describe("5. Privacy Guarantee: Journal Events Never Carry Raw Journal Text", () => {
    it("emitJournalSaved strictly accepts only optional mood, no text parameters", () => {
      const received: BloomEvent[] = [];
      subscribeBloomEvent("journal_saved", (e) => received.push(e));

      emitJournalSaved("reflective", "2026-9-16");

      expect(received.length).toBe(1);
      const event = received[0];
      expect(event.type).toBe("journal_saved");

      // Verify that no text properties exist
      const serialized = JSON.stringify(event);
      expect(serialized).not.toContain("text");
      expect(serialized).not.toContain("notes");
      expect(serialized).not.toContain("entry");
      expect(serialized).not.toContain("body");

      if (event.type === "journal_saved") {
        expect(event.hasMood).toBe(true);
        expect(event.mood).toBe("reflective");
      }
    });

    it("sanitizeBloomEvent completely strips text, notes, and body even if maliciously passed", () => {
      const maliciousPayload = {
        type: "journal_saved",
        timestamp: Date.now(),
        mood: "tender",
        text: "Private secret journal thoughts that must never be exposed.",
        notes: "Sensitive notes.",
        body: "Confidential reflection.",
        entry: "Deepest secrets.",
      };

      const sanitized = sanitizeBloomEvent(maliciousPayload);
      expect(sanitized).not.toBeNull();
      expect(sanitized?.type).toBe("journal_saved");

      // Verify forbidden keys were stripped
      const serialized = JSON.stringify(sanitized);
      expect(serialized).not.toContain("Private secret journal thoughts");
      expect(serialized).not.toContain("Sensitive notes");
      expect(serialized).not.toContain("Confidential reflection");
      expect(serialized).not.toContain("Deepest secrets");

      const rawKeys = Object.keys(sanitized as object);
      expect(rawKeys).not.toContain("text");
      expect(rawKeys).not.toContain("notes");
      expect(rawKeys).not.toContain("body");
      expect(rawKeys).not.toContain("entry");
    });

    it("containsForbiddenKeys correctly flags objects containing forbidden privacy-violating keys", () => {
      expect(containsForbiddenKeys({ text: "Hello" })).toBe(true);
      expect(containsForbiddenKeys({ notes: "Some notes" })).toBe(true);
      expect(containsForbiddenKeys({ email: "user@example.com" })).toBe(true);
      expect(containsForbiddenKeys({ password: "secret" })).toBe(true);
      expect(containsForbiddenKeys({ user_id: "uuid-123" })).toBe(true);
      expect(containsForbiddenKeys({ token: "jwt-token" })).toBe(true);
      expect(containsForbiddenKeys({ dob: "1995-01-01" })).toBe(true);

      expect(containsForbiddenKeys({ type: "hydration_logged", glasses: 5 })).toBe(false);
      expect(containsForbiddenKeys({ type: "mood_logged", mood: "calm" })).toBe(false);
    });
  });

  /* ── 6. Event Metadata Remains Minimal ── */
  describe("6. Minimum-Necessary Metadata Guarantee", () => {
    it("strips user IDs, emails, auth tokens, passwords, and DOB from events", () => {
      const pollutedEvent = {
        type: "hydration_logged",
        glasses: 4,
        user_id: "123e4567-e89b-12d3-a456-426614174000",
        userId: "uuid-999",
        email: "privacy@bloomwithin.app",
        password: "supersecretpassword",
        token: "bearer-token-123",
        dob: "1990-05-12",
        session: { id: "sess-123" },
      };

      const sanitized = sanitizeBloomEvent(pollutedEvent);
      expect(sanitized).not.toBeNull();
      expect(sanitized?.type).toBe("hydration_logged");

      const serialized = JSON.stringify(sanitized);
      expect(serialized).not.toContain("123e4567-e89b-12d3-a456-426614174000");
      expect(serialized).not.toContain("uuid-999");
      expect(serialized).not.toContain("privacy@bloomwithin.app");
      expect(serialized).not.toContain("supersecretpassword");
      expect(serialized).not.toContain("bearer-token-123");
      expect(serialized).not.toContain("1990-05-12");
      expect(serialized).not.toContain("sess-123");

      const keys = Object.keys(sanitized as object);
      expect(keys.sort()).toEqual(["glasses", "timestamp", "type"]);
    });
  });

  /* ── 7. No AI or External Provider Calls Occur ── */
  describe("7. Zero AI / LLM Provider Calls", () => {
    it("event emission executes synchronously and in-memory without invoking Gemini or any AI provider", () => {
      const originalFetch = globalThis.fetch;
      let fetchCalled = false;
      globalThis.fetch = (() => {
        fetchCalled = true;
        return Promise.resolve(new Response());
      }) as typeof fetch;

      try {
        emitHydrationLogged(7);
        emitMoodLogged("blooming");
        emitSymptomLogged(["headache"]);
        emitJournalSaved("calm");
        emitPeriodStarted();

        // Ensure zero network / AI calls were dispatched
        expect(fetchCalled).toBe(false);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it("event system does not persist events to localStorage or database", () => {
      // Before emission
      const initialCount = getRecentBloomEvents().length;

      emitHydrationLogged(5);
      emitMoodLogged("tender");

      // In-memory ring buffer tracks recent events
      const history = getRecentBloomEvents();
      expect(history.length).toBe(initialCount + 2);

      // Verify that nothing is written to window.localStorage under a persistent event key
      if (typeof window !== "undefined" && window.localStorage) {
        expect(window.localStorage.getItem("bloom.events")).toBeNull();
        expect(window.localStorage.getItem("bloom.events.v1")).toBeNull();
      }
    });
  });

  /* ── 8. Existing Store Integration ── */
  describe("8. Existing Store Integration", () => {
    it("emits events when store setter functions are called in a browser environment", () => {
      const storage: Record<string, string> = {};
      const origWindow = globalThis.window;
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

      try {
        const events: BloomEvent[] = [];
        subscribeAllBloomEvents((e) => events.push(e));

        setWaterFor("2026-9-16", 6, false);
        setMoodFor("2026-9-16", "radiant", false);
        setSymptomsFor("2026-9-16", ["headache", "warm bath"], false);
        setOnPeriodFor("2026-9-16", true, false);

        expect(
          events.some(
            (e) => e.type === "hydration_logged" && (e as { glasses: number }).glasses === 6,
          ),
        ).toBe(true);
        expect(
          events.some(
            (e) => e.type === "mood_logged" && (e as { mood: string }).mood === "radiant",
          ),
        ).toBe(true);
        expect(events.some((e) => e.type === "symptom_logged")).toBe(true);
        expect(events.some((e) => e.type === "self_care_logged")).toBe(true);
        expect(events.some((e) => e.type === "period_started")).toBe(true);
      } finally {
        globalThis.window = origWindow;
      }
    });
  });
});
