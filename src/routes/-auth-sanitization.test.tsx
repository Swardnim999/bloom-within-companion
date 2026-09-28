import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizeError } from "@/lib/errors";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Route as OnboardingRoute } from "./_authenticated/onboarding";

describe("Milestone N9 Step 5 — Auth Error Sanitization & Onboarding Boundary", () => {
  /* ─── 1. Auth Sanitization: Raw Errors Never Reach User ─────────────────── */

  describe("Auth Error Sanitization", () => {
    it("sanitizes raw Supabase sign-in errors to gentle static copy", () => {
      const rawSupabaseError = {
        name: "AuthApiError",
        message: "Invalid login credentials for user sward@example.com",
        status: 400,
      };

      const normalized = normalizeError(rawSupabaseError, { category: "auth" });

      expect(normalized.category).toBe("auth");
      expect(normalized.userMessage).toBe("Please check your details and try again.");
      expect(normalized.userMessage).not.toContain("Invalid login credentials");
      expect(normalized.userMessage).not.toContain("sward@example.com");
    });

    it("sanitizes raw Supabase sign-up errors to gentle static copy", () => {
      const rawSupabaseError = {
        name: "AuthApiError",
        message: "User already registered: duplicate key in auth.users",
        status: 422,
      };

      const normalized = normalizeError(rawSupabaseError, { category: "auth" });

      expect(normalized.category).toBe("auth");
      expect(normalized.userMessage).toBe("Please check your details and try again.");
      expect(normalized.userMessage).not.toContain("auth.users");
      expect(normalized.userMessage).not.toContain("duplicate key");
    });

    it("sanitizes raw password reset request errors", () => {
      const rawResetError = new Error(
        "For security purposes, you can only request this once every 60 seconds",
      );

      const normalized = normalizeError(rawResetError, { category: "auth" });

      expect(normalized.category).toBe("auth");
      expect(normalized.userMessage).toBe("Please check your details and try again.");
      expect(normalized.userMessage).not.toContain("60 seconds");
    });

    it("sanitizes reset password verification failure with pre-approved message", () => {
      const rawVerificationError = new Error("Token has expired or is invalid: eyJhbGciOi...");

      const normalized = normalizeError(rawVerificationError, {
        category: "auth",
        customMessage: "Unable to verify password reset link.",
      });

      expect(normalized.category).toBe("auth");
      expect(normalized.userMessage).toBe("Unable to verify password reset link.");
      expect(normalized.userMessage).not.toContain("eyJhbGciOi");
    });
  });

  /* ─── 2. Reset Password InlineAlert Rendering ────────────────────────────── */

  describe("Reset Password InlineAlert", () => {
    it("renders InlineAlert when reset link is unavailable", () => {
      const errorMessage = "Unable to verify password reset link.";
      let requestedNewLink = false;

      const element = (
        <InlineAlert
          variant="error"
          title="Reset link unavailable"
          description={errorMessage}
          action={{
            label: "Request a new link",
            onClick: () => {
              requestedNewLink = true;
            },
          }}
        />
      );

      const html = renderToStaticMarkup(element);

      expect(html).toContain('role="alert"');
      expect(html).toContain("Reset link unavailable");
      expect(html).toContain("Unable to verify password reset link.");
      expect(html).toContain("Request a new link");

      element.props.action.onClick();
      expect(requestedNewLink).toBe(true);
    });
  });

  /* ─── 3. Onboarding Route Error Boundary Completeness ──────────────────── */

  describe("Onboarding Route Boundary", () => {
    it("has errorComponent registered on OnboardingRoute", () => {
      expect(OnboardingRoute.options.errorComponent).toBeDefined();
    });

    it("renders FeatureErrorFallback with feature='onboarding'", () => {
      const ErrorComp = OnboardingRoute.options.errorComponent as React.ComponentType<{
        error: Error;
        reset: () => void;
      }>;

      expect(ErrorComp).toBeDefined();

      const html = renderToStaticMarkup(
        <ErrorComp error={new Error("Simulated onboarding crash")} reset={() => {}} />,
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain("Taking a quiet moment");
      expect(html).toContain(
        "This section couldn&#x27;t open just now. You can try again or return home.",
      );
      expect(html).toContain("Try again");
      expect(html).toContain("Return to Home");
    });
  });
});
