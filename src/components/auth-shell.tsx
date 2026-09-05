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

