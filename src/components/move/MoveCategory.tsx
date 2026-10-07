import React from "react";
import { ChevronLeft, Sparkles, Filter } from "lucide-react";
import {
  type Activity,
  type MoveRecommendationContext,
  MOVE_ACTIVITY_CATALOG,
  evaluateActivitySafety,
} from "@/lib/move";
import { MoveActivityCard } from "./MoveActivityCard";

export interface MoveCategoryProps {
  categoryKey: string;
  title: string;
  description: string;
  filterFn: (activity: Activity) => boolean;
  context: MoveRecommendationContext;
  onBack: () => void;
  onSelectActivity: (activity: Activity) => void;
  onStartFlow: (activity: Activity) => void;
}

export function MoveCategory({
  title,
  description,
  filterFn,
  context,
  onBack,
  onSelectActivity,
  onStartFlow,
}: MoveCategoryProps) {
  // Filter activities by category criteria and safety gating
  const safeActivities = MOVE_ACTIVITY_CATALOG.filter((activity) => {
    // 1. Matches category criteria
    if (!filterFn(activity)) return false;
    // 2. Passes safety gating for user context
    const safety = evaluateActivitySafety(activity, context);
    return safety.isEligible;
  });

  return (
    <div className="relative min-h-screen pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] animate-in fade-in duration-300">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-border/50 bg-background/90 backdrop-blur-md shadow-xs">
        <div className="mx-auto max-w-md px-5 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors py-1 px-1.5 -ml-1.5 rounded-full cursor-pointer select-none active:scale-95"
            aria-label="Back to Move & Flow home"
          >
            <ChevronLeft className="h-5 w-5" />
            <span>Move & Flow</span>
          </button>

          <span className="text-xs font-medium text-muted-foreground">
            {safeActivities.length} {safeActivities.length === 1 ? "activity" : "activities"}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-md px-5 pt-5">
        {/* Title and supportive subtitle */}
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">{description}</p>
        </div>

        {/* Activities List */}
        {safeActivities.length > 0 ? (
          <div className="space-y-4">
            {safeActivities.map((activity) => (
              <MoveActivityCard
                key={activity.id}
                activity={activity}
                onSelect={onSelectActivity}
                onStartFlow={onStartFlow}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-border p-8 text-center bg-card/40 my-8">
            <Sparkles className="mx-auto h-8 w-8 text-muted-foreground/60 mb-3" />
            <h3 className="text-sm font-semibold text-foreground">
              No matching activities right now
            </h3>
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed max-w-xs mx-auto">
              Some activities may be temporarily resting based on your current comfort signals.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              Browse all categories
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
