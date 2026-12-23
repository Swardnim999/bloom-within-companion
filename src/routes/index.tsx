import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Droplet,
  Flower2,
  HeartHandshake,
  MessageCircleHeart,
  Play,
  ShieldCheck,
  Sun,
  Wind,
} from "lucide-react";
import { SignatureBloom } from "@/components/motion/SignatureBloom";
import { ORGANIC_EASE, useBloomReducedMotion } from "@/lib/motion/bloom-motion";
import {
  BOOKLET_CHAPTERS,
  hasBookletBeenSeen,
  markBookletSeen,
  resolveBookletEntryDestination,
  type BookletChapterKey,
} from "@/lib/onboarding-booklet";
import { hydrateProfileFromCloud, isOnboardingComplete } from "@/lib/profile-store";
import { getSessionState } from "@/lib/session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { tour?: string } =>
    search.tour === "1" || search.tour === 1 ? { tour: "1" } : {},
  component: BookletIntroScreen,
  head: () => ({
    meta: [
      { title: "Bloom Within — Your Gentle Wellness Booklet" },
      {
        name: "description",
        content:
          "Discover how Bloom Within brings together cycle awareness, emotional reflection, movement, nourishment, hydration, and a caring AI companion.",
      },
    ],
  }),
});

export function BookletIntroScreen() {
  const navigate = useNavigate();
  const { tour } = Route.useSearch();
  const reducedMotion = useBloomReducedMotion();
  const [index, setIndex] = useState(0);
  // Avoid flashing the intro booklet for returning/authenticated users on standalone launch,
  // while keeping SSR and first-time visitor Chapter I rendering immediate.
  const [entryReady, setEntryReady] = useState(() => {
    if (tour === "1") return true;
    if (typeof window === "undefined") return true;
    return !(isOnboardingComplete() || hasBookletBeenSeen());
  });

  useEffect(() => {
    let active = true;
    if (tour === "1") {
      setEntryReady(true);
      return;
    }

    const runEntryCheck = async () => {
      const localDone = isOnboardingComplete();
      const seenBooklet = hasBookletBeenSeen();
      const session = await getSessionState();
      if (!active) return;

      let cloudDone: boolean | undefined;
      if (session.status === "authenticated" && !localDone) {
        const hydration = await hydrateProfileFromCloud();
        if (!active) return;
        if (hydration.status === "hydrated") {
          cloudDone = hydration.onboardingComplete;
        }
      }

      const destination = resolveBookletEntryDestination({
        tourParam: tour,
        sessionStatus: session.status,
        localOnboardingComplete: localDone,
        cloudOnboardingComplete: cloudDone,
        hasSeenBooklet: seenBooklet,
      });

      if (destination === "redirect_dashboard") {
        void navigate({ to: "/dashboard", replace: true });
      } else if (destination === "redirect_onboarding") {
        void navigate({ to: "/onboarding", replace: true });
      } else if (destination === "redirect_welcome") {
        void navigate({ to: "/welcome", replace: true });
      } else {
        setEntryReady(true);
      }
    };

    void runEntryCheck();
    return () => {
      active = false;
    };
  }, [navigate, tour]);

  const current = BOOKLET_CHAPTERS[index] ?? BOOKLET_CHAPTERS[0];
  const isFirst = index === 0;
  const isLast = index === BOOKLET_CHAPTERS.length - 1;

  const skipBooklet = useCallback(() => {
    markBookletSeen();
    void navigate({ to: "/welcome" });
  }, [navigate]);

  const beginJourney = useCallback(() => {
    markBookletSeen();
    void navigate({ to: "/sign-up" });
  }, [navigate]);

  const goNext = useCallback(() => {
    if (isLast) {
      beginJourney();
    } else {
      setIndex((prev) => Math.min(BOOKLET_CHAPTERS.length - 1, prev + 1));
    }
  }, [beginJourney, isLast]);

  const goPrev = useCallback(() => {
    setIndex((prev) => Math.max(0, prev - 1));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowRight") {
        goNext();
      } else if (event.key === "ArrowLeft" && !isFirst) {
        goPrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goNext, goPrev, isFirst]);

  if (!entryReady) {
    return (
      <div
        className="relative flex min-h-screen items-center justify-center bg-background"
        aria-busy="true"
        aria-label="Loading Bloom Within"
      >
        <SignatureBloom size={64} />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-clip bg-background">
      {/* Soft ambient glows blended cleanly inside overflow-x-clip */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 h-80 w-80 rounded-full bg-blush/50 blur-3xl dark:bg-blush/35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/50 blur-3xl dark:bg-lavender/35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-4 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/40 blur-3xl dark:bg-peach/25"
      />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        {/* Top booklet bar */}
        <header className="flex items-center justify-between gap-3">
          <div
            className="flex items-center gap-2.5"
            aria-label={`Chapter ${index + 1} of ${BOOKLET_CHAPTERS.length}`}
          >
            <div className="flex items-center gap-1.5">
              {BOOKLET_CHAPTERS.map((chapter, idx) => (
                <button
                  key={chapter.key}
                  type="button"
                  onClick={() => setIndex(idx)}
                  aria-label={`Go to ${chapter.eyebrow}`}
                  aria-current={idx === index ? "step" : undefined}
                  className={cn(
                    "h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
                    idx === index
                      ? "w-6 bg-primary"
                      : idx < index
                        ? "w-2 bg-primary/45"
                        : "w-2 bg-foreground/20 hover:bg-foreground/35",
                  )}
                />
              ))}
            </div>
            <span className="text-[11px] font-medium tracking-wider text-muted-foreground">
              {index + 1}/{BOOKLET_CHAPTERS.length}
            </span>
          </div>

          <button
            type="button"
            onClick={skipBooklet}
            className="min-h-10 rounded-full px-3 text-[12px] tracking-wide text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
          >
            Skip
          </button>
        </header>

        {/* Booklet Visual + Copy */}
        <div className="flex flex-1 flex-col justify-center py-3">
          <motion.div
            key={current.key}
            initial={reducedMotion ? false : { opacity: 0.72, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: 0.28, ease: ORGANIC_EASE }
            }
          >
            <ChapterVisual chapterKey={current.key} reducedMotion={reducedMotion} />

            <div className="mt-5 text-center">
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-primary/85">
                {current.eyebrow}
              </p>
              <h1
                className="mt-2 font-display text-[28px] leading-[1.15] tracking-tight text-foreground sm:text-[31px]"
                style={{ fontWeight: 500 }}
              >
                {current.title}
              </h1>
              <p className="mx-auto mt-2.5 max-w-sm text-[14px] leading-relaxed text-muted-foreground">
                {current.copy}
              </p>
              {current.note && (
                <p className="mx-auto mt-2.5 inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border border-border/50 bg-background/55 px-3.5 py-1.5 text-center text-[11px] leading-snug text-muted-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-primary/80" />
                  <span>{current.note}</span>
                </p>
              )}
            </div>
          </motion.div>
        </div>

        {/* Navigation footer */}
        <footer className="flex flex-col gap-3 pt-2">
          <div className="flex items-center gap-3">
            {!isFirst && (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous chapter"
                className="glass shadow-soft flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={goNext}
              className="bg-gradient-hero shadow-float relative flex flex-1 items-center justify-center gap-2 overflow-hidden rounded-full py-3.5 text-[15px] font-medium text-primary-foreground transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 focus-visible:ring-offset-2"
            >
              <span className="relative z-10">{current.ctaLabel}</span>
              <ArrowRight className="relative z-10 h-4 w-4" />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,oklch(1_0_0/0.22),transparent_60%)]"
              />
            </button>
          </div>

          <p className="text-center text-[12px] text-muted-foreground">
            Already have an account?{" "}
            <Link
              to="/sign-in"
              search={{ redirect: undefined }}
              onClick={() => markBookletSeen()}
              className="font-medium text-primary underline underline-offset-4 hover:text-primary/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
            >
              Sign in
            </Link>
          </p>
        </footer>
      </main>
    </div>
  );
}

function GlassCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("glass shadow-soft rounded-3xl", className)}>
      {children}
    </div>
  );
}

function ChapterVisual({
  chapterKey,
  reducedMotion,
}: {
  chapterKey: BookletChapterKey;
  reducedMotion: boolean;
}) {
  switch (chapterKey) {
    case "cover":
      return <CoverVisual reducedMotion={reducedMotion} />;
    case "cycle":
      return <CycleVisual reducedMotion={reducedMotion} />;
    case "emotions":
      return <EmotionsVisual />;
    case "care":
      return <CareVisual />;
    case "companion":
      return <CompanionVisual />;
    case "begin":
      return <BeginVisual reducedMotion={reducedMotion} />;
  }
}

/* ─── Chapter I: Prominent Brand Lockup + Signature Bloom ──────────────── */

function CoverVisual({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <div className="relative mx-auto flex min-h-[248px] w-full flex-col items-center justify-center py-2">
      <div className="relative flex items-center justify-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-44 w-44 rounded-full bg-gradient-to-br from-blush/40 via-lavender/35 to-peach/30 blur-2xl dark:from-blush/25 dark:via-lavender/20"
        />
        <SignatureBloom size={166} reducedMotion={reducedMotion} />
      </div>

      <div className="mt-4 flex flex-col items-center text-center">
        <p className="bloom-heading-gradient font-display text-[26px] font-medium tracking-tight sm:text-[28px]">
          Bloom Within
        </p>
        <p className="mt-1 text-[11px] uppercase tracking-[0.26em] text-muted-foreground">
          Personal Wellness Companion
        </p>
      </div>
    </div>
  );
}

/* ─── Chapter II: Cycle Ring + Compact Illustrative Cycle Calendar ──────── */

type SampleCalendarCell = {
  day: number;
  variant: "recorded" | "est-period" | "est-fertile" | "est-ovulation" | "predicted" | "plain";
};

const SAMPLE_CYCLE_DAYS: readonly SampleCalendarCell[] = [
  { day: 1, variant: "recorded" },
  { day: 2, variant: "recorded" },
  { day: 3, variant: "recorded" },
  { day: 4, variant: "est-period" },
  { day: 5, variant: "est-period" },
  { day: 6, variant: "plain" },
  { day: 7, variant: "plain" },
  { day: 12, variant: "est-fertile" },
  { day: 13, variant: "est-fertile" },
  { day: 14, variant: "est-ovulation" },
  { day: 15, variant: "est-fertile" },
  { day: 16, variant: "est-fertile" },
  { day: 28, variant: "plain" },
  { day: 29, variant: "predicted" },
];

function CycleVisual({ reducedMotion }: { reducedMotion: boolean }) {
  const size = 142;
  const r = 57;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto flex min-h-[248px] w-full flex-col items-center justify-center gap-3">
      {/* Cycle ring */}
      <div className="relative flex items-center justify-center">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <defs>
            <linearGradient id="bookletCycleGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="oklch(0.85 0.13 12)" />
              <stop offset="100%" stopColor="oklch(0.78 0.13 295)" />
            </linearGradient>
          </defs>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke="oklch(0.7 0.03 330 / 0.22)"
            strokeWidth={8}
            fill="none"
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke="url(#bookletCycleGrad)"
            strokeWidth={8}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={c}
            initial={reducedMotion ? false : { strokeDashoffset: c }}
            animate={{ strokeDashoffset: c * 0.5 }}
            transition={
              reducedMotion
                ? { duration: 0 }
                : { duration: 1.0, ease: ORGANIC_EASE }
            }
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
          <span className="text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
            Day 14
          </span>
          <span className="mt-0.5 font-display text-[15px] font-medium leading-tight text-foreground">
            Est. fertile
          </span>
          <span className="text-[10px] text-primary">Sample</span>
        </div>
      </div>

      {/* Compact Cycle calendar preview matching Cycle screen visuals */}
      <GlassCard className="w-full px-4 py-3">
        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span className="uppercase tracking-[0.18em]">Sample Cycle Days</span>
          <span className="rounded-full bg-background/60 px-2 py-0.5 text-[10px] font-medium text-foreground/75">
            Illustrative
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium">
          {SAMPLE_CYCLE_DAYS.map((cell) => {
            const cls =
              cell.variant === "recorded"
                ? "bg-gradient-to-br from-petal to-primary text-primary-foreground shadow-soft"
                : cell.variant === "est-period"
                  ? "bg-gradient-to-br from-petal/45 via-primary/35 to-blush/35 text-foreground"
                  : cell.variant === "est-fertile"
                    ? "bg-gradient-to-br from-lavender to-secondary text-foreground/90 dark:text-foreground"
                    : cell.variant === "est-ovulation"
                      ? "bg-gradient-to-br from-peach to-accent text-foreground ring-2 ring-primary/50"
                      : cell.variant === "predicted"
                        ? "border border-dashed border-primary/60 bg-petal/15 text-foreground/85 dark:bg-primary/10"
                        : "bg-white/30 text-muted-foreground dark:bg-white/5";

            return (
              <div
                key={cell.day}
                className={cn(
                  "flex h-7 items-center justify-center rounded-full",
                  cls,
                )}
              >
                {cell.day}
              </div>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-gradient-to-br from-petal to-primary" />
            Recorded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-gradient-to-br from-lavender to-secondary" />
            Est. fertile
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-gradient-to-br from-peach to-accent" />
            Est. ovulation
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full border border-dashed border-primary/60 bg-petal/15" />
            Predicted
          </span>
        </div>
      </GlassCard>
    </div>
  );
}

/* ─── Chapter III: Emotions, Readable History & Sample Journal ─────────── */

const SAMPLE_MOODS: ReadonlyArray<{ label: string; emoji: string; active?: boolean }> = [
  { label: "Blooming", emoji: "🌸" },
  { label: "Calm", emoji: "🌿", active: true },
  { label: "Tender", emoji: "🤍" },
  { label: "Tired", emoji: "🌙" },
];

const SAMPLE_EMOTION_HISTORY = [
  { day: "Mon", mood: "Tender", dot: "bg-petal/70" },
  { day: "Tue", mood: "Tired", dot: "bg-amber-400/75" },
  { day: "Wed", mood: "Calm", dot: "bg-lavender" },
  { day: "Today", mood: "Calm", dot: "bg-gradient-hero" },
] as const;

function EmotionsVisual() {
  return (
    <div className="relative mx-auto flex min-h-[248px] w-full flex-col justify-center gap-3">
      <GlassCard className="px-4 py-3.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="uppercase tracking-[0.18em] text-muted-foreground">
            Illustrative mood check-in
          </span>
          <span className="font-medium text-primary">Recent flow</span>
        </div>

        <div className="mt-2.5 flex justify-between gap-2">
          {SAMPLE_MOODS.map((m) => (
            <div
              key={m.label}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2",
                m.active
                  ? "bg-gradient-hero text-primary-foreground shadow-soft"
                  : "bg-white/35 text-foreground/80 dark:bg-white/5",
              )}
            >
              <span className="text-base">{m.emoji}</span>
              <span className="text-[10px]">{m.label}</span>
            </div>
          ))}
        </div>

        <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-border/40 pt-2.5">
          {SAMPLE_EMOTION_HISTORY.map((entry) => (
            <div
              key={entry.day}
              className="flex flex-col items-center rounded-xl bg-white/30 px-1.5 py-1.5 text-center dark:bg-white/5"
            >
              <span className={cn("mb-1 h-2 w-2 rounded-full", entry.dot)} />
              <span className="text-[9px] uppercase tracking-wider text-muted-foreground">
                {entry.day}
              </span>
              <span className="text-[10px] font-medium text-foreground/90">{entry.mood}</span>
            </div>
          ))}
        </div>
      </GlassCard>

      <div className="bg-gradient-peach shadow-soft rounded-2xl px-4 py-3">
        <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-primary-foreground/80">
          Sample journal entry
        </p>
        <div className="mt-1 flex items-center gap-2.5">
          <HeartHandshake className="h-4 w-4 shrink-0 text-primary-foreground" />
          <p className="text-[12px] leading-snug text-primary-foreground">
            “A slow evening walk and herbal tea helped me unwind today.”
          </p>
        </div>
      </div>
    </div>
  );
}

/* ─── Chapter IV: Move & Flow Media, Nourish Meal Card, Hydration Pills ─── */

function CareVisual() {
  const [moveImgOk, setMoveImgOk] = useState(true);
  const sampleGlasses = 5;
  const filledCount = 3;

  return (
    <div className="relative mx-auto flex min-h-[248px] w-full flex-col justify-center gap-2.5">
      {/* 1. Move & Flow with real movement media thumbnail */}
      <GlassCard className="flex items-center gap-3 p-3">
        <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-2xl bg-gradient-lavender/40">
          {moveImgOk ? (
            <img
              src="/move-media/supine-pelvic-tilts.png"
              alt="Supine Pelvic Tilts gentle movement preview"
              className="h-full w-full object-cover"
              onError={() => setMoveImgOk(false)}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <Wind className="h-5 w-5 text-primary" />
            </div>
          )}
          <span
            aria-hidden="true"
            className="absolute right-1.5 bottom-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-primary">
            Move & Flow
          </p>
          <p className="truncate text-[13px] font-medium text-foreground">
            Supine Pelvic Tilts
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            5 min · Restorative stretch
          </p>
        </div>
      </GlassCard>

      {/* 2. Nourish representative meal card */}
      <GlassCard className="p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="bg-gradient-peach flex h-7 w-7 items-center justify-center rounded-xl text-primary-foreground">
              <Sun className="h-3.5 w-3.5" />
            </span>
            <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-primary">
              Nourish · Sample Meal
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/45 px-2 py-0.5 text-[10px] font-medium text-muted-foreground dark:bg-white/10">
            <Clock className="h-2.5 w-2.5 text-primary" />
            10 min
          </span>
        </div>
        <p className="mt-2 text-[13px] font-medium text-foreground">
          Warm Oats with Almond Milk & Berries
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
          <span className="rounded-full bg-white/40 px-2 py-0.5 dark:bg-white/5">
            Breakfast
          </span>
          <span className="rounded-full bg-white/40 px-2 py-0.5 dark:bg-white/5">
            Plant-based
          </span>
          <span className="rounded-full bg-white/40 px-2 py-0.5 dark:bg-white/5">
            Fiber-rich
          </span>
        </div>
      </GlassCard>

      {/* 3. Hydration glass visual without 8-glass universal claim */}
      <GlassCard className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-500 dark:text-sky-400">
            <Droplet className="h-4 w-4 fill-sky-400/70" />
          </div>
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
              Hydration · Sample
            </p>
            <p className="text-[12px] font-medium text-foreground">
              {filledCount} glasses today
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {Array.from({ length: sampleGlasses }, (_, idx) => {
            const filled = idx < filledCount;
            return (
              <span
                key={idx}
                className={cn(
                  "flex h-7 w-4 items-end justify-center overflow-hidden rounded-md border",
                  filled
                    ? "border-sky-400/60 bg-sky-400/20"
                    : "border-sky-500/25 bg-sky-500/5 dark:border-border/50 dark:bg-background/30",
                )}
              >
                <span
                  className={cn(
                    "w-full transition-all",
                    filled ? "h-4 bg-gradient-to-t from-sky-500 to-sky-300" : "h-0",
                  )}
                />
              </span>
            );
          })}
        </div>
      </GlassCard>
    </div>
  );
}

/* ─── Chapter V: Authentic Bloom Companion Conversation Preview ────────── */

function CompanionVisual() {
  return (
    <div className="relative mx-auto flex min-h-[248px] w-full flex-col justify-center">
      <GlassCard className="px-4 py-4">
        <div className="flex items-center justify-between gap-2 border-b border-border/40 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="bg-gradient-hero shadow-soft flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary-foreground">
              <MessageCircleHeart className="h-4 w-4" />
            </div>
            <div>
              <p className="text-[12px] font-medium text-foreground">Bloom Companion</p>
              <p className="text-[10px] text-muted-foreground">Illustrative AI conversation</p>
            </div>
          </div>
          <span className="rounded-full bg-primary/12 px-2.5 py-0.5 text-[10px] font-medium text-primary">
            You decide
          </span>
        </div>

        <div className="mt-3 space-y-2.5">
          {/* User bubble */}
          <div className="flex justify-end">
            <div className="bg-gradient-hero max-w-[82%] rounded-2xl rounded-br-sm px-3.5 py-2 text-[12px] text-primary-foreground shadow-soft">
              “I've had a really tiring day.”
            </div>
          </div>

          {/* Companion reply bubble */}
          <div className="flex justify-start">
            <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-border/50 bg-white/55 px-3.5 py-2.5 text-[12px] leading-relaxed text-foreground dark:bg-white/10">
              “That sounds exhausting. Would you like to talk about what happened, or take a moment to unwind?”
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-center gap-1.5 rounded-2xl bg-background/45 px-3 py-2 text-[11px] text-muted-foreground">
          <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span>Suggested logs require your confirmation before saving.</span>
        </div>
      </GlassCard>
    </div>
  );
}

/* ─── Chapter VI: Returning Signature Bloom + Unhurried Support ────────── */

function BeginVisual({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <div className="relative mx-auto flex min-h-[248px] w-full flex-col items-center justify-center py-2">
      <div className="relative flex items-center justify-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-40 w-40 rounded-full bg-gradient-to-br from-petal/35 via-lavender/30 to-peach/25 blur-2xl dark:from-petal/25"
        />
        <SignatureBloom size={146} reducedMotion={reducedMotion} />
      </div>

      <GlassCard className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 text-center">
        <Flower2 className="h-3.5 w-3.5 shrink-0 text-primary" />
        <p className="text-[12px] font-medium text-foreground/85">
          A few quick questions. At your own pace.
        </p>
      </GlassCard>
    </div>
  );
}
