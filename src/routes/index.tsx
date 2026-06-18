import { createFileRoute, useNavigate, Navigate } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import {
  Flower2,
  CalendarHeart,
  HeartHandshake,
  Sparkles,
  Sun,
  ArrowRight,
  Check,
} from "lucide-react";

export const Route = createFileRoute("/")({
  component: Onboarding,
  head: () => ({
    meta: [
      { title: "Welcome to Bloom — gentle onboarding" },
      {
        name: "description",
        content:
          "A soft, intimate welcome to Bloom — your calming cycle and wellness companion.",
      },
    ],
  }),
});

type Step = {
  key: string;
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
  visual: React.ReactNode;
  accent: "blush" | "lavender" | "peach";
};

function Onboarding() {
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [isExiting, setIsExiting] = useState(false);

  // ensure dark/light pref carries over
  useEffect(() => {
    const stored =
      (typeof window !== "undefined" && localStorage.getItem("bloom-theme")) || "dark";
    document.documentElement.classList.toggle("dark", stored === "dark");
  }, []);

  const steps: Step[] = [
    {
      key: "welcome",
      eyebrow: "Welcome",
      title: "Hello, lovely.",
      body: "Bloom is a softer way to listen to your body — a quiet companion for your cycle, mood, and small moments of care.",
      cta: "Begin gently",
      accent: "blush",
      visual: <WelcomeVisual />,
    },
    {
      key: "cycle",
      eyebrow: "Your cycle",
      title: "Tracked, never judged.",
      body: "Personalized predictions for your period, ovulation, and fertile window — wrapped in a calm, beautiful timeline made just for you.",
      cta: "Sounds lovely",
      accent: "lavender",
      visual: <CycleVisual />,
    },
    {
      key: "mood",
      eyebrow: "Mood & wellness",
      title: "Hold space for how you feel.",
      body: "Tiny moods, gentle symptoms, and intimate journaling — your inner weather, softly remembered, day by day.",
      cta: "I love that",
      accent: "peach",
      visual: <MoodVisual />,
    },
    {
      key: "insights",
      eyebrow: "Personal insights",
      title: "Quiet wisdom, just for you.",
      body: "Soft AI insights notice your patterns and whisper gentle suggestions — for rest, hydration, and self-care that actually feels good.",
      cta: "Tell me more",
      accent: "lavender",
      visual: <InsightsVisual />,
    },
    {
      key: "start",
      eyebrow: "You're ready",
      title: "Let's bloom together.",
      body: "Your softer companion is waiting. Take a breath — and step into something kinder.",
      cta: "Enter Bloom",
      accent: "blush",
      visual: <StartVisual />,
    },
  ];

  const step = steps[index];
  const isLast = index === steps.length - 1;

  const next = () => {
    if (isLast) {
      try {
        localStorage.setItem("bloom-onboarded", "1");
      } catch {}
      setIsExiting(true);
      setTimeout(() => {
        navigate({ to: "/welcome" });
      }, 600);
    } else {
      setIndex((i) => i + 1);
    }
  };

  const skip = () => {
    try {
      localStorage.setItem("bloom-onboarded", "1");
    } catch {}
    setIsExiting(true);
    setTimeout(() => {
      navigate({ to: "/welcome" });
    }, 600);
  };

  return (
    <div className="relative min-h-screen overflow-hidden">
      {/* ambient glows */}
      <motion.div
        key={step.accent + "-a"}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1.2 }}
        className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl"
      />
      <div className="pointer-events-none absolute top-32 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-20 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-10 pb-10">
        {/* Top row: skip + progress dots */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {steps.map((s, i) => (
              <motion.span
                key={s.key}
                animate={{
                  width: i === index ? 22 : 7,
                  opacity: i === index ? 1 : 0.45,
                }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="h-1.5 rounded-full bg-foreground/70"
              />
            ))}
          </div>
          {!isLast && (
            <button
              onClick={skip}
              className="text-xs font-medium tracking-wide text-muted-foreground transition-colors hover:text-foreground"
            >
              Skip
            </button>
          )}
        </div>

        {/* Visual */}
        <div className="relative mt-10 flex items-center justify-center">
          <AnimatePresence mode="wait">
            <motion.div
              key={step.key + "-visual"}
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="w-full"
            >
              {step.visual}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Text */}
        <div className="relative mt-10 flex-1">
          <AnimatePresence mode="wait">
            <motion.div
              key={step.key + "-text"}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            >
              <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-primary/80">
                {step.eyebrow}
              </p>
              <h1
                className="mt-3 font-display text-[34px] leading-[1.08] tracking-tight text-foreground"
                style={{ fontWeight: 500 }}
              >
                {step.title}
              </h1>
              <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground">
                {step.body}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* CTA */}
        <div className="relative mt-8">
          <motion.button
            onClick={next}
            whileTap={{ scale: 0.97 }}
            whileHover={{ y: -1 }}
            transition={{ type: "spring", stiffness: 280, damping: 22 }}
            className="bg-gradient-hero shadow-float relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-full py-4 text-[15px] font-medium text-primary-foreground"
          >
            <span className="relative z-10">{step.cta}</span>
            <motion.span
              key={step.key + "-arrow"}
              initial={{ x: -4, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ delay: 0.15, duration: 0.5 }}
              className="relative z-10"
            >
              {isLast ? <Check className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
            </motion.span>
            <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,oklch(1_0_0/0.25),transparent_60%)]" />
          </motion.button>

          <p className="mt-4 text-center text-[11px] tracking-wide text-muted-foreground">
            Made softly · for you
          </p>
        </div>
      </main>
    </div>
  );
}

/* ---------- Visuals ---------- */

function GlassCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`glass shadow-float rounded-[32px] ${className}`}
      style={{ borderRadius: 32 }}
    >
      {children}
    </div>
  );
}

function WelcomeVisual() {
  return (
    <div className="relative mx-auto h-72 w-full">
      {/* floating petals */}
      <motion.div
        animate={{ y: [0, -8, 0], rotate: [0, 4, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
        className="absolute left-6 top-6"
      >
        <div className="glass shadow-soft flex h-14 w-14 items-center justify-center rounded-3xl">
          <Flower2 className="h-6 w-6 text-primary" />
        </div>
      </motion.div>
      <motion.div
        animate={{ y: [0, 10, 0], rotate: [0, -3, 0] }}
        transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
        className="absolute right-4 top-16"
      >
        <div className="glass shadow-soft flex h-12 w-12 items-center justify-center rounded-2xl">
          <Sparkles className="h-5 w-5 text-secondary-foreground" />
        </div>
      </motion.div>

      {/* central bloom */}
      <div className="absolute inset-0 flex items-center justify-center">
        <motion.div
          animate={{ scale: [1, 1.04, 1] }}
          transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
          className="bg-gradient-hero shadow-glow relative flex h-44 w-44 items-center justify-center rounded-full"
        >
          <div className="absolute inset-2 rounded-full border border-white/20" />
          <div className="absolute inset-6 rounded-full border border-white/10" />
          <Flower2 className="h-14 w-14 text-primary-foreground" strokeWidth={1.2} />
        </motion.div>
      </div>

      <motion.div
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
        className="absolute bottom-2 left-1/2 -translate-x-1/2"
      >
        <GlassCard className="px-4 py-2">
          <p className="text-[12px] tracking-wide text-foreground/80">
            ✿ a softer self-care space
          </p>
        </GlassCard>
      </motion.div>
    </div>
  );
}

function CycleVisual() {
  // soft ring with phase markers
  const size = 220;
  const r = 92;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto flex h-72 w-full items-center justify-center">
      <div className="absolute inset-x-6 top-2">
        <GlassCard className="flex items-center justify-between px-4 py-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Cycle day
            </p>
            <p className="font-display text-xl text-foreground">14 / 28</p>
          </div>
          <div className="bg-gradient-lavender rounded-full px-3 py-1 text-[11px] font-medium text-foreground/80">
            Ovulation
          </div>
        </GlassCard>
      </div>

      <motion.svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="drop-shadow-[0_10px_30px_rgba(0,0,0,0.15)]"
      >
        <defs>
          <linearGradient id="cycleGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="oklch(0.85 0.13 12)" />
            <stop offset="100%" stopColor="oklch(0.78 0.13 295)" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="oklch(1 0 0 / 0.18)"
          strokeWidth={10}
          fill="none"
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="url(#cycleGrad)"
          strokeWidth={10}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * 0.5 }}
          transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1] }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </motion.svg>

      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="text-center">
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Fertile
          </p>
          <p className="font-display text-2xl text-foreground">Window</p>
          <p className="mt-1 text-[11px] text-muted-foreground">peak today</p>
        </div>
      </div>
    </div>
  );
}

function MoodVisual() {
  const moods = [
    { label: "Joyful", emoji: "🌸" },
    { label: "Calm", emoji: "🌿", active: true },
    { label: "Tender", emoji: "🤍" },
    { label: "Tired", emoji: "🌙" },
  ];
  return (
    <div className="relative mx-auto h-72 w-full">
      <div className="absolute inset-x-2 top-2">
        <GlassCard className="px-5 py-4">
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Today's mood
          </p>
          <p className="mt-1 font-display text-lg text-foreground">
            A soft, steady kind of calm.
          </p>
          <div className="mt-3 flex justify-between gap-2">
            {moods.map((m) => (
              <div
                key={m.label}
                className={`flex flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2 ${
                  m.active
                    ? "bg-gradient-hero shadow-soft text-primary-foreground"
                    : "bg-white/30 text-foreground/80 dark:bg-white/5"
                }`}
              >
                <span className="text-lg">{m.emoji}</span>
                <span className="text-[10px] tracking-wide">{m.label}</span>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      <motion.div
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute bottom-2 left-2 right-2"
      >
        <div className="bg-gradient-peach shadow-float rounded-3xl p-5">
          <div className="flex items-start gap-3">
            <div className="glass flex h-10 w-10 items-center justify-center rounded-2xl">
              <HeartHandshake className="h-5 w-5 text-primary-foreground" />
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-primary-foreground/80">
                Journal
              </p>
              <p className="mt-1 text-sm leading-snug text-primary-foreground">
                "Today I chose tea, a slow walk, and one kind thing for myself."
              </p>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function InsightsVisual() {
  const bars = [40, 60, 48, 72, 90, 68, 55];
  return (
    <div className="relative mx-auto h-72 w-full">
      <div className="absolute inset-x-2 top-0">
        <GlassCard className="px-5 py-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                Soft insight
              </p>
              <p className="mt-1 font-display text-base text-foreground">
                Your energy tends to rise mid-cycle ✿
              </p>
            </div>
            <div className="bg-gradient-lavender flex h-10 w-10 items-center justify-center rounded-2xl">
              <Sparkles className="h-5 w-5 text-primary-foreground" />
            </div>
          </div>

          <div className="mt-4 flex h-24 items-end gap-2">
            {bars.map((h, i) => (
              <motion.div
                key={i}
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: `${h}%`, opacity: 1 }}
                transition={{ delay: 0.1 + i * 0.08, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                className="flex-1 rounded-full bg-gradient-to-t from-blush to-lavender"
              />
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
            <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span>
            <span>Fri</span><span>Sat</span><span>Sun</span>
          </div>
        </GlassCard>
      </div>

      <motion.div
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
        className="absolute bottom-2 left-6 right-6"
      >
        <GlassCard className="flex items-center gap-3 px-4 py-3">
          <CalendarHeart className="h-5 w-5 text-primary" />
          <p className="text-[12px] text-foreground/80">
            Period predicted in <span className="font-medium">12 days</span>
          </p>
        </GlassCard>
      </motion.div>
    </div>
  );
}

function StartVisual() {
  return (
    <div className="relative mx-auto h-72 w-full">
      <div className="absolute inset-0 flex items-center justify-center">
        <motion.div
          animate={{ scale: [1, 1.05, 1], rotate: [0, 6, 0] }}
          transition={{ duration: 8, repeat: Infinity, ease: "easeInOut" }}
          className="bg-gradient-peach shadow-glow flex h-52 w-52 items-center justify-center rounded-full"
        >
          <Sun className="h-16 w-16 text-primary-foreground" strokeWidth={1.2} />
        </motion.div>
      </div>
      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute bottom-2 left-1/2 -translate-x-1/2"
      >
        <GlassCard className="px-5 py-3">
          <p className="text-center text-[12px] tracking-wide text-foreground/80">
            "Soft days ahead." ✿
          </p>
        </GlassCard>
      </motion.div>
    </div>
  );
}
