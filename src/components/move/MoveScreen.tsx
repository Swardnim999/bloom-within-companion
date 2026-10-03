import React, { useState, useMemo } from "react";
import { type Activity, type MoveRecommendationContext, buildMoveContext } from "@/lib/move";
import { useProfile } from "@/lib/profile-store";
import { useTodaySymptoms } from "@/lib/symptoms-store";
import { useTodayMood } from "@/lib/mood-store";
import { BottomNav } from "@/components/bottom-nav";
import { MoveHome, type FeelingOptionKey, type CategoryCardDef } from "./MoveHome";
import { MoveCategory } from "./MoveCategory";
import { MoveActivityDetail } from "./MoveActivityDetail";
import { MoveFlowPlayer } from "./MoveFlowPlayer";

export type MoveView = "home" | "category" | "detail" | "player";

export function MoveScreen() {
  const profile = useProfile();
  const [symptoms] = useTodaySymptoms();
  const [mood] = useTodayMood();

  // Navigation & interaction state
  const [currentView, setCurrentView] = useState<MoveView>("home");
  const [selectedCategory, setSelectedCategory] = useState<CategoryCardDef | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(null);
  const [selectedFeeling, setSelectedFeeling] = useState<FeelingOptionKey | null>(() => {
    // Sensible pre-selection from existing app state if active
    if (symptoms.includes("cramps")) return "cramps";
    if (symptoms.includes("bloating")) return "bloating";
    if (mood === "low" || symptoms.includes("fatigue")) return "low_energy";
    if (mood === "good" || mood === "peaceful" || mood === "radiant") return "feeling_good";
    return null;
  });

  // Build recommendation context combining Bloom state with current feeling selection
  const recommendationContext: MoveRecommendationContext = useMemo(() => {
    const base = buildMoveContext({
      profile,
      symptoms,
      mood,
    });

    if (!selectedFeeling) {
      return base;
    }

    // Merge feeling choice into context
    switch (selectedFeeling) {
      case "cramps":
        return {
          ...base,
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
  }, [profile, symptoms, mood, selectedFeeling]);

  // Handlers
  const handleToggleFeeling = (key: FeelingOptionKey) => {
    setSelectedFeeling((prev) => (prev === key ? null : key));
  };

  const handleSelectCategory = (category: CategoryCardDef) => {
    setSelectedCategory(category);
    setCurrentView("category");
  };

  const handleSelectActivity = (activity: Activity) => {
    setSelectedActivity(activity);
    setCurrentView("detail");
  };

  const handleStartFlow = (activity: Activity) => {
    setSelectedActivity(activity);
    setCurrentView("player");
  };

  const handleBackToHome = () => {
    setCurrentView("home");
  };

  const handleBackToCategory = () => {
    if (selectedCategory) {
      setCurrentView("category");
    } else {
      setCurrentView("home");
    }
  };

  const handlePlayerExit = () => {
    if (selectedActivity && currentView === "player") {
      setCurrentView("detail");
    } else {
      setCurrentView("home");
    }
  };

  const handleDoneFlow = () => {
    setCurrentView("home");
  };

  const handleTryAnotherFlow = () => {
    setCurrentView("home");
  };

  return (
    <div className="relative min-h-screen overflow-hidden text-foreground antialiased selection:bg-primary/20">
      {/* Ambient background glows matching global Bloom pages */}
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-48 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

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
        />
      )}

      {/* Render Bottom Navigation for non-player views */}
      {currentView !== "player" && <BottomNav currentTab="move" />}
    </div>
  );
}
