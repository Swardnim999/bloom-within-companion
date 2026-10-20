import { describe, it, expect, beforeEach, mock } from "bun:test";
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
  useNavigate: () => () => {},
}));

import {
  setMoveHandoff,
  consumeMoveHandoff,
  peekMoveHandoff,
  clearMoveHandoff,
} from "./move-handoff";
import { CompanionMoveCard } from "@/components/companion-move-card";
import {
  MOVE_ACTIVITY_CATALOG,
  getActivityById,
  type RecommendedActivitySummary,
} from "@/lib/move";
import {
  resolveCuratedMoveRecommendations,
  type MoveRecommendationsReadData,
} from "./read-action-executor";
import { MoveScreen } from "@/components/move";
import { todayKey } from "@/lib/symptoms-store";

describe("Phase 2: Companion → Move & Flow Activity Handoff", () => {
  beforeEach(() => {
    clearMoveHandoff();
  });

  /* ─── 1. Canonical Catalog Helper (getActivityById) ───────────────────── */
  describe("1. Canonical Catalog Helper (getActivityById)", () => {
    it("resolves a valid canonical activity ID to the authoritative Activity", () => {
      const childsPose = getActivityById("move-restorative-childs-pose");
      expect(childsPose).toBeDefined();
      expect(childsPose?.name).toBe("Restorative Child's Pose with Cushion");
      expect(childsPose?.category).toBe("period_supportive");
      expect(childsPose?.durationSeconds).toBe(300);
    });

    it("returns undefined for unknown, malformed, or missing activity IDs", () => {
      expect(getActivityById("unknown-activity-id")).toBeUndefined();
      expect(getActivityById("")).toBeUndefined();
      expect(getActivityById(null as unknown as string)).toBeUndefined();
      expect(getActivityById(undefined)).toBeUndefined();
      expect(getActivityById("   ")).toBeUndefined();
    });

    it("never resolves Gemini-invented freeform exercise names to catalog entries", () => {
      expect(getActivityById("Extreme 50-Burpee Circuit")).toBeUndefined();
      expect(getActivityById("Heavy Squat Max")).toBeUndefined();
    });
  });

  /* ─── 2. Ephemeral Handoff Store Invariants ──────────────────────────── */
  describe("2. Ephemeral Handoff Store Invariants", () => {
    it("sets and consumes a valid Move handoff with canonical activity ID", () => {
      setMoveHandoff({
        action: "open_activity",
        activityId: "move-restorative-childs-pose",
      });

      expect(peekMoveHandoff()).toEqual({
        action: "open_activity",
        activityId: "move-restorative-childs-pose",
      });

      const consumed = consumeMoveHandoff();
      expect(consumed).toEqual({
        action: "open_activity",
        activityId: "move-restorative-childs-pose",
      });

      // Single-use: cleared immediately upon retrieval
      expect(peekMoveHandoff()).toBeNull();
      expect(consumeMoveHandoff()).toBeNull();
    });

    it("rejects unknown or invalid activity IDs from being placed in handoff", () => {
      setMoveHandoff({
        action: "open_activity",
        activityId: "fabricated-exercise-id",
      });
      expect(peekMoveHandoff()).toBeNull();

      setMoveHandoff({
        action: "open_activity",
        activityId: "",
      });
      expect(peekMoveHandoff()).toBeNull();

      setMoveHandoff(null);
      expect(peekMoveHandoff()).toBeNull();

      setMoveHandoff({ action: "other_action", activityId: "move-restorative-childs-pose" });
      expect(peekMoveHandoff()).toBeNull();
    });
  });

  /* ─── 3. Companion Recommendation Cards Rendering ────────────────────── */
  describe("3. Companion Recommendation Cards Rendering", () => {
    const sampleRec: RecommendedActivitySummary = {
      id: "move-restorative-childs-pose",
      name: "Restorative Child's Pose with Cushion",
      category: "period_supportive",
      durationMinutes: 5,
      intensity: "gentle",
      equipment: ["cushion", "mat"],
      matchReasons: ["Supports period cramps and lower back comfort"],
    };

    it("renders the canonical activity name and duration", () => {
      const html = renderToStaticMarkup(
        React.createElement(CompanionMoveCard, {
          recommendation: sampleRec,
          onOpenActivity: () => {},
        }),
      );

      expect(html).toContain("Restorative Child&#x27;s Pose with Cushion");
      expect(html).toContain("5 min");
      expect(html).toContain("period supportive");
    });

    it("renders a brief reason for the recommendation", () => {
      const html = renderToStaticMarkup(
        React.createElement(CompanionMoveCard, {
          recommendation: sampleRec,
          onOpenActivity: () => {},
        }),
      );

      expect(html).toContain("Supports period cramps and lower back comfort");
    });

    it("renders an accessible 'Open activity' action", () => {
      const html = renderToStaticMarkup(
        React.createElement(CompanionMoveCard, {
          recommendation: sampleRec,
          onOpenActivity: () => {},
        }),
      );

      expect(html).toContain("Open activity");
      expect(html).toContain(
        'aria-label="Open activity: Restorative Child&#x27;s Pose with Cushion"',
      );
    });

    it("uses canonical catalog name even if recommendation payload has modified name", () => {
      const recWithModifiedName: RecommendedActivitySummary = {
        ...sampleRec,
        name: "Modified Name From AI",
      };

      const html = renderToStaticMarkup(
        React.createElement(CompanionMoveCard, {
          recommendation: recWithModifiedName,
          onOpenActivity: () => {},
        }),
      );

      // Must derive authoritative name from MOVE_ACTIVITY_CATALOG
      expect(html).toContain("Restorative Child&#x27;s Pose with Cushion");
    });

    it("disables Open activity action when activity ID is unknown", () => {
      const invalidRec: RecommendedActivitySummary = {
        id: "unknown-activity-id",
        name: "Mystery Flow",
        category: "gentle_movement",
        durationMinutes: 10,
        intensity: "gentle",
        equipment: ["none"],
        matchReasons: ["Something random"],
      };

      const html = renderToStaticMarkup(
        React.createElement(CompanionMoveCard, {
          recommendation: invalidRec,
          onOpenActivity: () => {},
        }),
      );

      expect(html).toContain("disabled");
    });
  });

  /* ─── 4. Independent Clickability of Multiple Recommendations ───────── */
  describe("4. Multiple Recommendations and Clickability", () => {
    const rec1: RecommendedActivitySummary = {
      id: "move-restorative-childs-pose",
      name: "Restorative Child's Pose with Cushion",
      category: "period_supportive",
      durationMinutes: 5,
      intensity: "gentle",
      equipment: ["cushion", "mat"],
      matchReasons: ["Supports period ease"],
    };

    const rec2: RecommendedActivitySummary = {
      id: "move-seated-torso-twists",
      name: "Seated Gentle Torso Twists",
      category: "stretching",
      durationMinutes: 5,
      intensity: "gentle",
      equipment: ["chair"],
      matchReasons: ["Soft spinal mobility"],
    };

    it("renders multiple cards independently with their own names, durations, and buttons", () => {
      const openedIds: string[] = [];
      const handleOpen = (id: string) => openedIds.push(id);

      const html = renderToStaticMarkup(
        React.createElement("div", null, [
          React.createElement(CompanionMoveCard, {
            key: rec1.id,
            recommendation: rec1,
            onOpenActivity: handleOpen,
          }),
          React.createElement(CompanionMoveCard, {
            key: rec2.id,
            recommendation: rec2,
            onOpenActivity: handleOpen,
          }),
        ]),
      );

      expect(html).toContain("Restorative Child&#x27;s Pose with Cushion");
      expect(html).toContain("Seated Gentle Torso Twists");
      expect(html).toContain(
        'aria-label="Open activity: Restorative Child&#x27;s Pose with Cushion"',
      );
      expect(html).toContain('aria-label="Open activity: Seated Gentle Torso Twists"');
    });
  });

  /* ─── 5. Curated Recommendations Resolver (Combination & Duration) ──── */
  describe("5. Curated Recommendations Resolver", () => {
    it("returns combined pair when user requested 10-minute stretch", () => {
      const moveData: MoveRecommendationsReadData = {
        hasSafetyPause: false,
        safetyNotice: null,
        hasRecommendations: true,
        requestedDurationMinutes: 10,
        recommendations: [
          {
            id: "move-neck-shoulder-unwind",
            name: "Neck & Shoulder Gentle Unwind",
            category: "stretching",
            durationMinutes: 5,
            intensity: "gentle",
            equipment: ["none"],
            matchReasons: ["Upper body tension relief"],
            description: "Soft neck rolls.",
            instructions: ["Sit tall."],
            safetyNotes: ["No strain."],
          },
          {
            id: "move-seated-torso-twists",
            name: "Seated Gentle Torso Twists",
            category: "stretching",
            durationMinutes: 5,
            intensity: "gentle",
            equipment: ["chair"],
            matchReasons: ["Gentle twist"],
            description: "Soft twists.",
            instructions: ["Sit on chair."],
            safetyNotes: ["Gentle rotation."],
          },
        ],
        contextSummary: { topSymptoms: [] },
      };

      const curated = resolveCuratedMoveRecommendations(moveData, "Suggest a 10-minute stretch");
      expect(curated.length).toBe(2);
      expect(curated[0].id).toBe("move-neck-shoulder-unwind");
      expect(curated[1].id).toBe("move-seated-torso-twists");
    });

    it("returns empty array when safety pause is active", () => {
      const pausedData: MoveRecommendationsReadData = {
        hasSafetyPause: true,
        safetyNotice: "Acute symptom detected",
        hasRecommendations: false,
        recommendations: [],
        contextSummary: { topSymptoms: ["chest pain"] },
      };

      const curated = resolveCuratedMoveRecommendations(pausedData);
      expect(curated).toEqual([]);
    });
  });

  /* ─── 6. MoveScreen Direct Target Handoff & Back Navigation ─────────── */
  describe("6. MoveScreen Direct Target Handoff & Back Navigation", () => {
    it("renders MoveActivityDetail directly when valid initialActivityId is provided", () => {
      const html = renderToStaticMarkup(
        <MoveScreen initialActivityId="move-restorative-childs-pose" />,
      );

      // Should render the activity detail for child's pose
      expect(html).toContain("Restorative Child&#x27;s Pose with Cushion");
      expect(html).toContain("Comfort &amp; Safety Guidance");
      expect(html).toContain("Start Flow");
      expect(html).toContain("Back to activities");
      // Must not render MoveHome's hero check-in
      expect(html).not.toContain("How are you feeling today?");
    });

    it("renders MoveActivityDetail directly when setMoveHandoff is populated", () => {
      setMoveHandoff({
        action: "open_activity",
        activityId: "move-seated-torso-twists",
      });

      const html = renderToStaticMarkup(<MoveScreen />);

      expect(html).toContain("Seated Gentle Torso Twists");
      expect(html).toContain("Start Flow");
      expect(html).not.toContain("How are you feeling today?");
      // Handoff must be consumed
      expect(peekMoveHandoff()).toBeNull();
    });

    it("fails gracefully to MoveHome when initialActivityId is unknown or malformed", () => {
      const html = renderToStaticMarkup(<MoveScreen initialActivityId="nonexistent-id" />);

      // Must remain on MoveHome and never open an arbitrary activity
      expect(html).toContain("Move &amp; Flow");
      expect(html).toContain("How are you feeling today?");
      expect(html).not.toContain("Comfort &amp; Safety Guidance");
    });

    it("fails gracefully to MoveHome when target activity is contraindicated by acute symptoms", () => {
      // Acute health symptom "chest pain" triggers safe pause
      const origWindow = globalThis.window;
      globalThis.window = {
        localStorage: {
          getItem: (key: string) => {
            if (key.includes("symptoms")) {
              return JSON.stringify({ [todayKey()]: ["chest pain"] });
            }
            return null;
          },
          setItem: () => {},
          removeItem: () => {},
          clear: () => {},
        },
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as typeof window;

      try {
        const html = renderToStaticMarkup(
          <MoveScreen initialActivityId="move-restorative-childs-pose" />,
        );

        // Due to acute health safety pause (chest pain), detail is NOT opened
        expect(html).toContain("Move &amp; Flow");
        expect(html).toContain("How are you feeling today?");
        expect(html).not.toContain("Comfort &amp; Safety Guidance");
      } finally {
        globalThis.window = origWindow;
      }
    });

    it("renders Back to activities affordance in detail view allowing seamless return to MoveHome", () => {
      const activity = getActivityById("move-restorative-childs-pose")!;

      const html = renderToStaticMarkup(<MoveScreen initialActivityId={activity.id} />);

      // Verify the back navigation button is present with accessible label
      expect(html).toContain('aria-label="Back to activities"');
      expect(html).toContain("Back");
    });
  });
});
