import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "motion/react";
import { Flower2, Sparkles, HeartHandshake } from "lucide-react";

export const Route = createFileRoute("/welcome")({
  component: WelcomeScreen,
  head: () => ({
    meta: [
      { title: "Welcome to Bloom Within — your softer self-care space" },
      {
        name: "description",
        content:
          "A warm welcome to Bloom Within — your calming cycle, mood, and wellness companion.",
      },
    ],
  }),
});

function WelcomeScreen() {
  return (
    <div className="relative min-h-screen overflow-hidden">
      {/* ambient glows */}
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-10 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-14 pb-10">
        {/* Bloom mark */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center justify-center"
        >
          <motion.div
            animate={{ scale: [1, 1.04, 1] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
            className="bg-gradient-hero shadow-glow relative flex h-28 w-28 items-center justify-center rounded-full"
          >
            <div className="absolute inset-2 rounded-full border border-white/20" />
            <div className="absolute inset-5 rounded-full border border-white/10" />
            <Flower2 className="h-10 w-10 text-primary-foreground" strokeWidth={1.2} />
          </motion.div>
        </motion.div>

        {/* Title */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
          className="mt-10 text-center"
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-primary/80">
            Bloom Within
          </p>
          <h1
            className="mt-3 font-display text-[34px] leading-[1.1] tracking-tight text-foreground"
            style={{ fontWeight: 500 }}
          >
            A softer place to
            <br />
            return to yourself.
          </h1>
          <p className="mx-auto mt-4 max-w-xs text-[15px] leading-relaxed text-muted-foreground">
            Track your cycle, hold space for your moods, and care for your
            inner world — gently, beautifully, every day.
          </p>
        </motion.div>

        {/* Soft feature chips */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.3, ease: [0.22, 1, 0.36, 1] }}
          className="mt-8 flex justify-center gap-3"
        >
          <div className="glass shadow-soft flex items-center gap-2 rounded-full px-3 py-2">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            <span className="text-[11px] tracking-wide text-foreground/80">Gentle</span>
          </div>
          <div className="glass shadow-soft flex items-center gap-2 rounded-full px-3 py-2">
            <HeartHandshake className="h-3.5 w-3.5 text-primary" />
            <span className="text-[11px] tracking-wide text-foreground/80">Intimate</span>
          </div>
          <div className="glass shadow-soft flex items-center gap-2 rounded-full px-3 py-2">
            <Flower2 className="h-3.5 w-3.5 text-primary" />
            <span className="text-[11px] tracking-wide text-foreground/80">Yours</span>
          </div>
        </motion.div>

        {/* CTAs */}
        <div className="mt-auto flex flex-col gap-3 pt-12">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.45 }}
          >
            <Link
              to="/sign-up"
              className="bg-gradient-hero shadow-float relative flex w-full items-center justify-center overflow-hidden rounded-full py-4 text-[15px] font-medium text-primary-foreground"
            >
              <span className="relative z-10">Create account</span>
              <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,oklch(1_0_0/0.25),transparent_60%)]" />
            </Link>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.55 }}
          >
            <Link
              to="/sign-in"
              search={{ redirect: undefined }}
              className="glass shadow-soft flex w-full items-center justify-center rounded-full py-4 text-[15px] font-medium text-foreground"
            >
              Sign in
            </Link>
          </motion.div>

          <p className="mt-3 text-center text-[11px] tracking-wide text-muted-foreground">
            Made softly · for you
          </p>
        </div>
      </main>
    </div>
  );
}
