import React from "react";
import { Sparkles, Play } from "lucide-react";
import type { Activity } from "@/lib/move";

export interface MoveMediaProps {
  activity?: Activity;
  mediaType?: "placeholder" | "image" | "video";
  title?: string;
  category?: string;
  durationMinutes?: number;
  className?: string;
  aspectRatio?: "video" | "square" | "wide";
  showPlayIcon?: boolean;
}

/**
 * MoveMedia Component
 *
 * Provides a serene, responsive media display for Move & Flow activities.
 * Currently renders a tranquil, accessible aesthetic placeholder with soft gradients
 * and organic wave lines. Architected to seamlessly accept silent videos or imagery
 * in future iterations without rewriting consumer UI.
 */
export function MoveMedia({
  activity,
  mediaType = "placeholder",
  title = activity?.name || "Activity preview",
  category = activity?.category,
  durationMinutes = activity ? Math.round(activity.durationSeconds / 60) : undefined,
  className = "",
  aspectRatio = "video",
  showPlayIcon = false,
}: MoveMediaProps) {
  const aspectClass =
    aspectRatio === "video"
      ? "aspect-video"
      : aspectRatio === "square"
        ? "aspect-square"
        : "aspect-[21/9]";

  return (
    <div
      role="img"
      data-media-type={mediaType}
      aria-label={`Visual preview for ${title}`}
      className={`relative overflow-hidden rounded-2xl bg-gradient-to-br from-blush/40 via-lavender/30 to-peach/40 border border-border/50 shadow-soft select-none ${aspectClass} ${className}`}
    >
      {/* Decorative calm background ambient waves */}
      <svg
        className="absolute inset-0 h-full w-full opacity-35"
        viewBox="0 0 400 225"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M0 130C90 110 130 170 230 145C320 120 360 160 400 140V225H0V130Z"
          fill="currentColor"
          className="text-primary/15"
        />
        <path
          d="M0 160C110 140 160 190 260 170C340 150 370 180 400 170V225H0V160Z"
          fill="currentColor"
          className="text-petal/20"
        />
        <circle cx="200" cy="90" r="45" fill="currentColor" className="text-blush/40" />
        <circle cx="215" cy="85" r="30" fill="currentColor" className="text-lavender/40" />
      </svg>

      {/* Gentle center motif */}
      <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
        {showPlayIcon ? (
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-background/80 shadow-soft backdrop-blur-md transition-transform group-hover:scale-105">
            <Play className="h-5 w-5 fill-primary text-primary ml-0.5" />
          </div>
        ) : (
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-background/70 shadow-soft backdrop-blur-md">
            <Sparkles className="h-5 w-5 text-primary/80" strokeWidth={1.8} />
          </div>
        )}
      </div>

      {/* Top badges */}
      <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between pointer-events-none">
        {category ? (
          <span className="rounded-full bg-background/85 px-2.5 py-0.5 text-[10px] font-medium tracking-wide text-foreground/80 shadow-sm backdrop-blur-md capitalize">
            {category.replace("_", " ")}
          </span>
        ) : (
          <span />
        )}

        {durationMinutes != null && (
          <span className="rounded-full bg-background/85 px-2 py-0.5 text-[10px] font-medium text-foreground/80 shadow-sm backdrop-blur-md">
            {durationMinutes} min
          </span>
        )}
      </div>

      {/* Bottom subtle title watermark */}
      <div className="absolute bottom-2 inset-x-3 pointer-events-none">
        <p className="truncate text-[11px] font-medium text-foreground/60 drop-shadow-sm">
          {title}
        </p>
      </div>
    </div>
  );
}
