import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Droplet } from "lucide-react";
import {
  LIVING_HYDRATION_TIMING,
  ORGANIC_EASE,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

export const DAILY_HYDRATION_GOAL = 8;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export type GlassAnimationKind = "settled-filled" | "settled-empty" | "filling" | "emptying";

export interface HydrationGlassPlanItem {
  index: number;
  filled: boolean;
  animationKind: GlassAnimationKind;
  isGoalCelebration: boolean;
}

export interface HydrationTransitionInput {
  previousGlasses: number;
  currentGlasses: number;
  previousDateKey: string;
  currentDateKey: string;
  isInitialMount: boolean;
  isReconciledOrCleared: boolean;
  prefersReducedMotion: boolean;
  goal?: number;
}

export interface HydrationTransitionPlan {
  shouldAnimate: boolean;
  glasses: HydrationGlassPlanItem[];
}

/**
 * Pure transition planner for the eight hydration indicators.
 *
 * Ensures initial mounts, cloud reconciliation, date rollovers, account clearing,
 * unchanged re-renders, and reduced-motion states settle cleanly without celebratory pulses.
 */
export function resolveHydrationTransitionPlan({
  previousGlasses,
  currentGlasses,
  previousDateKey,
  currentDateKey,
  isInitialMount,
  isReconciledOrCleared,
  prefersReducedMotion,
  goal = DAILY_HYDRATION_GOAL,
}: HydrationTransitionInput): HydrationTransitionPlan {
  const sameDate = previousDateKey === currentDateKey;
  const countChanged = previousGlasses !== currentGlasses;
  const shouldAnimate =
    !isInitialMount && !isReconciledOrCleared && !prefersReducedMotion && sameDate && countChanged;

  const reachedGoalNow = shouldAnimate && previousGlasses < goal && currentGlasses >= goal;

  const glasses: HydrationGlassPlanItem[] = Array.from({ length: goal }, (_, index) => {
    const filled = index < currentGlasses;
    const wasFilled = index < previousGlasses;

    let animationKind: GlassAnimationKind = filled ? "settled-filled" : "settled-empty";
    if (shouldAnimate) {
      if (!wasFilled && filled) {
        animationKind = "filling";
      } else if (wasFilled && !filled) {
        animationKind = "emptying";
      }
    }

    return {
      index,
      filled,
      animationKind,
      isGoalCelebration: reachedGoalNow && index === goal - 1,
    };
  });

  return { shouldAnimate, glasses };
}

export interface HydrationGlassIndicatorProps {
  index: number;
  filled: boolean;
  fillToken: number;
  goalToken: number;
  skipMotion: boolean;
  prefersReducedMotion: boolean;
  onSelect: () => void;
}

/**
 * Miniature glass pill indicator with bottom-up liquid fill, curved SVG water surface
 * ripple, brief droplet scale pulse, and subtle finishing goal ripple on glass 8.
 */
export function HydrationGlassIndicator({
  index,
  filled,
  fillToken,
  goalToken,
  skipMotion,
  prefersReducedMotion,
  onSelect,
}: HydrationGlassIndicatorProps) {
  const instant = prefersReducedMotion || skipMotion;
  const liquidDuration = instant
    ? 0
    : filled
      ? LIVING_HYDRATION_TIMING.liquidRiseDuration
      : LIVING_HYDRATION_TIMING.liquidFallDuration;

  const showFillWave = !prefersReducedMotion && !skipMotion && filled && fillToken > 0;
  const showGoalRipple = !prefersReducedMotion && !skipMotion && filled && goalToken > 0;

  return (
    <motion.button
      type="button"
      whileTap={prefersReducedMotion ? undefined : { scale: 0.91 }}
      transition={{ duration: LIVING_HYDRATION_TIMING.pressDuration, ease: ORGANIC_EASE }}
      onClick={onSelect}
      className="flex-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 rounded-2xl"
      aria-label={`Glass ${index + 1}`}
      aria-pressed={filled}
    >
      <div
        data-hydration-glass={index + 1}
        data-filled={filled ? "true" : "false"}
        className={`relative flex h-12 items-end justify-center overflow-hidden rounded-2xl border transition-shadow ${
          filled
            ? "border-petal/35 bg-white/45 shadow-soft dark:border-petal/25 dark:bg-white/5"
            : "border-white/45 bg-white/50 shadow-none dark:border-white/10 dark:bg-white/5"
        }`}
      >
        {/* Rising / falling liquid body */}
        <motion.div
          aria-hidden="true"
          data-hydration-liquid="true"
          initial={false}
          animate={{ y: filled ? "0%" : "100%" }}
          transition={
            instant
              ? { duration: 0 }
              : {
                  duration: liquidDuration,
                  ease: ORGANIC_EASE,
                }
          }
          className="pointer-events-none absolute inset-x-0 bottom-0 h-full bg-gradient-to-b from-lavender/75 via-petal/65 to-petal/80 dark:from-lavender/70 dark:via-petal/60 dark:to-petal/80"
        >
          {/* Delicate curved water surface wave during intentional fill */}
          {showFillWave && (
            <motion.div
              key={`wave-${index}-${fillToken}`}
              aria-hidden="true"
              initial={{ opacity: 0.9, y: -2, scaleX: 1.05 }}
              animate={{ opacity: 0, y: 0, scaleX: 1 }}
              transition={{
                duration: showGoalRipple
                  ? LIVING_HYDRATION_TIMING.goalRippleDuration
                  : LIVING_HYDRATION_TIMING.rippleDuration,
                ease: ORGANIC_EASE,
              }}
              className="pointer-events-none absolute -top-2 inset-x-0 h-3 overflow-hidden"
            >
              <svg
                viewBox="0 0 40 10"
                preserveAspectRatio="none"
                className="h-full w-full transition-none"
              >
                <path
                  d="M0 6 Q 10 1, 20 5 T 40 5 L 40 10 L 0 10 Z"
                  fill="var(--milk)"
                  fillOpacity="0.65"
                />
              </svg>
            </motion.div>
          )}
        </motion.div>

        {/* Subtle one-shot horizontal surface shimmer when glass fills intentionally */}
        {showFillWave && (
          <motion.span
            key={`ripple-${index}-${fillToken}`}
            aria-hidden="true"
            data-hydration-ripple="true"
            initial={{ opacity: 0.68, scaleX: 0.45, scaleY: 0.7 }}
            animate={{ opacity: 0, scaleX: 1.15, scaleY: 1.1 }}
            transition={{
              duration: LIVING_HYDRATION_TIMING.rippleDuration,
              ease: ORGANIC_EASE,
            }}
            className="pointer-events-none absolute inset-x-1 top-1.5 h-2 rounded-full bg-white/75 dark:bg-petal/65"
          />
        )}

        {/* Slightly richer finishing ripple on reaching 8-glass goal */}
        {showGoalRipple && (
          <motion.span
            key={`goal-ripple-${goalToken}`}
            aria-hidden="true"
            data-hydration-goal-ripple="true"
            initial={{ opacity: 0.75, scale: 0.72 }}
            animate={{ opacity: 0, scale: 1.18 }}
            transition={{
              duration: LIVING_HYDRATION_TIMING.goalRippleDuration,
              ease: ORGANIC_EASE,
            }}
            className="pointer-events-none absolute inset-0 rounded-2xl border-2 border-petal/75 dark:border-peach/75"
          />
        )}

        {/* Droplet icon with brief tactile pulse on newly filled glass */}
        <motion.span
          key={showFillWave ? `droplet-pulse-${index}-${fillToken}` : `droplet-idle-${index}`}
          initial={showFillWave ? { scale: 0.88 } : false}
          animate={showFillWave ? { scale: [0.88, 1.24, 1] } : { scale: 1 }}
          transition={
            showFillWave
              ? {
                  duration: LIVING_HYDRATION_TIMING.dropletPulseDuration,
                  times: [0, 0.48, 1],
                  ease: ORGANIC_EASE,
                }
              : { duration: 0 }
          }
          className="relative z-10 mb-1.5 inline-flex items-center justify-center"
        >
          <Droplet
            className={`h-3.5 w-3.5 ${
              filled ? "text-secondary-foreground" : "text-muted-foreground/60"
            }`}
            fill={filled ? "currentColor" : "none"}
          />
        </motion.span>
      </div>
    </motion.button>
  );
}

export interface HydrationGlassGridProps {
  water: number;
  dateKey: string;
  onSelectGlasses: (count: number) => void;
}

type VisualAnimationState = {
  fillTokens: number[];
  goalToken: number;
  skipMotion: boolean;
};

/**
 * Coordinates the 8 liquid indicators while suppressing animations during initial mount,
 * cloud reconciliation (`bloom-water-change` wildcard or cross-tab `storage` events),
 * date rollover, account clearing, unrelated re-renders, and reduced motion.
 */
export function HydrationGlassGrid({
  water,
  dateKey,
  onSelectGlasses,
}: HydrationGlassGridProps) {
  const prefersReducedMotion = useBloomReducedMotion();

  const hasMountedRef = useRef(false);
  const reconciledRef = useRef(false);
  const prevWaterRef = useRef(water);
  const prevDateKeyRef = useRef(dateKey);

  const [visualState, setVisualState] = useState<VisualAnimationState>(() => ({
    fillTokens: Array(DAILY_HYDRATION_GOAL).fill(0),
    goalToken: 0,
    skipMotion: false,
  }));

  useEffect(() => {
    const handleWaterEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail as { dateKey?: string } | undefined;
      if (detail?.dateKey === "*") {
        reconciledRef.current = true;
      } else if (detail?.dateKey) {
        reconciledRef.current = false;
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      // Only treat real cross-tab storage updates (isTrusted) as reconciliation;
      // same-tab setWaterFor() dispatches a synthetic StorageEvent after WATER_EVENT.
      if (e.isTrusted && (!e.key || e.key === "bloom.water.byDay.v1")) {
        reconciledRef.current = true;
      }
    };

    window.addEventListener("bloom-water-change", handleWaterEvent);
    window.addEventListener("storage", handleStorageEvent);
    return () => {
      window.removeEventListener("bloom-water-change", handleWaterEvent);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevWaterRef.current = water;
      prevDateKeyRef.current = dateKey;
      reconciledRef.current = false;
      return;
    }

    const previousGlasses = prevWaterRef.current;
    const previousDateKey = prevDateKeyRef.current;
    const isReconciledOrCleared = reconciledRef.current;

    prevWaterRef.current = water;
    prevDateKeyRef.current = dateKey;
    reconciledRef.current = false;

    const plan = resolveHydrationTransitionPlan({
      previousGlasses,
      currentGlasses: water,
      previousDateKey,
      currentDateKey: dateKey,
      isInitialMount: false,
      isReconciledOrCleared,
      prefersReducedMotion,
      goal: DAILY_HYDRATION_GOAL,
    });

    const dateChanged = previousDateKey !== dateKey;
    const nextSkip = isReconciledOrCleared || dateChanged || prefersReducedMotion;

    if (!plan.shouldAnimate) {
      setVisualState((prev) =>
        prev.skipMotion === nextSkip ? prev : { ...prev, skipMotion: nextSkip },
      );
      return;
    }

    setVisualState((prev) => {
      const nextTokens = [...prev.fillTokens];
      let nextGoalToken = prev.goalToken;

      for (const item of plan.glasses) {
        if (item.animationKind === "filling") {
          nextTokens[item.index] = (nextTokens[item.index] ?? 0) + 1;
        }
        if (item.isGoalCelebration) {
          nextGoalToken += 1;
        }
      }

      return {
        fillTokens: nextTokens,
        goalToken: nextGoalToken,
        skipMotion: false,
      };
    });
  }, [water, dateKey, prefersReducedMotion]);

  return (
    <div className="mt-4 flex justify-between gap-1.5">
      {Array.from({ length: DAILY_HYDRATION_GOAL }, (_, index) => {
        const filled = index < water;
        return (
          <HydrationGlassIndicator
            key={index}
            index={index}
            filled={filled}
            fillToken={visualState.fillTokens[index] ?? 0}
            goalToken={index === DAILY_HYDRATION_GOAL - 1 ? visualState.goalToken : 0}
            skipMotion={visualState.skipMotion}
            prefersReducedMotion={prefersReducedMotion}
            onSelect={() => onSelectGlasses(index + 1)}
          />
        );
      })}
    </div>
  );
}
