import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { AuthShell, SoftField, PrimaryButton } from "@/components/auth-shell";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/reset-password")({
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
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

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
      toast.error(error.message);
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
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <SoftField
          label="New password"
          type="password"
          placeholder="At least 8 soft characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
        />
        <SoftField
          label="Confirm password"
          type="password"
          placeholder="Once more, gently"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
        />
        <PrimaryButton type="submit" disabled={loading}>
          {loading ? "Updating..." : "Update password"}
        </PrimaryButton>
      </form>
    </AuthShell>
  );
}
