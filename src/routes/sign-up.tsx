import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  AuthShell,
  SoftField,
  PrimaryButton,
  OrDivider,
  SocialButtons,
} from "@/components/auth-shell";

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

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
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
          <Link to="/sign-in" className="font-medium text-primary">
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
        <PrimaryButton type="submit">Continue</PrimaryButton>
      </form>

      <OrDivider label="or sign up with" />
      <SocialButtons />
    </AuthShell>
  );
}
