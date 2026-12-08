import React from "react";
import { motion } from "motion/react";
import { Flower2 } from "lucide-react";
import {
  COMPANION_BREATHING_TIMING,
  ORGANIC_EASE,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

export interface CompanionBreathingPlanInput {
  isPending: boolean;
  isMounted: boolean;
  prefersReducedMotion: boolean;
}

export interface CompanionBreathingPlan {
  shouldRender: boolean;
  shouldAnimate: boolean;
  state: "active" | "reduced" | "idle";
}

/**
 * Pure lifecycle planner for Companion Breathing.
 *
 * Ensures breathing motion runs strictly while a live request is pending and the
 * view is mounted, stopping immediately upon response arrival, error, timeout,
 * fallback, unmount, or reduced motion preferences.
 */
export function resolveCompanionBreathingPlan({
  isPending,
  isMounted,
  prefersReducedMotion,
}: CompanionBreathingPlanInput): CompanionBreathingPlan {
  if (!isPending || !isMounted) {
    return {
      shouldRender: false,
      shouldAnimate: false,
      state: "idle",
    };
  }

  if (prefersReducedMotion) {
    return {
      shouldRender: true,
      shouldAnimate: false,
      state: "reduced",
    };
  }

  return {
    shouldRender: true,
    shouldAnimate: true,
    state: "active",
  };
}

export interface CompanionBreathingOrbProps {
  /** True only when an async Companion request is actively pending. */
  active: boolean;
  /** Orb diameter in px (default: 26). */
  size?: number;
  /** Explicit reduced-motion override for tests or previews. */
  reducedMotion?: boolean;
  /** Additional class names for the outer orb wrapper. */
  className?: string;
}

/**
 * Small theme-consistent floral orb with a synchronized rose-lavender aura
 * and restrained halo. Uses GPU-friendly transform/opacity motion with zero
 * blur filter animations and zero looping when idle or reduced-motion.
 */
export function CompanionBreathingOrb({
  active,
  size = 30,
  reducedMotion,
  className = "",
}: CompanionBreathingOrbProps) {
  const prefersReducedMotion = useBloomReducedMotion(reducedMotion);
  const shouldAnimate = active && !prefersReducedMotion;
  const stateLabel = shouldAnimate ? "active" : active ? "reduced" : "idle";
  const iconSize = Math.max(12, Math.round(size * 0.54));

  return (
    <span
      aria-hidden="true"
      data-companion-breathing-orb={stateLabel}
      style={{ width: size, height: size }}
      className={`relative inline-flex shrink-0 items-center justify-center ${className}`}
    >
      {/* Synchronized rose-lavender aura (transform + opacity only, no animated blur) */}
      <motion.span
        data-companion-breathing-aura={stateLabel}
        initial={false}
        animate={
          shouldAnimate
            ? {
                scale: [1, COMPANION_BREATHING_TIMING.auraPeakScale, 1],
                opacity: [0.32, 0.72, 0.32],
              }
            : { scale: 1, opacity: active ? 0.38 : 0.2 }
        }
        transition={
          shouldAnimate
            ? {
                duration: COMPANION_BREATHING_TIMING.cycleDuration,
                times: [0, 0.5, 1],
                ease: "easeInOut",
                repeat: Infinity,
              }
            : { duration: 0 }
        }
        className="pointer-events-none absolute inset-0 rounded-full bg-gradient-to-br from-rose-400/75 via-petal/55 to-lavender/75 dark:from-petal/60 dark:via-lavender/50 dark:to-blush/40"
      />

      {/* Restrained surrounding halo */}
      <motion.span
        data-companion-breathing-halo={stateLabel}
        initial={false}
        animate={
          shouldAnimate
            ? {
                scale: [1, COMPANION_BREATHING_TIMING.haloPeakScale, 1],
                opacity: [0.35, 0.68, 0.35],
              }
            : { scale: 1, opacity: active ? 0.42 : 0.2 }
        }
        transition={
          shouldAnimate
            ? {
                duration: COMPANION_BREATHING_TIMING.cycleDuration,
                times: [0, 0.5, 1],
                ease: "easeInOut",
                repeat: Infinity,
              }
            : { duration: 0 }
        }
        className="pointer-events-none absolute inset-[-2px] rounded-full border border-petal/70 dark:border-lavender/65"
      />

      {/* Central theme-consistent floral orb */}
      <motion.span
        data-companion-breathing-core={stateLabel}
        initial={false}
        animate={
          shouldAnimate
            ? { scale: [1, COMPANION_BREATHING_TIMING.orbPeakScale, 1] }
            : { scale: 1 }
        }
        transition={
          shouldAnimate
            ? {
                duration: COMPANION_BREATHING_TIMING.cycleDuration,
                times: [0, 0.5, 1],
                ease: "easeInOut",
                repeat: Infinity,
              }
            : { duration: 0 }
        }
        className="relative flex h-full w-full items-center justify-center rounded-full bg-gradient-hero shadow-soft ring-1 ring-petal/45 dark:ring-white/30"
      >
        <span className="pointer-events-none absolute inset-[2px] rounded-full border border-white/40 dark:border-white/20" />
        <Flower2
          style={{ width: iconSize, height: iconSize }}
          className="relative text-primary-foreground"
          strokeWidth={1.6}
        />
      </motion.span>
    </span>
  );
}

export interface CompanionBreathingProps {
  /** Driven strictly by the real pending-response state (`isTyping`). */
  active: boolean;
  /** Accessible status text preserved alongside the orb. */
  label?: string;
  /** Explicit reduced-motion override for tests or previews. */
  reducedMotion?: boolean;
  /** Additional container classes. */
  className?: string;
}

/**
 * Calm Organic Bloom pending-response indicator for Bloom Companion.
 * Renders nothing when idle, disappears immediately on resolution/error/timeout/fallback,
 * and falls back to a static accessible status indicator under reduced motion.
 */
export function CompanionBreathing({
  active,
  label = "Bloom is listening...",
  reducedMotion,
  className = "",
}: CompanionBreathingProps) {
  const prefersReducedMotion = useBloomReducedMotion(reducedMotion);

  const plan = resolveCompanionBreathingPlan({
    isPending: active,
    isMounted: true,
    prefersReducedMotion,
  });

  if (!plan.shouldRender) {
    return null;
  }

  return (
    <motion.div
      data-companion-breathing-indicator={plan.state}
      role="status"
      aria-live="polite"
      initial={prefersReducedMotion ? false : { opacity: 0.72, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : {
              duration: COMPANION_BREATHING_TIMING.indicatorEntranceDuration,
              ease: ORGANIC_EASE,
            }
      }
      className={`flex flex-col items-start ${className}`}
    >
      <div className="glass shadow-soft inline-flex items-center gap-2.5 rounded-2xl rounded-tl-xs px-3.5 py-2.5 text-xs text-muted-foreground">
        <CompanionBreathingOrb
          active={active}
          size={30}
          reducedMotion={prefersReducedMotion}
        />
        <span className="font-medium text-foreground/85 dark:text-foreground/85">{label}</span>
      </div>
    </motion.div>
  );
}
