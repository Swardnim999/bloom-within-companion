import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  normalizeAuthenticatedPathname,
  useAuthenticatedNav,
} from "@/components/navigation/AuthenticatedNavContext";
import {
  AMBIENT_MOTION_TIMING,
  ORGANIC_EASE,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";
import { getSettings } from "@/lib/settings-store";

export type PrimaryAmbientRoute =
  | "/dashboard"
  | "/cycle"
  | "/move"
  | "/journal"
  | "/me"
  | "/companion";

export interface AmbientLayerOffset {
  x: number;
  y: number;
  scale: number;
}

export interface AmbientRoutePose {
  primaryLayer: AmbientLayerOffset;
  secondaryLayer: AmbientLayerOffset;
}

/**
 * Calibrated subtle spatial offsets per primary screen.
 * All translations remain <= 12px so route changes feel like a continuous drift
 * across one calm atmospheric space rather than a background jump.
 */
export const AMBIENT_ROUTE_POSES: Readonly<Record<PrimaryAmbientRoute, AmbientRoutePose>> = {
  "/dashboard": {
    primaryLayer: { x: 0, y: 0, scale: 1 },
    secondaryLayer: { x: 0, y: 0, scale: 1 },
  },
  "/cycle": {
    primaryLayer: { x: 8, y: -10, scale: 1.015 },
    secondaryLayer: { x: -8, y: 10, scale: 0.99 },
  },
  "/move": {
    primaryLayer: { x: -10, y: 8, scale: 0.99 },
    secondaryLayer: { x: 10, y: -8, scale: 1.015 },
  },
  "/journal": {
    primaryLayer: { x: 10, y: 8, scale: 1.01 },
    secondaryLayer: { x: -10, y: -6, scale: 0.995 },
  },
  "/me": {
    primaryLayer: { x: -8, y: -10, scale: 1.015 },
    secondaryLayer: { x: 8, y: 10, scale: 0.99 },
  },
  "/companion": {
    primaryLayer: { x: 6, y: 11, scale: 0.99 },
    secondaryLayer: { x: -6, y: -9, scale: 1.01 },
  },
};

export type AmbientBackdropMode =
  | "inactive"
  | "reduced-static"
  | "hidden-static"
  | "player-static"
  | "comfort-gentle"
  | "active";

export interface AmbientBackdropPlanInput {
  pathname: string;
  previousPathname?: string | null;
  hasAmbientBackdrop: boolean;
  isPlayerActive: boolean;
  isDocumentHidden: boolean;
  isComfortMode: boolean;
  prefersReducedMotion: boolean;
}

export interface AmbientBackdropPlan {
  shouldRender: boolean;
  shouldAnimate: boolean;
  mode: AmbientBackdropMode;
  normalizedPath: string;
  duration: number;
  layerOpacity: number;
  primaryLayer: AmbientLayerOffset;
  secondaryLayer: AmbientLayerOffset;
}

const ZERO_POSE: AmbientRoutePose = {
  primaryLayer: { x: 0, y: 0, scale: 1 },
  secondaryLayer: { x: 0, y: 0, scale: 1 },
};

function scaleOffset(offset: AmbientLayerOffset, ratio: number): AmbientLayerOffset {
  return {
    x: Math.round(offset.x * ratio * 10) / 10,
    y: Math.round(offset.y * ratio * 10) / 10,
    scale: offset.scale,
  };
}

/**
 * Pure planner resolving whether and how the persistent AmbientBackdrop should render
 * and settle for a given route & accessibility/environment snapshot.
 */
export function resolveAmbientBackdropPlan(
  input: AmbientBackdropPlanInput,
): AmbientBackdropPlan {
  const normalizedPath = normalizeAuthenticatedPathname(input.pathname);

  if (!input.hasAmbientBackdrop) {
    return {
      shouldRender: false,
      shouldAnimate: false,
      mode: "inactive",
      normalizedPath,
      duration: 0,
      layerOpacity: 0,
      primaryLayer: ZERO_POSE.primaryLayer,
      secondaryLayer: ZERO_POSE.secondaryLayer,
    };
  }

  const basePose =
    AMBIENT_ROUTE_POSES[normalizedPath as PrimaryAmbientRoute] ?? ZERO_POSE;

  if (input.prefersReducedMotion) {
    return {
      shouldRender: true,
      shouldAnimate: false,
      mode: "reduced-static",
      normalizedPath,
      duration: 0,
      layerOpacity: input.isComfortMode ? AMBIENT_MOTION_TIMING.comfortOpacityScale : 1,
      primaryLayer: ZERO_POSE.primaryLayer,
      secondaryLayer: ZERO_POSE.secondaryLayer,
    };
  }

  const displacementRatio = input.isComfortMode
    ? AMBIENT_MOTION_TIMING.comfortDisplacementPx / AMBIENT_MOTION_TIMING.maxDisplacementPx
    : 1;
  const primaryLayer = scaleOffset(basePose.primaryLayer, displacementRatio);
  const secondaryLayer = scaleOffset(basePose.secondaryLayer, displacementRatio);
  const layerOpacity = input.isComfortMode
    ? AMBIENT_MOTION_TIMING.comfortOpacityScale
    : 1;

  if (input.isDocumentHidden) {
    return {
      shouldRender: true,
      shouldAnimate: false,
      mode: "hidden-static",
      normalizedPath,
      duration: 0,
      layerOpacity,
      primaryLayer,
      secondaryLayer,
    };
  }

  if (input.isPlayerActive) {
    return {
      shouldRender: true,
      shouldAnimate: false,
      mode: "player-static",
      normalizedPath,
      duration: 0,
      layerOpacity,
      primaryLayer,
      secondaryLayer,
    };
  }

  const normalizedPrevious =
    input.previousPathname != null
      ? normalizeAuthenticatedPathname(input.previousPathname)
      : null;
  const isRouteChange =
    normalizedPrevious !== null && normalizedPrevious !== normalizedPath;

  return {
    shouldRender: true,
    shouldAnimate: isRouteChange,
    mode: input.isComfortMode ? "comfort-gentle" : "active",
    normalizedPath,
    duration: isRouteChange ? AMBIENT_MOTION_TIMING.routeTransitionDuration : 0,
    layerOpacity,
    primaryLayer,
    secondaryLayer,
  };
}

function readComfortMode(): boolean {
  if (typeof document !== "undefined") {
    if (document.documentElement.classList.contains("bloom-comfort")) {
      return true;
    }
    if (typeof window !== "undefined") {
      try {
        return getSettings().comfortMode;
      } catch {
        return false;
      }
    }
    return false;
  }
  if (typeof window !== "undefined") {
    try {
      return getSettings().comfortMode;
    } catch {
      return false;
    }
  }
  return false;
}

function readDocumentHidden(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.hidden || document.documentElement.classList.contains("bloom-hidden"));
}

function useAmbientEnvironmentState(): {
  isComfortMode: boolean;
  isDocumentHidden: boolean;
} {
  const [isComfortMode, setIsComfortMode] = useState<boolean>(() => readComfortMode());
  const [isDocumentHidden, setIsDocumentHidden] = useState<boolean>(() => readDocumentHidden());

  useEffect(() => {
    const syncComfort = () => {
      setIsComfortMode(readComfortMode());
    };
    const syncHidden = () => {
      setIsDocumentHidden(readDocumentHidden());
    };

    syncComfort();
    syncHidden();

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("bloom-settings-change", syncComfort);
      window.addEventListener("storage", syncComfort);
    }

    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", syncHidden);
    }

    let observer: MutationObserver | undefined;
    if (typeof document !== "undefined" && typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => {
        syncComfort();
        syncHidden();
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }

    return () => {
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        window.removeEventListener("bloom-settings-change", syncComfort);
        window.removeEventListener("storage", syncComfort);
      }
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", syncHidden);
      }
      observer?.disconnect();
    };
  }, []);

  return { isComfortMode, isDocumentHidden };
}

export interface AmbientBackdropProps {
  pathname: string;
  hasAmbientBackdrop: boolean;
  isPlayerActive?: boolean;
  isComfortModeOverride?: boolean;
  isDocumentHiddenOverride?: boolean;
  prefersReducedMotionOverride?: boolean;
}

/**
 * Shared persistent atmospheric backdrop for primary Bloom screens and Companion.
 *
 * Uses at most two blur-free radial-gradient light layers so primary screens share
 * one calm visual light field with subtle one-shot route continuity and zero
 * continuous animation loops.
 */
export function AmbientBackdrop({
  pathname,
  hasAmbientBackdrop,
  isPlayerActive = false,
  isComfortModeOverride,
  isDocumentHiddenOverride,
  prefersReducedMotionOverride,
}: AmbientBackdropProps) {
  const hookReducedMotion = useBloomReducedMotion();
  const { isComfortMode: envComfort, isDocumentHidden: envHidden } = useAmbientEnvironmentState();

  const prefersReducedMotion = prefersReducedMotionOverride ?? hookReducedMotion;
  const isComfortMode = isComfortModeOverride ?? envComfort;
  const isDocumentHidden = isDocumentHiddenOverride ?? envHidden;

  const previousPathnameRef = useRef<string | null>(null);
  const normalizedPath = normalizeAuthenticatedPathname(pathname);

  const plan = useMemo(
    () =>
      resolveAmbientBackdropPlan({
        pathname: normalizedPath,
        previousPathname: previousPathnameRef.current,
        hasAmbientBackdrop,
        isPlayerActive,
        isDocumentHidden,
        isComfortMode,
        prefersReducedMotion,
      }),
    [
      normalizedPath,
      hasAmbientBackdrop,
      isPlayerActive,
      isDocumentHidden,
      isComfortMode,
      prefersReducedMotion,
    ],
  );

  useEffect(() => {
    previousPathnameRef.current = hasAmbientBackdrop ? normalizedPath : null;
  }, [hasAmbientBackdrop, normalizedPath]);

  if (!plan.shouldRender) {
    return null;
  }

  const transition = {
    duration: plan.duration,
    ease: ORGANIC_EASE,
  } as const;

  return (
    <div
      data-testid="ambient-backdrop"
      data-ambient-route={plan.normalizedPath}
      data-ambient-mode={plan.mode}
      data-ambient-animated={String(plan.shouldAnimate)}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Layer 1: Upper-left warm rose/blush atmospheric wash (blur-free radial feathering) */}
      <motion.div
        data-testid="ambient-backdrop-layer"
        data-ambient-layer="blush"
        initial={false}
        animate={{
          x: plan.primaryLayer.x,
          y: plan.primaryLayer.y,
          scale: plan.primaryLayer.scale,
          opacity: plan.layerOpacity,
        }}
        transition={transition}
        className="pointer-events-none absolute -top-48 -left-36 h-[34rem] w-[34rem] rounded-full"
        style={{
          backgroundImage:
            "radial-gradient(closest-side, color-mix(in oklch, var(--blush) 62%, transparent) 0%, color-mix(in oklch, var(--blush) 34%, transparent) 38%, color-mix(in oklch, var(--blush) 10%, transparent) 72%, transparent 100%)",
        }}
      />

      {/* Layer 2: Mid-right lavender & lower-center peach dual-stop radial light field (-inset-16 overscan accommodates translation/scale across all viewports) */}
      <motion.div
        data-testid="ambient-backdrop-layer"
        data-ambient-layer="lavender-peach"
        initial={false}
        animate={{
          x: plan.secondaryLayer.x,
          y: plan.secondaryLayer.y,
          scale: plan.secondaryLayer.scale,
          opacity: plan.layerOpacity,
        }}
        transition={transition}
        className="pointer-events-none absolute -inset-16"
        style={{
          backgroundImage: [
            "radial-gradient(30rem 30rem at calc(100% - 5rem) 22rem, color-mix(in oklch, var(--lavender) 60%, transparent) 0%, color-mix(in oklch, var(--lavender) 32%, transparent) 36%, color-mix(in oklch, var(--lavender) 10%, transparent) 68%, transparent 100%)",
            "radial-gradient(30rem 30rem at 50% calc(100% - 13rem), color-mix(in oklch, var(--peach) 50%, transparent) 0%, color-mix(in oklch, var(--peach) 26%, transparent) 36%, color-mix(in oklch, var(--peach) 8%, transparent) 68%, transparent 100%)",
          ].join(", "),
        }}
      />
    </div>
  );
}

/**
 * Authenticated-layout connector that mounts a single persistent AmbientBackdrop
 * from AuthenticatedNavContext state without wrapping page content or fixed controls.
 */
export function PersistentAmbientBackdrop() {
  const { hasAmbientBackdrop, isPlayerActive, pathname } = useAuthenticatedNav();
  return (
    <AmbientBackdrop
      pathname={pathname}
      hasAmbientBackdrop={hasAmbientBackdrop}
      isPlayerActive={isPlayerActive}
    />
  );
}
