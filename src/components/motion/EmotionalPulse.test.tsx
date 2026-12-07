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
  EmotionalPulseIcon,
  EmotionalPulseRipple,
  resolveMoodPulsePlan,
} = await import("./EmotionalPulse");
const { EMOTIONAL_PULSE_TIMING, ORGANIC_EASE } = await import("@/lib/motion/bloom-motion");
const { Route: DashboardRoute } = await import("@/routes/_authenticated/dashboard");
const { Route: CycleRoute } = await import("@/routes/_authenticated/cycle");
const { Route: JournalRoute } = await import("@/routes/_authenticated/journal");
const {
  MOOD_KEYS,
  getMoodFor,
  setMoodFor,
  clearLocalMoods,
  todayKey,
} = await import("@/lib/mood-store");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const resolveRouteComponent = (route: unknown): React.ComponentType => {
  const r = route as RouteLike | undefined;
  return (r?.component ?? r?.options?.component)!;
};

const HomeDashboard = resolveRouteComponent(DashboardRoute);
const CycleScreen = resolveRouteComponent(CycleRoute);
const JournalScreen = resolveRouteComponent(JournalRoute);

describe("Bloom in Motion Phase 4 — Emotional Pulse", () => {
  let storage: Record<string, string> = {};
  let dispatchedEvents: Array<{ type: string; detail?: unknown }> = [];
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    storage = {};
    dispatchedEvents = [];
    origWindow = globalThis.window;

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
      dispatchEvent: (evt: Event) => {
        dispatchedEvents.push({
          type: evt.type,
          detail: (evt as CustomEvent).detail,
        });
        return true;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  describe("1. Cross-Screen Mood State Consistency & Accessible Selection", () => {
    it("reflects identical stored mood state across Home, Cycle, and Journal without replaying pulse on initial render", () => {
      const key = todayKey();
      setMoodFor(key, "calm", false);

      for (const Comp of [HomeDashboard, CycleScreen, JournalScreen]) {
        const html = renderToStaticMarkup(React.createElement(Comp));

        // Exactly 1 mood button pressed ("Calm") and the other 6 unpressed
        // (Scoped to data-emotional-mood buttons so unrelated controls like Dashboard Hydration glasses are excluded.)
        const moodButtons = html.match(/<button[^>]*data-emotional-mood="[^"]+"[^>]*>/g) ?? [];
        const pressedCount = moodButtons.filter((b) => b.includes('aria-pressed="true"')).length;
        const unpressedCount = moodButtons.filter((b) => b.includes('aria-pressed="false"')).length;
        expect(moodButtons.length).toBe(MOOD_KEYS.length);
        expect(pressedCount).toBe(1);
        expect(unpressedCount).toBe(MOOD_KEYS.length - 1);

        // No celebratory ripple/icon pulse fired during initial mount/navigation
        expect(html).not.toContain('data-emotional-pulse-ripple="true"');
        expect(html).not.toContain('data-emotional-pulse-icon="active"');
      }

      // Preserve distinct layout-specific contextual reflection copy on Cycle & Journal
      const cycleHtml = renderToStaticMarkup(React.createElement(CycleScreen));
      const journalHtml = renderToStaticMarkup(React.createElement(JournalScreen));
      expect(cycleHtml).toContain("A peaceful day is a gift — breathe it in.");
      expect(journalHtml).toContain("Peace is not the absence of feeling — it is presence.");
    });

    it("renders zero pressed moods and hides reflection boxes when unselected (deselected state)", () => {
      for (const Comp of [HomeDashboard, CycleScreen, JournalScreen]) {
        const html = renderToStaticMarkup(React.createElement(Comp));
        const moodButtons = html.match(/<button[^>]*data-emotional-mood="[^"]+"[^>]*>/g) ?? [];
        expect(moodButtons.length).toBe(MOOD_KEYS.length);
        expect(moodButtons.some((b) => b.includes('aria-pressed="true"'))).toBe(false);
        expect(moodButtons.filter((b) => b.includes('aria-pressed="false"')).length).toBe(
          MOOD_KEYS.length,
        );
      }
    });
  });

  describe("2. Transition Planner: Rapid Switching, Deselection & Suppression Safeguards", () => {
    it("pulses ONLY for intentional local selection and rapid emotion switches", () => {
      const selectFirst = resolveMoodPulsePlan({
        previousMood: null,
        currentMood: "blooming",
        pendingTapMood: "blooming",
        previousContextKey: "2026-12-7",
        currentContextKey: "2026-12-7",
        isInitialMount: false,
        isExternalOrReconciled: false,
        prefersReducedMotion: false,
      });
      expect(selectFirst).toEqual({ shouldPulse: true, pulsedMoodKey: "blooming" });

      const rapidSwitch = resolveMoodPulsePlan({
        previousMood: "blooming",
        currentMood: "radiant",
        pendingTapMood: "radiant",
        previousContextKey: "2026-12-7",
        currentContextKey: "2026-12-7",
        isInitialMount: false,
        isExternalOrReconciled: false,
        prefersReducedMotion: false,
      });
      expect(rapidSwitch).toEqual({ shouldPulse: true, pulsedMoodKey: "radiant" });

      // Deselection back to null does not trigger celebratory pulse
      const deselect = resolveMoodPulsePlan({
        previousMood: "radiant",
        currentMood: null,
        pendingTapMood: null,
        previousContextKey: "2026-12-7",
        currentContextKey: "2026-12-7",
        isInitialMount: false,
        isExternalOrReconciled: false,
        prefersReducedMotion: false,
      });
      expect(deselect).toEqual({ shouldPulse: false, pulsedMoodKey: null });
    });

    it("suppresses pulses on initial mount, re-renders, Companion/external updates, date rollover, and sync", () => {
      const suppressedCases = [
        // Initial mount / page navigation
        {
          previousMood: null,
          currentMood: "calm",
          pendingTapMood: "calm",
          previousContextKey: "2026-12-7",
          currentContextKey: "2026-12-7",
          isInitialMount: true,
          isExternalOrReconciled: false,
          prefersReducedMotion: false,
        },
        // External / Companion / remote hydration update (no local button tap)
        {
          previousMood: null,
          currentMood: "tender",
          pendingTapMood: null,
          previousContextKey: "2026-12-7",
          currentContextKey: "2026-12-7",
          isInitialMount: false,
          isExternalOrReconciled: false,
          prefersReducedMotion: false,
        },
        // Cloud reconciliation / account switch
        {
          previousMood: "tender",
          currentMood: "reflective",
          pendingTapMood: "reflective",
          previousContextKey: "2026-12-7",
          currentContextKey: "2026-12-7",
          isInitialMount: false,
          isExternalOrReconciled: true,
          prefersReducedMotion: false,
        },
        // Date rollover or switching day modal selection
        {
          previousMood: "blooming",
          currentMood: "heavy",
          pendingTapMood: "heavy",
          previousContextKey: "2026-12-6",
          currentContextKey: "2026-12-7",
          isInitialMount: false,
          isExternalOrReconciled: false,
          prefersReducedMotion: false,
        },
        // Unchanged re-render
        {
          previousMood: "calm",
          currentMood: "calm",
          pendingTapMood: "calm",
          previousContextKey: "2026-12-7",
          currentContextKey: "2026-12-7",
          isInitialMount: false,
          isExternalOrReconciled: false,
          prefersReducedMotion: false,
        },
      ];

      for (const input of suppressedCases) {
        expect(resolveMoodPulsePlan(input)).toEqual({
          shouldPulse: false,
          pulsedMoodKey: null,
        });
      }
    });

    it("persists rapid switches and deselection immediately in mood-store and clears cleanly on account switch", () => {
      const key = "2026-12-7";
      for (const next of ["blooming", "radiant", "calm", "tender"]) {
        setMoodFor(key, next, false);
        expect(getMoodFor(key)).toBe(next);
      }

      // Deselect mood
      setMoodFor(key, null, false);
      expect(getMoodFor(key)).toBeNull();

      // Re-select then clear on account transition
      setMoodFor(key, "low", false);
      dispatchedEvents = [];
      clearLocalMoods();

      expect(getMoodFor(key)).toBeNull();
      const wildcard = dispatchedEvents.find(
        (e) =>
          e.type === "bloom-mood-change" &&
          (e.detail as { dateKey?: string } | undefined)?.dateKey === "*",
      );
      expect(wildcard).toBeDefined();
    });
  });

  describe("3. Reduced Motion, Timing Budget & Performance Hygiene", () => {
    it("suppresses ripple and icon scale pulse under reduced motion and settles reflection cards statically", () => {
      const rippleHtml = renderToStaticMarkup(
        React.createElement(EmotionalPulseRipple, {
          active: true,
          pulseToken: 2,
          prefersReducedMotion: true,
        }),
      );
      expect(rippleHtml).toBe("");

      const iconHtml = renderToStaticMarkup(
        React.createElement(EmotionalPulseIcon, {
          active: true,
          pulseToken: 2,
          prefersReducedMotion: true,
          children: React.createElement("span", null, "icon"),
        }),
      );
      expect(iconHtml).toContain('data-emotional-pulse-icon="idle"');
      expect(iconHtml).toContain('style="transform:none"');

      // Active animated version renders expected markers
      const activeRippleHtml = renderToStaticMarkup(
        React.createElement(EmotionalPulseRipple, {
          active: true,
          pulseToken: 2,
          prefersReducedMotion: false,
        }),
      );
      expect(activeRippleHtml).toContain('data-emotional-pulse-ripple="true"');

      // Reduced motion via MotionConfig renders Cycle & Journal mood controls & reflections immediately settled
      setMoodFor(todayKey(), "tender", false);
      const cycleReduced = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(CycleScreen),
        ),
      );
      expect(cycleReduced).toContain(
        'data-emotional-reflection="cycle" class="mt-2 px-1" style="opacity:1;transform:none"><p class="min-h-[1.125rem] text-[11px] italic text-muted-foreground" style="opacity:1;transform:none">Honor your softness; it is a kind of strength.</p>',
      );
      expect(cycleReduced).not.toContain('data-emotional-pulse-ripple="true"');
      expect(cycleReduced).not.toContain('data-emotional-pulse-icon="active"');

      const journalReduced = renderToStaticMarkup(
        React.createElement(
          MotionConfig,
          { reducedMotion: "always" },
          React.createElement(JournalScreen),
        ),
      );
      expect(journalReduced).toContain(
        'data-emotional-reflection="journal" class="mt-4 rounded-2xl bg-white/45 p-3.5 ring-1 ring-white/50 backdrop-blur-md dark:bg-black/25 dark:ring-white/15" style="opacity:1;transform:none"><p class="flex min-h-[2.625rem] items-center text-[13px] italic leading-relaxed text-primary-foreground" style="opacity:1;transform:none">Softness is not weakness. It is a kind of power.</p>',
      );
      expect(journalReduced).not.toContain('data-emotional-pulse-ripple="true"');
      expect(journalReduced).not.toContain('data-emotional-pulse-icon="active"');
      expect(journalReduced).not.toContain("blur(4px)");
    });

    it("adheres strictly to approved Emotional Pulse timing bounds without continuous loops", () => {
      expect(ORGANIC_EASE).toEqual([0.22, 1, 0.36, 1]);
      expect(EMOTIONAL_PULSE_TIMING.pressDuration).toBeGreaterThanOrEqual(0.1);
      expect(EMOTIONAL_PULSE_TIMING.pressDuration).toBeLessThanOrEqual(0.15);
      expect(EMOTIONAL_PULSE_TIMING.settleDuration).toBeGreaterThanOrEqual(0.25);
      expect(EMOTIONAL_PULSE_TIMING.settleDuration).toBeLessThanOrEqual(0.35);
      expect(EMOTIONAL_PULSE_TIMING.iconPulseDuration).toBeGreaterThanOrEqual(0.3);
      expect(EMOTIONAL_PULSE_TIMING.iconPulseDuration).toBeLessThanOrEqual(0.4);
      expect(EMOTIONAL_PULSE_TIMING.rippleDuration).toBeGreaterThanOrEqual(0.45);
      expect(EMOTIONAL_PULSE_TIMING.rippleDuration).toBeLessThanOrEqual(0.6);
      expect(EMOTIONAL_PULSE_TIMING.reflectionDuration).toBeGreaterThanOrEqual(0.2);
      expect(EMOTIONAL_PULSE_TIMING.reflectionDuration).toBeLessThanOrEqual(0.24);

      const pulseSrc = readFileSync(
        resolve(process.cwd(), "src/components/motion/EmotionalPulse.tsx"),
        "utf8",
      );
      expect(pulseSrc).not.toContain("repeat: Infinity");
      expect(pulseSrc).not.toContain("blur(");
    });
  });

  describe("4. Reflection Refinement: Immediate Swap Without Blank Gap or Stale Text", () => {
    it("removes AnimatePresence mode='wait' from reflection transitions in Journal and Cycle", () => {
      const journalSrc = readFileSync(
        resolve(process.cwd(), "src/routes/_authenticated/journal.tsx"),
        "utf8",
      );
      const cycleSrc = readFileSync(
        resolve(process.cwd(), "src/routes/_authenticated/cycle.tsx"),
        "utf8",
      );

      const journalReflectionSection = journalSrc.slice(
        journalSrc.indexOf("Emotional check-in hero"),
        journalSrc.indexOf("{/* Writing area */}"),
      );
      const cycleReflectionSection = cycleSrc.slice(
        cycleSrc.indexOf("How are you feeling today?"),
        cycleSrc.indexOf("{/* Recommendations */}"),
      );

      expect(journalReflectionSection).not.toContain('mode="wait"');
      expect(cycleReflectionSection).not.toContain('mode="wait"');
      expect(journalReflectionSection).toContain("<AnimatePresence initial={false}>");
      expect(cycleReflectionSection).toContain("<AnimatePresence initial={false}>");
      expect(journalReflectionSection).toContain('data-emotional-reflection="journal"');
      expect(cycleReflectionSection).toContain('data-emotional-reflection="cycle"');
      expect(journalReflectionSection).toContain("min-h-[2.625rem]");
      expect(cycleReflectionSection).toContain("min-h-[1.125rem]");
      expect(journalReflectionSection).toContain("opacity: 0.72");
      expect(cycleReflectionSection).toContain("opacity: 0.72");
    });

    it("shows only the latest reflection immediately without invisible text or stale copy across rapid switches and deselection", () => {
      const key = todayKey();
      const cycleMap: Record<string, string> = {
        blooming: "You are in full bloom — carry this energy gently.",
        radiant: "Your light is shining bright today.",
        heavy: "It&#x27;s okay to feel the weight. You don&#x27;t have to carry it alone.",
      };
      const journalMap: Record<string, string> = {
        blooming: "You are unfolding beautifully. Carry this feeling.",
        radiant: "Your energy is magnetic today. Shine softly.",
        heavy: "It&#x27;s okay to feel the weight. You don&#x27;t have to carry it alone.",
      };

      for (const nextMood of ["blooming", "radiant", "heavy"] as const) {
        setMoodFor(key, nextMood, false);
        const cycleHtml = renderToStaticMarkup(React.createElement(CycleScreen));
        const journalHtml = renderToStaticMarkup(React.createElement(JournalScreen));

        expect(cycleHtml).toContain(cycleMap[nextMood]);
        expect(journalHtml).toContain(journalMap[nextMood]);

        // Reflection boxes must never render completely invisible (opacity:0) on mood switches
        expect(cycleHtml).not.toContain('data-emotional-reflection="cycle" class="mt-2 px-1" style="opacity:0');
        expect(cycleHtml).not.toContain(
          '<p class="min-h-[1.125rem] text-[11px] italic text-muted-foreground" style="opacity:0;',
        );
        expect(journalHtml).toContain('data-emotional-reflection="journal"');
        expect(journalHtml).not.toContain(
          '<p class="flex min-h-[2.625rem] items-center text-[13px] italic leading-relaxed text-primary-foreground" style="opacity:0;',
        );

        for (const staleMood of ["blooming", "radiant", "heavy"].filter((m) => m !== nextMood)) {
          expect(cycleHtml).not.toContain(cycleMap[staleMood]);
          expect(journalHtml).not.toContain(journalMap[staleMood]);
        }
      }

      // Deselection hides reflection cleanly on both screens
      setMoodFor(key, null, false);
      const deselectedCycle = renderToStaticMarkup(React.createElement(CycleScreen));
      const deselectedJournal = renderToStaticMarkup(React.createElement(JournalScreen));
      expect(deselectedCycle).not.toContain('data-emotional-reflection="cycle"');
      expect(deselectedJournal).not.toContain('data-emotional-reflection="journal"');
    });
  });
});
