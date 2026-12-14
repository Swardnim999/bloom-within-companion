import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { hydrateProfileFromCloud, type HydrateProfileResult } from "@/lib/profile-store";
import { handleAuthUserTransition } from "@/lib/auth-session-cleanup";
import { toast } from "sonner";
import { AuthShell, SoftField, PrimaryButton } from "@/components/auth-shell";
import { emitTelemetry } from "@/lib/telemetry";
import { normalizeError } from "@/lib/errors";

export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
  component: SignInScreen,
  head: () => ({
    meta: [
      { title: "Sign in to Bloom Within" },
      {
        name: "description",
        content: "Welcome back to Bloom Within — your softer self-care space.",
      },
    ],
  }),
});

export type SignInDestination = {
  to: string;
  replace?: boolean;
};

export function resolvePostSignInDestination(
  hydration: HydrateProfileResult,
  redirectTo?: string,
): SignInDestination | null {
  if (
    hydration.status === "error" ||
    hydration.status === "offline" ||
    hydration.status === "unauthenticated" ||
    hydration.status === "session_changed"
  ) {
    return null;
  }

  // Only same-origin in-app paths are honoured as a return destination.
  const safeRedirect =
    hydration.onboardingComplete &&
      redirectTo &&
      redirectTo.startsWith("/") &&
      !redirectTo.startsWith("//")
      ? redirectTo
      : null;

  if (safeRedirect) {
    return { to: safeRedirect, replace: true };
  }

  return { to: hydration.onboardingComplete ? "/dashboard" : "/onboarding" };
}

export const PROFILE_HYDRATION_RETRY_MESSAGE =
  "You're signed in, but we couldn't load your profile right now. Please try again.";

export interface SignInExecutionDeps {
  submittingRef: { current: boolean };
  setLoading: (loading: boolean) => void;
  setProfileRetryError: (msg: string | null) => void;
  navigate: (opts: SignInDestination) => void;
  redirectTo?: string;
  signInFn?: (creds: {
    email: string;
    password: string;
  }) => Promise<{ data?: { user?: { id?: string } | null } | null; error: unknown }>;
  hydrateProfileFn?: () => Promise<HydrateProfileResult>;
  onAuthTransitionFn?: (userId: string | null) => void;
  onErrorToast?: (msg: string) => void;
}

export async function runSignInSubmission(
  creds: { email: string; password: string },
  deps: SignInExecutionDeps,
): Promise<"submitted" | "duplicate_blocked" | "auth_failed" | "hydration_retry" | "navigated"> {
  if (deps.submittingRef.current) return "duplicate_blocked";
  deps.submittingRef.current = true;
  deps.setLoading(true);
  deps.setProfileRetryError(null);

  const signInFn =
    deps.signInFn ?? ((c) => supabase.auth.signInWithPassword({ email: c.email, password: c.password }));
  const hydrateProfileFn = deps.hydrateProfileFn ?? hydrateProfileFromCloud;
  const onAuthTransitionFn = deps.onAuthTransitionFn ?? handleAuthUserTransition;
  const onErrorToast = deps.onErrorToast ?? ((msg: string) => toast.error(msg));

  try {
    const { data, error } = await signInFn(creds);
    if (error) {
      emitTelemetry({
        event: "auth_lifecycle",
        action: "sign_in_failure",
      });
      const normalized = normalizeError(error, { category: "auth" });
      onErrorToast(normalized.userMessage);
      return "auth_failed";
    }

    if (data?.user?.id) {
      onAuthTransitionFn(data.user.id);
    }

    const hydration = await hydrateProfileFn();
    if (hydration.status === "error" || hydration.status === "offline") {
      deps.setProfileRetryError(PROFILE_HYDRATION_RETRY_MESSAGE);
      onErrorToast(PROFILE_HYDRATION_RETRY_MESSAGE);
      return "hydration_retry";
    }

    const dest = resolvePostSignInDestination(hydration, deps.redirectTo);
    if (dest) {
      deps.navigate(dest);
      return "navigated";
    }
    return "hydration_retry";
  } catch (err) {
    emitTelemetry({
      event: "auth_lifecycle",
      action: "sign_in_failure",
    });
    const normalized = normalizeError(err, { category: "auth" });
    onErrorToast(normalized.userMessage);
    return "auth_failed";
  } finally {
    deps.submittingRef.current = false;
    deps.setLoading(false);
  }
}

export async function runProfileSyncRetry(
  deps: Omit<SignInExecutionDeps, "signInFn" | "onAuthTransitionFn">,
): Promise<"duplicate_blocked" | "hydration_retry" | "navigated"> {
  if (deps.submittingRef.current) return "duplicate_blocked";
  deps.submittingRef.current = true;
  deps.setLoading(true);
  deps.setProfileRetryError(null);

  const hydrateProfileFn = deps.hydrateProfileFn ?? hydrateProfileFromCloud;
  const onErrorToast = deps.onErrorToast ?? ((msg: string) => toast.error(msg));

  try {
    const hydration = await hydrateProfileFn();
    if (hydration.status === "error" || hydration.status === "offline") {
      deps.setProfileRetryError(PROFILE_HYDRATION_RETRY_MESSAGE);
      onErrorToast(PROFILE_HYDRATION_RETRY_MESSAGE);
      return "hydration_retry";
    }

    const dest = resolvePostSignInDestination(hydration, deps.redirectTo);
    if (dest) {
      deps.navigate(dest);
      return "navigated";
    }
    return "hydration_retry";
  } catch (err) {
    const normalized = normalizeError(err, { category: "network" });
    deps.setProfileRetryError(normalized.userMessage);
    onErrorToast(normalized.userMessage);
    return "hydration_retry";
  } finally {
    deps.submittingRef.current = false;
    deps.setLoading(false);
  }
}

export function SignInScreen() {
  const navigate = useNavigate();
  const { redirect: redirectTo } = Route.useSearch();
  const [form, setForm] = useState({ email: "", password: "" });

  const onChange = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setProfileRetryError(null);
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  const [loading, setLoading] = useState(false);
  const [profileRetryError, setProfileRetryError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const onRetryProfileSync = async () => {
    await runProfileSyncRetry({
      submittingRef,
      setLoading,
      setProfileRetryError,
      navigate: (opts) => navigate(opts),
      redirectTo,
    });
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSignInSubmission(form, {
      submittingRef,
      setLoading,
      setProfileRetryError,
      navigate: (opts) => navigate(opts),
      redirectTo,
    });
  };

  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Hello again, lovely."
      subtitle="Step softly back into your space."
      backTo="/welcome"
      footer={
        <p className="text-center text-[13px] text-muted-foreground">
          New to Bloom?{" "}
          <Link to="/sign-up" className="font-medium text-primary">
            Create account
          </Link>
        </p>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <SoftField
          label="Email"
          type="email"
          placeholder="you@bloom.within"
          value={form.email}
          onChange={onChange("email")}
          autoComplete="email"
        />
        <SoftField
          label="Password"
          type="password"
          placeholder="Your secret bloom"
          value={form.password}
          onChange={onChange("password")}
          autoComplete="current-password"
        />
        <div className="-mt-1 flex justify-end">
          <Link to="/forgot-password" className="text-[12px] font-medium text-primary">
            Forgot password?
          </Link>
        </div>
        {profileRetryError && (
          <div
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-[12px] text-foreground"
          >
            <p className="leading-snug">{profileRetryError}</p>
            <button
              type="button"
              disabled={loading}
              onClick={() => void onRetryProfileSync()}
              className="mt-2 inline-flex items-center rounded-full bg-primary/15 px-3 py-1 text-[11px] font-medium text-primary transition hover:bg-primary/25 disabled:opacity-50"
            >
              {loading ? "Retrying..." : "Retry profile sync"}
            </button>
          </div>
        )}
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "Signing in..." : "Sign in"}
        </PrimaryButton>
      </form>
    </AuthShell>
  );
}
