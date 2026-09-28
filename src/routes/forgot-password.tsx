import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthShell, SoftField, PrimaryButton } from "@/components/auth-shell";
import { motion, AnimatePresence } from "motion/react";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { getResetPasswordRedirectUrl } from "@/lib/auth-recovery";
import { normalizeError } from "@/lib/errors";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordScreen,
  head: () => ({
    meta: [
      { title: "Reset your Bloom Within password" },
      {
        name: "description",
        content: "We'll send a gentle reset link to your inbox.",
      },
    ],
  }),
});

function ForgotPasswordScreen() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const redirectTo = getResetPasswordRedirectUrl();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo,
    });
    setLoading(false);
    if (error) {
      const normalized = normalizeError(error, { category: "auth" });
      toast.error(normalized.userMessage);
      return;
    }
    setSent(true);
  };

  return (
    <AuthShell
      eyebrow="Forgot password"
      title="A soft reset, on the way."
      subtitle="Tell us where to send your reset link and we'll be gentle about it."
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
      <AnimatePresence mode="wait">
        {!sent ? (
          <motion.form
            key="form"
            onSubmit={onSubmit}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-4"
          >
            <SoftField
              label="Email"
              type="email"
              placeholder="you@bloom.within"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
            <PrimaryButton type="submit" disabled={loading}>
              {loading ? "Sending..." : "Send reset link"}
            </PrimaryButton>
          </motion.form>
        ) : (
          <motion.div
            key="sent"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center gap-3 py-4 text-center"
          >
            <div className="bg-gradient-hero shadow-glow flex h-14 w-14 items-center justify-center rounded-full">
              <Check className="h-6 w-6 text-primary-foreground" />
            </div>
            <p className="font-display text-lg text-foreground">Check your inbox</p>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              If an account exists for <span className="font-medium text-foreground">{email}</span>,
              a gentle reset link is on its way.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </AuthShell>
  );
}
