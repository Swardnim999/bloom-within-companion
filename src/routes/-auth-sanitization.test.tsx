import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { normalizeError } from "@/lib/errors";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Route as OnboardingRoute } from "./_authenticated/onboarding";
import { Route as SymptomsRoute } from "./_authenticated/symptoms";
import { Route as NourishPreferencesRoute } from "./_authenticated/nourish.preferences";
import { Route as MomentsKeptRoute } from "./_authenticated/moments-kept";

describe("Milestone N9 Step 5/6 — Auth Error Sanitization & Route Boundaries", () => {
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

    it("N9 Step 6: sanitizes expired or invalid reset URL error parameters without leaking backend strings", () => {
      const rawUrlError = "Email link is invalid or has expired (code=otp_expired, token=sec_999)";

      const normalized = normalizeError(rawUrlError, {
        category: "auth",
        customMessage:
          "This password reset link is invalid or has expired. Please request a new one.",
      });

      expect(normalized.category).toBe("auth");
      expect(normalized.userMessage).toBe(
        "This password reset link is invalid or has expired. Please request a new one.",
      );
      expect(normalized.userMessage).not.toContain("otp_expired");
      expect(normalized.userMessage).not.toContain("sec_999");
    });

    it("N9 Step 6: sanitizes session retrieval failure without leaking internal Supabase session details", () => {
      const rawSessionError = {
        name: "AuthSessionMissingError",
        message: "Auth session missing or invalid token for internal user ref: 9a7b-secret",
        status: 401,
      };

      const normalized = normalizeError(rawSessionError, {
        category: "auth",
        customMessage: "Unable to verify password reset link. Please request a new one.",
      });

      expect(normalized.category).toBe("auth");
      expect(normalized.userMessage).toBe(
        "Unable to verify password reset link. Please request a new one.",
      );
      expect(normalized.userMessage).not.toContain("9a7b-secret");
      expect(normalized.userMessage).not.toContain("AuthSessionMissingError");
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

    it("renders InlineAlert with normalized URL error copy without backend leaks", () => {
      const rawUrlError = "error=access_denied&error_description=User+token+expired";
      const normalized = normalizeError(rawUrlError, {
        category: "auth",
        customMessage:
          "This password reset link is invalid or has expired. Please request a new one.",
      });

      const element = (
        <InlineAlert
          variant="error"
          title="Reset link unavailable"
          description={normalized.userMessage}
          action={{
            label: "Request a new link",
            onClick: () => {},
          }}
        />
      );

      const html = renderToStaticMarkup(element);
      expect(html).toContain(
        "This password reset link is invalid or has expired. Please request a new one.",
      );
      expect(html).not.toContain("access_denied");
      expect(html).not.toContain("User+token+expired");
    });
  });

  /* ─── 3. Authenticated Route Error Boundary Completeness ─────────────────── */

  describe("Authenticated Route Boundaries", () => {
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

    it("N9 Step 6: has errorComponent registered on SymptomsRoute", () => {
      expect(SymptomsRoute.options.errorComponent).toBeDefined();
      const ErrorComp = SymptomsRoute.options.errorComponent as React.ComponentType<{
        error: Error;
        reset: () => void;
      }>;
      const html = renderToStaticMarkup(
        <ErrorComp error={new Error("Simulated symptoms crash")} reset={() => {}} />,
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain("Taking a quiet moment");
    });

    it("N9 Step 6: has errorComponent registered on NourishPreferencesRoute", () => {
      expect(NourishPreferencesRoute.options.errorComponent).toBeDefined();
      const ErrorComp = NourishPreferencesRoute.options.errorComponent as React.ComponentType<{
        error: Error;
        reset: () => void;
      }>;
      const html = renderToStaticMarkup(
        <ErrorComp error={new Error("Simulated nourish preferences crash")} reset={() => {}} />,
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain("Taking a quiet moment");
    });

    it("N9 Step 6: has errorComponent registered on MomentsKeptRoute", () => {
      expect(MomentsKeptRoute.options.errorComponent).toBeDefined();
      const ErrorComp = MomentsKeptRoute.options.errorComponent as React.ComponentType<{
        error: Error;
        reset: () => void;
      }>;
      const html = renderToStaticMarkup(
        <ErrorComp error={new Error("Simulated moments kept crash")} reset={() => {}} />,
      );
      expect(html).toContain('role="alert"');
      expect(html).toContain("Taking a quiet moment");
    });
  });
});
