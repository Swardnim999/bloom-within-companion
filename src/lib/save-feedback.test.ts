import { describe, it, expect, mock } from "bun:test";
import { reportSaveFailure, saveFailed, withSaveFeedback } from "./save-feedback";
import { toast } from "sonner";

describe("Milestone N9 Step 5 — Save Feedback Reporting", () => {
  it("reports 'auth' failure with safe auth copy and retains toast id 'save-auth'", () => {
    let capturedTitle = "";
    let capturedOpts: Record<string, unknown> = {};

    const toastErrorSpy = (title: string, opts?: Record<string, unknown>) => {
      capturedTitle = title;
      capturedOpts = opts || {};
      return "toast-id";
    };

    const originalError = toast.error;
    toast.error = toastErrorSpy as typeof toast.error;

    try {
      reportSaveFailure("entry", saveFailed("auth", "Not signed in"));
      expect(capturedTitle).toBe("Please sign in to save");
      expect(capturedOpts.id).toBe("save-auth");
      expect(capturedOpts.description).toContain(
        "Your entry is still here — sign in and it will be saved.",
      );
    } finally {
      toast.error = originalError;
    }
  });

  it("reports 'offline' failure with normalized offline copy and retains toast id 'save-offline'", () => {
    let capturedTitle = "";
    let capturedOpts: Record<string, unknown> = {};

    const toastErrorSpy = (title: string, opts?: Record<string, unknown>) => {
      capturedTitle = title;
      capturedOpts = opts || {};
      return "toast-id";
    };

    const originalError = toast.error;
    toast.error = toastErrorSpy as typeof toast.error;

    try {
      reportSaveFailure("check-in", saveFailed("offline", "You're offline"));
      expect(capturedTitle).toBe("You appear to be offline.");
      expect(capturedOpts.id).toBe("save-offline");
      expect(capturedOpts.description).toContain(
        "Your check-in is still here. Reconnect and try again.",
      );
    } finally {
      toast.error = originalError;
    }
  });

  it("reports 'error' (persistence) failure with normalized persistence copy and retains toast id 'save-error'", () => {
    let capturedTitle = "";
    let capturedOpts: Record<string, unknown> = {};

    const toastErrorSpy = (title: string, opts?: Record<string, unknown>) => {
      capturedTitle = title;
      capturedOpts = opts || {};
      return "toast-id";
    };

    const originalError = toast.error;
    toast.error = toastErrorSpy as typeof toast.error;

    try {
      reportSaveFailure("profile", saveFailed("error", "database connection failed"));
      expect(capturedTitle).toBe("We couldn't save that just yet.");
      expect(capturedOpts.id).toBe("save-error");
      expect(capturedOpts.description).toContain(
        "Your profile is safe on this device. Please check your connection and try again.",
      );
      // Ensure raw error message is not in title or description
      expect(capturedTitle).not.toContain("database connection failed");
      expect(String(capturedOpts.description)).not.toContain("database connection failed");
    } finally {
      toast.error = originalError;
    }
  });

  it("withSaveFeedback runs callback and reports failure when ok is false", async () => {
    let reported = false;
    const toastErrorSpy = () => {
      reported = true;
      return "toast-id";
    };

    const originalError = toast.error;
    toast.error = toastErrorSpy as typeof toast.error;

    try {
      const result = await withSaveFeedback("settings", async () => {
        return saveFailed("offline", "offline");
      });
      expect(result.ok).toBe(false);
      expect(reported).toBe(true);
    } finally {
      toast.error = originalError;
    }
  });
});
