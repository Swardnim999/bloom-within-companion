import React, { useState, useRef } from "react";
import { Sparkles, Play, Pause } from "lucide-react";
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
  objectFit?: "cover" | "contain";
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
  loop = false,
  muted = true,
  controls = false,
  objectFit,
}: MoveMediaProps) {
  const [loadError, setLoadError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(Boolean(autoPlay && muted));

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

  // Silent by default invariant: video playback is always silent
  const isMuted = autoPlay ? true : muted;

  // Interactive video play/pause handler
  const handleTogglePlay = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const vid = videoRef.current;
    if (!vid) return;

    if (vid.paused || vid.ended) {
      if (vid.ended) {
        vid.currentTime = 0;
      }
      const playPromise = vid.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsPlaying(true);
          })
          .catch(() => {
            // Auto-play/play interrupted by browser policy or state change
          });
      }
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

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

      {/* Bottom subtle title watermark - preserved before playback, softly hidden during playback and on static images */}
      {!isPlaying && effectiveType !== "image" && (
        <div className="absolute bottom-2 inset-x-3 pointer-events-none">
          <p className="truncate text-[11px] font-medium text-foreground/75 drop-shadow-sm">
            {title}
          </p>
        </div>
      )}
    </>
  );

  // Video renderer
  if (effectiveType === "video" && resolvedMediaUrl) {
    const showPlayButton = showPlayIcon || !controls;

    return (
      <div
        data-media-type="video"
        data-media-source={mediaSource}
        className={`relative overflow-hidden rounded-2xl bg-black/5 dark:bg-black/20 border border-border/50 shadow-soft select-none ${aspectClass} ${className}`}
        onClick={isPlaying ? handleTogglePlay : undefined}
      >
        <video
          ref={videoRef}
          src={resolvedMediaUrl}
          poster={safePosterUrl || undefined}
          muted={isMuted}
          playsInline
          autoPlay={autoPlay && isMuted}
          loop={loop}
          controls={controls}
          aria-label={resolvedAlt}
          onError={() => setLoadError(true)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            if (!loop && videoRef.current) {
              videoRef.current.currentTime = 0;
            }
          }}
          className={`h-full w-full object-cover ${isPlaying ? "cursor-pointer" : ""}`}
        />

        {showPlayButton && !controls && (
          <div
            className={`absolute inset-0 flex items-center justify-center p-4 transition-opacity duration-200 ${
              isPlaying
                ? "opacity-0 hover:opacity-100 pointer-events-none hover:pointer-events-auto"
                : "opacity-100 pointer-events-auto"
            }`}
          >
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
              className="group/play flex h-12 w-12 items-center justify-center rounded-full bg-background/85 text-primary shadow-soft backdrop-blur-md transition-all hover:scale-105 active:scale-95 hover:bg-background cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-primary text-primary" />
              ) : (
                <Play className="h-5 w-5 fill-primary text-primary ml-0.5" />
              )}
            </button>
          </div>
        )}

        {renderBadgesAndWatermark()}
      </div>
    );
  }

  // Image renderer
  if (effectiveType === "image" && resolvedMediaUrl) {
    const isPelvicTilts =
      resolvedMediaUrl.includes("supine-pelvic-tilts.png") ||
      (isMoveMediaAsset(activeMedia) &&
        activeMedia.storagePath.includes("supine-pelvic-tilts.png")) ||
      activity?.id === "move-pelvic-clock-tilts";

    const imgFit = objectFit ?? "contain";

    return (
      <div
        data-media-type="image"
        data-media-source={mediaSource}
        className={`relative overflow-hidden rounded-2xl ${
          isPelvicTilts ? "bg-[#f7efe9] dark:bg-[#252024]" : "bg-muted/20"
        } border border-border/50 shadow-soft select-none ${aspectClass} ${className}`}
      >
        <img
          src={resolvedMediaUrl}
          alt={resolvedAlt}
          onError={() => setLoadError(true)}
          className={`h-full w-full ${imgFit === "cover" ? "object-cover" : "object-contain"}`}
        />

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
