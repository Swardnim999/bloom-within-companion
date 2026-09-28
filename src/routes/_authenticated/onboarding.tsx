import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Flower2, CalendarHeart, Minus, Plus } from "lucide-react";
import { format } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { reportSaveFailure } from "@/lib/save-feedback";
import {
  CYCLE_MIN,
  CYCLE_MAX,
  CYCLE_DEFAULT,
  formatCycleLength,
  markOnboardingComplete,
  saveProfile,
} from "@/lib/profile-store";

export const Route = createFileRoute("/_authenticated/onboarding")({
  component: OnboardingFlow,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="onboarding" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Welcome in — Bloom Within" },
      {
        name: "description",
        content: "A gentle onboarding to make Bloom Within softly yours.",
      },
    ],
  }),
});

type StepKey =
  | "name"
  | "dob"
  | "lastPeriod"
  | "cycleLength"
  | "periodLength"
  | "goals"
  | "reminders";

type Answers = {
  name: string;
  dob?: Date;
  lastPeriod?: Date;
  cycleLength?: string;
  periodLength?: string;
  goals: string[];
  reminders?: "yes" | "not-now";
};

const STEPS: { key: StepKey; eyebrow: string; title: string; subtitle?: string }[] = [
  {
    key: "name",
    eyebrow: "Hello",
    title: "What should we call you?",
    subtitle: "However feels most like you.",
  },
  {
    key: "dob",
    eyebrow: "About you",
    title: "When were you born?",
    subtitle: "So Bloom can grow with you.",
  },
  {
    key: "lastPeriod",
    eyebrow: "Your cycle",
    title: "When did your last period start?",
    subtitle: "An approximate date is perfectly okay.",
  },
  {
    key: "cycleLength",
    eyebrow: "Your cycle",
    title: "How long is your cycle usually?",
    subtitle: "From the first day to the next.",
  },
  {
    key: "periodLength",
    eyebrow: "Your cycle",
    title: "How many days does your period usually last?",
  },
  {
    key: "goals",
    eyebrow: "Your intentions",
    title: "What would you like Bloom Within to help you with?",
    subtitle: "Choose anything that resonates.",
  },
  {
    key: "reminders",
    eyebrow: "One last thing",
    title: "Would you like gentle reminders?",
    subtitle: "Soft nudges, never noisy.",
  },
];

// Cycle length is selected as a specific number of days (CYCLE_MIN..CYCLE_MAX).
const PERIOD_OPTIONS = ["2–3 days", "4–5 days", "6–7 days", "8+ days"];
const GOAL_OPTIONS = [
  "Track my cycle",
  "Understand my moods",
  "Build self-care habits",
  "Journal more often",
  "Learn body patterns",
];

function OnboardingFlow() {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Answers>({ name: "", goals: [] });
  const step = STEPS[i];
  const isLast = i === STEPS.length - 1;

  const canContinue = useMemo(() => {
    switch (step.key) {
      case "name":
        return answers.name.trim().length > 0;
      case "dob":
        return !!answers.dob;
      case "lastPeriod":
        return !!answers.lastPeriod;
      case "cycleLength":
        return !!answers.cycleLength;
      case "periodLength":
        return !!answers.periodLength;
      case "goals":
        return answers.goals.length > 0;
      case "reminders":
        return !!answers.reminders;
    }
  }, [step.key, answers]);

  const next = async () => {
    if (!canContinue || saving) return;
    if (isLast) {
      setSaving(true);
      const result = await saveProfile({
        name: answers.name,
        dob: answers.dob,
        lastPeriod: answers.lastPeriod,
        cycleLength: answers.cycleLength,
        periodLength: answers.periodLength,
        goals: answers.goals,
        reminders: answers.reminders,
      });
      if (!result.ok) {
        setSaving(false);
        return;
      }
      const done = await markOnboardingComplete();
      setSaving(false);
      if (!done.ok) {
        reportSaveFailure("details", done);
        return;
      }
      navigate({ to: "/dashboard" });
    } else {
      setI((n) => n + 1);
    }
  };
  const back = () => (i === 0 ? navigate({ to: "/sign-up" }) : setI((n) => n - 1));

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-10 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-8 pb-10">
        <div className="flex items-center justify-between">
          <button
            onClick={back}
            className="glass shadow-soft inline-flex h-10 w-10 items-center justify-center rounded-full text-foreground/80"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-1.5">
            {STEPS.map((s, idx) => (
              <motion.span
                key={s.key}
                animate={{ width: idx === i ? 22 : 7, opacity: idx <= i ? 1 : 0.4 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="h-1.5 rounded-full bg-foreground/70"
              />
            ))}
          </div>
          <div className="glass shadow-soft flex h-10 w-10 items-center justify-center rounded-full">
            <Flower2 className="h-4 w-4 text-primary" />
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={step.key}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="mt-8"
          >
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-primary/80">
              {step.eyebrow}
            </p>
            <h1
              className="mt-2 font-display text-[28px] leading-[1.15] tracking-tight text-foreground"
              style={{ fontWeight: 500 }}
            >
              {step.title}
            </h1>
            {step.subtitle && (
              <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">
                {step.subtitle}
              </p>
            )}
          </motion.div>
        </AnimatePresence>

        <AnimatePresence mode="wait">
          <motion.div
            key={step.key + "-card"}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.6, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
            className="glass shadow-float mt-6 rounded-[28px] p-5"
          >
            <StepBody step={step.key} answers={answers} setAnswers={setAnswers} />
          </motion.div>
        </AnimatePresence>

        <div className="mt-auto pt-8">
          <motion.button
            onClick={next}
            disabled={!canContinue}
            whileTap={canContinue ? { scale: 0.97 } : undefined}
            className={cn(
              "bg-gradient-hero shadow-float relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-full py-4 text-[15px] font-medium text-primary-foreground transition-opacity",
              !canContinue && "opacity-50",
            )}
          >
            <span className="relative z-10">{isLast ? "Enter Bloom" : "Continue"}</span>
            <span className="relative z-10">
              {isLast ? <Check className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
            </span>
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

function StepBody({
  step,
  answers,
  setAnswers,
}: {
  step: StepKey;
  answers: Answers;
  setAnswers: React.Dispatch<React.SetStateAction<Answers>>;
}) {
  if (step === "name") {
    return (
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
          Your name
        </span>
        <input
          autoFocus
          value={answers.name}
          onChange={(e) => setAnswers((a) => ({ ...a, name: e.target.value }))}
          placeholder="e.g. Rose"
          className="w-full rounded-2xl border border-white/40 bg-white/40 px-4 py-3 text-[15px] text-foreground placeholder:text-muted-foreground/70 shadow-soft outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:border-white/10 dark:bg-white/5"
        />
      </label>
    );
  }

  if (step === "dob" || step === "lastPeriod") {
    const value = step === "dob" ? answers.dob : answers.lastPeriod;
    const setValue = (d: Date | undefined) =>
      setAnswers((a) => ({ ...a, [step === "dob" ? "dob" : "lastPeriod"]: d }));
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            className={cn(
              "flex w-full items-center justify-between rounded-2xl border border-white/40 bg-white/40 px-4 py-3.5 text-left text-[15px] shadow-soft transition focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:border-white/10 dark:bg-white/5",
              !value && "text-muted-foreground/80",
            )}
          >
            <span>{value ? format(value, "PPP") : "Pick a date"}</span>
            <CalendarHeart className="h-4 w-4 text-primary" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={value}
            onSelect={setValue}
            captionLayout={step === "dob" ? "dropdown" : "label"}
            fromYear={1940}
            toYear={new Date().getFullYear()}
            disabled={(d) => d > new Date()}
            initialFocus
            className={cn("p-3 pointer-events-auto")}
          />
        </PopoverContent>
      </Popover>
    );
  }

  if (step === "cycleLength") {
    const parseDays = (s?: string) => {
      if (!s) return CYCLE_DEFAULT;
      const m = s.match(/\d+/);
      if (m) {
        const n = parseInt(m[0], 10);
        if (!isNaN(n)) return Math.min(CYCLE_MAX, Math.max(CYCLE_MIN, n));
      }
      return CYCLE_DEFAULT;
    };
    const days = parseDays(answers.cycleLength);
    const set = (n: number) => {
      const clamped = Math.min(CYCLE_MAX, Math.max(CYCLE_MIN, n));
      setAnswers((a) => ({ ...a, cycleLength: formatCycleLength(clamped) }));
    };
    const pct = (days - CYCLE_MIN) / (CYCLE_MAX - CYCLE_MIN);
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/40 bg-white/40 px-3 py-4 shadow-soft dark:border-white/10 dark:bg-white/5">
          <button
            type="button"
            onClick={() => set(days - 1)}
            disabled={days <= CYCLE_MIN}
            aria-label="Fewer days"
            className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft transition disabled:opacity-40"
          >
            <Minus className="h-4 w-4 text-petal" strokeWidth={1.7} />
          </button>
          <div className="flex flex-1 flex-col items-center">
            <span className="font-display text-3xl font-medium leading-none">
              <span className="bg-gradient-to-r from-petal to-lavender bg-clip-text text-transparent">
                {days}
              </span>
            </span>
            <span className="mt-1 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              days
            </span>
          </div>
          <button
            type="button"
            onClick={() => set(days + 1)}
            disabled={days >= CYCLE_MAX}
            aria-label="More days"
            className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft transition disabled:opacity-40"
          >
            <Plus className="h-4 w-4 text-petal" strokeWidth={1.7} />
          </button>
        </div>
        <input
          type="range"
          min={CYCLE_MIN}
          max={CYCLE_MAX}
          value={days}
          onChange={(e) => set(parseInt(e.target.value, 10))}
          aria-label="Cycle length in days"
          className="w-full accent-primary"
          style={{
            background: `linear-gradient(to right, hsl(var(--primary) / 0.6) 0%, hsl(var(--primary) / 0.6) ${pct * 100}%, hsl(var(--muted)) ${pct * 100}%, hsl(var(--muted)) 100%)`,
          }}
        />
        <div className="flex justify-between text-[10px] text-muted-foreground">
          <span>{CYCLE_MIN} days</span>
          <span>{CYCLE_MAX} days</span>
        </div>
      </div>
    );
  }

  if (step === "periodLength") {
    const options = PERIOD_OPTIONS;
    const value = answers.periodLength;
    return (
      <div className="flex flex-col gap-2.5">
        {options.map((opt) => {
          const selected = value === opt;
          return (
            <button
              key={opt}
              onClick={() => setAnswers((a) => ({ ...a, periodLength: opt }))}
              className={cn(
                "flex items-center justify-between rounded-2xl px-4 py-3.5 text-left text-[14px] transition",
                selected
                  ? "bg-gradient-hero text-primary-foreground shadow-soft"
                  : "border border-white/40 bg-white/40 text-foreground/85 dark:border-white/10 dark:bg-white/5",
              )}
            >
              <span>{opt}</span>
              {selected && <Check className="h-4 w-4" />}
            </button>
          );
        })}
      </div>
    );
  }

  if (step === "goals") {
    return (
      <div className="flex flex-col gap-2.5">
        {GOAL_OPTIONS.map((opt) => {
          const selected = answers.goals.includes(opt);
          return (
            <button
              key={opt}
              onClick={() =>
                setAnswers((a) => ({
                  ...a,
                  goals: selected ? a.goals.filter((g) => g !== opt) : [...a.goals, opt],
                }))
              }
              className={cn(
                "flex items-center justify-between rounded-2xl px-4 py-3.5 text-left text-[14px] transition",
                selected
                  ? "bg-gradient-hero text-primary-foreground shadow-soft"
                  : "border border-white/40 bg-white/40 text-foreground/85 dark:border-white/10 dark:bg-white/5",
              )}
            >
              <span>{opt}</span>
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full border",
                  selected ? "border-white/60 bg-white/20" : "border-foreground/20",
                )}
              >
                {selected && <Check className="h-3 w-3" />}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (step === "reminders") {
    const opts: { v: "yes" | "not-now"; label: string; hint: string }[] = [
      { v: "yes", label: "Yes, gently", hint: "Soft daily check-ins." },
      { v: "not-now", label: "Not now", hint: "You can change this anytime." },
    ];
    return (
      <div className="flex flex-col gap-2.5">
        {opts.map((o) => {
          const selected = answers.reminders === o.v;
          return (
            <button
              key={o.v}
              onClick={() => setAnswers((a) => ({ ...a, reminders: o.v }))}
              className={cn(
                "flex items-center justify-between rounded-2xl px-4 py-3.5 text-left transition",
                selected
                  ? "bg-gradient-hero text-primary-foreground shadow-soft"
                  : "border border-white/40 bg-white/40 text-foreground/85 dark:border-white/10 dark:bg-white/5",
              )}
            >
              <div>
                <p className="text-[14px] font-medium">{o.label}</p>
                <p
                  className={cn(
                    "mt-0.5 text-[12px]",
                    selected ? "text-primary-foreground/80" : "text-muted-foreground",
                  )}
                >
                  {o.hint}
                </p>
              </div>
              {selected && <Check className="h-4 w-4" />}
            </button>
          );
        })}
      </div>
    );
  }

  return null;
}
