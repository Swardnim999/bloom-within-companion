import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "motion/react";
import { BookOpen, Flower2, Sparkles, HeartHandshake } from "lucide-react";
import { SignatureBloom } from "@/components/motion/SignatureBloom";
import { ORGANIC_EASE, useBloomReducedMotion } from "@/lib/motion/bloom-motion";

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
  const reducedMotion = useBloomReducedMotion();

  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* ambient glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl dark:bg-blush/35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl dark:bg-lavender/35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl dark:bg-peach/25"
      />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-12 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        {/* Signature Bloom mark */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0 } : { duration: 0.55, ease: ORGANIC_EASE }}
          className="flex items-center justify-center"
        >
          <SignatureBloom size={116} reducedMotion={reducedMotion} />
        </motion.div>

        {/* Title */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            reducedMotion ? { duration: 0 } : { duration: 0.55, delay: 0.08, ease: ORGANIC_EASE }
          }
          className="mt-7 text-center"
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-primary/80">
            Bloom Within
          </p>
          <h1
            className="mt-3 font-display text-[32px] leading-[1.12] tracking-tight text-foreground sm:text-[34px]"
            style={{ fontWeight: 500 }}
          >
            A softer place to
            <br />
            return to yourself.
          </h1>
          <p className="mx-auto mt-4 max-w-xs text-[14px] leading-relaxed text-muted-foreground">
            Track your cycle, reflect through moods and journaling, move gently, nourish your body,
            and lean on a calm AI companion.
          </p>
        </motion.div>

        {/* Soft feature chips */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            reducedMotion ? { duration: 0 } : { duration: 0.55, delay: 0.16, ease: ORGANIC_EASE }
          }
          className="mt-7 flex justify-center gap-3"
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
        <div className="mt-auto flex flex-col gap-3 pt-10">
          <Link
            to="/sign-up"
            className="bg-gradient-hero shadow-float relative flex w-full items-center justify-center overflow-hidden rounded-full py-4 text-[15px] font-medium text-primary-foreground transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 focus-visible:ring-offset-2"
          >
            <span className="relative z-10">Create account</span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,oklch(1_0_0/0.25),transparent_60%)]"
            />
          </Link>

          <Link
            to="/sign-in"
            search={{ redirect: undefined }}
            className="glass shadow-soft flex w-full items-center justify-center rounded-full py-4 text-[15px] font-medium text-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
          >
            Sign in
          </Link>

          <div className="mt-1 flex items-center justify-center gap-3 text-[12px] text-muted-foreground">
            <Link
              to="/"
              search={{ tour: "1" }}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
            >
              <BookOpen className="h-3.5 w-3.5 text-primary" />
              <span>Read intro booklet</span>
            </Link>
          </div>

          <p className="mt-1 text-center text-[11px] tracking-wide text-muted-foreground">
            Made softly · Supportive wellness companion, not medical care
          </p>
        </div>
      </main>
    </div>
  );
}
