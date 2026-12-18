import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  BOOKLET_CHAPTERS,
  BOOKLET_SEEN_KEY,
  hasBookletBeenSeen,
  markBookletSeen,
  resolveBookletEntryDestination,
} from "@/lib/onboarding-booklet";
import {
  clampReachableOnboardingStep,
  clearAllOnboardingDrafts,
  clearOnboardingDraft,
  getOnboardingDraftKey,
  loadOnboardingDraft,
  resolveAuthenticatedOnboardingEntry,
  saveOnboardingDraft,
} from "@/lib/onboarding-draft";
import {
  ONBOARDING_STEPS,
  canContinueOnboardingStep,
  getNextOnboardingStepIndex,
  getPrevOnboardingStepIndex,
} from "@/lib/onboarding-steps";
import { GOAL_OPTIONS } from "@/lib/profile-store";
import { clearAllLocalUserData } from "@/lib/auth-session-cleanup";

describe("Reimagined Onboarding Helpers & Draft Recovery", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;

    const mockStorage: Storage = {
      get length() {
        return Object.keys(storage).length;
      },
      clear: () => {
        storage = {};
      },
      getItem: (k: string) => (k in storage ? storage[k] : null),
      key: (idx: number) => Object.keys(storage)[idx] ?? null,
      removeItem: (k: string) => {
        delete storage[k];
      },
      setItem: (k: string, v: string) => {
        storage[k] = String(v);
      },
    };

    (globalThis as unknown as { window: unknown }).window = {
      localStorage: mockStorage,
      dispatchEvent: () => true,
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = origWindow;
  });

  describe("Booklet chapters and entry routing", () => {
    it("covers all core current Bloom Within capabilities with non-medical framing", () => {
      expect(BOOKLET_CHAPTERS.length).toBe(6);
      expect(BOOKLET_CHAPTERS[0]?.title).toBe("Every phase of you deserves care.");
      expect(BOOKLET_CHAPTERS[0]?.ctaLabel).toBe("Discover Bloom Within");
      expect(BOOKLET_CHAPTERS[5]?.title).toBe("Let's make this space yours.");
      expect(BOOKLET_CHAPTERS[5]?.ctaLabel).toBe("Begin my journey");

      const joined = BOOKLET_CHAPTERS.map(
        (c) => `${c.eyebrow} ${c.title} ${c.copy} ${c.note ?? ""}`,
      ).join(" ");
      expect(joined).toContain("estimated cycle phases");
      expect(joined).toContain("movement");
      expect(joined).toContain("nourishing meal ideas");
      expect(joined).toContain("AI companion");
      expect(joined).toContain("Account-isolated");
      expect(joined).toContain("processed via external AI");
      expect(joined).toContain("not medical predictions");
      expect(joined).toContain("not medical advice");
      expect(joined).toContain("not medical care");
    });

    it("protects returning onboarded PWA users from seeing intro booklet on launch", () => {
      expect(
        resolveBookletEntryDestination({
          sessionStatus: "authenticated",
          localOnboardingComplete: true,
          hasSeenBooklet: false,
        }),
      ).toBe("redirect_dashboard");

      expect(
        resolveBookletEntryDestination({
          sessionStatus: "authenticated",
          localOnboardingComplete: false,
          cloudOnboardingComplete: true,
          hasSeenBooklet: false,
        }),
      ).toBe("redirect_dashboard");
    });

    it("directs authenticated users with unfinished onboarding straight to /onboarding", () => {
      expect(
        resolveBookletEntryDestination({
          sessionStatus: "authenticated",
          localOnboardingComplete: false,
          cloudOnboardingComplete: false,
          hasSeenBooklet: true,
        }),
      ).toBe("redirect_onboarding");
    });

    it("sends returning unauthenticated visitors who completed/skipped booklet to /welcome", () => {
      expect(
        resolveBookletEntryDestination({
          sessionStatus: "unauthenticated",
          localOnboardingComplete: false,
          hasSeenBooklet: true,
        }),
      ).toBe("redirect_welcome");
    });

    it("keeps brand-new visitors or explicit ?tour=1 replays on the booklet", () => {
      expect(
        resolveBookletEntryDestination({
          sessionStatus: "unauthenticated",
          localOnboardingComplete: false,
          hasSeenBooklet: false,
        }),
      ).toBe("stay_on_booklet");

      expect(
        resolveBookletEntryDestination({
          tourParam: "1",
          sessionStatus: "authenticated",
          localOnboardingComplete: true,
          hasSeenBooklet: true,
        }),
      ).toBe("stay_on_booklet");
    });

    it("persists booklet seen marker safely", () => {
      expect(hasBookletBeenSeen()).toBe(false);
      markBookletSeen();
      expect(storage[BOOKLET_SEEN_KEY]).toBe("1");
      expect(hasBookletBeenSeen()).toBe(true);
    });
  });

  describe("Onboarding draft persistence & returning-user guard", () => {
    it("isolates saved drafts by userId and restores valid dates", () => {
      const dob = new Date(1996, 4, 15);
      const lastPeriod = new Date(2026, 11, 2);

      const saved = saveOnboardingDraft("user-a", {
        stepIndex: 3,
        answers: {
          name: "Ari",
          dob,
          lastPeriod,
          cycleLength: "29 days",
          goals: ["Track my cycle", "Move gently with my cycle"],
        },
      });
      expect(saved).toBe(true);
      expect(getOnboardingDraftKey("user-a")).not.toBe(getOnboardingDraftKey("user-b"));
      expect(loadOnboardingDraft("user-b")).toBeNull();

      const restored = loadOnboardingDraft("user-a");
      expect(restored).not.toBeNull();
      expect(restored?.stepIndex).toBe(3);
      expect(restored?.answers.name).toBe("Ari");
      expect(restored?.answers.dob?.getFullYear()).toBe(1996);
      expect(restored?.answers.dob?.getMonth()).toBe(4);
      expect(restored?.answers.dob?.getDate()).toBe(15);
      expect(restored?.answers.lastPeriod?.getDate()).toBe(2);
      expect(restored?.answers.cycleLength).toBe("29 days");
      expect(restored?.answers.goals).toEqual(["Track my cycle", "Move gently with my cycle"]);
    });

    it("clamps restored step index if earlier required answers are missing", () => {
      expect(
        clampReachableOnboardingStep(4, {
          name: "Ari",
          dob: undefined,
          goals: [],
        }),
      ).toBe(1);
    });

    it("clears onboarding drafts on explicit clear and during auth sign-out cleanup", () => {
      saveOnboardingDraft("user-a", {
        stepIndex: 1,
        answers: { name: "Ari", goals: [] },
      });
      clearOnboardingDraft("user-a");
      expect(loadOnboardingDraft("user-a")).toBeNull();

      saveOnboardingDraft("user-a", {
        stepIndex: 1,
        answers: { name: "Ari", goals: [] },
      });
      saveOnboardingDraft("user-b", {
        stepIndex: 0,
        answers: { name: "Bea", goals: [] },
      });
      clearAllLocalUserData();
      expect(loadOnboardingDraft("user-a")).toBeNull();
      expect(loadOnboardingDraft("user-b")).toBeNull();

      saveOnboardingDraft(null, {
        stepIndex: 0,
        answers: { name: "Guest", goals: [] },
      });
      clearAllOnboardingDrafts();
      expect(loadOnboardingDraft(null)).toBeNull();
    });

    it("blocks returning onboarded users from /onboarding", () => {
      expect(
        resolveAuthenticatedOnboardingEntry({
          localOnboardingComplete: true,
        }),
      ).toBe("redirect_dashboard");

      expect(
        resolveAuthenticatedOnboardingEntry({
          localOnboardingComplete: false,
          hydrationStatus: "hydrated",
          cloudOnboardingComplete: true,
        }),
      ).toBe("redirect_dashboard");

      expect(
        resolveAuthenticatedOnboardingEntry({
          localOnboardingComplete: false,
          hydrationStatus: "not_found",
          cloudOnboardingComplete: false,
        }),
      ).toBe("render_onboarding");
    });
  });

  describe("Step progression & goal options compatibility", () => {
    it("preserves all 6 required onboarding steps and forwards/back bounds", () => {
      expect(ONBOARDING_STEPS.map((s) => s.key)).toEqual([
        "name",
        "dob",
        "lastPeriod",
        "cycleLength",
        "periodLength",
        "goals",
      ]);
      expect(getNextOnboardingStepIndex(0)).toBe(1);
      expect(getNextOnboardingStepIndex(ONBOARDING_STEPS.length - 1)).toBeNull();
      expect(getPrevOnboardingStepIndex(0)).toBeNull();
      expect(getPrevOnboardingStepIndex(2)).toBe(1);

      expect(canContinueOnboardingStep("name", { name: "  ", goals: [] })).toBe(false);
      expect(canContinueOnboardingStep("name", { name: "Mia", goals: [] })).toBe(true);
      expect(canContinueOnboardingStep("goals", { name: "Mia", goals: [] })).toBe(false);
      expect(
        canContinueOnboardingStep("goals", {
          name: "Mia",
          goals: ["Nourish my body"],
        }),
      ).toBe(true);
    });

    it("retains existing goals and adds Move and Nourish goals", () => {
      expect(GOAL_OPTIONS).toContain("Track my cycle");
      expect(GOAL_OPTIONS).toContain("Understand my moods");
      expect(GOAL_OPTIONS).toContain("Move gently with my cycle");
      expect(GOAL_OPTIONS).toContain("Nourish my body");
      expect(GOAL_OPTIONS).toContain("Build self-care habits");
      expect(GOAL_OPTIONS).toContain("Journal more often");
      expect(GOAL_OPTIONS).toContain("Learn body patterns");
    });
  });
});
