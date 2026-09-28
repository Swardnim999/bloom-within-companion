import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { AuthShell, SoftField, PrimaryButton } from "@/components/auth-shell";
import { emitTelemetry } from "@/lib/telemetry";
import { normalizeError } from "@/lib/errors";

export const Route = createFileRoute("/sign-up")({
  component: SignUpScreen,
  head: () => ({
    meta: [
      { title: "Create your Bloom Within account" },
      {
        name: "description",
        content: "Begin your softer self-care journey with Bloom Within.",
      },
    ],
  }),
});

function SignUpScreen() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    displayName: "",
    email: "",
    password: "",
    confirm: "",
  });

  const onChange = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password.length < 8) {
      toast.error("Please choose at least 8 soft characters.");
      return;
    }
    if (form.password !== form.confirm) {
      toast.error("Your passwords don't quite match.");
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        emailRedirectTo: `${window.location.origin}/dashboard`,
        data: { display_name: form.displayName },
      },
    });
    setLoading(false);
    if (error) {
      emitTelemetry({
        event: "auth_lifecycle",
        action: "sign_up_failure",
      });
      const normalized = normalizeError(error, { category: "auth" });
      toast.error(normalized.userMessage);
      return;
    }
    if (!data.session) {
      // Auto-confirm is enabled; fall back to sign-in if no session returned.
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: form.email,
        password: form.password,
      });
      if (signInError) {
        emitTelemetry({
          event: "auth_lifecycle",
          action: "sign_in_failure",
        });
        const normalizedSignIn = normalizeError(signInError, { category: "auth" });
        toast.error(normalizedSignIn.userMessage);
        return;
      }
    }
    navigate({ to: "/onboarding" });
  };

  return (
    <AuthShell
      eyebrow="Create account"
      title="Begin gently."
      subtitle="A few soft details to make this space truly yours."
      backTo="/welcome"
      footer={
        <p className="text-center text-[13px] text-muted-foreground">
          Already with us?{" "}
          <Link to="/sign-in" search={{ redirect: undefined }} className="font-medium text-primary">
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <SoftField
          label="Display name"
          placeholder="What should we call you?"
          value={form.displayName}
          onChange={onChange("displayName")}
          autoComplete="name"
        />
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
          placeholder="At least 8 soft characters"
          value={form.password}
          onChange={onChange("password")}
          autoComplete="new-password"
        />
        <SoftField
          label="Confirm password"
          type="password"
          placeholder="Once more, gently"
          value={form.confirm}
          onChange={onChange("confirm")}
          autoComplete="new-password"
        />
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "Creating..." : "Continue"}
        </PrimaryButton>
      </form>
    </AuthShell>
  );
}
