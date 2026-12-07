import React from "react";
import { motion } from "motion/react";
import { Sparkles, RotateCcw, Check } from "lucide-react";
import type { Activity } from "@/lib/move";
import { SignatureBloom } from "@/components/motion/SignatureBloom";
import {
  ORGANIC_EASE,
  SIGNATURE_BLOOM_TIMING,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

export interface MoveCompletionProps {
  activity: Activity;
  onDone: () => void;
  onTryAnother: () => void;
}

export function MoveCompletion({ activity, onDone, onTryAnother }: MoveCompletionProps) {
  const durationMinutes = Math.round(activity.durationSeconds / 60);
  const prefersReducedMotion = useBloomReducedMotion();

  return (
    <div className="relative min-h-screen flex flex-col justify-between px-5 pt-12 pb-10 max-w-md mx-auto text-center">
      {/* Soft ambient background glow (static gradient orbs, zero continuous loop) */}
      <div className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 h-64 w-64 rounded-full bg-blush/50 blur-3xl" />
      <div className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 h-56 w-56 rounded-full bg-lavender/40 blur-3xl" />

      {/* Main Content */}
      <div className="relative z-10 flex flex-col items-center my-auto">
        <div className="mb-3 flex items-center justify-center">
          <SignatureBloom size={150} />
        </div>

        <motion.h1
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  delay: SIGNATURE_BLOOM_TIMING.headingDelay,
                  duration: SIGNATURE_BLOOM_TIMING.headingDuration,
                  ease: ORGANIC_EASE,
                }
          }
          className="text-3xl font-semibold tracking-tight text-foreground"
        >
          Flow complete 🌸
        </motion.h1>

        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  delay: SIGNATURE_BLOOM_TIMING.subtitleDelay,
                  duration: SIGNATURE_BLOOM_TIMING.subtitleDuration,
                  ease: ORGANIC_EASE,
                }
          }
          className="mt-3 text-base text-muted-foreground max-w-xs leading-relaxed"
        >
          Take a moment to notice how your body feels.
        </motion.p>

        {/* Peaceful session recap */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  delay: SIGNATURE_BLOOM_TIMING.summaryCardDelay,
                  duration: SIGNATURE_BLOOM_TIMING.summaryCardDuration,
                  ease: ORGANIC_EASE,
                }
          }
          className="mt-8 w-full rounded-3xl border border-border/60 bg-card/70 p-5 shadow-soft backdrop-blur-sm"
        >
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground/80 mb-1">
            Session Summary
          </p>
          <h2 className="text-base font-semibold text-foreground line-clamp-1">{activity.name}</h2>
          <div className="mt-3 flex items-center justify-center gap-3 text-xs text-muted-foreground">
            <span>{durationMinutes} min gentle movement</span>
            <span>•</span>
            <span className="capitalize">{activity.intensity} intensity</span>
          </div>

          <div className="mt-4 pt-3 border-t border-border/40 flex items-center justify-center gap-1.5 text-xs text-primary font-medium">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Gentle care for your day</span>
          </div>
        </motion.div>
      </div>

      {/* Action Buttons — immediately visible and interactive from first frame */}
      <div className="relative z-10 w-full flex flex-col gap-3 mt-8">
        <button
          type="button"
          onClick={onDone}
          className="w-full flex items-center justify-center gap-2 rounded-full bg-gradient-hero text-primary-foreground py-3.5 px-6 font-medium text-sm shadow-soft hover:shadow-float active:scale-[0.99] transition-all"
          aria-label="Done with flow and return home"
        >
          <Check className="h-4 w-4" />
          <span>Done</span>
        </button>

        <button
          type="button"
          onClick={onTryAnother}
          className="w-full flex items-center justify-center gap-2 rounded-full border border-border/70 bg-card/60 hover:bg-card text-foreground py-3 px-6 font-medium text-sm transition-all"
          aria-label="Try another flow"
        >
          <RotateCcw className="h-4 w-4 text-muted-foreground" />
          <span>Try another flow</span>
        </button>
      </div>
    </div>
  );
}
