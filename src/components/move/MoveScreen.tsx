import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  type Activity,
  type MoveRecommendationContext,
  buildMoveContext,
  getActivityById,
  evaluateActivitySafety,
  recordMoveSession,
  selectRecentCompletedActivityIdsForUser,
  useCompletedMoveSessions,
} from "@/lib/move";
import { consumeMoveHandoff, peekMoveHandoff } from "@/lib/companion/move-handoff";
import { useProfile } from "@/lib/profile-store";
import { todayKey, useTodaySymptoms } from "@/lib/symptoms-store";
import { useTodayMood } from "@/lib/mood-store";
import { getCachedUserId } from "@/lib/session";
import { BottomNav } from "@/components/bottom-nav";
import { useAuthenticatedNav } from "@/components/navigation/AuthenticatedNavContext";
import { MoveHome, type FeelingOptionKey, type CategoryCardDef } from "./MoveHome";
import { MoveCategory } from "./MoveCategory";
import { MoveActivityDetail } from "./MoveActivityDetail";
import { MoveFlowPlayer } from "./MoveFlowPlayer";

export type MoveView = "home" | "category" | "detail" | "player";

export interface MoveScreenProps {
  initialActivityId?: string | null;
}

export function resetScrollToTop() {
  if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    } catch {
      window.scrollTo(0, 0);
    }
  }
}

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

export function MoveScreen(props: MoveScreenProps = {}): React.ReactElement {
  const { initialActivityId } = props;
  const profile = useProfile();
  const [symptoms] = useTodaySymptoms();
  const [mood] = useTodayMood();
  const completedSessions = useCompletedMoveSessions();

  // Resolve initial target activity from prop or ephemeral handoff
  const [initialHandoffActivity] = useState<Activity | null>(() => {
    const targetId = initialActivityId ?? peekMoveHandoff()?.activityId;
    if (!targetId || typeof targetId !== "string") return null;

    const activity = getActivityById(targetId);
    if (!activity) {
      consumeMoveHandoff();
      return null;
    }

    const baseContext = buildMoveContext({ profile, symptoms, mood });
    const safety = evaluateActivitySafety(activity, baseContext);
    if (safety.isEligible) {
      consumeMoveHandoff();
      return activity;
    }

    consumeMoveHandoff();
    return null;
  });

  const { hasPersistentNav, hasAmbientBackdrop, setPlayerNavHidden } = useAuthenticatedNav();

  // Track handled target ID so in-app back navigation stays on home without bouncing back to detail
  const handledTargetIdRef = useRef<string | null>(initialHandoffActivity?.id ?? null);

  // Navigation & interaction state
  const [currentView, setCurrentView] = useState<MoveView>(
    initialHandoffActivity ? "detail" : "home",
  );
  const [selectedCategory, setSelectedCategory] = useState<CategoryCardDef | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(initialHandoffActivity);
  const [selectedFeeling, setSelectedFeeling] = useState<FeelingOptionKey | null>(() => {
    // Sensible pre-selection from existing app state using canonical mood keys
    const normalizedMood = mood?.trim().toLowerCase() ?? null;
    if (symptoms.includes("cramps")) return "cramps";
    if (symptoms.includes("bloating")) return "bloating";
    if (
      normalizedMood === "low" ||
      normalizedMood === "heavy" ||
      normalizedMood === "tender" ||
      symptoms.includes("fatigue")
    ) {
      return "low_energy";
    }
    if (normalizedMood === "blooming" || normalizedMood === "radiant") {
      return "feeling_good";
    }
    return null;
  });

  // Synchronize player/completion navigation visibility synchronously before paint and always restore on unmount
  useIsomorphicLayoutEffect(() => {
    setPlayerNavHidden(currentView === "player");
    return () => setPlayerNavHidden(false);
  }, [currentView, setPlayerNavHidden]);

  // Scroll management: ensure view changes, opening a category, or selecting an activity
  // starts at the top of the content, while avoiding unnecessary scroll resets during
  // ordinary state updates (such as feeling selector toggles, recommendation context recalculations, or rerenders).
  useIsomorphicLayoutEffect(() => {
    resetScrollToTop();
  }, [currentView, selectedCategory?.key, selectedActivity?.id]);

  // Build recommendation context combining Bloom state with current feeling selection
  const recommendationContext: MoveRecommendationContext = useMemo(() => {
    const activeUserId = getCachedUserId();
    const recentActivityIds = selectRecentCompletedActivityIdsForUser(
      completedSessions,
      activeUserId,
    );
    const rotationSeed = todayKey();

    const base = buildMoveContext({
      profile,
      symptoms,
      mood,
      recentActivityIds,
      rotationSeed,
    });

    if (!selectedFeeling) {
      return base;
    }

    // Merge feeling choice into context while preserving previously logged symptoms & safety signals
    switch (selectedFeeling) {
      case "cramps":
        return {
          ...base,
          energyLevel: base.energyLevel === "low" ? "low" : "steady",
          mood: base.energyLevel === "low" ? base.mood : null,
          symptoms: Array.from(new Set([...(base.symptoms || []), "cramps"])),
        };
      case "low_energy":
        return {
          ...base,
          energyLevel: "low",
          symptoms: Array.from(new Set([...(base.symptoms || []), "fatigue"])),
        };
      case "bloating":
        return {
          ...base,
          energyLevel: base.energyLevel === "low" ? "low" : "steady",
          mood: base.energyLevel === "low" ? base.mood : null,
          symptoms: Array.from(new Set([...(base.symptoms || []), "bloating"])),
        };
      case "feeling_good":
        return {
          ...base,
          energyLevel: "radiant",
          mood: "radiant",
        };
      default:
        return base;
    }
  }, [profile, symptoms, mood, completedSessions, selectedFeeling]);

  // Dynamic handoff listener for route changes while MoveScreen is mounted
  useEffect(() => {
    const targetId = initialActivityId ?? peekMoveHandoff()?.activityId;
    if (!targetId || typeof targetId !== "string") {
      return;
    }

    if (handledTargetIdRef.current === targetId) {
      return;
    }
    handledTargetIdRef.current = targetId;

    const activity = getActivityById(targetId);
    if (activity) {
      const safety = evaluateActivitySafety(activity, recommendationContext);
      if (safety.isEligible) {
        consumeMoveHandoff();
        setSelectedActivity(activity);
        setSelectedCategory(null);
        setCurrentView("detail");
        resetScrollToTop();
        return;
      }
    }
    // Safe degradation: consume and remain on current view / home
    consumeMoveHandoff();
  }, [initialActivityId, recommendationContext]);

  // Handlers
  const handleToggleFeeling = (key: FeelingOptionKey) => {
    setSelectedFeeling((prev) => (prev === key ? null : key));
  };

  const handleSelectCategory = (category: CategoryCardDef) => {
    setSelectedCategory(category);
    setCurrentView("category");
    resetScrollToTop();
  };

  const handleSelectActivity = (activity: Activity) => {
    const safety = evaluateActivitySafety(activity, recommendationContext);
    if (!safety.isEligible) {
      return;
    }
    setSelectedActivity(activity);
    setCurrentView("detail");
    resetScrollToTop();
  };

  const handleStartFlow = (activity: Activity) => {
    const safety = evaluateActivitySafety(activity, recommendationContext);
    if (!safety.isEligible) {
      return;
    }
    setSelectedActivity(activity);
    setCurrentView("player");
    resetScrollToTop();
  };

  const handleBackToHome = () => {
    setSelectedCategory(null);
    setCurrentView("home");
    resetScrollToTop();
  };

  const handleBackToCategory = () => {
    if (selectedCategory) {
      setCurrentView("category");
    } else {
      setCurrentView("home");
    }
    resetScrollToTop();
  };

  const handlePlayerExit = () => {
    if (selectedActivity && currentView === "player") {
      setCurrentView("detail");
    } else {
      setCurrentView("home");
    }
    resetScrollToTop();
  };

  const handleDoneFlow = () => {
    setCurrentView("home");
    resetScrollToTop();
  };

  const handleTryAnotherFlow = () => {
    setCurrentView("home");
    resetScrollToTop();
  };

  const handleFlowComplete = (
    completedActivity: Activity,
    sessionData: { durationSeconds: number },
  ) => {
    recordMoveSession({
      activityId: completedActivity.id,
      activityName: completedActivity.name,
      category: completedActivity.category,
      durationSeconds: sessionData.durationSeconds,
    });
  };

  return (
    <div className="relative min-h-screen overflow-x-clip text-foreground antialiased selection:bg-primary/20">
      {/* Ambient background glows matching global Bloom pages (standalone fallback) */}
      {!hasAmbientBackdrop && (
        <>
          <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
          <div className="pointer-events-none absolute top-48 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
          <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />
        </>
      )}

      {currentView === "home" && (
        <MoveHome
          context={recommendationContext}
          selectedFeeling={selectedFeeling}
          onToggleFeeling={handleToggleFeeling}
          onSelectActivity={handleSelectActivity}
          onStartFlow={handleStartFlow}
          onSelectCategory={handleSelectCategory}
        />
      )}

      {currentView === "category" && selectedCategory && (
        <MoveCategory
          categoryKey={selectedCategory.key}
          title={selectedCategory.title}
          description={selectedCategory.description}
          filterFn={selectedCategory.filterFn}
          context={recommendationContext}
          onBack={handleBackToHome}
          onSelectActivity={handleSelectActivity}
          onStartFlow={handleStartFlow}
        />
      )}

      {currentView === "detail" && selectedActivity && (
        <MoveActivityDetail
          activity={selectedActivity}
          onBack={selectedCategory ? handleBackToCategory : handleBackToHome}
          onStartFlow={handleStartFlow}
        />
      )}

      {currentView === "player" && selectedActivity && (
        <MoveFlowPlayer
          activity={selectedActivity}
          onExit={handlePlayerExit}
          onDone={handleDoneFlow}
          onTryAnother={handleTryAnotherFlow}
          onComplete={handleFlowComplete}
        />
      )}

      {/* Render standalone BottomNav only when outside persistent AuthenticatedLayoutShell */}
      {!hasPersistentNav && currentView !== "player" && <BottomNav currentTab="move" />}
    </div>
  );
}
