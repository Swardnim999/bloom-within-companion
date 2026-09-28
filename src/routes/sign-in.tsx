import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { hydrateProfileFromCloud } from "@/lib/profile-store";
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

function SignInScreen() {
  const navigate = useNavigate();
  const { redirect: redirectTo } = Route.useSearch();
  const [form, setForm] = useState({ email: "", password: "" });

  const onChange = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: form.email,
      password: form.password,
    });
    setLoading(false);
    if (error) {
      emitTelemetry({
        event: "auth_lifecycle",
        action: "sign_in_failure",
      });
      const normalized = normalizeError(error, { category: "auth" });
      toast.error(normalized.userMessage);
      return;
    }
    const { onboardingComplete } = await hydrateProfileFromCloud();
    // Only same-origin in-app paths are honoured as a return destination.
    const safeRedirect =
      onboardingComplete && redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
        ? redirectTo
        : null;
    if (safeRedirect) {
      navigate({ to: safeRedirect, replace: true });
      return;
    }
    navigate({ to: onboardingComplete ? "/dashboard" : "/onboarding" });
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
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "Signing in..." : "Sign in"}
        </PrimaryButton>
      </form>
    </AuthShell>
  );
}
