import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  EMOTIONAL_PULSE_TIMING,
  ORGANIC_EASE,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface MoodPulsePlanInput {
  previousMood: string | null;
  currentMood: string | null;
  pendingTapMood: string | null;
  previousContextKey: string;
  currentContextKey: string;
  isInitialMount: boolean;
  isExternalOrReconciled: boolean;
  prefersReducedMotion: boolean;
}

export interface MoodPulsePlan {
  shouldPulse: boolean;
  pulsedMoodKey: string | null;
}

/**
 * Pure transition planner for mood selection feedback.
 *
 * Emits a subtle pulse only when an intentional local mood tap transitions `currentMood`
 * to a newly selected mood key on the same context/date. Suppresses pulses on initial mount,
 * page navigation, unchanged re-renders, deselection (`null`), date/context changes,
 * cloud reconciliation, account switching, Companion updates, and reduced motion.
 */
export function resolveMoodPulsePlan({
  previousMood,
  currentMood,
  pendingTapMood,
  previousContextKey,
  currentContextKey,
  isInitialMount,
  isExternalOrReconciled,
  prefersReducedMotion,
}: MoodPulsePlanInput): MoodPulsePlan {
  if (
    isInitialMount ||
    isExternalOrReconciled ||
    prefersReducedMotion ||
    previousContextKey !== currentContextKey ||
    !currentMood ||
    !pendingTapMood ||
    pendingTapMood !== currentMood ||
    previousMood === currentMood
  ) {
    return { shouldPulse: false, pulsedMoodKey: null };
  }

  return { shouldPulse: true, pulsedMoodKey: currentMood };
}

export interface MoodSelectionPulseController {
  pulsedMoodKey: string | null;
  pulseToken: number;
  prefersReducedMotion: boolean;
  markMoodSelected: (moodKey: string | null) => void;
}

/**
 * Tracks local intentional mood taps across Home, Cycle, Day Sheet, and Journal
 * without firing writes or replaying effects on hydration, sync, rollover, or re-renders.
 */
export function useMoodSelectionPulse(
  currentMood: string | null,
  contextKey: string,
): MoodSelectionPulseController {
  const prefersReducedMotion = useBloomReducedMotion();

  const hasMountedRef = useRef(false);
  const reconciledRef = useRef(false);
  const pendingTapMoodRef = useRef<string | null>(null);
  const prevMoodRef = useRef<string | null>(currentMood);
  const prevContextKeyRef = useRef<string>(contextKey);

  const [pulseState, setPulseState] = useState<{ moodKey: string | null; token: number }>({
    moodKey: null,
    token: 0,
  });

  useEffect(() => {
    const handleMoodEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail as { dateKey?: string } | undefined;
      if (detail?.dateKey === "*") {
        reconciledRef.current = true;
        pendingTapMoodRef.current = null;
      } else if (detail?.dateKey) {
        reconciledRef.current = false;
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.isTrusted && (!e.key || e.key === "bloom.mood.byDay.v1")) {
        reconciledRef.current = true;
        pendingTapMoodRef.current = null;
      }
    };

    window.addEventListener("bloom-mood-change", handleMoodEvent);
    window.addEventListener("storage", handleStorageEvent);
    return () => {
      window.removeEventListener("bloom-mood-change", handleMoodEvent);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevMoodRef.current = currentMood;
      prevContextKeyRef.current = contextKey;
      pendingTapMoodRef.current = null;
      reconciledRef.current = false;
      return;
    }

    const previousMood = prevMoodRef.current;
    const previousContextKey = prevContextKeyRef.current;
    const pendingTapMood = pendingTapMoodRef.current;
    const isExternalOrReconciled = reconciledRef.current;

    prevMoodRef.current = currentMood;
    prevContextKeyRef.current = contextKey;
    pendingTapMoodRef.current = null;
    reconciledRef.current = false;

    const plan = resolveMoodPulsePlan({
      previousMood,
      currentMood,
      pendingTapMood,
      previousContextKey,
      currentContextKey: contextKey,
      isInitialMount: false,
      isExternalOrReconciled,
      prefersReducedMotion,
    });

    if (plan.shouldPulse && plan.pulsedMoodKey) {
      setPulseState((prev) => ({
        moodKey: plan.pulsedMoodKey,
        token: prev.token + 1,
      }));
    } else if (!currentMood || previousContextKey !== contextKey || prefersReducedMotion) {
      setPulseState((prev) => (prev.moodKey === null ? prev : { ...prev, moodKey: null }));
    }
  }, [currentMood, contextKey, prefersReducedMotion]);

  const markMoodSelected = useCallback((moodKey: string | null) => {
    pendingTapMoodRef.current = moodKey;
  }, []);

  return {
    pulsedMoodKey: pulseState.moodKey,
    pulseToken: pulseState.token,
    prefersReducedMotion,
    markMoodSelected,
  };
}

export interface EmotionalPulseRippleProps {
  active: boolean;
  pulseToken: number;
  prefersReducedMotion: boolean;
  className?: string;
}

/**
 * Single subtle expanding border ripple around a newly selected mood control.
 * Renders nothing on initial mount, unselected states, or reduced motion.
 */
export function EmotionalPulseRipple({
  active,
  pulseToken,
  prefersReducedMotion,
  className = "rounded-2xl border border-petal/70 dark:border-white/55",
}: EmotionalPulseRippleProps) {
  if (!active || pulseToken <= 0 || prefersReducedMotion) {
    return null;
  }

  return (
    <motion.span
      key={`emotional-ripple-${pulseToken}`}
      aria-hidden="true"
      data-emotional-pulse-ripple="true"
      initial={{ opacity: 0.65, scale: 0.88 }}
      animate={{ opacity: 0, scale: 1.22 }}
      transition={{
        duration: EMOTIONAL_PULSE_TIMING.rippleDuration,
        ease: ORGANIC_EASE,
      }}
      className={`pointer-events-none absolute inset-0 ${className}`}
    />
  );
}

export interface EmotionalPulseIconProps {
  active: boolean;
  pulseToken: number;
  prefersReducedMotion: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Subtle icon-scale pulse when an emotion is freshly selected.
 */
export function EmotionalPulseIcon({
  active,
  pulseToken,
  prefersReducedMotion,
  className = "inline-flex items-center justify-center",
  children,
}: EmotionalPulseIconProps) {
  const shouldPulse = active && pulseToken > 0 && !prefersReducedMotion;

  return (
    <motion.span
      key={shouldPulse ? `emotional-icon-pulse-${pulseToken}` : "emotional-icon-idle"}
      data-emotional-pulse-icon={shouldPulse ? "active" : "idle"}
      initial={shouldPulse ? { scale: 0.9 } : false}
      animate={shouldPulse ? { scale: [0.9, 1.18, 1] } : { scale: 1 }}
      transition={
        shouldPulse
          ? {
              duration: EMOTIONAL_PULSE_TIMING.iconPulseDuration,
              times: [0, 0.48, 1],
              ease: ORGANIC_EASE,
            }
          : { duration: 0 }
      }
      className={className}
    >
      {children}
    </motion.span>
  );
}
