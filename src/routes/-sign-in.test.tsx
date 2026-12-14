import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRouterMock } from "@/test/router-mock";

useRouterMock({
  pathname: "/sign-in",
  search: { redirect: "/journal" },
});

const {
  SignInScreen,
  runSignInSubmission,
  runProfileSyncRetry,
  resolvePostSignInDestination,
  PROFILE_HYDRATION_RETRY_MESSAGE,
} = await import("./sign-in");
const {
  hydrateProfileFromCloud,
  readProfile,
  isOnboardingComplete,
  clearProfile,
} = await import("@/lib/profile-store");
const { supabase } = await import("@/integrations/supabase/client");
const { setCachedUserId, clearLastKnownUserId } = await import("@/lib/session");

describe("Release Readiness Batch B — Sign-In & Profile Hydration Reliability", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origFrom = supabase.from;
    origGetSession = supabase.auth.getSession;

    const mockStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = String(val);
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
      clear: () => {
        storage = {};
      },
      key: (i: number) => Object.keys(storage)[i] ?? null,
      get length() {
        return Object.keys(storage).length;
      },
    };

    // @ts-expect-error test mock
    globalThis.location = { hostname: "localhost" };
    (globalThis as unknown as { localStorage: unknown }).localStorage = mockStorage;
    globalThis.window = {
      location: { hostname: "localhost" },
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    setCachedUserId(null);
    clearLastKnownUserId();
    clearProfile();
  });

  afterEach(() => {
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    clearLastKnownUserId();
    clearProfile();
    globalThis.window = origWindow;
  });

  it("renders SignInScreen with auth controls cleanly", () => {
    const html = renderToStaticMarkup(<SignInScreen />);
    expect(html).toContain("Sign in");
    expect(html).toContain("Forgot password?");
    expect(html).toContain("Create account");
  });

  it("distinguishes genuinely new accounts ('not_found') from transient hydration failures ('error' / 'offline')", async () => {
    const userId = "user-sign-in-check";
    setCachedUserId(userId);
    // @ts-expect-error mock
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userId } } },
      error: null,
    });

    // 1. Transient server error must NOT fabricate profile state or claim not_found
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: { message: "503 Service Unavailable", status: 503 } }),
        }),
      }),
    })) as unknown as typeof supabase.from;

    const errRes = await hydrateProfileFromCloud();
    expect(errRes.status).toBe("error");
    expect(errRes.found).toBe(false);
    expect(errRes.onboardingComplete).toBe(false);
    expect(readProfile()).toEqual({ name: "", goals: [] });
    expect(isOnboardingComplete()).toBe(false);

    // 2. Network transport failure -> 'offline'
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            throw new Error("Failed to fetch");
          },
        }),
      }),
    })) as unknown as typeof supabase.from;

    const offlineRes = await hydrateProfileFromCloud();
    expect(offlineRes.status).toBe("offline");
    expect(offlineRes.found).toBe(false);

    // 3. Genuine new account (no row, no error) -> 'not_found'
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    })) as unknown as typeof supabase.from;

    const notFoundRes = await hydrateProfileFromCloud();
    expect(notFoundRes.status).toBe("not_found");
    expect(notFoundRes.found).toBe(false);
    expect(notFoundRes.onboardingComplete).toBe(false);

    // 4. Existing completed profile -> 'hydrated'
    supabase.from = (() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              name: "Maya",
              dob: null,
              last_period: null,
              cycle_length: "28",
              period_length: "5 days",
              goals: ["Track my cycle"],
              reminders: null,
              onboarding_complete: true,
            },
            error: null,
          }),
        }),
      }),
    })) as unknown as typeof supabase.from;

    const hydratedRes = await hydrateProfileFromCloud();
    expect(hydratedRes.status).toBe("hydrated");
    expect(hydratedRes.found).toBe(true);
    expect(hydratedRes.onboardingComplete).toBe(true);
    expect(readProfile().name).toBe("Maya");
    expect(isOnboardingComplete()).toBe(true);
  });

  it("keeps loading active through auth + hydration and blocks duplicate concurrent sign-in submissions", async () => {
    const submittingRef = { current: false };
    const loadingHistory: boolean[] = [];
    const navCalls: Array<{ to: string; replace?: boolean }> = [];
    let signInCalls = 0;
    let releaseHydration!: () => void;

    const deps = {
      submittingRef,
      setLoading: (v: boolean) => loadingHistory.push(v),
      setProfileRetryError: () => {},
      navigate: (dest: { to: string; replace?: boolean }) => navCalls.push(dest),
      redirectTo: "/journal",
      onAuthTransitionFn: () => {},
      onErrorToast: () => {},
      signInFn: async () => {
        signInCalls++;
        return { data: { user: { id: "u-1" } }, error: null };
      },
      hydrateProfileFn: () =>
        new Promise<{ status: "hydrated"; found: boolean; onboardingComplete: boolean }>((resolve) => {
          releaseHydration = () => {
            // Confirm loading is STILL true while hydration is running
            expect(loadingHistory[loadingHistory.length - 1]).toBe(true);
            resolve({ status: "hydrated", found: true, onboardingComplete: true });
          };
        }),
    };

    const first = runSignInSubmission({ email: "a@b.com", password: "pw" }, deps);
    // Immediate duplicate click must be blocked synchronously before hydration finishes
    const second = await runSignInSubmission({ email: "a@b.com", password: "pw" }, deps);

    expect(second).toBe("duplicate_blocked");
    expect(signInCalls).toBe(1);

    await new Promise((r) => setTimeout(r, 10));
    releaseHydration();
    const firstResult = await first;

    expect(firstResult).toBe("navigated");
    expect(loadingHistory).toEqual([true, false]);
    expect(submittingRef.current).toBe(false);
    expect(navCalls).toEqual([{ to: "/journal", replace: true }]);
  });

  it("resets loading safely on thrown auth or hydration exceptions without crashing", async () => {
    const submittingRef = { current: false };
    const loadingHistory: boolean[] = [];
    const navCalls: Array<{ to: string }> = [];
    const errors: string[] = [];

    const result = await runSignInSubmission(
      { email: "a@b.com", password: "pw" },
      {
        submittingRef,
        setLoading: (v) => loadingHistory.push(v),
        setProfileRetryError: () => {},
        navigate: (dest) => navCalls.push(dest),
        onErrorToast: (msg) => errors.push(msg),
        signInFn: async () => {
          throw new Error("Unexpected network reset");
        },
      },
    );

    expect(result).toBe("auth_failed");
    expect(submittingRef.current).toBe(false);
    expect(loadingHistory).toEqual([true, false]);
    expect(navCalls.length).toBe(0);
    expect(errors.length).toBe(1);
  });

  it("does not redirect existing users to /onboarding on transient hydration failure and provides a working retry path", async () => {
    const submittingRef = { current: false };
    const loadingHistory: boolean[] = [];
    const retryMessages: Array<string | null> = [];
    const navCalls: Array<{ to: string; replace?: boolean }> = [];
    const toastErrors: string[] = [];
    let attempt = 0;

    const hydrateProfileFn = async () => {
      attempt++;
      if (attempt === 1) {
        return {
          status: "offline" as const,
          found: false,
          onboardingComplete: false,
          error: "Network timeout",
        };
      }
      return {
        status: "hydrated" as const,
        found: true,
        onboardingComplete: true,
      };
    };

    const submitRes = await runSignInSubmission(
      { email: "maya@bloom.within", password: "pw" },
      {
        submittingRef,
        setLoading: (v) => loadingHistory.push(v),
        setProfileRetryError: (m) => retryMessages.push(m),
        navigate: (d) => navCalls.push(d),
        redirectTo: "/journal",
        onAuthTransitionFn: () => {},
        onErrorToast: (m) => toastErrors.push(m),
        signInFn: async () => ({ data: { user: { id: "u-existing" } }, error: null }),
        hydrateProfileFn,
      },
    );

    expect(submitRes).toBe("hydration_retry");
    expect(navCalls).toEqual([]);
    expect(retryMessages[retryMessages.length - 1]).toBe(PROFILE_HYDRATION_RETRY_MESSAGE);
    expect(toastErrors).toEqual([PROFILE_HYDRATION_RETRY_MESSAGE]);
    expect(readProfile()).toEqual({ name: "", goals: [] });

    // User triggers safe retry without re-submitting sign-in credentials
    const retryRes = await runProfileSyncRetry({
      submittingRef,
      setLoading: (v) => loadingHistory.push(v),
      setProfileRetryError: (m) => retryMessages.push(m),
      navigate: (d) => navCalls.push(d),
      redirectTo: "/journal",
      onErrorToast: (m) => toastErrors.push(m),
      hydrateProfileFn,
    });

    expect(retryRes).toBe("navigated");
    expect(retryMessages[retryMessages.length - 1]).toBeNull();
    expect(navCalls).toEqual([{ to: "/journal", replace: true }]);
  });

  it("blocks external protocol-relative redirects while directing genuinely new accounts to /onboarding", () => {
    expect(
      resolvePostSignInDestination(
        { status: "not_found", found: false, onboardingComplete: false },
        "/journal",
      ),
    ).toEqual({ to: "/onboarding" });

    expect(
      resolvePostSignInDestination(
        { status: "hydrated", found: true, onboardingComplete: true },
        "//evil.example/phish",
      ),
    ).toEqual({ to: "/dashboard" });
  });
});
