import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { supabase } from "@/integrations/supabase/client";
import {
  handleSignUpSubmission,
  SignUpScreen,
  type SignUpScreenProps,
} from "./sign-up";

// Mock @tanstack/react-router Link & useNavigate for static rendering tests
mock.module("@tanstack/react-router", () => ({
  createFileRoute: () => () => ({ component: () => null }),
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children?: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href: to, ...props }, children),
  useNavigate: () => () => {},
}));

describe("Milestone B3 Task B — Sign-Up Email Verification UX", () => {
  const originalSignUp = supabase.auth.signUp;
  const originalSignInWithPassword = supabase.auth.signInWithPassword;

  interface SignUpCallArgs {
    email?: string;
    password?: string;
    options?: {
      emailRedirectTo?: string;
      data?: { display_name?: string };
    };
  }

  let signUpCalls: SignUpCallArgs[] = [];
  let signInWithPasswordCalls: unknown[] = [];
  let signUpResponse: {
    data: { user: unknown; session: unknown };
    error: unknown;
  } = {
    data: { user: null, session: null },
    error: null,
  };

  beforeEach(() => {
    signUpCalls = [];
    signInWithPasswordCalls = [];
    signUpResponse = {
      data: { user: null, session: null },
      error: null,
    };

    // Override auth methods on client with typed trackers
    // @ts-expect-error test mock override
    supabase.auth.signUp = async (args: SignUpCallArgs) => {
      signUpCalls.push(args);
      return signUpResponse;
    };

    // @ts-expect-error test mock override
    supabase.auth.signInWithPassword = async (args: unknown) => {
      signInWithPasswordCalls.push(args);
      return { data: { user: null, session: null }, error: null };
    };
  });

  afterEach(() => {
    supabase.auth.signUp = originalSignUp;
    supabase.auth.signInWithPassword = originalSignInWithPassword;
  });

  /* ─── 1. Registration with an active session ────────────────────────────── */

  it("handles registration with an active session (navigates to onboarding without signInWithPassword)", async () => {
    const mockUser = { id: "user-active-session", email: "active@bloom.within" };
    const mockSession = { access_token: "token-12345", refresh_token: "ref-12345" };

    signUpResponse = {
      data: { user: mockUser, session: mockSession },
      error: null,
    };

    let navigated = false;
    let awaitingConfirmation = false;
    let errorMessage: string | null = null;

    const result = await handleSignUpSubmission({
      form: {
        displayName: "Aria",
        email: "active@bloom.within",
        password: "softpassword123",
        confirm: "softpassword123",
      },
      origin: "https://bloom.test",
      onNavigateOnboarding: () => {
        navigated = true;
      },
      onAwaitingEmailConfirmation: () => {
        awaitingConfirmation = true;
      },
      onError: (msg) => {
        errorMessage = msg;
      },
    });

    expect(result.status).toBe("active_session");
    expect(navigated).toBe(true);
    expect(awaitingConfirmation).toBe(false);
    expect(errorMessage).toBeNull();

    // Verify supabase.auth.signUp arguments
    expect(signUpCalls.length).toBe(1);
    expect(signUpCalls[0]).toEqual({
      email: "active@bloom.within",
      password: "softpassword123",
      options: {
        emailRedirectTo: "https://bloom.test/dashboard",
        data: { display_name: "Aria" },
      },
    });

    // CRITICAL: signInWithPassword must NOT be called
    expect(signInWithPasswordCalls.length).toBe(0);
  });

  /* ─── 2. Successful registration without a session ──────────────────────── */

  it("handles successful registration without a session (triggers email confirmation state)", async () => {
    const mockUser = {
      id: "user-unconfirmed",
      email: "unconfirmed@bloom.within",
      identities: [],
    };

    // When email verification is required by Supabase, data.session is null and data.user is returned
    signUpResponse = {
      data: { user: mockUser, session: null },
      error: null,
    };

    let navigated = false;
    let awaitingConfirmation = false;
    let errorMessage: string | null = null;

    const result = await handleSignUpSubmission({
      form: {
        displayName: "Maya",
        email: "unconfirmed@bloom.within",
        password: "gentlepassword456",
        confirm: "gentlepassword456",
      },
      origin: "https://bloom.test",
      onNavigateOnboarding: () => {
        navigated = true;
      },
      onAwaitingEmailConfirmation: () => {
        awaitingConfirmation = true;
      },
      onError: (msg) => {
        errorMessage = msg;
      },
    });

    expect(result.status).toBe("needs_confirmation");
    expect(navigated).toBe(false);
    expect(awaitingConfirmation).toBe(true);
    expect(errorMessage).toBeNull();

    // CRITICAL: Must not invoke signInWithPassword
    expect(signInWithPasswordCalls.length).toBe(0);
  });

  /* ─── 3. Registration failure ───────────────────────────────────────────── */

  it("handles registration failure gracefully (emits error without navigating or confirming)", async () => {
    const rawSupabaseError = {
      name: "AuthApiError",
      message: "User already registered",
      status: 422,
    };

    signUpResponse = {
      data: { user: null, session: null },
      error: rawSupabaseError,
    };

    let navigated = false;
    let awaitingConfirmation = false;
    let errorMessage: string | null = null;

    const result = await handleSignUpSubmission({
      form: {
        displayName: "Existing User",
        email: "existing@bloom.within",
        password: "validpassword789",
        confirm: "validpassword789",
      },
      origin: "https://bloom.test",
      onNavigateOnboarding: () => {
        navigated = true;
      },
      onAwaitingEmailConfirmation: () => {
        awaitingConfirmation = true;
      },
      onError: (msg) => {
        errorMessage = msg;
      },
    });

    expect(result.status).toBe("auth_error");
    expect(navigated).toBe(false);
    expect(awaitingConfirmation).toBe(false);
    // Error is sanitized
    expect(errorMessage).toBe("Please check your details and try again.");

    // Must not attempt signInWithPassword on failure
    expect(signInWithPasswordCalls.length).toBe(0);
  });

  /* ─── 4. Preventing signInWithPassword when verification is required ───── */

  it("strictly prevents calling signInWithPassword when email confirmation is required", async () => {
    signUpResponse = {
      data: {
        user: { id: "user-pending-confirm", email: "pending@bloom.within" },
        session: null,
      },
      error: null,
    };

    await handleSignUpSubmission({
      form: {
        displayName: "Pending",
        email: "pending@bloom.within",
        password: "peacefulpassword321",
        confirm: "peacefulpassword321",
      },
      origin: "https://bloom.test",
    });

    expect(signInWithPasswordCalls.length).toBe(0);
  });

  /* ─── 5. Form Validation Edge Cases ─────────────────────────────────────── */

  it("rejects password shorter than 8 characters before touching network", async () => {
    let errorMessage: string | null = null;

    const result = await handleSignUpSubmission({
      form: {
        displayName: "Short",
        email: "short@bloom.within",
        password: "short",
        confirm: "short",
      },
      onError: (msg) => {
        errorMessage = msg;
      },
    });

    expect(result.status).toBe("validation_error");
    expect(errorMessage).toBe("Please choose at least 8 soft characters.");
    expect(signUpCalls.length).toBe(0);
    expect(signInWithPasswordCalls.length).toBe(0);
  });

  it("rejects mismatched passwords before touching network", async () => {
    let errorMessage: string | null = null;

    const result = await handleSignUpSubmission({
      form: {
        displayName: "Mismatch",
        email: "mismatch@bloom.within",
        password: "validpassword123",
        confirm: "differentpassword456",
      },
      onError: (msg) => {
        errorMessage = msg;
      },
    });

    expect(result.status).toBe("validation_error");
    expect(errorMessage).toBe("Your passwords don't quite match.");
    expect(signUpCalls.length).toBe(0);
    expect(signInWithPasswordCalls.length).toBe(0);
  });

  /* ─── 6. UI Rendering & Markup ──────────────────────────────────────────── */

  it("renders the initial sign-up form with input fields and continue button", () => {
    const html = renderToStaticMarkup(<SignUpScreen initialEmailConfirmationSent={false} />);

    expect(html).toContain("Create account");
    expect(html).toContain("Begin gently.");
    expect(html).toContain("Display name");
    expect(html).toContain("Email");
    expect(html).toContain("Password");
    expect(html).toContain("Confirm password");
    expect(html).toContain("Continue");
    expect(html).toContain('href="/sign-in"');
  });

  it("renders the confirmation view when emailConfirmationSent is true", () => {
    const html = renderToStaticMarkup(
      <SignUpScreen initialEmailConfirmationSent={true} initialEmail="solace@bloom.within" />,
    );

    expect(html).toContain("Check your inbox.");
    expect(html).toContain("Almost there");
    expect(html).toContain("Confirm your email");
    expect(html).toContain("solace@bloom.within");
    expect(html).toContain("Please open it to activate your sanctuary.");
    expect(html).toContain("Go to sign in");
    expect(html).toContain("Try another email");
  });
});
