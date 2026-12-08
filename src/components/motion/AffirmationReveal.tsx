import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { RefreshCw } from "lucide-react";
import {
  AFFIRMATION_REVEAL_TIMING,
  ORGANIC_EASE,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface AffirmationRevealPlanInput {
  previousIndex: number;
  currentIndex: number;
  previousScopeKey: string;
  currentScopeKey: string;
  hasPendingRefresh: boolean;
  isInitialMount: boolean;
  isExternalOrStorageSync: boolean;
  prefersReducedMotion: boolean;
}

export interface AffirmationRevealPlan {
  shouldReveal: boolean;
}

/**
 * Pure transition planner for Affirmation Reveal.
 *
 * Plays the subtle upward reveal and card light wash ONLY when an intentional user
 * refresh changes the displayed affirmation on the same active surface/date scope.
 * Suppresses replays on initial mount, navigation returns, cloud/storage hydration,
 * account switching, date rollover, and reduced motion.
 */
export function resolveAffirmationRevealPlan({
  previousIndex,
  currentIndex,
  previousScopeKey,
  currentScopeKey,
  hasPendingRefresh,
  isInitialMount,
  isExternalOrStorageSync,
  prefersReducedMotion,
}: AffirmationRevealPlanInput): AffirmationRevealPlan {
  if (
    isInitialMount ||
    isExternalOrStorageSync ||
    prefersReducedMotion ||
    previousScopeKey !== currentScopeKey ||
    !hasPendingRefresh ||
    previousIndex === currentIndex
  ) {
    return { shouldReveal: false };
  }

  return { shouldReveal: true };
}

export interface UseAffirmationRevealOptions {
  index: number;
  scopeKey: string;
}

export interface AffirmationRevealController {
  revealToken: number;
  prefersReducedMotion: boolean;
  triggerRefresh: (refreshFn: () => void) => void;
}

/**
 * Coordinates presentational reveal state for an existing `useAffirmation` hook
 * without altering selection logic, storage, or persistence timing.
 */
export function useAffirmationReveal({
  index,
  scopeKey,
}: UseAffirmationRevealOptions): AffirmationRevealController {
  const prefersReducedMotion = useBloomReducedMotion();

  const hasMountedRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const reconciledRef = useRef(false);
  const prevIndexRef = useRef(index);
  const prevScopeKeyRef = useRef(scopeKey);
  const [revealToken, setRevealToken] = useState(0);

  useEffect(() => {
    const handleAffirmationEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail as { cleared?: boolean } | undefined;
      if (detail?.cleared) {
        reconciledRef.current = true;
        pendingRefreshRef.current = false;
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.isTrusted && (!e.key || e.key.startsWith("bloom.affirmations.v1."))) {
        reconciledRef.current = true;
        pendingRefreshRef.current = false;
      }
    };

    window.addEventListener("bloom-affirmation-change", handleAffirmationEvent);
    window.addEventListener("storage", handleStorageEvent);
    return () => {
      window.removeEventListener("bloom-affirmation-change", handleAffirmationEvent);
      window.removeEventListener("storage", handleStorageEvent);
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevIndexRef.current = index;
      prevScopeKeyRef.current = scopeKey;
      pendingRefreshRef.current = false;
      reconciledRef.current = false;
      return;
    }

    const previousIndex = prevIndexRef.current;
    const previousScopeKey = prevScopeKeyRef.current;
    const hasPendingRefresh = pendingRefreshRef.current;
    const isExternalOrStorageSync = reconciledRef.current;

    prevIndexRef.current = index;
    prevScopeKeyRef.current = scopeKey;
    pendingRefreshRef.current = false;
    reconciledRef.current = false;

    const plan = resolveAffirmationRevealPlan({
      previousIndex,
      currentIndex: index,
      previousScopeKey,
      currentScopeKey: scopeKey,
      hasPendingRefresh,
      isInitialMount: false,
      isExternalOrStorageSync,
      prefersReducedMotion,
    });

    if (plan.shouldReveal) {
      setRevealToken((prev) => prev + 1);
    } else if (previousScopeKey !== scopeKey || prefersReducedMotion) {
      setRevealToken((prev) => (prev === 0 ? 0 : 0));
    }
  }, [index, scopeKey, prefersReducedMotion]);

  const triggerRefresh = useCallback((refreshFn: () => void) => {
    reconciledRef.current = false;
    pendingRefreshRef.current = true;
    // Selection and storage persistence execute immediately on click (never from animation callbacks).
    refreshFn();
  }, []);

  return {
    revealToken,
    prefersReducedMotion,
    triggerRefresh,
  };
}

export interface AffirmationRefreshButtonProps {
  onClick: () => void;
  revealToken: number;
  prefersReducedMotion: boolean;
  className?: string;
}

/**
 * Tactile refresh trigger that preserves each card's existing positioning and theme colors.
 */
export function AffirmationRefreshButton({
  onClick,
  revealToken,
  prefersReducedMotion,
  className = "",
}: AffirmationRefreshButtonProps) {
  const shouldNudgeIcon = revealToken > 0 && !prefersReducedMotion;

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
      transition={{ duration: AFFIRMATION_REVEAL_TIMING.pressDuration, ease: ORGANIC_EASE }}
      className={className}
      aria-label="Another affirmation"
    >
      <motion.span
        key={shouldNudgeIcon ? `refresh-icon-${revealToken}` : "refresh-icon-idle"}
        data-affirmation-refresh-icon={shouldNudgeIcon ? "active" : "idle"}
        initial={shouldNudgeIcon ? { rotate: -135 } : false}
        animate={{ rotate: 0 }}
        transition={
          shouldNudgeIcon
            ? { duration: AFFIRMATION_REVEAL_TIMING.textEntranceDuration, ease: ORGANIC_EASE }
            : { duration: 0 }
        }
        className="inline-flex items-center justify-center"
      >
        <RefreshCw className="h-4 w-4" strokeWidth={1.6} />
      </motion.span>
    </motion.button>
  );
}

export interface AffirmationLightWashProps {
  revealToken: number;
  prefersReducedMotion: boolean;
}

/**
 * Restrained GPU-friendly soft light wash sweeping gently across the card once on intentional refresh.
 */
export function AffirmationLightWash({
  revealToken,
  prefersReducedMotion,
}: AffirmationLightWashProps) {
  if (revealToken <= 0 || prefersReducedMotion) {
    return null;
  }

  return (
    <span
      aria-hidden="true"
      data-affirmation-wash="active"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
    >
      <motion.span
        key={`affirmation-wash-${revealToken}`}
        initial={{ x: "-75%", opacity: 0 }}
        animate={{ x: "85%", opacity: [0, 0.42, 0] }}
        transition={{
          duration: AFFIRMATION_REVEAL_TIMING.lightWashDuration,
          times: [0, 0.35, 1],
          ease: ORGANIC_EASE,
        }}
        className="pointer-events-none absolute -inset-y-4 left-0 w-3/4 bg-[radial-gradient(60%_85%_at_50%_50%,oklch(1_0.02_35/0.36)_0%,oklch(0.95_0.05_320/0.14)_55%,transparent_100%)] dark:bg-[radial-gradient(60%_85%_at_50%_50%,oklch(0.98_0.02_25/0.18)_0%,oklch(0.82_0.08_305/0.1)_55%,transparent_100%)]"
      />
    </span>
  );
}

export interface AffirmationQuoteTextProps {
  revealToken: number;
  prefersReducedMotion: boolean;
  className?: string;
  children: React.ReactNode;
}

/**
 * Renders the latest affirmation text immediately without sequential `AnimatePresence mode="wait"` exits,
 * using a subtle 400ms upward float from 0.72 opacity on intentional refresh.
 */
export function AffirmationQuoteText({
  revealToken,
  prefersReducedMotion,
  className = "",
  children,
}: AffirmationQuoteTextProps) {
  const shouldReveal = revealToken > 0 && !prefersReducedMotion;

  return (
    <motion.p
      key={shouldReveal ? `affirmation-text-${revealToken}` : "affirmation-text-resting"}
      data-affirmation-quote={shouldReveal ? "reveal" : "resting"}
      initial={
        shouldReveal
          ? {
              opacity: AFFIRMATION_REVEAL_TIMING.textInitialOpacity,
              y: AFFIRMATION_REVEAL_TIMING.textOffsetY,
            }
          : false
      }
      animate={{ opacity: 1, y: 0 }}
      transition={
        shouldReveal
          ? { duration: AFFIRMATION_REVEAL_TIMING.textEntranceDuration, ease: ORGANIC_EASE }
          : { duration: 0 }
      }
      className={className}
    >
      {children}
    </motion.p>
  );
}
