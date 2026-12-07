import React, { useId } from "react";
import { motion } from "motion/react";
import {
  ORGANIC_EASE,
  SIGNATURE_BLOOM_TIMING,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

export interface SignatureBloomProps {
  /** Pixel size of the square SVG canvas (default: 150). */
  size?: number;
  /** Optional wrapper utility classes. */
  className?: string;
  /** Optional explicit override for reduced-motion static rendering (primarily for tests/previews). */
  reducedMotion?: boolean;
}

const OUTER_PETAL_ANGLES = [0, 60, 120, 180, 240, 300] as const;
const INNER_PETAL_ANGLES = [30, 90, 150, 210, 270, 330] as const;

// Curved botanical petals anchored near center (60, 60) inside viewBox="0 0 120 120"
const OUTER_PETAL_PATH = "M 60 56 C 47.5 43, 45.5 23.5, 60 12.5 C 74.5 23.5, 72.5 43, 60 56 Z";
const INNER_PETAL_PATH = "M 60 57.5 C 50 47, 49 32, 60 23 C 71 32, 70 47, 60 57.5 Z";
const PISTIL_CROWN_PATH =
  "M 60 51 C 63.5 53, 67 56.5, 67 60 C 67 63.8, 63.8 67, 60 67 C 56.2 67, 53 63.8, 53 60 C 53 56.5, 56.5 53, 60 51 Z";

const PETAL_ORIGIN_STYLE: React.CSSProperties = {
  transformOrigin: "50% 50%",
  transformBox: "view-box",
};

/**
 * Theme-aware palette tokens:
 * - Light mode deepens rose, lavender, and peach stops so petals stay crisp on light pastel backgrounds.
 * - Dark mode preserves the original luminous var(--blush), var(--lavender), var(--peach), var(--petal), and var(--primary) tokens.
 */
const THEME_BLOOM_TOKEN_CLASSES = [
  "[--sb-aura-core:oklch(0.84_0.09_45)] dark:[--sb-aura-core:var(--peach)]",
  "[--sb-aura-mid:oklch(0.82_0.09_12)] dark:[--sb-aura-mid:var(--blush)]",
  "[--sb-outer-base:oklch(0.62_0.145_8)] dark:[--sb-outer-base:var(--petal)]",
  "[--sb-outer-mid:oklch(0.67_0.115_304)] dark:[--sb-outer-mid:var(--lavender)]",
  "[--sb-outer-tip:oklch(0.77_0.10_342)] dark:[--sb-outer-tip:var(--blush)]",
  "[--sb-outer-stroke:oklch(0.55_0.125_320)] dark:[--sb-outer-stroke:var(--petal)]",
  "[--sb-inner-base:oklch(0.58_0.155_6)] dark:[--sb-inner-base:var(--primary)]",
  "[--sb-inner-mid:oklch(0.68_0.135_18)] dark:[--sb-inner-mid:var(--petal)]",
  "[--sb-inner-tip:oklch(0.78_0.11_44)] dark:[--sb-inner-tip:var(--peach)]",
  "[--sb-inner-stroke:oklch(0.57_0.135_14)] dark:[--sb-inner-stroke:var(--peach)]",
  "[--sb-center-core:oklch(0.78_0.12_48)] dark:[--sb-center-core:var(--peach)]",
  "[--sb-center-mid:oklch(0.65_0.15_10)] dark:[--sb-center-mid:var(--petal)]",
  "[--sb-center-edge:oklch(0.57_0.155_6)] dark:[--sb-center-edge:var(--primary)]",
  "[--sb-ring-start:oklch(0.58_0.135_10)] dark:[--sb-ring-start:var(--petal)]",
  "[--sb-ring-mid:oklch(0.59_0.115_304)] dark:[--sb-ring-mid:var(--lavender)]",
  "[--sb-ring-end:oklch(0.66_0.12_36)] dark:[--sb-ring-end:var(--peach)]",
].join(" ");

function BloomGradientDefs({
  auraGradId,
  outerGradId,
  innerGradId,
  centerGradId,
  ringGradId,
}: {
  auraGradId: string;
  outerGradId: string;
  innerGradId: string;
  centerGradId: string;
  ringGradId: string;
}) {
  return (
    <defs>
      <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="var(--sb-aura-core, var(--peach))" stopOpacity="0.48" />
        <stop offset="52%" stopColor="var(--sb-aura-mid, var(--blush))" stopOpacity="0.3" />
        <stop offset="100%" stopColor="var(--lavender)" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={outerGradId} x1="50%" y1="100%" x2="50%" y2="0%">
        <stop offset="0%" stopColor="var(--sb-outer-base, var(--petal))" stopOpacity="0.92" />
        <stop offset="56%" stopColor="var(--sb-outer-mid, var(--lavender))" stopOpacity="0.88" />
        <stop offset="100%" stopColor="var(--sb-outer-tip, var(--blush))" stopOpacity="0.95" />
      </linearGradient>
      <linearGradient id={innerGradId} x1="50%" y1="100%" x2="50%" y2="0%">
        <stop offset="0%" stopColor="var(--sb-inner-base, var(--primary))" stopOpacity="0.94" />
        <stop offset="55%" stopColor="var(--sb-inner-mid, var(--petal))" stopOpacity="0.92" />
        <stop offset="100%" stopColor="var(--sb-inner-tip, var(--peach))" stopOpacity="0.96" />
      </linearGradient>
      <radialGradient id={centerGradId} cx="45%" cy="40%" r="60%">
        <stop offset="0%" stopColor="var(--sb-center-core, var(--peach))" stopOpacity="1" />
        <stop offset="68%" stopColor="var(--sb-center-mid, var(--petal))" stopOpacity="0.96" />
        <stop offset="100%" stopColor="var(--sb-center-edge, var(--primary))" stopOpacity="0.96" />
      </radialGradient>
      <linearGradient id={ringGradId} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="var(--sb-ring-start, var(--petal))" stopOpacity="0.72" />
        <stop offset="50%" stopColor="var(--sb-ring-mid, var(--lavender))" stopOpacity="0.62" />
        <stop offset="100%" stopColor="var(--sb-ring-end, var(--peach))" stopOpacity="0.72" />
      </linearGradient>
    </defs>
  );
}

/**
 * Purely presentational "Signature Bloom" organic SVG blossom celebration.
 *
 * - Renders curved rose/lavender outer petals and rose/peach inner petals (30° offset).
 * - Unfolds organically from an immediately visible central bud around center (60, 60).
 * - Uses GPU-composited transform and opacity only (no animated CSS blurs, no continuous looping).
 * - Renders a fully open static botanical blossom when reduced motion is active.
 */
export function SignatureBloom({
  size = 150,
  className = "",
  reducedMotion: reducedMotionOverride,
}: SignatureBloomProps) {
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const prefersReducedMotion = useBloomReducedMotion(reducedMotionOverride);

  const auraGradId = `${uid}-bloom-aura`;
  const outerGradId = `${uid}-bloom-outer`;
  const innerGradId = `${uid}-bloom-inner`;
  const centerGradId = `${uid}-bloom-center`;
  const ringGradId = `${uid}-bloom-ring`;

  const containerStyle: React.CSSProperties = {
    width: size,
    height: size,
    maxWidth: "42vw",
    maxHeight: "42vw",
  };

  if (prefersReducedMotion) {
    return (
      <div
        aria-hidden="true"
        data-signature-bloom="static"
        className={`relative inline-flex items-center justify-center select-none ${THEME_BLOOM_TOKEN_CLASSES} ${className}`}
        style={containerStyle}
      >
        <svg
          viewBox="0 0 120 120"
          width={size}
          height={size}
          fill="none"
          className="h-full w-full overflow-visible transition-none"
        >
          <BloomGradientDefs
            auraGradId={auraGradId}
            outerGradId={outerGradId}
            innerGradId={innerGradId}
            centerGradId={centerGradId}
            ringGradId={ringGradId}
          />

          <circle cx="60" cy="60" r="54" fill={`url(#${auraGradId})`} className="transition-none" />
          <circle
            cx="60"
            cy="60"
            r="49"
            stroke={`url(#${ringGradId})`}
            strokeWidth="1.35"
            opacity="0.52"
            className="transition-none"
          />

          <g data-bloom-layer="outer-petals">
            {OUTER_PETAL_ANGLES.map((angle) => (
              <g key={`outer-static-${angle}`} transform={`rotate(${angle}, 60, 60)`}>
                <path
                  d={OUTER_PETAL_PATH}
                  fill={`url(#${outerGradId})`}
                  stroke="var(--sb-outer-stroke, var(--petal))"
                  strokeOpacity="0.45"
                  strokeWidth="0.85"
                  className="transition-none"
                />
              </g>
            ))}
          </g>

          <g data-bloom-layer="inner-petals">
            {INNER_PETAL_ANGLES.map((angle) => (
              <g key={`inner-static-${angle}`} transform={`rotate(${angle}, 60, 60)`}>
                <path
                  d={INNER_PETAL_PATH}
                  fill={`url(#${innerGradId})`}
                  stroke="var(--sb-inner-stroke, var(--peach))"
                  strokeOpacity="0.48"
                  strokeWidth="0.8"
                  className="transition-none"
                />
              </g>
            ))}
          </g>

          <g data-bloom-layer="flower-centre">
            <circle
              cx="60"
              cy="60"
              r="9.5"
              fill={`url(#${centerGradId})`}
              className="transition-none"
            />
            <path
              d={PISTIL_CROWN_PATH}
              fill="var(--sb-center-core, var(--peach))"
              opacity="0.6"
              className="transition-none"
            />
            <circle
              cx="60"
              cy="60"
              r="3"
              fill="var(--milk)"
              opacity="0.9"
              className="transition-none"
            />
          </g>
        </svg>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      data-signature-bloom="animated"
      className={`relative inline-flex items-center justify-center select-none ${THEME_BLOOM_TOKEN_CLASSES} ${className}`}
      style={containerStyle}
    >
      <svg
        viewBox="0 0 120 120"
        width={size}
        height={size}
        fill="none"
        className="h-full w-full overflow-visible transition-none"
      >
        <BloomGradientDefs
          auraGradId={auraGradId}
          outerGradId={outerGradId}
          innerGradId={innerGradId}
          centerGradId={centerGradId}
          ringGradId={ringGradId}
        />

        {/* Soft central aura — subtly visible from frame 0 */}
        <motion.circle
          cx="60"
          cy="60"
          r="54"
          fill={`url(#${auraGradId})`}
          style={PETAL_ORIGIN_STYLE}
          className="transition-none"
          initial={{ scale: 0.78, opacity: 0.45 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{
            delay: SIGNATURE_BLOOM_TIMING.auraDelay,
            duration: SIGNATURE_BLOOM_TIMING.auraDuration,
            ease: ORGANIC_EASE,
          }}
        />

        {/* Single expanding ripple ring — gently prominent fade */}
        <motion.circle
          cx="60"
          cy="60"
          r="38"
          stroke={`url(#${ringGradId})`}
          strokeWidth="2"
          style={PETAL_ORIGIN_STYLE}
          className="transition-none"
          initial={{ scale: 0.62, opacity: 0.72 }}
          animate={{ scale: 1.46, opacity: [0.72, 0.42, 0] }}
          transition={{
            delay: SIGNATURE_BLOOM_TIMING.rippleDelay,
            duration: SIGNATURE_BLOOM_TIMING.rippleDuration,
            times: [0, 0.42, 1],
            ease: ORGANIC_EASE,
          }}
        />

        {/* Subtle settled resting halo */}
        <motion.circle
          cx="60"
          cy="60"
          r="49"
          stroke={`url(#${ringGradId})`}
          strokeWidth="1.35"
          style={PETAL_ORIGIN_STYLE}
          className="transition-none"
          initial={{ scale: 0.88, opacity: 0 }}
          animate={{ scale: 1, opacity: 0.52 }}
          transition={{
            delay: SIGNATURE_BLOOM_TIMING.restingHaloDelay,
            duration: SIGNATURE_BLOOM_TIMING.restingHaloDuration,
            ease: ORGANIC_EASE,
          }}
        />

        {/* Six outer lavender-rose petals: unfold outward radially & widen gently from central bud */}
        <g data-bloom-layer="outer-petals">
          {OUTER_PETAL_ANGLES.map((angle, index) => (
            <g key={`outer-${angle}`} transform={`rotate(${angle}, 60, 60)`}>
              <motion.g
                style={PETAL_ORIGIN_STYLE}
                className="transition-none"
                initial={{
                  scaleX: 0.56,
                  scaleY: 0.28,
                  y: 6,
                  rotate: index % 2 === 0 ? -13 : 13,
                  opacity: 0.14,
                }}
                animate={{
                  scaleX: [0.56, 0.94, 1],
                  scaleY: [0.28, 1.03, 1],
                  y: 0,
                  rotate: 0,
                  opacity: [0.14, 0.94, 1],
                }}
                transition={{
                  delay:
                    SIGNATURE_BLOOM_TIMING.outerPetalBaseDelay +
                    index * SIGNATURE_BLOOM_TIMING.outerPetalStagger,
                  duration: SIGNATURE_BLOOM_TIMING.outerPetalDuration,
                  times: [0, 0.68, 1],
                  ease: ORGANIC_EASE,
                }}
              >
                <path
                  d={OUTER_PETAL_PATH}
                  fill={`url(#${outerGradId})`}
                  stroke="var(--sb-outer-stroke, var(--petal))"
                  strokeOpacity="0.45"
                  strokeWidth="0.85"
                  className="transition-none"
                />
              </motion.g>
            </g>
          ))}
        </g>

        {/* Six inner rose-peach petals offset by 30 degrees */}
        <g data-bloom-layer="inner-petals">
          {INNER_PETAL_ANGLES.map((angle, index) => (
            <g key={`inner-${angle}`} transform={`rotate(${angle}, 60, 60)`}>
              <motion.g
                style={PETAL_ORIGIN_STYLE}
                className="transition-none"
                initial={{
                  scaleX: 0.52,
                  scaleY: 0.26,
                  y: 5,
                  rotate: index % 2 === 0 ? 10 : -10,
                  opacity: 0.12,
                }}
                animate={{
                  scaleX: [0.52, 0.94, 1],
                  scaleY: [0.26, 1.03, 1],
                  y: 0,
                  rotate: 0,
                  opacity: [0.12, 0.95, 1],
                }}
                transition={{
                  delay:
                    SIGNATURE_BLOOM_TIMING.innerPetalBaseDelay +
                    index * SIGNATURE_BLOOM_TIMING.innerPetalStagger,
                  duration: SIGNATURE_BLOOM_TIMING.innerPetalDuration,
                  times: [0, 0.68, 1],
                  ease: ORGANIC_EASE,
                }}
              >
                <path
                  d={INNER_PETAL_PATH}
                  fill={`url(#${innerGradId})`}
                  stroke="var(--sb-inner-stroke, var(--peach))"
                  strokeOpacity="0.48"
                  strokeWidth="0.8"
                  className="transition-none"
                />
              </motion.g>
            </g>
          ))}
        </g>

        {/* Warm central flower bud — immediately present softly from frame 0, blooming open cleanly */}
        <motion.g
          data-bloom-layer="flower-centre"
          style={PETAL_ORIGIN_STYLE}
          className="transition-none"
          initial={{ scale: 0.54, opacity: 0.78 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{
            delay: SIGNATURE_BLOOM_TIMING.pistilDelay,
            duration: SIGNATURE_BLOOM_TIMING.pistilDuration,
            ease: ORGANIC_EASE,
          }}
        >
          <circle
            cx="60"
            cy="60"
            r="9.5"
            fill={`url(#${centerGradId})`}
            className="transition-none"
          />
          <path
            d={PISTIL_CROWN_PATH}
            fill="var(--sb-center-core, var(--peach))"
            opacity="0.6"
            className="transition-none"
          />
          <circle
            cx="60"
            cy="60"
            r="3"
            fill="var(--milk)"
            opacity="0.9"
            className="transition-none"
          />
        </motion.g>
      </svg>
    </div>
  );
}
