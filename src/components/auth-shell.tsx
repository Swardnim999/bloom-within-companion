import { Link } from "@tanstack/react-router";
import { ArrowLeft, Flower2 } from "lucide-react";
import { motion } from "motion/react";

export function AuthShell({
  eyebrow,
  title,
  subtitle,
  backTo,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  backTo: "/welcome" | "/sign-in" | "/sign-up";
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-10 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-8 pb-10">
        <div className="flex items-center justify-between">
          <Link
            to={backTo}
            className="glass shadow-soft inline-flex h-10 w-10 items-center justify-center rounded-full text-foreground/80"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="glass shadow-soft flex h-10 w-10 items-center justify-center rounded-full">
            <Flower2 className="h-4 w-4 text-primary" />
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          className="mt-8"
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-primary/80">
            {eyebrow}
          </p>
          <h1
            className="mt-2 font-display text-[30px] leading-[1.1] tracking-tight text-foreground"
            style={{ fontWeight: 500 }}
          >
            {title}
          </h1>
          {subtitle && (
            <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">
              {subtitle}
            </p>
          )}
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="glass shadow-float mt-6 rounded-[28px] p-5"
        >
          {children}
        </motion.div>

        {footer && <div className="mt-6">{footer}</div>}

        <p className="mt-auto pt-8 text-center text-[11px] tracking-wide text-muted-foreground">
          Made softly · for you
        </p>
      </main>
    </div>
  );
}

export function SoftField({
  label,
  ...props
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </span>
      <input
        {...props}
        className="w-full rounded-2xl border border-white/40 bg-white/40 px-4 py-3 text-[15px] text-foreground placeholder:text-muted-foreground/70 shadow-soft outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:border-white/10 dark:bg-white/5"
      />
    </label>
  );
}

export function PrimaryButton({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className="bg-gradient-hero shadow-float relative mt-2 flex w-full items-center justify-center overflow-hidden rounded-full py-4 text-[15px] font-medium text-primary-foreground"
    >
      <span className="relative z-10">{children}</span>
      <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,oklch(1_0_0/0.25),transparent_60%)]" />
    </button>
  );
}

export function OrDivider({ label = "or continue with" }: { label?: string }) {
  return (
    <div className="my-5 flex items-center gap-3">
      <div className="h-px flex-1 bg-foreground/10" />
      <span className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
        {label}
      </span>
      <div className="h-px flex-1 bg-foreground/10" />
    </div>
  );
}

export function SocialButtons() {
  return (
    <div className="grid grid-cols-2 gap-3">
      <button
        type="button"
        className="glass shadow-soft flex items-center justify-center gap-2 rounded-full py-3 text-[13px] font-medium text-foreground"
      >
        <GoogleIcon />
        Google
      </button>
      <button
        type="button"
        className="glass shadow-soft flex items-center justify-center gap-2 rounded-full py-3 text-[13px] font-medium text-foreground"
      >
        <AppleIcon />
        Apple
      </button>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.4-1.7 4.1-5.5 4.1-3.3 0-6-2.7-6-6.1S8.7 6 12 6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12S6.7 21.6 12 21.6c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden fill="currentColor">
      <path d="M16.36 1.43c0 1.14-.46 2.28-1.2 3.07-.79.86-2.08 1.5-3.15 1.42-.13-1.13.43-2.32 1.16-3.08.81-.85 2.2-1.49 3.19-1.41zM20.5 17.3c-.55 1.26-.81 1.83-1.52 2.95-.99 1.56-2.39 3.5-4.12 3.52-1.54.01-1.94-1-4.03-1-2.09.01-2.52 1.02-4.07 1-1.74-.02-3.06-1.77-4.05-3.33C0.5 16.93 0 12.74 1.92 10.4c1.05-1.28 2.6-2.08 4.27-2.11 1.74-.03 3.39 1.18 4.45 1.18 1.04 0 3.05-1.45 5.14-1.24.87.04 3.32.35 4.9 2.66-.13.08-2.93 1.71-2.9 5.1.04 4.05 3.55 5.4 3.6 5.42-.03.08-.55 1.91-1.88 3.89z" />
    </svg>
  );
}
