import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Mail } from "lucide-react";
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

export interface SignUpSubmissionParams {
  form: {
    displayName: string;
    email: string;
    password: string;
    confirm: string;
  };
  origin?: string;
  onNavigateOnboarding?: () => void;
  onAwaitingEmailConfirmation?: () => void;
  onError?: (message: string) => void;
}

export type SignUpSubmissionResult =
  | { status: "active_session"; user: unknown; session: unknown }
  | { status: "needs_confirmation"; user: unknown }
  | { status: "validation_error"; message: string }
  | { status: "auth_error"; error: unknown; message: string };

export async function handleSignUpSubmission(
  params: SignUpSubmissionParams,
): Promise<SignUpSubmissionResult> {
  if (params.form.password.length < 8) {
    const message = "Please choose at least 8 soft characters.";
    params.onError?.(message);
    return { status: "validation_error", message };
  }
  if (params.form.password !== params.form.confirm) {
    const message = "Your passwords don't quite match.";
    params.onError?.(message);
    return { status: "validation_error", message };
  }

  const origin =
    params.origin ?? (typeof window !== "undefined" && window.location ? window.location.origin : "");

  const { data, error } = await supabase.auth.signUp({
    email: params.form.email,
    password: params.form.password,
    options: {
      emailRedirectTo: `${origin}/dashboard`,
      data: { display_name: params.form.displayName },
    },
  });

  if (error) {
    emitTelemetry({
      event: "auth_lifecycle",
      action: "sign_up_failure",
    });
    const normalized = normalizeError(error, { category: "auth" });
    params.onError?.(normalized.userMessage);
    return { status: "auth_error", error, message: normalized.userMessage };
  }

  if (data?.session) {
    params.onNavigateOnboarding?.();
    return { status: "active_session", user: data.user, session: data.session };
  }

  if (data?.user) {
    // Email verification is enabled; do not attempt signInWithPassword which would fail.
    params.onAwaitingEmailConfirmation?.();
    return { status: "needs_confirmation", user: data.user };
  }

  params.onNavigateOnboarding?.();
  return { status: "active_session", user: data?.user, session: null };
}

export interface SignUpScreenProps {
  initialEmailConfirmationSent?: boolean;
  initialEmail?: string;
}

export function SignUpScreen(props: SignUpScreenProps = {}): React.JSX.Element {
  const { initialEmailConfirmationSent = false, initialEmail = "" } = props;
  const navigate = useNavigate();
  const [form, setForm] = useState({
    displayName: "",
    email: initialEmail,
    password: "",
    confirm: "",
  });

  const onChange = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const [loading, setLoading] = useState(false);
  const [emailConfirmationSent, setEmailConfirmationSent] = useState(initialEmailConfirmationSent);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await handleSignUpSubmission({
        form,
        onNavigateOnboarding: () => navigate({ to: "/onboarding" }),
        onAwaitingEmailConfirmation: () => setEmailConfirmationSent(true),
        onError: (msg) => toast.error(msg),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      eyebrow={emailConfirmationSent ? "Almost there" : "Create account"}
      title={emailConfirmationSent ? "Check your inbox." : "Begin gently."}
      subtitle={
        emailConfirmationSent
          ? "We've sent a link to confirm your sanctuary."
          : "A few soft details to make this space truly yours."
      }
      backTo={emailConfirmationSent ? "/sign-in" : "/welcome"}
      footer={
        !emailConfirmationSent ? (
          <p className="text-center text-[13px] text-muted-foreground">
            Already with us?{" "}
            <Link to="/sign-in" search={{ redirect: undefined }} className="font-medium text-primary">
              Sign in
            </Link>
          </p>
        ) : (
          <p className="text-center text-[13px] text-muted-foreground">
            Didn't receive it?{" "}
            <button
              type="button"
              onClick={() => setEmailConfirmationSent(false)}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Try another email
            </button>
          </p>
        )
      }
    >
      <AnimatePresence mode="wait">
        {!emailConfirmationSent ? (
          <motion.form
            key="form"
            onSubmit={onSubmit}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-4"
          >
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
          </motion.form>
        ) : (
          <motion.div
            key="sent"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex flex-col items-center gap-4 py-4 text-center"
          >
            <div className="bg-gradient-hero shadow-glow flex h-14 w-14 items-center justify-center rounded-full">
              <Mail className="h-6 w-6 text-primary-foreground" />
            </div>
            <div className="space-y-1.5">
              <p className="font-display text-lg text-foreground">Confirm your email</p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                We've sent a gentle confirmation link to{" "}
                <span className="font-medium text-foreground">{form.email}</span>.
                Please open it to activate your sanctuary.
              </p>
            </div>
            <Link
              to="/sign-in"
              search={{ redirect: undefined }}
              className="bg-gradient-hero mt-2 inline-flex w-full items-center justify-center rounded-2xl py-3 text-[14px] font-medium text-primary-foreground shadow-soft transition hover:opacity-95"
            >
              Go to sign in
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthShell>
  );
}
