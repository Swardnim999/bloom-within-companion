import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AuthShell, SoftField, PrimaryButton } from "@/components/auth-shell";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { extractAuthErrorFromUrl } from "@/lib/auth-recovery";
import { InlineAlert } from "@/components/ui/inline-alert";
import { normalizeError } from "@/lib/errors";

export const Route = createFileRoute("/reset-password")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    code: typeof search.code === "string" ? search.code : undefined,
    error: typeof search.error === "string" ? search.error : undefined,
    error_code: typeof search.error_code === "string" ? search.error_code : undefined,
    error_description:
      typeof search.error_description === "string" ? search.error_description : undefined,
  }),
  component: ResetPasswordScreen,
  head: () => ({
    meta: [
      { title: "Choose a new password — Bloom Within" },
      { name: "description", content: "Set a new password for your Bloom Within sanctuary." },
    ],
  }),
});

function ResetPasswordScreen() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [isVerifying, setIsVerifying] = useState(true);
  const [isRecoveryReady, setIsRecoveryReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    // 1. Check URL parameters for errors (e.g. expired or invalid OTP)
    const urlError = extractAuthErrorFromUrl(search);
    if (urlError) {
      const normalized = normalizeError(urlError, {
        category: "auth",
        customMessage:
          "This password reset link is invalid or has expired. Please request a new one.",
      });
      setErrorMessage(normalized.userMessage);
      setIsVerifying(false);
      return;
    }

    // 2. Set up auth state change listener to catch PASSWORD_RECOVERY or SIGNED_IN
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        setIsRecoveryReady(true);
        setIsVerifying(false);
        setErrorMessage(null);
      }
    });

    // 3. Resolve initial session / exchange PKCE code if present
    const checkInitialSession = async () => {
      try {
        if (search.code) {
          const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(search.code);
          if (exchangeErr) {
            // Note: If exchangeCodeForSession failed because Supabase auto-exchanged it,
            // getSession() below will confirm whether a session exists.
            console.warn("[ResetPassword] exchangeCodeForSession notice:", exchangeErr.message);
          }
        }

        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (!mounted) return;

        if (sessionError) {
          const normalized = normalizeError(sessionError, {
            category: "auth",
            customMessage: "Unable to verify password reset link. Please request a new one.",
          });
          setErrorMessage(normalized.userMessage);
          setIsVerifying(false);
          return;
        }

        if (session) {
          setIsRecoveryReady(true);
          setIsVerifying(false);
          return;
        }

        // Allow Supabase a moment to process hash tokens if arriving via hash redirect
        const timer = setTimeout(async () => {
          if (!mounted) return;
          const {
            data: { session: delayedSession },
          } = await supabase.auth.getSession();

          if (!mounted) return;

          if (delayedSession) {
            setIsRecoveryReady(true);
            setIsVerifying(false);
          } else {
            setIsRecoveryReady((ready) => {
              if (!ready) {
                setErrorMessage(
                  "No active password recovery session found. Please request a new reset link.",
                );
              }
              return ready;
            });
            setIsVerifying(false);
          }
        }, 1200);

        return () => clearTimeout(timer);
      } catch (err: unknown) {
        if (!mounted) return;
        setIsVerifying(false);
        const normalized = normalizeError(err, {
          category: "auth",
          customMessage: "Unable to verify password reset link.",
        });
        setErrorMessage(normalized.userMessage);
      }
    };

    void checkInitialSession();

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [search]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      toast.error("Please choose at least 8 soft characters.");
      return;
    }
    if (password !== confirm) {
      toast.error("Your passwords don't quite match.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      const normalized = normalizeError(error, { category: "auth" });
      toast.error(normalized.userMessage);
      return;
    }
    toast.success("Password gently updated.");
    navigate({ to: "/dashboard" });
  };

  return (
    <AuthShell
      eyebrow="Reset password"
      title="Choose a new word."
      subtitle="Make it something kind to remember."
      backTo="/sign-in"
      footer={
        <p className="text-center text-[13px] text-muted-foreground">
          Remembered it?{" "}
          <Link to="/sign-in" search={{ redirect: undefined }} className="font-medium text-primary">
            Back to sign in
          </Link>
        </p>
      }
    >
      {isVerifying ? (
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <p className="mt-3 text-[13px] text-muted-foreground">
            Verifying your reset link softly...
          </p>
        </div>
      ) : errorMessage ? (
        <div className="py-2">
          <InlineAlert
            variant="error"
            title="Reset link unavailable"
            description={errorMessage}
            action={{
              label: "Request a new link",
              onClick: () => navigate({ to: "/forgot-password" }),
            }}
          />
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <SoftField
            label="New password"
            type="password"
            placeholder="At least 8 soft characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            required
          />
          <SoftField
            label="Confirm password"
            type="password"
            placeholder="Once more, gently"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
          <PrimaryButton type="submit" disabled={loading}>
            {loading ? "Updating..." : "Update password"}
          </PrimaryButton>
        </form>
      )}
    </AuthShell>
  );
}
