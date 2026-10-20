/**
 * Phase 2 — Companion -> Move & Flow Direct Activity Handoff
 *
 * Lightweight, deterministic, privacy-safe ephemeral handoff contract
 * for opening an exact Move & Flow activity directly from Bloom Companion.
 *
 * ARCHITECTURAL INVARIANTS:
 * 1. 100% DETERMINISTIC: Zero AI / Gemini inference involved.
 * 2. CANONICAL CATALOG GROUNDING: Validates activity ID strictly against MOVE_ACTIVITY_CATALOG.
 * 3. ZERO PERSISTENCE: Purely in-memory; discarded on tab close/refresh. Zero Supabase/localStorage.
 * 4. SINGLE-USE: Cleared immediately upon retrieval via consumeMoveHandoff().
 * 5. SAFE DEGRADATION: If activity ID is unknown, malformed, or missing, handoff is safely discarded.
 */

import { getActivityById } from "@/lib/move";

export type MoveHandoff = {
  action: "open_activity";
  activityId: string;
};

let activeMoveHandoff: MoveHandoff | null = null;

/**
 * Sets the active ephemeral Move handoff in-memory.
 * Only accepts valid canonical activity IDs from MOVE_ACTIVITY_CATALOG.
 */
export function setMoveHandoff(handoff: unknown): void {
  if (!handoff || typeof handoff !== "object") return;
  const h = handoff as Record<string, unknown>;
  if (h.action !== "open_activity") return;
  if (typeof h.activityId !== "string") return;

  const resolved = getActivityById(h.activityId);
  if (!resolved) return;

  activeMoveHandoff = Object.freeze({
    action: "open_activity",
    activityId: resolved.id,
  });
}

/**
 * Consumes the active ephemeral handoff. Single-use: cleared immediately upon retrieval.
 */
export function consumeMoveHandoff(): MoveHandoff | null {
  const current = activeMoveHandoff;
  activeMoveHandoff = null;
  return current;
}

/**
 * Inspects current handoff without consuming it (useful in initialization checks and tests).
 */
export function peekMoveHandoff(): MoveHandoff | null {
  return activeMoveHandoff;
}

/**
 * Clears any pending Move handoff.
 */
export function clearMoveHandoff(): void {
  activeMoveHandoff = null;
}
