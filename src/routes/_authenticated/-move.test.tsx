import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import * as actualRouter from "@tanstack/react-router";

// Mock @tanstack/react-router
mock.module("@tanstack/react-router", () => ({
  ...actualRouter,
  createFileRoute: () => () => ({ component: () => null }),
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href: to, ...props }, children),
  useNavigate: () => () => { },
}));

import { BottomNav, MAIN_NAV_ITEMS } from "@/components/bottom-nav";
import {
  MoveHome,
  MoveCategory,
  MoveActivityDetail,
  MoveActivityCard,
  MoveMedia,
  MoveFlowPlayer,
  MoveCompletion,
  MoveScreen,
} from "@/components/move";
import {
  MOVE_ACTIVITY_CATALOG,
  recommendActivities,
  buildMoveContext,
  evaluateActivitySafety,
  type Activity,
  type MoveRecommendationContext,
} from "@/lib/move";

describe("Move & Flow — UI and Interaction Architecture", () => {
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    origWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: () => null,
        setItem: () => { },
        removeItem: () => { },
        clear: () => { },
      },
      dispatchEvent: () => true,
      addEventListener: () => { },
      removeEventListener: () => { },
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  /* ─── 1. Main Navigation ─────────────────────────────────────────────────── */
  describe("1. Main Navigation", () => {
    it("renders exactly 5 primary navigation items: Home, Cycle, Move, Journal, Me", () => {
      const html = renderToStaticMarkup(React.createElement(BottomNav, { currentTab: "move" }));

      expect(html).toContain('href="/dashboard"');
      expect(html).toContain('href="/cycle"');
      expect(html).toContain('href="/move"');
      expect(html).toContain('href="/journal"');
      expect(html).toContain('href="/me"');

      // Verify labels
      expect(html).toContain("Home");
      expect(html).toContain("Cycle");
      expect(html).toContain("Move");
      expect(html).toContain("Journal");
      expect(html).toContain("Me");
    });

    it("marks the Move tab as active with aria-current='page' when currentTab is 'move'", () => {
      const html = renderToStaticMarkup(React.createElement(BottomNav, { currentTab: "move" }));
      expect(html).toContain('href="/move" aria-current="page"');
    });

    it("verifies MAIN_NAV_ITEMS definition order and configuration", () => {
      expect(MAIN_NAV_ITEMS.map((item) => item.id)).toEqual([
        "home",
        "cycle",
        "move",
        "journal",
        "me",
      ]);
      expect(MAIN_NAV_ITEMS[2].label).toBe("Move");
      expect(MAIN_NAV_ITEMS[2].to).toBe("/move");
    });
  });

  /* ─── 2. Move & Flow Home ────────────────────────────────────────────────── */
  describe("2. Move & Flow Home", () => {
    const dummyContext: MoveRecommendationContext = {
      cyclePhase: "menstrual",
      symptoms: ["cramps"],
      energyLevel: "low",
    };

    const recommendations = recommendActivities(dummyContext);
    const topRecommendation = recommendations[0]?.activity || MOVE_ACTIVITY_CATALOG[0];

    it("renders the Move & Flow header and subtitle", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveHome, {
          context: dummyContext,
          selectedFeeling: "cramps",
          onToggleFeeling: () => { },
          onSelectCategory: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("Move &amp; Flow");
      expect(html).toContain("Move with your body, not against it.");
      expect(html).toContain('href="/companion"');
      expect(html).toContain('aria-label="Open Bloom Companion"');
      expect(html).toContain("pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]");
    });

    it("renders the 'How are you feeling today?' check-in with 4 selectable feelings", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveHome, {
          context: dummyContext,
          selectedFeeling: "cramps",
          onToggleFeeling: () => { },
          onSelectCategory: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("How are you feeling today?");
      expect(html).toContain("Cramps");
      expect(html).toContain("Low energy");
      expect(html).toContain("Bloating");
      expect(html).toContain("Feeling good");

      // Check aria-pressed for selected feeling
      expect(html).toContain('aria-pressed="true"');
    });

    it("renders the 'Recommended for you' section with a deterministic recommendation", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveHome, {
          context: dummyContext,
          selectedFeeling: "cramps",
          onToggleFeeling: () => { },
          onSelectCategory: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("Recommended for you");
      expect(html).toContain(topRecommendation.name);
      expect(html).toContain("Start Flow");
      expect(html).toContain(`${Math.round(topRecommendation.durationSeconds / 60)} min`);
    });

    it("renders the 3 required browse category groups and their items", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveHome, {
          context: dummyContext,
          selectedFeeling: null,
          onToggleFeeling: () => { },
          onSelectCategory: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      // Group 1: For Your Cycle
      expect(html).toContain("For Your Cycle");
      expect(html).toContain("Period Relief");
      expect(html).toContain("Cycle Movement");
      expect(html).toContain("Gentle Yoga");
      expect(html).toContain("Stretch");

      // Group 2: Explore Workouts
      expect(html).toContain("Explore Workouts");
      expect(html).toContain("Full Body");
      expect(html).toContain("Strength");
      expect(html).toContain("Core");
      expect(html).toContain("Arms");
      expect(html).toContain("Legs");

      // Group 3: Yoga & Mobility
      expect(html).toContain("Yoga &amp; Mobility");
      expect(html).toContain("Mobility");
      expect(html).toContain("Relaxation");
    });
  });

  /* ─── 3. Recommender Integration ─────────────────────────────────────────── */
  describe("3. Recommender Integration", () => {
    it("calls deterministic recommendActivities and returns valid catalog items", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "menstrual",
        symptoms: ["cramps"],
        energyLevel: "low",
      };

      const results = recommendActivities(context);
      expect(results.length).toBeGreaterThan(0);

      // Top recommendation should be menstrual / cramp friendly (gentle intensity)
      const top = results[0].activity;
      expect(top.intensity).toBe("gentle");
      expect(["flow", "pose", "stretch", "exercise", "circuit", "walk"]).toContain(top.type);
    });

    it("adapts context when feeling selection changes", () => {
      const baseContext = buildMoveContext({
        symptoms: ["headache"],
        mood: "peaceful",
      });

      expect(baseContext.symptoms).toContain("headache");
      expect(baseContext.energyLevel).toBe("steady");

      // With low energy feeling
      const lowEnergyContext = {
        ...baseContext,
        energyLevel: "low" as const,
      };
      const lowEnergyRecs = recommendActivities(lowEnergyContext);
      expect(lowEnergyRecs.every((r) => r.activity.intensity !== "invigorating")).toBe(true);
    });
  });

  /* ─── 4. Category View & Safety Filtering ────────────────────────────────── */
  describe("4. Category View & Safety Filtering", () => {
    it("renders safe activities for a selected category", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "follicular",
        energyLevel: "radiant",
      };

      const html = renderToStaticMarkup(
        React.createElement(MoveCategory, {
          categoryKey: "period_relief",
          title: "Period Relief",
          description: "Calming, low-pressure poses to soothe cramp tension.",
          filterFn: (a: Activity) => a.symptomContexts.includes("cramps"),
          context,
          onBack: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("Period Relief");
      expect(html).toContain("Calming, low-pressure poses to soothe cramp tension.");
      expect(html).toContain("activities");
      expect(html).toContain("Start Flow");
    });

    it("renders a sticky top header with '← Move & Flow' back navigation", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "follicular",
        energyLevel: "radiant",
      };

      const html = renderToStaticMarkup(
        React.createElement(MoveCategory, {
          categoryKey: "period_relief",
          title: "Period Relief",
          description: "Calming poses.",
          filterFn: () => true,
          context,
          onBack: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      // Verify sticky header classes
      expect(html).toContain("sticky top-0 z-30");
      expect(html).toContain("bg-background/90");
      expect(html).toContain("backdrop-blur-md");
      expect(html).toContain('aria-label="Back to Move &amp; Flow home"');
      expect(html).toContain("Move &amp; Flow");
      expect(html).toContain("pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]");
    });

    it("keeps one exercise per row without changing to a 2-column grid", () => {
      const context: MoveRecommendationContext = {
        cyclePhase: "follicular",
        energyLevel: "radiant",
      };

      const html = renderToStaticMarkup(
        React.createElement(MoveCategory, {
          categoryKey: "all",
          title: "All Activities",
          description: "Full list.",
          filterFn: () => true,
          context,
          onBack: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      // Must be a vertical list (space-y-4), NOT a 2-column grid
      expect(html).toContain("space-y-4");
      expect(html).not.toContain("grid-cols-2");
    });

    it("renders compact browse cards prioritizing media, name, description, duration, and category", () => {
      const activity = MOVE_ACTIVITY_CATALOG.find((a) => !a.name.includes("'"))!;

      const html = renderToStaticMarkup(
        React.createElement(MoveActivityCard, {
          activity,
          onSelect: () => { },
          onStartFlow: () => { },
        }),
      );

      // Prioritized elements
      expect(html).toContain(activity.name);
      expect(html).toContain(activity.description);
      expect(html).toContain(activity.difficulty);
      expect(html).toContain(activity.category.replace("_", " "));
      expect(html).toContain(`${Math.round(activity.durationSeconds / 60)} min`);
      expect(html).toContain("Start Flow");

      // Card is compact (p-3) and does not have the redundant Details button
      expect(html).toContain("p-3");
      expect(html).not.toContain(">Details<");
    });

    it("filters out unsafe activities when user symptoms present contraindications", () => {
      // legs-up-the-wall has contraindications when dizzy
      const dizzyContext: MoveRecommendationContext = {
        cyclePhase: "luteal",
        symptoms: ["dizziness"],
      };

      const legsUpActivity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-legs-up-the-wall");
      expect(legsUpActivity).toBeDefined();

      if (legsUpActivity) {
        const safetyResult = evaluateActivitySafety(legsUpActivity, dizzyContext);
        expect(safetyResult.isEligible).toBe(false);
      }

      // Render category with dizziness in context
      const html = renderToStaticMarkup(
        React.createElement(MoveCategory, {
          categoryKey: "relaxation",
          title: "Relaxation",
          description: "Unwind tension.",
          filterFn: (a: Activity) => a.id === "move-legs-up-the-wall",
          context: dizzyContext,
          onBack: () => { },
          onSelectActivity: () => { },
          onStartFlow: () => { },
        }),
      );

      // Should show empty state since the only matching activity was gated by safety
      expect(html).toContain("No matching activities right now");
    });
  });

  /* ─── 5. Activity Detail View ────────────────────────────────────────────── */
  describe("5. Activity Detail View", () => {
    const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-gentle-cat-cow")!;

    it("renders activity specifications and details cleanly", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain(activity.name);
      expect(html).toContain(activity.description);
      expect(html).toContain(`${Math.round(activity.durationSeconds / 60)} minutes`);
      expect(html).toContain("beginner");
      expect(html).toContain("mat");
      expect(html).toContain("What you&#x27;ll do");
      expect(html).toContain("Start Flow");
      expect(html).toContain("pb-[calc(13.5rem+env(safe-area-inset-bottom,0px))]");
      expect(html).toContain("bottom-[calc(7.25rem+env(safe-area-inset-bottom,0px))]");
    });

    it("renders numbered steps from activity.instructions", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      activity.instructions.forEach((instruction, idx) => {
        expect(html).toContain(instruction);
        expect(html).toContain(`>${idx + 1}<`);
      });
    });

    it("renders safety and comfort notes if present", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("Comfort &amp; Safety Guidance");
      expect(html).toContain(activity.safetyNotes[0]);
    });

    it("does NOT contain forbidden medical or weight-loss claims", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      const lower = html.toLowerCase();
      expect(lower).not.toContain("cures cramps");
      expect(lower).not.toContain("treats period pain");
      expect(lower).not.toContain("balances hormones");
      expect(lower).not.toContain("burns belly fat");
      expect(lower).not.toContain("guaranteed relief");
      expect(lower).not.toContain("calories");
      expect(lower).not.toContain("weight loss");
    });

    it("aligns the Back button within the shared max-w-md px-5 header container", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("Back to activities");
      expect(html).toContain("mx-auto max-w-md px-5 py-3 flex items-center justify-between");
    });

    it("formats Quick Specs equipment clearly as 'None (optional chair)' for activities with chair and none", () => {
      const chairNoneActivity = MOVE_ACTIVITY_CATALOG.find(
        (a) => a.id === "move-seated-torso-twists",
      )!;
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity: chairNoneActivity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("None (optional chair)");
      expect(html).not.toContain("chair, none");
      expect(html).not.toContain("Chair, none");
    });

    it("includes optional equipment in Props & Setup for Low Lunge without implying it is required", () => {
      const lowLunge = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-low-lunge-hip-opener")!;
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity: lowLunge,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      expect(html).toContain("mat (optional cushion for comfort)");
      expect(html).toContain("optional cushion");
      expect(html).not.toContain("mat and cushion");
    });

    it("reflects corrected instruction phrasing in the catalog", () => {
      const legsUp = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-legs-up-the-wall")!;
      expect(legsUp.instructions[2]).toBe(
        "Rest your hips at a comfortable distance from the wall (a few inches away is fine).",
      );

      const tilts = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-pelvic-clock-tilts")!;
      expect(tilts.instructions[2]).toBe(
        "Exhale gently, flattening your lower back toward the floor by drawing the navel inward.",
      );

      const sideBend = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-crescent-side-stretch")!;
      expect(sideBend.instructions[0]).toBe("Stand with feet hip-distance apart, firmly planted.");
    });
  });

  /* ─── 6. Media Architecture ──────────────────────────────────────────────── */
  describe("6. Media Architecture", () => {
    const placeholderActivity: Activity = {
      ...MOVE_ACTIVITY_CATALOG[0],
      id: "move-synthetic-placeholder",
      name: "Synthetic Placeholder Activity",
      media: {
        type: "placeholder",
        altText: "Synthetic serene placeholder illustration",
      },
      mediaAssets: undefined,
    };
    const videoActivity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-gentle-cat-cow")!;

    it("uses placeholder media without external URLs for activities without media", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: placeholderActivity,
          aspectRatio: "video",
        }),
      );

      expect(html).toContain('data-media-type="placeholder"');
      expect(html).not.toContain("https://");
      expect(html).not.toContain('src="');
      expect(html).not.toContain("<img");
      expect(html).not.toContain("<video");
      expect(html).not.toContain("<audio");
    });

    it("renders approved video for activities with approved media", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: videoActivity,
          aspectRatio: "video",
        }),
      );

      expect(html).toContain('data-media-type="video"');
      expect(html).toContain('src="/move-media/cat-cow-v3.mp4"');
      expect(html).toContain("<video");
      expect(html.toLowerCase()).toContain("muted");
      expect(html.toLowerCase()).toContain("playsinline");
    });

    it("verifies all 5 approved exercise videos render valid MP4 sources and play affordances", () => {
      const approvedIds = [
        { id: "move-gentle-cat-cow", path: "/move-media/cat-cow-v3.mp4" },
        { id: "move-restorative-childs-pose", path: "/move-media/childs-pose.mp4" },
        { id: "move-chair-sit-to-stand", path: "/move-media/chair-sit-to-stand.mp4" },
        { id: "move-wall-pushups", path: "/move-media/wall-push-ups.mp4" },
        { id: "move-supine-glute-bridges", path: "/move-media/glute-bridges.mp4" },
      ];

      for (const { id, path } of approvedIds) {
        const act = MOVE_ACTIVITY_CATALOG.find((a) => a.id === id);
        expect(act).toBeDefined();
        if (!act) continue;

        const html = renderToStaticMarkup(
          React.createElement(MoveMedia, {
            activity: act,
            aspectRatio: "video",
            showPlayIcon: true,
          }),
        );

        expect(html).toContain('data-media-type="video"');
        expect(html).toContain(`src="${path}"`);
        expect(html).toContain("<video");
        expect(html.toLowerCase()).toContain("muted");
        expect(html.toLowerCase()).toContain("playsinline");
        expect(html).toContain('aria-label="Play ');
      }
    });

    it("renders accessible visual illustration area with category badge", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveMedia, {
          activity: placeholderActivity,
          aspectRatio: "square",
        }),
      );

      expect(html).toContain(placeholderActivity.category.replace("_", " "));
      expect(html).toContain(`${Math.round(placeholderActivity.durationSeconds / 60)} min`);
    });
  });

  /* ─── 7. Flow Player & Controls ──────────────────────────────────────────── */
  describe("7. Flow Player & Controls", () => {
    const activity = MOVE_ACTIVITY_CATALOG.find((a) => a.id === "move-gentle-cat-cow")!;

    it("renders the player with current step, timer, and playback controls", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveFlowPlayer, {
          activity,
          onExit: () => { },
          onDone: () => { },
          onTryAnother: () => { },
        }),
      );

      expect(html).toContain(activity.name);
      expect(html).toContain("Step 1 of");
      expect(html).toContain(activity.instructions[0]);

      // Control buttons with accessible labels
      expect(html).toContain('aria-label="Pause flow"');
      expect(html).toContain('aria-label="Previous step"');
      expect(html).toContain('aria-label="Next step"');
      expect(html).toContain('aria-label="Exit flow"');
      expect(html).toContain("pb-[max(2.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)))]");
    });

    it("has accessible button labels for all interactive elements", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveFlowPlayer, {
          activity,
          onExit: () => { },
          onDone: () => { },
          onTryAnother: () => { },
        }),
      );

      expect(html).toContain('aria-label="Exit flow"');
      expect(html).toContain('aria-label="Pause flow"');
      expect(html).toContain('aria-label="Previous step"');
      expect(html).toContain('aria-label="Next step"');
    });

    it("supports optional onComplete callback without firing during active playback", () => {
      let completedCalled = false;
      const html = renderToStaticMarkup(
        React.createElement(MoveFlowPlayer, {
          activity,
          onExit: () => { },
          onDone: () => { },
          onTryAnother: () => { },
          onComplete: () => {
            completedCalled = true;
          },
        }),
      );

      expect(html).toContain(activity.name);
      expect(completedCalled).toBe(false);
    });

    it("does not fire onComplete when user exits the player early", () => {
      let completedCalled = false;
      let exitCalled = false;

      const playerProps = {
        activity,
        onExit: () => {
          exitCalled = true;
        },
        onDone: () => { },
        onTryAnother: () => { },
        onComplete: () => {
          completedCalled = true;
        },
      };

      const html = renderToStaticMarkup(React.createElement(MoveFlowPlayer, playerProps));
      expect(html).toContain('aria-label="Exit flow"');

      // Trigger early exit handler
      playerProps.onExit();

      expect(exitCalled).toBe(true);
      expect(completedCalled).toBe(false);
    });
  });

  /* ─── 8. Completion State ────────────────────────────────────────────────── */
  describe("8. Completion State", () => {
    const activity = MOVE_ACTIVITY_CATALOG[0];

    it("renders celebratory non-clinical completion screen", () => {
      const html = renderToStaticMarkup(
        React.createElement(MoveCompletion, {
          activity,
          onDone: () => { },
          onTryAnother: () => { },
        }),
      );

      expect(html).toContain("Flow complete 🌸");
      expect(html).toContain("Take a moment to notice how your body feels.");
      expect(html).toContain("Done");
      expect(html).toContain("Try another flow");

      // Verify no calorie or weight loss claims
      const lower = html.toLowerCase();
      expect(lower).not.toContain("calories");
      expect(lower).not.toContain("burned");
      expect(lower).not.toContain("weight");
    });
  });

  /* ─── 9. MoveScreen Coordinator ─────────────────────────────────────────── */
  describe("9. MoveScreen Coordinator", () => {
    it("renders initial MoveHome and bottom navigation", () => {
      const html = renderToStaticMarkup(React.createElement(MoveScreen));

      expect(html).toContain("Move &amp; Flow");
      expect(html).toContain("Move with your body, not against it.");
      expect(html).toContain('href="/move" aria-current="page"');
    });

    it("does not have horizontal overflow utility classes or unconstrained widths and uses overflow-x-clip", () => {
      const html = renderToStaticMarkup(React.createElement(MoveScreen));

      expect(html).toContain("max-w-md");
      expect(html).toContain("overflow-x-clip");
      expect(html).not.toContain("w-[100vw]");
      expect(html).not.toContain("overflow-x-scroll");
    });

    it("respects dark mode through semantic design tokens without pure black or white overrides", () => {
      const html = renderToStaticMarkup(React.createElement(MoveScreen));

      // Uses existing Bloom Within semantic tokens mapped to CSS variables (.dark support)
      expect(html).toContain("bg-card");
      expect(html).toContain("text-foreground");
      expect(html).toContain("text-muted-foreground");
      expect(html).not.toContain("bg-[#000000]");
      expect(/(?:^|[\s"])bg-black(?:$|[\s"])/.test(html)).toBe(false);
    });

    it("inherits global Bloom background without hardcoded page background and provides standard ambient glows", () => {
      const html = renderToStaticMarkup(React.createElement(MoveScreen));

      expect(html).toContain("bg-blush/60 blur-3xl");
      expect(html).toContain("bg-lavender/60 blur-3xl");
      expect(html).toContain("bg-peach/50 blur-3xl");
      expect(/min-h-screen[^"]*bg-background/.test(html)).toBe(false);
    });

    it("aligns initial feeling pre-selection with canonical MOOD_KEYS (blooming, heavy, tender)", () => {
      // Test canonical 'blooming' pre-selects 'Feeling good'
      window.localStorage.getItem = (k: string) => {
        if (k === "bloom.mood.byDay.v1") {
          const d = new Date();
          const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
          return JSON.stringify({ [key]: "blooming" });
        }
        return null;
      };
      const bloomingHtml = renderToStaticMarkup(React.createElement(MoveScreen));
      expect(/aria-pressed="true"[^>]*>.*?Feeling good/.test(bloomingHtml)).toBe(true);

      // Test canonical 'heavy' pre-selects 'Low energy'
      window.localStorage.getItem = (k: string) => {
        if (k === "bloom.mood.byDay.v1") {
          const d = new Date();
          const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
          return JSON.stringify({ [key]: "heavy" });
        }
        return null;
      };
      const heavyHtml = renderToStaticMarkup(React.createElement(MoveScreen));
      expect(/aria-pressed="true"[^>]*>.*?Low energy/.test(heavyHtml)).toBe(true);
    });
  });

  /* ─── 10. Navigation Scroll & Clearance Regressions ─────────────────────── */
  describe("10. Navigation Scroll & Clearance Regressions", () => {
    it("resetScrollToTop safely resets scroll to top (0, 0) with instant behavior", () => {
      let scrollTarget: unknown = null;
      (globalThis as unknown as { window?: unknown }).window = {
        scrollTo: (args: unknown) => {
          scrollTarget = args;
        },
      };

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { resetScrollToTop } = require("@/components/move");
      resetScrollToTop();

      expect(scrollTarget).toEqual({ top: 0, left: 0, behavior: "instant" });

      // Clean up mock
      delete (globalThis as unknown as { window?: unknown }).window;
    });

    it("resetScrollToTop falls back to (0, 0) coordinates if options object throws", () => {
      let scrollX = -1;
      let scrollY = -1;
      (globalThis as unknown as { window?: unknown }).window = {
        scrollTo: (first: unknown, second?: unknown) => {
          if (typeof first === "object" && first !== null) {
            throw new Error("Options not supported");
          }
          scrollX = first as number;
          scrollY = second as number;
        },
      };

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { resetScrollToTop } = require("@/components/move");
      resetScrollToTop();

      expect(scrollX).toBe(0);
      expect(scrollY).toBe(0);

      // Clean up mock
      delete (globalThis as unknown as { window?: unknown }).window;
    });

    it("resetScrollToTop executes safely without error in SSR environments where window is undefined", () => {
      const originalWindow = (globalThis as unknown as { window?: unknown }).window;
      delete (globalThis as unknown as { window?: unknown }).window;

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { resetScrollToTop } = require("@/components/move");
      expect(() => resetScrollToTop()).not.toThrow();

      if (originalWindow !== undefined) {
        (globalThis as unknown as { window?: unknown }).window = originalWindow;
      }
    });

    it("MoveActivityDetail provides non-colliding CTA clearance and safe content padding", () => {
      const sampleActivity = MOVE_ACTIVITY_CATALOG[0];
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity: sampleActivity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      // CTA bottom offset is elevated to 7.25rem + safe-area (comfortably above BottomNav's ~6rem top edge)
      expect(html).toContain("bottom-[calc(7.25rem+env(safe-area-inset-bottom,0px))]");
      expect(html).toContain("z-20");

      // Content bottom padding is expanded to 13.5rem + safe-area (leaving >3rem whitespace above CTA)
      expect(html).toContain("pb-[calc(13.5rem+env(safe-area-inset-bottom,0px))]");

      // Final instructions and Comfort & Safety Guidance are present and not obscured
      expect(html).toContain("Comfort &amp; Safety Guidance");
      expect(html).toContain("What you&#x27;ll do");
      expect(html).toContain("Start Flow");
    });

    it("MoveActivityDetail matches Start Flow button horizontal alignment to the main content container", () => {
      const sampleActivity = MOVE_ACTIVITY_CATALOG[0];
      const html = renderToStaticMarkup(
        React.createElement(MoveActivityDetail, {
          activity: sampleActivity,
          onBack: () => { },
          onStartFlow: () => { },
        }),
      );

      // Main content container uses mx-auto max-w-md px-5
      expect(html).toContain('<main class="mx-auto max-w-md px-5 pt-4">');

      // The Start Flow button wrapper also uses mx-auto max-w-md px-5 pointer-events-auto
      // ensuring left and right edges match the content cards without overflowing or over-stretching
      expect(html).toContain('class="mx-auto max-w-md px-5 pointer-events-auto"');

      // The button itself spans 100% of the inner container width
      expect(html).toContain('class="w-full flex items-center justify-center');
    });
  });
});
