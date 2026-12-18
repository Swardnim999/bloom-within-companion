import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarHeart,
  Check,
  Minus,
  Plus,
} from "lucide-react";
import { format } from "date-fns";
import { SignatureBloom } from "@/components/motion/SignatureBloom";
import { Calendar } from "@/components/ui/calendar";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ORGANIC_EASE, useBloomReducedMotion } from "@/lib/motion/bloom-motion";
import { cn } from "@/lib/utils";
import { reportSaveFailure } from "@/lib/save-feedback";
import {
  clearOnboardingDraft,
  loadOnboardingDraft,
  resolveAuthenticatedOnboardingEntry,
  saveOnboardingDraft,
} from "@/lib/onboarding-draft";
import {
  ONBOARDING_STEPS,
  canContinueOnboardingStep,
  getNextOnboardingStepIndex,
  getPrevOnboardingStepIndex,
  type OnboardingStepKey,
  type OnboardingAnswers,
} from "@/lib/onboarding-steps";
import {
  CYCLE_MIN,
  CYCLE_MAX,
  CYCLE_DEFAULT,
  GOAL_OPTIONS,
  PERIOD_OPTIONS,
  formatCycleLength,
  hydrateProfileFromCloud,
  isOnboardingComplete,
  markOnboardingComplete,
  saveProfile,
} from "@/lib/profile-store";
import { getCachedUserId, getSessionState } from "@/lib/session";

export const Route = createFileRoute("/_authenticated/onboarding")({
  component: OnboardingFlow,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="onboarding" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Make it yours · Bloom Within" },
      {
        name: "description",
        content: "A few soft questions so Bloom Within feels shaped around your rhythm.",
      },
    ],
  }),
});

type Answers = OnboardingAnswers;
type StepKey = OnboardingStepKey;

const STEPS = ONBOARDING_STEPS;

const CYCLE_CONTEXT_NOTE: Partial<Record<StepKey, string>> = {
  lastPeriod: "Seeds your estimated cycle calendar — never shown to others.",
  cycleLength: "Used for cycle window estimates; adjust anytime in Profile or Cycle.",
  periodLength: "Shapes expected period spans — estimates, not medical predictions.",
};

export function OnboardingFlow() {
  const navigate = useNavigate();
  const reducedMotion = useBloomReducedMotion();

  const initialUid = getCachedUserId();
  const initialDraft = initialUid ? loadOnboardingDraft(initialUid) : null;

  const [entryReady, setEntryReady] = useState(() => !isOnboardingComplete());
  const [sessionUserId, setSessionUserId] = useState<string | null>(initialUid);
  const [i, setI] = useState(() => initialDraft?.stepIndex ?? 0);
  const [answers, setAnswers] = useState<Answers>(
    () => initialDraft?.answers ?? { name: "", goals: [] },
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const initializeOnboarding = async () => {
      const localDone = isOnboardingComplete();
      if (resolveAuthenticatedOnboardingEntry({ localOnboardingComplete: localDone }) === "redirect_dashboard") {
        void navigate({ to: "/dashboard", replace: true });
        return;
      }

      const session = await getSessionState();
      if (!active) return;

      const userId = session.status === "authenticated" ? session.userId : null;
      setSessionUserId(userId);

      if (userId) {
        const hydration = await hydrateProfileFromCloud();
        if (!active) return;
        const entryAction = resolveAuthenticatedOnboardingEntry({
          localOnboardingComplete: isOnboardingComplete(),
          hydrationStatus: hydration.status,
          cloudOnboardingComplete: hydration.onboardingComplete,
        });
        if (entryAction === "redirect_dashboard") {
          void navigate({ to: "/dashboard", replace: true });
          return;
        }
      }

      const restored = loadOnboardingDraft(userId);
      if (restored && active) {
        setAnswers(restored.answers);
        setI(restored.stepIndex);
      }
      if (active) {
        setEntryReady(true);
      }
    };

    void initializeOnboarding();
    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    if (!entryReady) return;
    saveOnboardingDraft(sessionUserId, { stepIndex: i, answers });
  }, [answers, entryReady, i, sessionUserId]);

  const step = STEPS[i] ?? STEPS[0];
  const progressPct = Math.round(((i + 1) / STEPS.length) * 100);
  const cycleContextNote = CYCLE_CONTEXT_NOTE[step.key];

  const canContinue = useMemo(
    () => canContinueOnboardingStep(step.key, answers),
    [step.key, answers],
  );

  const next = async () => {
    if (!canContinue || saving) return;
    setSaveError(null);
    const nextIdx = getNextOnboardingStepIndex(i);
    if (nextIdx === null) {
      setSaving(true);
      try {
        const saved = await saveProfile({
          name: answers.name.trim(),
          dob: answers.dob,
          lastPeriod: answers.lastPeriod,
          cycleLength: answers.cycleLength,
          periodLength: answers.periodLength,
          goals: answers.goals,
          reminders: "not-now",
        });
        if (!saved.ok) {
          reportSaveFailure("profile", saved);
          setSaveError("We couldn't save your answers just yet. Your progress is kept safely here.");
          return;
        }
        const done = await markOnboardingComplete();
        if (!done.ok) {
          reportSaveFailure("onboarding", done);
          setSaveError("We couldn't finish setup just yet. Please try once more.");
          return;
        }
        clearOnboardingDraft(sessionUserId);
        void navigate({ to: "/dashboard", replace: true });
      } finally {
        setSaving(false);
      }
      return;
    }
    setI(nextIdx);
  };

  const back = () => {
    const prevIdx = getPrevOnboardingStepIndex(i);
    if (prevIdx !== null && prevIdx >= 0) {
      setSaveError(null);
      setI(prevIdx);
    }
  };

  if (!entryReady) {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-background px-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <SignatureBloom size={68} reducedMotion={reducedMotion} />
          <p className="text-[12px] tracking-wide text-muted-foreground">
            Preparing your space...
          </p>
        </div>
      </div>
    );
  }

  const isFirst = i === 0;
  const isLast = i === STEPS.length - 1;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-background">
      {/* Ambient glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-20 h-72 w-72 rounded-full bg-blush/50 blur-3xl dark:bg-blush/35"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/50 blur-3xl dark:bg-lavender/35"
      />

      <main className="relative mx-auto flex min-h-screen max-w-md flex-col px-6 pt-8 pb-[calc(2rem+env(safe-area-inset-bottom))]">
        {/* Top bar: Back / Intro link + Bloom mark + Progress */}
        <header className="flex items-center justify-between gap-3">
          {!isFirst ? (
            <button
              type="button"
              onClick={back}
              aria-label="Go to previous question"
              className="glass shadow-soft flex h-10 w-10 items-center justify-center rounded-full text-foreground transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <Link
              to="/"
              search={{ tour: "1" }}
              className="glass shadow-soft inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
            >
              <BookOpen className="h-3.5 w-3.5 text-primary" />
              <span>Booklet</span>
            </Link>
          )}

          <div className="flex items-center gap-2">
            <SignatureBloom size={34} reducedMotion={reducedMotion} />
            <div className="flex items-center gap-1">
              {STEPS.map((s, idx) => (
                <span
                  key={s.key}
                  className={cn(
                    "h-1.5 rounded-full transition-all",
                    idx === i
                      ? "w-5 bg-primary"
                      : idx < i
                        ? "w-2 bg-primary/45"
                        : "w-2 bg-foreground/15",
                  )}
                />
              ))}
            </div>
          </div>

          <span className="min-w-[2.5rem] text-right text-[11px] font-medium tracking-wider text-muted-foreground">
            {i + 1}/{STEPS.length}
          </span>
        </header>

        <div
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Personalization progress"
          className="mt-4 h-1 w-full overflow-hidden rounded-full bg-foreground/10"
        >
          <div
            className="bg-gradient-hero h-full rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <motion.div
          key={step.key}
          initial={reducedMotion ? false : { opacity: 0.72, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            reducedMotion ? { duration: 0 } : { duration: 0.26, ease: ORGANIC_EASE }
          }
          className="mt-7 flex flex-1 flex-col"
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-primary/85">
            Personalize · Step {i + 1} of {STEPS.length}
          </p>
          <h1
            className="mt-2 font-display text-[28px] leading-[1.15] text-foreground sm:text-[30px]"
            style={{ fontWeight: 500 }}
          >
            {step.title}
          </h1>
          <p className="mt-2 text-[14px] text-muted-foreground">{step.subtitle}</p>
          {cycleContextNote && (
            <p className="mt-2 text-[11px] italic text-muted-foreground/85">
              {cycleContextNote}
            </p>
          )}

          <div className="mt-6">
            <StepBody
              step={step.key}
              answers={answers}
              setAnswers={setAnswers}
              onEnterSubmit={() => {
                if (canContinue && !saving) void next();
              }}
            />
          </div>

          {saveError && (
            <div className="mt-5">
              <InlineAlert variant="error" title="Could not save yet" description={saveError} />
            </div>
          )}
        </motion.div>

        {/* Bottom CTA */}
        <div className="mt-auto pt-6">
          <button
            type="button"
            disabled={!canContinue || saving}
            onClick={() => void next()}
            className={cn(
              "relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-full py-4 text-[15px] font-medium transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 focus-visible:ring-offset-2",
              canContinue
                ? "bg-gradient-hero shadow-float text-primary-foreground"
                : "bg-foreground/10 text-foreground/40 cursor-not-allowed",
            )}
          >
            <span>{saving ? "Saving your space..." : isLast ? "Enter Bloom Within" : "Continue"}</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </main>
    </div>
  );
}

function StepBody({
  step,
  answers,
  setAnswers,
  onEnterSubmit,
}: {
  step: StepKey;
  answers: Answers;
  setAnswers: React.Dispatch<React.SetStateAction<Answers>>;
  onEnterSubmit: () => void;
}) {
  if (step === "name") {
    return (
      <div className="glass shadow-soft rounded-3xl px-5 py-4">
        <label htmlFor="onboarding-name" className="sr-only">
          Your preferred name
        </label>
        <input
          id="onboarding-name"
          type="text"
          value={answers.name}
          onChange={(e) => setAnswers((a) => ({ ...a, name: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onEnterSubmit();
            }
          }}
          placeholder="Your first name or nickname"
          autoFocus
          className="w-full bg-transparent text-[17px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
        />
      </div>
    );
  }

  if (step === "dob") {
    return (
      <div className="space-y-3">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Select date of birth"
              className="glass shadow-soft flex w-full items-center justify-between rounded-3xl px-5 py-4 text-left text-[15px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
            >
              <span>{answers.dob ? format(answers.dob, "PPP") : "Choose your birthday"}</span>
              <CalendarHeart className="h-4 w-4 text-primary" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={answers.dob}
              defaultMonth={answers.dob ?? new Date(1998, 0, 1)}
              onSelect={(d) => setAnswers((a) => ({ ...a, dob: d }))}
              captionLayout="dropdown"
              fromYear={1940}
              toYear={new Date().getFullYear()}
              disabled={(d) => d > new Date()}
              initialFocus
            />
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  if (step === "lastPeriod") {
    return (
      <div className="space-y-3">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Select first day of last period"
              className="glass shadow-soft flex w-full items-center justify-between rounded-3xl px-5 py-4 text-left text-[15px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
            >
              <span>
                {answers.lastPeriod ? format(answers.lastPeriod, "PPP") : "Pick a recent start date"}
              </span>
              <CalendarHeart className="h-4 w-4 text-primary" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={answers.lastPeriod}
              defaultMonth={answers.lastPeriod ?? new Date()}
              onSelect={(d) => setAnswers((a) => ({ ...a, lastPeriod: d }))}
              captionLayout="label"
              disabled={(d) => d > new Date()}
              initialFocus
            />
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  if (step === "cycleLength") {
    const parseDays = (s?: string): number => {
      if (!s) return CYCLE_DEFAULT;
      const m = s.match(/\d+/);
      if (!m) return CYCLE_DEFAULT;
      const n = parseInt(m[0], 10);
      if (!Number.isNaN(n)) return Math.min(CYCLE_MAX, Math.max(CYCLE_MIN, n));
      return CYCLE_DEFAULT;
    };
    const days = parseDays(answers.cycleLength);
    const setDays = (n: number) => {
      const clamped = Math.min(CYCLE_MAX, Math.max(CYCLE_MIN, n));
      setAnswers((a) => ({ ...a, cycleLength: formatCycleLength(clamped) }));
    };
    const pct = (days - CYCLE_MIN) / (CYCLE_MAX - CYCLE_MIN);

    return (
      <div className="glass shadow-soft rounded-3xl px-5 py-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setDays(days - 1)}
            disabled={days <= CYCLE_MIN}
            aria-label="Decrease cycle length by 1 day"
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
              days <= CYCLE_MIN
                ? "border-white/20 text-muted-foreground/40 cursor-not-allowed"
                : "border-white/40 bg-white/40 text-foreground hover:bg-white/60 dark:border-white/15 dark:bg-white/5",
            )}
          >
            <Minus className="h-4 w-4" />
          </button>

          <div className="text-center">
            <div className="font-display text-3xl text-foreground" style={{ fontWeight: 500 }}>
              {days} days
            </div>
            <div className="text-[11px] text-muted-foreground">Typical range is 21–35 days</div>
          </div>

          <button
            type="button"
            onClick={() => setDays(days + 1)}
            disabled={days >= CYCLE_MAX}
            aria-label="Increase cycle length by 1 day"
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
              days >= CYCLE_MAX
                ? "border-white/20 text-muted-foreground/40 cursor-not-allowed"
                : "border-white/40 bg-white/40 text-foreground hover:bg-white/60 dark:border-white/15 dark:bg-white/5",
            )}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5">
          <input
            type="range"
            min={CYCLE_MIN}
            max={CYCLE_MAX}
            step={1}
            value={days}
            aria-label="Cycle length in days"
            onChange={(e) => setDays(parseInt(e.target.value, 10))}
            className="h-2 w-full cursor-pointer appearance-none rounded-full bg-white/30 accent-primary dark:bg-white/10"
            style={{
              background: `linear-gradient(to right, oklch(0.75 0.14 350) ${pct * 100}%, oklch(0.7 0.03 330 / 0.25) ${pct * 100}%)`,
            }}
          />
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
          <span>{CYCLE_MIN} days</span>
          <span>{CYCLE_MAX} days</span>
        </div>
      </div>
    );
  }

  if (step === "periodLength") {
    const value = answers.periodLength;
    return (
      <div className="flex flex-col gap-2.5">
        {PERIOD_OPTIONS.map((opt) => {
          const selected = value === opt;
          return (
            <button
              key={opt}
              type="button"
              aria-pressed={selected}
              onClick={() => setAnswers((a) => ({ ...a, periodLength: opt }))}
              className={cn(
                "flex items-center justify-between rounded-2xl px-4 py-3.5 text-left text-[14px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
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
              type="button"
              aria-pressed={selected}
              onClick={() =>
                setAnswers((a) => ({
                  ...a,
                  goals: selected ? a.goals.filter((g) => g !== opt) : [...a.goals, opt],
                }))
              }
              className={cn(
                "flex items-center justify-between rounded-2xl px-4 py-3.5 text-left text-[14px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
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

  return null;
}
