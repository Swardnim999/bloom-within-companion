import { toast } from "sonner";
import { normalizeError } from "@/lib/errors";

/**
 * Shared save-failure reporting.
 *
 * Every backend write in Bloom Within returns a SaveResult so callers can
 * decide what to do, and no failure is ever swallowed silently.
 */

export type SaveFailureReason = "auth" | "offline" | "error";

export type SaveResult = { ok: true } | { ok: false; reason: SaveFailureReason; message: string };

export const saveOk: SaveResult = { ok: true };

export type SaveFailure = { ok: false; reason: SaveFailureReason; message: string };

export function saveFailed(reason: SaveFailureReason, message: string): SaveFailure {
  return { ok: false, reason, message };
}

/** Show a gentle, human toast for a failed save. */
export function reportSaveFailure(what: string, result: Extract<SaveResult, { ok: false }>) {
  const normalized = normalizeError({ reason: result.reason }, { preservesLocalData: true });

  if (result.reason === "auth") {
    toast.error("Please sign in to save", {
      id: "save-auth",
      description: `Your ${what} is still here — sign in and it will be saved.`,
    });
    return;
  }
  if (result.reason === "offline") {
    toast.error(normalized.userMessage, {
      id: "save-offline",
      description: `Your ${what} is still here. Reconnect and try again.`,
    });
    return;
  }
  toast.error(normalized.userMessage, {
    id: "save-error",
    description: `Your ${what} is safe on this device. Please check your connection and try again.`,
  });
}

/** Convenience: run a save and toast when it fails. Returns the result. */
export async function withSaveFeedback(
  what: string,
  run: () => Promise<SaveResult>,
): Promise<SaveResult> {
  const result = await run();
  if (!result.ok) reportSaveFailure(what, result);
  return result;
}
