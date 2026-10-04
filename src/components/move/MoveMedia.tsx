import React, { useState } from "react";
import { Sparkles, Play } from "lucide-react";
import type {
  Activity,
  ActivityMedia,
  MoveMediaAsset,
  MoveMediaSource,
  MediaUrlResolver,
} from "@/lib/move";
import {
  isMoveMediaAsset,
  isMediaApproved,
  resolveActivityMedia,
  resolveMediaUrl,
} from "@/lib/move";

/**
 * Validates that a resolved media URL belongs to a safe web scheme.
 * Prevents javascript:, data:text/html, and other unsafe protocols from rendering.
 */
function isSafeMediaUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim().toLowerCase();
  if (trimmed.startsWith("/") || trimmed.startsWith("./")) return true;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return true;
  return false;
}

export interface MoveMediaProps {
  activity?: Activity;
  media?: ActivityMedia | MoveMediaAsset;
  mediaType?: "placeholder" | "image" | "video";
  mediaUrl?: string;
  posterUrl?: string;
  altText?: string;
  title?: string;
  category?: string;
  durationMinutes?: number;
  className?: string;
  aspectRatio?: "video" | "square" | "wide";
  showPlayIcon?: boolean;
  urlResolver?: MediaUrlResolver;
  autoPlay?: boolean;
  loop?: boolean;
  muted?: boolean;
  controls?: boolean;
}

/**
 * MoveMedia Component
 *
 * Provides a serene, responsive media display for Move & Flow activities.
 * Architected to support:
 * 1. Instructional demonstration videos (silent by default with poster image)
 * 2. Visual instructional images with meaningful alt text
 * 3. Peaceful, accessible placeholder illustration with soft ambient gradients
 *
 * Safe fallback behavior:
 * - Unapproved, broken, or missing media seamlessly falls back to the calm placeholder.
 * - Provider-agnostic metadata architecture (AI generated, owned, or licensed).
 */
export function MoveMedia({
  activity,
  media,
  mediaType,
  mediaUrl,
  posterUrl,
  altText,
  title = activity?.name || "Activity preview",
  category = activity?.category,
  durationMinutes = activity ? Math.round(activity.durationSeconds / 60) : undefined,
  className = "",
  aspectRatio = "video",
  showPlayIcon = false,
  urlResolver,
  autoPlay = false,
  loop = true,
  muted = true,
  controls = false,
}: MoveMediaProps) {
  const [loadError, setLoadError] = useState(false);

  const aspectClass =
    aspectRatio === "video"
      ? "aspect-video"
      : aspectRatio === "square"
        ? "aspect-square"
        : "aspect-[21/9]";

  // 1. Identify active media record
  const activeMedia = media ?? resolveActivityMedia(activity);

  // 2. Determine requested media type
  let requestedType: "placeholder" | "image" | "video" =
    mediaType ??
    (isMoveMediaAsset(activeMedia)
      ? activeMedia.type
      : activeMedia?.type === "placeholder"
        ? "placeholder"
        : "placeholder");

  // 3. Safety review check: unapproved assets must not display as real media
  if (isMoveMediaAsset(activeMedia) && !isMediaApproved(activeMedia)) {
    requestedType = "placeholder";
  }

  // 4. Resolve media source URLs
  const resolvedMediaUrl =
    mediaUrl ??
    (isMoveMediaAsset(activeMedia)
      ? resolveMediaUrl(activeMedia.storagePath, urlResolver)
      : undefined);

  const resolvedPosterUrl =
    posterUrl ??
    (isMoveMediaAsset(activeMedia) && activeMedia.posterPath
      ? resolveMediaUrl(activeMedia.posterPath, urlResolver)
      : undefined);

  // Validate URL scheme safety (reject javascript:, data:text/html, etc.)
  const hasValidMediaUrl = Boolean(resolvedMediaUrl && isSafeMediaUrl(resolvedMediaUrl));
  const safePosterUrl =
    resolvedPosterUrl && isSafeMediaUrl(resolvedPosterUrl) ? resolvedPosterUrl : undefined;

  // 5. Fallback determination: missing/unsafe URL or loading failure falls back to placeholder
  const effectiveType: "placeholder" | "image" | "video" =
    requestedType === "placeholder" || !hasValidMediaUrl || loadError
      ? "placeholder"
      : requestedType;

  // 6. Accessible description
  const resolvedAlt =
    altText ||
    (isMoveMediaAsset(activeMedia) ? activeMedia.altText : activeMedia?.altText) ||
    `Visual preview for ${title}`;

  const mediaSource: MoveMediaSource = isMoveMediaAsset(activeMedia)
    ? activeMedia.source
    : "placeholder";

  // Silent by default invariant: autoPlay can NEVER play with sound
  const isMuted = autoPlay ? true : muted;

  // Shared decorative badges
  const renderBadgesAndWatermark = () => (
    <>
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
        <p className="truncate text-[11px] font-medium text-foreground/75 drop-shadow-sm">
          {title}
        </p>
      </div>
    </>
  );

  // Video renderer
  if (effectiveType === "video" && resolvedMediaUrl) {
    return (
      <div
        data-media-type="video"
        data-media-source={mediaSource}
        className={`relative overflow-hidden rounded-2xl bg-black/5 dark:bg-black/20 border border-border/50 shadow-soft select-none ${aspectClass} ${className}`}
      >
        <video
          src={resolvedMediaUrl}
          poster={safePosterUrl || undefined}
          muted={isMuted}
          playsInline
          autoPlay={autoPlay && isMuted}
          loop={loop}
          controls={controls}
          aria-label={resolvedAlt}
          onError={() => setLoadError(true)}
          className="h-full w-full object-cover"
        />

        {showPlayIcon && (
          <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-background/80 shadow-soft backdrop-blur-md">
              <Play className="h-5 w-5 fill-primary text-primary ml-0.5" />
            </div>
          </div>
        )}

        {renderBadgesAndWatermark()}
      </div>
    );
  }

  // Image renderer
  if (effectiveType === "image" && resolvedMediaUrl) {
    return (
      <div
        data-media-type="image"
        data-media-source={mediaSource}
        className={`relative overflow-hidden rounded-2xl bg-muted/30 border border-border/50 shadow-soft select-none ${aspectClass} ${className}`}
      >
        <img
          src={resolvedMediaUrl}
          alt={resolvedAlt}
          onError={() => setLoadError(true)}
          className="h-full w-full object-cover"
        />

        {showPlayIcon && (
          <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-background/80 shadow-soft backdrop-blur-md">
              <Play className="h-5 w-5 fill-primary text-primary ml-0.5" />
            </div>
          </div>
        )}

        {renderBadgesAndWatermark()}
      </div>
    );
  }

  // Placeholder renderer (default & graceful fallback)
  return (
    <div
      role="img"
      data-media-type="placeholder"
      data-media-source={mediaSource}
      aria-label={resolvedAlt}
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

      {renderBadgesAndWatermark()}
    </div>
  );
}
