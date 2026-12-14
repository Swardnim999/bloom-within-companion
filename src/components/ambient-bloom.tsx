/**
 * Milestone 1F-C — Ambient Bloom UI
 *
 * Lightweight, non-intrusive presentation layer for contextual Bloom interventions.
 *
 * CORE ARCHITECTURAL PRINCIPLES:
 * 1. CALLER-SUPPLIED COPY: Zero AI calls, zero Gemini calls, zero LLM prompts.
 * 2. NON-MODAL & NON-BLOCKING: Renders without full-screen backdrops, never steals focus.
 * 3. RESPONSIVE CLEARANCE: Floats above mobile bottom navigation (bottom-24, >88px),
 *    and rests in the bottom-right corner on desktop (sm:bottom-8 sm:right-8).
 * 4. ACCESSIBLE: Keyboard-dismissible (Escape), aria-live polite, role="status", reduced-motion compatible.
 * 5. CONTROLLED INTEGRATION: Currently subscribed ONLY to hydration_logged events.
 * 6. ZERO PERSISTENCE: State is strictly ephemeral React component state; zero DB or localStorage writes.
 */

import React, { useEffect, useState, useCallback } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { Flower2, Sparkles, X } from "lucide-react";
import { processBloomEvent, type BloomInterventionDecision } from "@/lib/companion/intervention";
import { subscribeAllBloomEvents, type BloomEvent } from "@/lib/companion/events";
import { getAmbientBloomCopy } from "@/lib/companion/ambient-messages";
import { createAmbientHandoff, setAmbientHandoff } from "@/lib/companion/ambient-handoff";
import {
  processBloomEventWithAggregation,
  DEFAULT_CHECKIN_SESSION_MS,
  type AmbientAggregation,
} from "@/lib/companion/aggregation";
import { emitTelemetry } from "@/lib/telemetry";

/* ─── Props & Types ─────────────────────────────────────────────────────── */

export interface AmbientBloomProps {
  /** Optional stable ID to maintain component mount across evolutions */
  id?: string;
  /** The 1F-B intervention decision to render */
  decision: BloomInterventionDecision | null;
  /** Short message supplied by the caller (no AI prose generated inside component) */
  message?: string;
  /** Optional title for nudge interventions (defaults to "Bloom") */
  title?: string;
  /** Primary action label for contextual interventions (omitted for lightweight milestones like hydration) */
  actionLabel?: string;
  /** Optional typed action identifier */
  actionId?: string;
  /** Callback when the primary action is clicked */
  onAction?: () => void;
  /** Callback when dismissed (via close button, "Later", or Escape key) */
  onDismiss?: () => void;
  /** Auto-dismiss duration for micro interventions in ms (default: 6000ms, set to 0 to disable) */
  autoDismissMs?: number;
  /** Additional CSS class names */
  className?: string;
}

/* ─── Pure Presentation Component ───────────────────────────────────────── */

export function AmbientBloom({
  id,
  decision,
  message,
  title = "Bloom",
  actionLabel,
  actionId: _actionId,
  onAction,
  onDismiss,
  autoDismissMs = 6000,
  className = "",
}: AmbientBloomProps) {
  // 1. None decision or missing decision renders nothing
  const shouldShow = Boolean(
    decision && decision.shouldIntervene && decision.level !== "none" && message,
  );

  // Contextual action is only active if an actionLabel is supplied
  const hasAction = Boolean(actionLabel && onAction);

  // 2. Keyboard accessibility: Escape key dismisses
  useEffect(() => {
    if (!shouldShow) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss?.();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  }, [shouldShow, onDismiss]);

  // 3. Auto-dismiss timer for micro-interventions only (resets if message updates)
  useEffect(() => {
    if (!shouldShow || decision?.level !== "micro" || !autoDismissMs || autoDismissMs <= 0) {
      return;
    }

    const timer = setTimeout(() => {
      onDismiss?.();
    }, autoDismissMs);

    return () => clearTimeout(timer);
  }, [shouldShow, decision?.level, message, autoDismissMs, onDismiss]);

  return (
    <AnimatePresence>
      {shouldShow && decision && (
        <motion.div
          key={id ?? `ambient-bloom-${decision.eventType}-${decision.timestamp}`}
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          role="status"
          aria-live="polite"
          aria-label={decision.level === "nudge" ? "Bloom contextual nudge" : "Bloom gentle note"}
          className={`fixed z-30 pointer-events-auto transition-all bottom-24 inset-x-4 max-w-sm mx-auto sm:bottom-8 sm:right-8 sm:left-auto sm:mx-0 ${className}`}
        >
          {decision.level === "micro" ? (
            /* ── MICRO INTERVENTION ────────────────────────────────────── */
            <div
              {...(hasAction
                ? {
                    onClick: onAction,
                    onKeyDown: (e: React.KeyboardEvent) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onAction?.();
                      }
                    },
                    tabIndex: 0,
                    role: "button",
                    "aria-label": `${message}. ${actionLabel}.`,
                  }
                : {})}
              className={`glass flex items-center gap-3 rounded-2xl sm:rounded-full px-3.5 py-2.5 shadow-float border border-primary/20 bg-card/90 backdrop-blur-md ${
                hasAction
                  ? "cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  : ""
              }`}
            >
              {/* Micro Bloom Icon */}
              <div
                className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full bg-gradient-hero shadow-glow text-primary-foreground"
                aria-hidden="true"
              >
                <Flower2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={1.7} />
              </div>

              {/* Message & Contextual Action */}
              <div className="flex-1 min-w-0">
                <p className="text-xs sm:text-sm font-medium text-foreground leading-snug select-none whitespace-pre-line">
                  {message}
                </p>
                {hasAction && (
                  <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary select-none">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    {actionLabel}
                  </span>
                )}
              </div>

              {/* Subtle Close Button - Stops propagation so dismiss never triggers onAction */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss?.();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.stopPropagation();
                  }
                }}
                aria-label="Dismiss Bloom note"
                className="shrink-0 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            /* ── NUDGE INTERVENTION ────────────────────────────────────── */
            <div className="glass flex flex-col rounded-2xl sm:rounded-3xl p-4 shadow-float border border-primary/25 bg-card/95 backdrop-blur-md">
              {/* Header: Emblem + Title + Dismiss */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className="relative flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full bg-gradient-hero shadow-glow text-primary-foreground"
                    aria-hidden="true"
                  >
                    <div className="absolute inset-0.5 rounded-full border border-white/30" />
                    <Flower2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" strokeWidth={1.5} />
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                      {title}
                    </div>
                    <div className="text-xs text-muted-foreground">Contextual pause</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss Bloom nudge"
                  className="shrink-0 p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Message Body */}
              <p className="mt-2.5 text-xs sm:text-sm leading-relaxed text-foreground/90">
                {message}
              </p>

              {/* Actions Footer */}
              <div className="mt-3 flex items-center justify-end gap-2 pt-2 border-t border-border/40">
                <button
                  type="button"
                  onClick={onDismiss}
                  className="rounded-full px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Later
                </button>
                <button
                  type="button"
                  onClick={onAction}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-hero px-3.5 py-1.5 text-xs font-medium text-primary-foreground shadow-soft hover:opacity-95 transition-all active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {actionLabel ?? "Open Bloom"}
                </button>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ─── Ambient Bloom Bridge Container ────────────────────────────────────── */

interface ActiveAmbientState {
  aggregation: AmbientAggregation;
  decision: BloomInterventionDecision;
  event: BloomEvent;
  message: string;
  title?: string;
  actionLabel?: string;
  actionId?: string;
}

/**
 * Mountable bridge container that listens to Bloom events
 * and displays AmbientBloom with contextual caller copy when an intervention decision is produced.
 * Integrates Milestone 1F-E aggregation: allows meaningful close-together events to evolve ONE moment.
 */
export function AmbientBloomContainer() {
  const [active, setActive] = useState<ActiveAmbientState | null>(null);
  const activeRef = React.useRef<ActiveAmbientState | null>(null);
  activeRef.current = active;

  // Ephemeral in-memory check-in session state that survives visual card dismissal
  const sessionRef = React.useRef<AmbientAggregation | null>(null);

  const location = useLocation();
  const navigate = useNavigate();

  // If the user is already on the companion page, do not surface ambient popups over it
  const isCompanionPage = location.pathname === "/companion";

  useEffect(() => {
    const unsubscribe = subscribeAllBloomEvents((event: BloomEvent) => {
      emitTelemetry({
        event: "ambient_bloom",
        eventType: event.type,
        action: "evaluated",
      });

      const now = Date.now();
      // Reset session if the 12-second check-in session duration has elapsed
      if (sessionRef.current && now - sessionRef.current.createdAt >= DEFAULT_CHECKIN_SESSION_MS) {
        sessionRef.current = null;
      }

      const result = processBloomEventWithAggregation(event, sessionRef.current, { now });

      if (result.action === "created" || result.action === "evolved") {
        emitTelemetry({
          event: "ambient_bloom",
          eventType: event.type,
          action: "triggered",
        });

        if (result.aggregation && result.copy && result.aggregatedDecision) {
          sessionRef.current = result.aggregation;
          const nextState: ActiveAmbientState = {
            aggregation: result.aggregation,
            decision: result.aggregatedDecision,
            event: result.aggregation.events[0],
            message: result.copy.message,
            title: result.copy.title,
            actionLabel: result.copy.actionLabel,
            actionId: result.copy.actionId,
          };
          activeRef.current = nextState;
          setActive(nextState);
        }
      } else if (
        result.decision.reason.includes("cooldown") ||
        result.decision.reason.includes("burst")
      ) {
        emitTelemetry({
          event: "ambient_bloom",
          eventType: event.type,
          action: "cooldown_suppressed",
        });
      }
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAuthCleanup = () => {
      sessionRef.current = null;
      activeRef.current = null;
      setActive(null);
    };
    window.addEventListener("bloom-auth-cleanup", onAuthCleanup);
    return () => {
      window.removeEventListener("bloom-auth-cleanup", onAuthCleanup);
    };
  }, []);

  const handleDismiss = useCallback(() => {
    activeRef.current = null;
    setActive(null);
    // Note: sessionRef.current intentionally preserved across visual dismissal
    // to maintain the 12-second check-in session lifecycle
  }, []);

  const handleAction = useCallback(() => {
    // If no active state or no actionLabel, do not create handoff or navigate
    if (!active || !active.actionLabel) {
      return;
    }

    // Pass all aggregated symptoms to handoff context if symptoms were aggregated
    const primaryEvent = active.aggregation.events[0];
    const eventForHandoff: BloomEvent =
      active.aggregation && active.aggregation.symptoms.length > 0
        ? {
            ...primaryEvent,
            type: "symptom_logged",
            symptoms: active.aggregation.symptoms,
          }
        : active.event;

    const handoff = createAmbientHandoff(eventForHandoff, active.decision);
    if (handoff) {
      setAmbientHandoff(handoff);
    }
    emitTelemetry({
      event: "ambient_bloom",
      eventType: active.event.type,
      action: "handoff_clicked",
    });
    sessionRef.current = null;
    activeRef.current = null;
    setActive(null);
    void navigate({ to: "/companion" });
  }, [active, navigate]);

  if (isCompanionPage || !active) {
    return null;
  }

  return (
    <AmbientBloom
      id={active.aggregation.id}
      decision={active.decision}
      message={active.message}
      title={active.title}
      actionLabel={active.actionLabel}
      actionId={active.actionId}
      onDismiss={handleDismiss}
      onAction={handleAction}
    />
  );
}
