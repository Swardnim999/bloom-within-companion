import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MotionConfig } from "motion/react";
import * as actualRouter from "@tanstack/react-router";

mock.module("@tanstack/react-router", () => ({
  ...actualRouter,
  createFileRoute: () => (config: Record<string, unknown>) => ({ ...config, options: config }),
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href: to, ...props }, children),
  useNavigate: () => () => {},
}));

const {
  CompanionBreathing,
  CompanionBreathingOrb,
  resolveCompanionBreathingPlan,
} = await import("./CompanionBreathing");
const { COMPANION_BREATHING_TIMING, ORGANIC_EASE } = await import("@/lib/motion/bloom-motion");
const { Route: CompanionRoute } = await import("@/routes/_authenticated/companion");
const { clearConversationStore, setConversationMessages } =
  await import("@/lib/companion/conversation-store");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const CompanionScreen = (() => {
  const r = CompanionRoute as RouteLike | undefined;
  return (r?.component ?? r?.options?.component)!;
})();

describe("Bloom in Motion Phase 5 — Companion Breathing", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    clearConversationStore();

    const mockStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = String(val);
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
      clear: () => {
        storage = {};
      },
      key: (i: number) => Object.keys(storage)[i] ?? null,
      get length() {
        return Object.keys(storage).length;
      },
    };

    globalThis.window = {
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    clearConversationStore();
    globalThis.window = origWindow;
  });

  describe("1. Static Idle State & Pending Activation", () => {
    it("renders nothing for CompanionBreathing and stays static for orb when idle (active=false)", () => {
      const idlePlan = resolveCompanionBreathingPlan({
        isPending: false,
        isMounted: true,
        prefersReducedMotion: false,
      });
      expect(idlePlan).toEqual({
        shouldRender: false,
        shouldAnimate: false,
        state: "idle",
      });

      const emptyIndicatorHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathing, { active: false }),
      );
      expect(emptyIndicatorHtml).toBe("");

      const idleOrbHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathingOrb, { active: false }),
      );
      expect(idleOrbHtml).toContain('data-companion-breathing-orb="idle"');
      expect(idleOrbHtml).toContain('data-companion-breathing-core="idle"');
      expect(idleOrbHtml).toContain('style="transform:none"');
    });

    it("renders breathing floral orb, synchronized aura/halo, and accessible status only when active", () => {
      const activePlan = resolveCompanionBreathingPlan({
        isPending: true,
        isMounted: true,
        prefersReducedMotion: false,
      });
      expect(activePlan).toEqual({
        shouldRender: true,
        shouldAnimate: true,
        state: "active",
      });

      const activeHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathing, { active: true }),
      );
      expect(activeHtml).toContain('data-companion-breathing-indicator="active"');
      expect(activeHtml).toContain('role="status"');
      expect(activeHtml).toContain('aria-live="polite"');
      expect(activeHtml).toContain('data-companion-breathing-orb="active"');
      expect(activeHtml).toContain('aria-hidden="true"');
      expect(activeHtml).toContain('data-companion-breathing-aura="active"');
      expect(activeHtml).toContain('data-companion-breathing-halo="active"');
      expect(activeHtml).toContain('data-companion-breathing-core="active"');
      expect(activeHtml).toContain("Bloom is listening...");
    });
  });

  describe("2. Request Lifecycle, Termination, Fallback & Determinism Safeguards", () => {
    it("terminates breathing immediately on arrival/error/timeout/fallback without artificial delay", () => {
      // Transitioning from active=true back to active=false yields zero pending markup immediately
      const pendingHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathing, { active: true }),
      );
      expect(pendingHtml).toContain("Bloom is listening...");

      const settledHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathing, { active: false }),
      );
      expect(settledHtml).toBe("");

      // Unmounted component plan stops breathing immediately
      const unmountedPlan = resolveCompanionBreathingPlan({
        isPending: true,
        isMounted: false,
        prefersReducedMotion: false,
      });
      expect(unmountedPlan).toEqual({
        shouldRender: false,
        shouldAnimate: false,
        state: "idle",
      });
    });

    it("binds breathing strictly to isTyping in CompanionScreen and clears in finally blocks", () => {
      const companionSrc = readFileSync(
        resolve(process.cwd(), "src/routes/_authenticated/companion.tsx"),
        "utf8",
      );

      // Uses CompanionBreathing driven by real isTyping state, with old spinning flower removed
      expect(companionSrc).toContain(
        "<CompanionBreathing active={isTyping} reducedMotion={prefersReducedMotion} />",
      );
      expect(companionSrc).not.toContain("animate-spin");

      // Fast deterministic local intents return before setIsTyping(true)
      const navIdx = companionSrc.indexOf("matchNavigationIntent(trimmed)");
      const writeIdx = companionSrc.indexOf("matchWriteActionIntent(trimmed)");
      const typingTrueIdx = companionSrc.indexOf("setIsTyping(true);");
      expect(navIdx).toBeGreaterThan(-1);
      expect(writeIdx).toBeGreaterThan(-1);
      expect(navIdx).toBeLessThan(typingTrueIdx);
      expect(writeIdx).toBeLessThan(typingTrueIdx);

      // Both handleSend & handleConfirmWrite clear setIsTyping(false) in finally
      const finallyClearMatches = companionSrc.match(/finally\s*\{\s*setIsTyping\(false\)/g) ?? [];
      expect(finallyClearMatches.length).toBeGreaterThanOrEqual(2);

      // Clear conversation resets pending indicator immediately
      expect(/clearConversation\(\);\s+setIsTyping\(false\)/.test(companionSrc)).toBe(true);
    });
  });

  describe("3. Reduced Motion, Timing Budget & Performance Hygiene", () => {
    it("renders static accessible indicator without breathing loops under in-app or MotionConfig reduced motion", () => {
      const reducedPlan = resolveCompanionBreathingPlan({
        isPending: true,
        isMounted: true,
        prefersReducedMotion: true,
      });
      expect(reducedPlan).toEqual({
        shouldRender: true,
        shouldAnimate: false,
        state: "reduced",
      });

      const explicitReducedHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathing, { active: true, reducedMotion: true }),
      );
      expect(explicitReducedHtml).toContain('data-companion-breathing-indicator="reduced"');
      expect(explicitReducedHtml).toContain('data-companion-breathing-orb="reduced"');
      expect(explicitReducedHtml).toContain('data-companion-breathing-core="reduced"');
      expect(explicitReducedHtml).toContain("Bloom is listening...");
      expect(explicitReducedHtml).toContain('style="opacity:1;transform:none"');
      expect(explicitReducedHtml).not.toContain('style="opacity:0;"');
      expect(explicitReducedHtml).not.toContain('style="opacity:0"');

      const configReducedHtml = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(CompanionBreathing, { active: true }),
        ),
      );
      expect(configReducedHtml).toContain('data-companion-breathing-indicator="reduced"');
      expect(configReducedHtml).toContain('style="opacity:1;transform:none"');

      // CompanionScreen welcome state also settles cleanly under MotionConfig reduced motion
      const welcomeReducedHtml = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(CompanionScreen),
        ),
      );
      expect(welcomeReducedHtml).toContain("I&#x27;m here with you.");
      expect(welcomeReducedHtml).not.toContain('style="opacity:0;');
      expect(welcomeReducedHtml).not.toContain('style="opacity:0"');
    });

    it("adheres strictly to approved Companion Breathing timing bounds and avoids blur animations", () => {
      expect(ORGANIC_EASE).toEqual([0.22, 1, 0.36, 1]);
      expect(COMPANION_BREATHING_TIMING.cycleDuration).toBeGreaterThanOrEqual(2.8);
      expect(COMPANION_BREATHING_TIMING.cycleDuration).toBeLessThanOrEqual(3.2);
      expect(COMPANION_BREATHING_TIMING.orbPeakScale).toBeGreaterThan(1);
      expect(COMPANION_BREATHING_TIMING.orbPeakScale).toBeLessThanOrEqual(1.1);
      expect(COMPANION_BREATHING_TIMING.indicatorEntranceDuration).toBeGreaterThanOrEqual(0.18);
      expect(COMPANION_BREATHING_TIMING.indicatorEntranceDuration).toBeLessThanOrEqual(0.24);
      expect(COMPANION_BREATHING_TIMING.responseSettleDuration).toBeGreaterThanOrEqual(0.18);
      expect(COMPANION_BREATHING_TIMING.responseSettleDuration).toBeLessThanOrEqual(0.24);

      const breathingSrc = readFileSync(
        resolve(process.cwd(), "src/components/motion/CompanionBreathing.tsx"),
        "utf8",
      );
      expect(breathingSrc).not.toContain("blur(");
      expect(breathingSrc).not.toContain("setTimeout");
      expect(breathingSrc).not.toContain("setInterval");
    });
  });

  describe("4. Preservation of Existing Companion Chat Screen", () => {
    it("preserves Companion greeting, fixed input bar, send control, and message rendering", () => {
      const idleScreenHtml = renderToStaticMarkup(React.createElement(CompanionScreen));
      expect(idleScreenHtml).toContain("Speak softly to Bloom...");
      expect(idleScreenHtml).toContain('aria-label="Send reflection"');
      expect(idleScreenHtml).not.toContain("data-companion-breathing-indicator");

      setConversationMessages([
        {
          id: "u1",
          sender: "user",
          text: "I feel a bit tired today.",
          timestamp: "10:00 AM",
        },
        {
          id: "c1",
          sender: "companion",
          text: "I am right here with you. Take a soft breath.",
          timestamp: "10:00 AM",
        },
      ]);

      const activeChatHtml = renderToStaticMarkup(React.createElement(CompanionScreen));
      expect(activeChatHtml).toContain("Bloom Companion");
      expect(activeChatHtml).toContain("I feel a bit tired today.");
      expect(activeChatHtml).toContain("I am right here with you. Take a soft breath.");
      expect(activeChatHtml).toContain('aria-label="Begin anew"');
      expect(activeChatHtml).not.toContain("data-companion-breathing-indicator");

      // Scroll clearance, safe-area padding, and overflow-x-clip prevent fixed bar occlusion
      expect(activeChatHtml).toContain("overflow-x-clip");
      expect(activeChatHtml).toContain("pb-[calc(11.5rem+env(safe-area-inset-bottom,0px))]");
      expect(activeChatHtml).toContain("scroll-mb-[calc(10.5rem+env(safe-area-inset-bottom,0px))]");
      expect(activeChatHtml).toContain("bottom-[calc(5.75rem+env(safe-area-inset-bottom,0px))]");

      // Enhanced default orb dimensions (~30px)
      const activeIndicatorHtml = renderToStaticMarkup(
        React.createElement(CompanionBreathing, { active: true }),
      );
      expect(activeIndicatorHtml).toContain("width:30px;height:30px");

      // Smart scroll preserves history reading when scrolled up and scrolls immediately on pending turn
      const companionSrc = readFileSync(
        resolve(process.cwd(), "src/routes/_authenticated/companion.tsx"),
        "utf8",
      );
      expect(companionSrc).toContain("isUserNearBottomRef");
      expect(companionSrc).toContain('isTyping || prefersReducedMotion ? "auto" : "smooth"');
    });
  });
});
