import React from "react";
import { Clock, Sparkles } from "lucide-react";
import { getActivityById, type RecommendedActivitySummary } from "@/lib/move";

export interface CompanionMoveCardProps {
  recommendation: RecommendedActivitySummary;
  onOpenActivity: (activityId: string) => void;
  className?: string;
}

/**
 * Compact, accessible activity card for Move & Flow recommendations within Bloom Companion.
 *
 * Guarantees:
 * - Derives canonical name and duration from authoritative MOVE_ACTIVITY_CATALOG.
 * - Displays brief match reason from recommendation payload.
 * - Provides accessible "Open activity" action with canonical ID passing.
 * - Fails gracefully if activity ID is unknown or malformed.
 */
export function CompanionMoveCard({
  recommendation,
  onOpenActivity,
  className = "",
}: CompanionMoveCardProps) {
  const catalogActivity = getActivityById(recommendation.id);

  // Canonical name and duration
  const canonicalName = catalogActivity?.name || recommendation.name || "Gentle movement";
  const durationMinutes = catalogActivity
    ? Math.round(catalogActivity.durationSeconds / 60)
    : recommendation.durationMinutes || 5;

  // Brief reason for recommendation
  const reason =
    recommendation.matchReasons && recommendation.matchReasons.length > 0
      ? recommendation.matchReasons[0]
      : catalogActivity?.description || "Curated for your rhythm today.";

  const handleOpen = () => {
    // Defense-in-depth: only invoke callback if activity resolves in canonical catalog
    if (!catalogActivity) {
      return;
    }
    onOpenActivity(catalogActivity.id);
  };

  return (
    <article
      aria-label={`Recommended activity: ${canonicalName}`}
      className={`glass shadow-soft relative rounded-2xl border border-white/50 p-3.5 transition-all dark:border-white/10 ${className}`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-medium tracking-wide text-primary">
            <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.5} />
            <span className="capitalize truncate">
              {catalogActivity?.category.replace("_", " ") ??
                recommendation.category ??
                "Move & Flow"}
            </span>
          </div>

          <h4 className="mt-1 font-display text-sm font-medium leading-snug tracking-tight text-foreground line-clamp-2">
            {canonicalName}
          </h4>

          <p className="mt-1 text-xs leading-relaxed text-muted-foreground line-clamp-2">
            {reason}
          </p>
        </div>

        <div className="flex shrink-0 self-start items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary dark:bg-primary/20">
          <Clock className="h-3 w-3" strokeWidth={1.75} />
          <span>{durationMinutes} min</span>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end pt-1">
        <button
          type="button"
          onClick={handleOpen}
          disabled={!catalogActivity}
          aria-label={`Open activity: ${canonicalName}`}
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-hero px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-soft transition hover:opacity-95 active:scale-95 disabled:opacity-40"
        >
          <span>Open activity</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </article>
  );
}
