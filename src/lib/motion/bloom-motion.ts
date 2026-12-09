import { useContext, useEffect, useState } from "react";
import { MotionConfigContext, useReducedMotion } from "motion/react";

/**
 * Shared "Organic Bloom" motion design tokens and accessibility helpers.
 *
 * Calibrated for calm, breath-like botanical unfolding (~1.9s–2.0s total completion
 * sequence) with zero confetti, bounce, or continuous looping.
 */
export const ORGANIC_EASE = [0.22, 1, 0.36, 1] as const;

export const SIGNATURE_BLOOM_TIMING = {
  auraDelay: 0,
  auraDuration: 0.85,
  rippleDelay: 0.08,
  rippleDuration: 1.32,
  restingHaloDelay: 0.5,
  restingHaloDuration: 0.88,
  outerPetalBaseDelay: 0.08,
  outerPetalStagger: 0.085,
  outerPetalDuration: 0.82,
  innerPetalBaseDelay: 0.34,
  innerPetalStagger: 0.075,
  innerPetalDuration: 0.76,
  pistilDelay: 0,
  pistilDuration: 1.25,
  headingDelay: 0.38,
  headingDuration: 0.62,
  subtitleDelay: 0.58,
  subtitleDuration: 0.62,
  summaryCardDelay: 0.9,
  summaryCardDuration: 0.95,
} as const;

export const FLUID_NAV_TIMING = {
  /** Shared persistent BottomNav initial session reveal (never replayed across tabs). */
  navMountDuration: 0.24,
  /** Spring active-pill transfer across tabs. */
  pillSpring: { type: "spring", stiffness: 380, damping: 32 } as const,
  /** Content section entrance duration (target: 250–320ms). */
  contentDuration: 0.28,
  /** Tight per-section stagger capped so pages settle cleanly inside ~380ms. */
  sectionStagger: 0.025,
  maxStaggerSteps: 4,
} as const;

export const organicFadeUp = {
  hidden: { opacity: 0, y: 8 },
  show: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: {
      delay: FLUID_NAV_TIMING.sectionStagger * Math.min(Math.max(i, 0), FLUID_NAV_TIMING.maxStaggerSteps),
      duration: FLUID_NAV_TIMING.contentDuration,
      ease: ORGANIC_EASE,
    },
  }),
} as const;

export const LIVING_HYDRATION_TIMING = {
  /** Tactile button tap feedback (target: 100–150ms). */
  pressDuration: 0.12,
  /** Liquid column rising from bottom (target: 600–700ms). */
  liquidRiseDuration: 0.65,
  /** Liquid column falling smoothly when decrementing count. */
  liquidFallDuration: 0.58,
  /** Curved water meniscus & gentle surface ripple (target: 700–800ms). */
  rippleDuration: 0.74,
  /** Slightly richer finishing ripple on reaching daily 8-glass goal (target: 700–800ms). */
  goalRippleDuration: 0.78,
  /** Brief scale pulse on the newly filled droplet icon (target: 300–450ms). */
  dropletPulseDuration: 0.38,
} as const;

export const EMOTIONAL_PULSE_TIMING = {
  /** Tactile button press feedback (target: 100–150ms). */
  pressDuration: 0.12,
  /** Selected mood colour and ring settlement (target: 250–350ms). */
  settleDuration: 0.28,
  /** Brief icon scale pulse on newly selected mood (target: 300–400ms). */
  iconPulseDuration: 0.34,
  /** Single subtle expanding ripple around newly selected mood (target: 450–600ms). */
  rippleDuration: 0.52,
  /** Gentle mood-dependent reflection text transition (target: 200–300ms). */
  reflectionDuration: 0.24,
} as const;

export const COMPANION_BREATHING_TIMING = {
  /** Calm inhale-exhale breathing cycle during active response wait (target: 2.8–3.2s). */
  cycleDuration: 3.0,
  /** Gentle floral orb peak scale during active response wait (target: ~1.08). */
  orbPeakScale: 1.08,
  /** Subtle synchronized rose-lavender aura peak scale. */
  auraPeakScale: 1.24,
  /** Restrained outer halo peak scale. */
  haloPeakScale: 1.16,
  /** Pending-response indicator entrance duration (target: 180–240ms). */
  indicatorEntranceDuration: 0.21,
  /** Companion response arrival settlement duration (target: 180–240ms). */
  responseSettleDuration: 0.22,
} as const;

export const AFFIRMATION_REVEAL_TIMING = {
  /** Tactile refresh button press feedback (target: 100–150ms). */
  pressDuration: 0.12,
  /** Gentle upward affirmation text reveal & settle (target: 350–480ms). */
  textEntranceDuration: 0.4,
  /** Restrained starting text opacity so copy is never invisible (~0.65–0.8). */
  textInitialOpacity: 0.72,
  /** Subtle upward text displacement in px (target: 4–6px). */
  textOffsetY: 5,
  /** Soft light wash across card background (target: 650–900ms). */
  lightWashDuration: 0.76,
} as const;

export const AMBIENT_MOTION_TIMING = {
  /** One-shot route-continuity transition settle duration (target: 900–1200ms). */
  routeTransitionDuration: 1.05,
  /** Maximum focal displacement per route settle in px (target: ~8–14px). */
  maxDisplacementPx: 12,
  /** Gentler focal displacement when Comfort Mode is active. */
  comfortDisplacementPx: 8,
  /** Restrained initial opacity during route continuity cross-settle (never dark/hidden). */
  settleInitialOpacity: 0.9,
  /** Softer atmospheric opacity multiplier in Comfort Mode. */
  comfortOpacityScale: 0.86,
} as const;

export function readDomReducedMotion(): boolean {
  if (typeof document !== "undefined" && document.documentElement?.classList) {
    if (document.documentElement.classList.contains("bloom-reduced-motion")) {
      return true;
    }
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Reactively respects BOTH:
 * 1. Motion's `<MotionConfig>` & OS `prefers-reduced-motion` via `useReducedMotion()`.
 * 2. Bloom Within's in-app `html.bloom-reduced-motion` setting & `bloom-settings-change` events,
 *    plus direct `matchMedia("(prefers-reduced-motion: reduce)")` changes.
 *
 * SSR-safe: initializes client-dom state only after mount to avoid hydration mismatches,
 * while still honoring `<MotionConfig reducedMotion="always">` synchronously during SSR.
 */
export function useBloomReducedMotion(override?: boolean): boolean {
  const motionConfig = useContext(MotionConfigContext);
  const motionPrefersReduced = useReducedMotion();
  const [domOrMediaReduced, setDomOrMediaReduced] = useState(false);

  useEffect(() => {
    const syncPreference = () => {
      setDomOrMediaReduced(readDomReducedMotion());
    };

    syncPreference();

    let mql: MediaQueryList | null = null;
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      try {
        mql = window.matchMedia("(prefers-reduced-motion: reduce)");
        mql.addEventListener?.("change", syncPreference);
      } catch {
        mql = null;
      }
    }

    if (typeof window !== "undefined") {
      window.addEventListener("bloom-settings-change", syncPreference);
    }

    let observer: MutationObserver | null = null;
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      observer = new MutationObserver(syncPreference);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }

    return () => {
      mql?.removeEventListener?.("change", syncPreference);
      if (typeof window !== "undefined") {
        window.removeEventListener("bloom-settings-change", syncPreference);
      }
      observer?.disconnect();
    };
  }, []);

  if (typeof override === "boolean") {
    return override;
  }

  if (motionConfig?.reducedMotion === "always") {
    return true;
  }

  if (motionConfig?.reducedMotion === "never") {
    return domOrMediaReduced;
  }

  return Boolean(motionPrefersReduced) || domOrMediaReduced;
}
