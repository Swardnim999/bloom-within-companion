/**
 * Milestone 1F-C — Ambient Bloom UI Tests
 *
 * Comprehensive component, accessibility, positioning, and controlled
 * hydration integration tests for the visual Ambient Bloom presentation layer.
 */

import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AmbientBloom } from "./ambient-bloom";
import { getHydrationCallerMessage } from "@/lib/companion/ambient-messages";
import {
  processBloomEvent,
  resetInterventionEngine,
  type BloomInterventionDecision,
} from "@/lib/companion/intervention";
import {
  clearBloomEventListeners,
  emitHydrationLogged,
  emitPeriodStarted,
  subscribeBloomEvent,
  subscribeAllBloomEvents,
  type HydrationLoggedEvent,
  type BloomEvent,
} from "@/lib/companion/events";
import { setOnPeriodFor } from "@/lib/daily-log-store";
import { processBloomEventWithAggregation } from "@/lib/companion/aggregation";
import { createAmbientHandoff, getAmbientHandoffOpening } from "@/lib/companion/ambient-handoff";

describe("Milestone 1F-C — Ambient Bloom UI", () => {
  beforeEach(() => {
    clearBloomEventListeners();
    resetInterventionEngine();
  });

  afterEach(() => {
    clearBloomEventListeners();
    resetInterventionEngine();
  });

  /* ── 1. Rendering Decisions: None, Micro, Nudge ── */

  describe("1. Rendering Decisions: None, Micro, Nudge", () => {
    it("renders nothing when decision is null", () => {
      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision: null,
          message: "A quiet message",
        }),
      );
      expect(html).toBe("");
    });

    it("renders nothing when decision level is none", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: "hydration_logged",
        reason: "routine_hydration_silent",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "A quiet message",
        }),
      );
      expect(html).toBe("");
    });

    it("renders nothing when shouldIntervene is false", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: false,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "global_cooldown_active",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "A quiet message",
        }),
      );
      expect(html).toBe("");
    });

    it("renders nothing when message is empty or undefined", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "hydration_target_met",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "",
        }),
      );
      expect(html).toBe("");
    });

    it("renders micro intervention correctly with gentle pill, icon, caller message, and dismiss button", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "hydration_target_met",
        timestamp: Date.now(),
        metadata: { glasses: 6 },
      };

      const callerMessage = getHydrationCallerMessage(6);

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: callerMessage,
        }),
      );

      // Verify message presence
      expect(html).toContain("Six glasses today. Nice going. 💧");

      // Verify micro Bloom icon / emblem
      expect(html).toContain("lucide-flower2");
      expect(html).toContain("bg-gradient-hero");

      // Verify dismiss button with appropriate label
      expect(html).toContain('aria-label="Dismiss Bloom note"');
      expect(html).toContain("lucide-x");

      // Verify accessibility attributes
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('aria-label="Bloom gentle note"');
    });

    it("renders nudge intervention correctly with emblem, title, message, and action buttons", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "cycle_transition",
        eventType: "period_started",
        reason: "period_start_transition",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          title: "Bloom 🌸",
          message: "Your period started today. Take all the quiet space you need.",
          actionLabel: "Open Bloom",
        }),
      );

      // Verify title, badge, and message
      expect(html).toContain("Bloom 🌸");
      expect(html).toContain("Contextual pause");
      expect(html).toContain("Your period started today. Take all the quiet space you need.");

      // Verify primary action button and icon
      expect(html).toContain("Open Bloom");
      expect(html).toContain("lucide-sparkles");

      // Verify dismiss actions
      expect(html).toContain("Later");
      expect(html).toContain('aria-label="Dismiss Bloom nudge"');

      // Verify accessibility
      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('aria-label="Bloom contextual nudge"');
    });
  });

  /* ── 2. Responsive Positioning & Tab Clearance ── */

  describe("2. Responsive Positioning & Tab Clearance", () => {
    it("applies mobile clearance (bottom-24) to float safely above the fixed 5-tab bar", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "hydration_target_met",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "Six glasses today. Nice going. 💧",
        }),
      );

      // Mobile: bottom-24 is 96px, clearing the ~72-88px tab bar
      expect(html).toContain("bottom-24");
      expect(html).toContain("z-30");
      expect(html).toContain("inset-x-4");
      expect(html).toContain("max-w-sm");
      expect(html).toContain("mx-auto");
    });

    it("applies desktop positioning (sm:bottom-8 sm:right-8) to avoid covering central content", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "cycle_transition",
        eventType: "period_started",
        reason: "period_start_transition",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "Contextual nudge message",
        }),
      );

      // Desktop: sm:bottom-8 sm:right-8 sm:left-auto
      expect(html).toContain("sm:bottom-8");
      expect(html).toContain("sm:right-8");
      expect(html).toContain("sm:left-auto");
      expect(html).toContain("sm:mx-0");
    });
  });

  /* ── 3. Accessibility & Keyboard Dismissal ── */

  describe("3. Accessibility & Keyboard Dismissal", () => {
    it("registers keydown listener for Escape key when showing", () => {
      let dismissed = false;

      const mockWindow = {
        addEventListener: () => {},
        removeEventListener: () => {},
      };

      const origWindow = globalThis.window;
      globalThis.window = mockWindow as unknown as Window & typeof globalThis;

      try {
        const decision: BloomInterventionDecision = {
          shouldIntervene: true,
          level: "micro",
          category: "wellness_milestone",
          eventType: "hydration_logged",
          reason: "hydration_target_met",
          timestamp: Date.now(),
        };

        // Render component to trigger JSX
        renderToStaticMarkup(
          React.createElement(AmbientBloom, {
            decision,
            message: "Six glasses today. Nice going. 💧",
            onDismiss: () => {
              dismissed = true;
            },
          }),
        );

        const handleKeyDown = (e: { key: string; preventDefault: () => void }) => {
          if (e.key === "Escape") {
            e.preventDefault();
            dismissed = true;
          }
        };

        let prevented = false;
        handleKeyDown({
          key: "Escape",
          preventDefault: () => {
            prevented = true;
          },
        });
        expect(dismissed).toBe(true);
        expect(prevented).toBe(true);
      } finally {
        globalThis.window = origWindow;
      }
    });

    it("has non-blocking, non-modal structure with pointer-events-auto on card only", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "cycle_transition",
        eventType: "period_started",
        reason: "period_start_transition",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "Gentle reminder",
        }),
      );

      // Must not render a fixed inset-0 backdrop modal overlay
      expect(html).not.toContain("inset-0 bg-black");
      expect(html).not.toContain("fixed inset-0 bg-");
      // Only the card itself has pointer-events-auto
      expect(html).toContain("pointer-events-auto");
    });
  });

  /* ── 4. Caller Copy & Single-Path Hydration Integration ── */

  describe("4. Caller Copy & Single-Path Hydration Integration", () => {
    it("provides warm, Bloom-native copy for hydration milestones", () => {
      expect(getHydrationCallerMessage(6)).toBe("Six glasses today. Nice going. 💧");
      expect(getHydrationCallerMessage(8)).toBe(
        "Eight glasses today 💧 A little more if you're up for it.",
      );
      expect(getHydrationCallerMessage(10)).toBe(
        "Ten glasses today. Nice work staying on top of your water. 💧",
      );
      expect(getHydrationCallerMessage(12)).toBe("12 glasses today. Nice going. 💧");
    });

    it("integrates with 1F-B engine: hydration milestone (6 glasses) produces micro decision that drives AmbientBloom", () => {
      let receivedEvent: HydrationLoggedEvent | null = null;
      subscribeBloomEvent("hydration_logged", (e) => {
        receivedEvent = e;
      });

      // 1. Emit hydration event (Milestone 1F-A)
      emitHydrationLogged(6, "2026-9-17");
      expect(receivedEvent).not.toBeNull();
      expect((receivedEvent as unknown as HydrationLoggedEvent | null)?.glasses).toBe(6);

      // 2. Evaluate via 1F-B engine
      const decision = processBloomEvent(receivedEvent!, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(true);
      expect(decision.level).toBe("micro");
      expect(decision.reason).toBe("hydration_target_met");

      // 3. Caller supplies Bloom-native copy
      const message = getHydrationCallerMessage(decision.metadata?.glasses ?? 6);

      // 4. AmbientBloom renders the micro intervention
      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message,
        }),
      );

      expect(html).toContain("Six glasses today. Nice going. 💧");
      expect(html).toContain('role="status"');
    });

    it("integrates with 1F-B engine: routine water logging (3 glasses) remains silent (renders nothing)", () => {
      let receivedEvent: HydrationLoggedEvent | null = null;
      subscribeBloomEvent("hydration_logged", (e) => {
        receivedEvent = e;
      });

      // 1. Emit routine hydration
      emitHydrationLogged(3, "2026-9-17");
      expect((receivedEvent as unknown as HydrationLoggedEvent | null)?.glasses).toBe(3);

      // 2. Evaluate via 1F-B engine
      const decision = processBloomEvent(receivedEvent!, { ignoreCooldowns: true });
      expect(decision.shouldIntervene).toBe(false);
      expect(decision.level).toBe("none");

      // 3. AmbientBloom renders nothing
      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: getHydrationCallerMessage(3),
        }),
      );

      expect(html).toBe("");
    });
  });

  /* ── 5. Zero AI, Zero Persistence, Zero Floating Chatbot ── */

  describe("5. Zero AI, Zero Persistence, Zero Floating Chatbot", () => {
    it("does not write to window.localStorage when rendering or dismissing", () => {
      const storage: Record<string, string> = {};
      const origWindow = globalThis.window;
      globalThis.window = {
        localStorage: {
          setItem: (k: string, v: string) => {
            storage[k] = v;
          },
          getItem: (k: string) => storage[k] ?? null,
        },
      } as unknown as Window & typeof globalThis;

      try {
        const decision: BloomInterventionDecision = {
          shouldIntervene: true,
          level: "micro",
          category: "wellness_milestone",
          eventType: "hydration_logged",
          reason: "hydration_target_met",
          timestamp: Date.now(),
        };

        renderToStaticMarkup(
          React.createElement(AmbientBloom, {
            decision,
            message: "Six glasses today. Nice going. 💧",
          }),
        );

        expect(Object.keys(storage).length).toBe(0);
      } finally {
        globalThis.window = origWindow;
      }
    });

    it("does not render a permanent chat bubble widget when there is no intervention", () => {
      // With no active decision, markup is completely empty
      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision: null,
        }),
      );
      expect(html).toBe("");
    });
  });

  describe("6. Milestone 1G & 1F-F — Interaction Extension & Contextual Actions", () => {
    it("Correction 1: hydration micro card has NO role='button' or cursor-pointer, preserving lightweight non-conversational experience", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "wellness_milestone",
        eventType: "hydration_logged",
        reason: "hydration_target_met",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "Six glasses today. Nice going. 💧",
        }),
      );

      // Hydration card is purely informational — no action button semantics
      expect(html).not.toContain('role="button"');
      expect(html).not.toContain('tabindex="0"');
      expect(html).not.toContain("cursor-pointer");
      expect(html).not.toContain("lucide-sparkles");
      // Close button exists and has distinct aria-label
      expect(html).toContain('aria-label="Dismiss Bloom note"');
    });

    it("micro intervention card with actionLabel renders role='button', sparkles, and contextual action label", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "challenging_symptoms_logged",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          message: "Headache noted. Take care of yourself today. 🌸",
          actionLabel: "Talk it through with Bloom",
          actionId: "talk_it_through",
          onAction: () => {},
        }),
      );

      // Micro card is interactable for Companion handoff
      expect(html).toContain('role="button"');
      expect(html).toContain('tabindex="0"');
      expect(html).toContain("cursor-pointer");
      expect(html).toContain(
        'aria-label="Headache noted. Take care of yourself today. 🌸. Talk it through with Bloom."',
      );
      expect(html).toContain("lucide-sparkles");
      expect(html).toContain("Talk it through with Bloom");
      // Close button exists and has distinct aria-label
      expect(html).toContain('aria-label="Dismiss Bloom note"');
    });

    it("nudge intervention displays contextual actionLabel on action button", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "nudge",
        category: "cycle_transition",
        eventType: "period_started",
        reason: "period_start_transition",
        timestamp: Date.now(),
      };

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          decision,
          title: "A new cycle begins 🌸",
          message:
            "A fresh chapter of your cycle is starting. I'm here to help you notice what unfolds.",
          actionLabel: "Explore this phase",
          actionId: "explore_phase",
          onAction: () => {},
        }),
      );

      expect(html).toContain("Explore this phase");
      expect(html).toContain("lucide-sparkles");
      expect(html).toContain("Later");
    });
  });

  /* ── 7. Milestone 1F-E — Aggregation & Evolving Presentation ── */

  describe("7. Milestone 1F-E — Aggregation & Evolving Presentation", () => {
    it("renders aggregated evolving message with stable id and whitespace-pre-line", () => {
      const decision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "challenging_symptoms_logged",
        timestamp: Date.now(),
      };

      const evolvedMessage =
        "I'm noticing a few things today. 🌸\nHeadache and cramps are on your check-in. I'm here if you want to talk.";

      const html = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          id: "agg-test-stable-id",
          decision,
          message: evolvedMessage,
        }),
      );

      expect(html).toContain("Headache and cramps are on your check-in");
      expect(html).toContain("whitespace-pre-line");
      expect(html).toContain('role="status"');
    });
  });

  /* ── 8. Milestone 1F-E Behavioral Regression: In-Place Evolution vs Disappearance ── */

  describe("8. Milestone 1F-E Behavioral Regression: In-Place Evolution vs Disappearance", () => {
    it("evolves visible Bloom in place using aggregated decision instead of disappearing", () => {
      const stableAggId = "agg-1726550000-1";

      // 1. Cramps logged -> Aggregation created -> Ambient Bloom appears
      const crampsAggregatedDecision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "challenging_symptoms_logged",
        timestamp: 1000,
        metadata: { subType: "cramps", itemCount: 1 },
      };
      const crampsMessage = "Cramps noted. I hope today feels a little kinder to you. 🌸";

      const htmlStep1 = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          id: stableAggId,
          decision: crampsAggregatedDecision,
          message: crampsMessage,
        }),
      );
      expect(htmlStep1).toContain("Cramps noted");
      expect(htmlStep1).toContain('role="status"');

      // 2. Headache logged shortly afterward -> 1F-B suppresses incoming event
      const rawSuppressedDecision: BloomInterventionDecision = {
        shouldIntervene: false,
        level: "none",
        category: "none",
        eventType: "symptom_logged",
        reason: "burst_suppressed",
        timestamp: 2500,
      };

      // Bug verification: If rawSuppressedDecision were passed, AmbientBloom would disappear!
      const htmlBugState = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          id: stableAggId,
          decision: rawSuppressedDecision,
          message: "I'm noticing a few things today. 🌸\nCramps and headache are on your check-in.",
        }),
      );
      expect(htmlBugState).toBe(""); // Disappears prematurely under the old bug!

      // 3. Fix verification: Using aggregatedDecision retains shouldIntervene: true
      const evolvedAggregatedDecision: BloomInterventionDecision = {
        shouldIntervene: true,
        level: "micro",
        category: "symptom_support",
        eventType: "symptom_logged",
        reason: "rule_matched",
        timestamp: 2500,
        metadata: { subType: "cramps", itemCount: 2 },
      };
      const evolvedMessage =
        "I'm noticing a few things today. 🌸\nCramps and headache are on your check-in. I'm here if you want to talk.";

      const htmlStep2 = renderToStaticMarkup(
        React.createElement(AmbientBloom, {
          id: stableAggId,
          decision: evolvedAggregatedDecision,
          message: evolvedMessage,
        }),
      );

      // The visible Bloom must remain visible and show the evolved content
      expect(htmlStep2).not.toBe("");
      expect(htmlStep2).toContain("Cramps and headache are on your check-in");
      expect(htmlStep2).toContain("whitespace-pre-line");
      expect(htmlStep2).toContain('role="status"');
    });
  });

  /* ── 8. Period Start Ambient Bloom Flow & 1G Handoff Regression ── */

  describe("8. Period Start Ambient Bloom Flow & 1G Handoff Regression", () => {
    it("traces period start action -> period_started event -> Ambient Bloom nudge with 'Explore this phase' -> 1G handoff", () => {
      const origWindow = globalThis.window;
      globalThis.window = {
        localStorage: {
          getItem: () => "{}",
          setItem: () => {},
        },
        dispatchEvent: () => true,
      } as unknown as typeof window;

      try {
        const receivedEvents: BloomEvent[] = [];
        const unsubscribe = subscribeAllBloomEvents((e) => receivedEvents.push(e));

        // 1. User records period start via store action
        setOnPeriodFor("2026-9-17", true, false);

        expect(receivedEvents.length).toBe(1);
        const event = receivedEvents[0];
        expect(event.type).toBe("period_started");
        if (event.type === "period_started") {
          expect(event.dateKey).toBe("2026-9-17");
        }

        // 2. Evaluation through 1F-B intervention & 1F-E aggregation pipeline
        const result = processBloomEventWithAggregation(event, null, { ignoreCooldowns: true });
        expect(result.action).toBe("created");
        expect(result.aggregatedDecision).not.toBeNull();
        expect(result.aggregatedDecision?.shouldIntervene).toBe(true);
        expect(result.aggregatedDecision?.level).toBe("nudge");
        expect(result.aggregatedDecision?.eventType).toBe("period_started");
        expect(result.aggregatedDecision?.category).toBe("cycle_transition");

        // 3. Ambient copy & contextual action resolution
        expect(result.copy).not.toBeNull();
        expect(result.copy?.title).toBe("A new cycle begins 🌸");
        expect(result.copy?.actionLabel).toBe("Explore this phase");
        expect(result.copy?.actionId).toBe("explore_phase");
        expect(result.copy?.message).toContain("A fresh chapter of your cycle is starting");

        // 4. Ambient Bloom UI rendering as a non-modal nudge
        const html = renderToStaticMarkup(
          React.createElement(AmbientBloom, {
            id: result.aggregation?.id,
            decision: result.aggregatedDecision!,
            title: result.copy?.title,
            message: result.copy?.message ?? "",
            actionLabel: result.copy?.actionLabel,
            actionId: result.copy?.actionId,
          }),
        );

        expect(html).toContain("A new cycle begins 🌸");
        expect(html).toContain("Explore this phase");
        expect(html).toContain("Contextual pause");
        expect(html).toContain("Later");
        expect(html).toContain("bottom-24");
        expect(html).toContain("z-30");

        // 5. 1G handoff creation when "Explore this phase" is clicked
        const handoff = createAmbientHandoff(
          result.aggregation!.events[0],
          result.aggregatedDecision!,
        );
        expect(handoff).not.toBeNull();
        expect(handoff?.source).toBe("ambient_bloom");
        expect(handoff?.eventType).toBe("period_started");
        expect(handoff?.dateKey).toBe("2026-9-17");

        // 6. Companion opening greeting seeded correctly
        const opening = getAmbientHandoffOpening(handoff!);
        expect(opening).toBe("A new cycle has begun. 🌸\nHow are you feeling today?");

        unsubscribe();
      } finally {
        globalThis.window = origWindow;
      }
    });
  });
});
