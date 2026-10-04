import React from "react";
import { Play, ChevronRight } from "lucide-react";
import type { Activity } from "@/lib/move";
import { MoveMedia } from "./MoveMedia";

export interface MoveActivityCardProps {
  activity: Activity;
  onSelect: (activity: Activity) => void;
  onStartFlow: (activity: Activity) => void;
  className?: string;
}

export function MoveActivityCard({
  activity,
  onSelect,
  onStartFlow,
  className = "",
}: MoveActivityCardProps) {
  const durationMinutes = Math.round(activity.durationSeconds / 60);

  // Equipment label formatting
  const equipmentLabel =
    activity.alternativeEquipment && activity.alternativeEquipment.length > 0
      ? activity.alternativeEquipment.includes("none")
        ? "No equipment needed"
        : `${activity.alternativeEquipment.join(" or ")}`
      : activity.requiredEquipment && activity.requiredEquipment.length > 0
        ? activity.requiredEquipment.includes("none")
          ? "No equipment"
          : activity.requiredEquipment.join(", ")
        : activity.equipment.includes("none")
          ? "No equipment"
          : activity.equipment.join(", ");

  return (
    <div
      className={`group relative flex flex-col overflow-hidden rounded-3xl border border-border/60 bg-card p-3.5 shadow-soft transition-all duration-300 hover:border-primary/40 hover:shadow-float ${className}`}
    >
      {/* Media area */}
      <div
        className="cursor-pointer"
        onClick={() => onSelect(activity)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(activity);
          }
        }}
        aria-label={`View details for ${activity.name}`}
      >
        <MoveMedia
          activity={activity}
          title={activity.name}
          category={activity.category}
          durationMinutes={durationMinutes}
          aspectRatio="video"
          showPlayIcon
        />
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col pt-3">
        <div
          className="cursor-pointer"
          onClick={() => onSelect(activity)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(activity);
            }
          }}
          aria-label={`View details for ${activity.name}`}
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-medium text-foreground tracking-tight line-clamp-1 group-hover:text-primary transition-colors text-sm sm:text-base">
              {activity.name}
            </h3>
            <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary shrink-0 mt-0.5" />
          </div>

          <p className="mt-1 text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            {activity.description}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground/80">
            <span className="capitalize">{activity.difficulty}</span>
            <span>•</span>
            <span className="capitalize">{equipmentLabel}</span>
          </div>
        </div>

        {/* Action Row */}
        <div className="mt-3.5 pt-2.5 border-t border-border/40 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelect(activity)}
            className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors px-1 py-1 rounded"
          >
            Details
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onStartFlow(activity);
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 hover:bg-primary/20 text-primary px-3.5 py-1.5 text-xs font-medium transition-all shadow-sm active:scale-95"
            aria-label={`Start flow for ${activity.name}`}
          >
            <Play className="h-3 w-3 fill-primary" />
            <span>Start Flow</span>
          </button>
        </div>
      </div>
    </div>
  );
}
