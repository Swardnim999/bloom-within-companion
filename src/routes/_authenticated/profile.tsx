import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { ChevronLeft, Check, CalendarHeart, Flower2, Heart, Sparkles } from "lucide-react";
import { format } from "date-fns";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  CYCLE_MIN,
  CYCLE_MAX,
  CYCLE_DEFAULT,
  derive,
  formatCycleLength,
  GOAL_OPTIONS,
  PERIOD_OPTIONS,
  readProfile,
  saveProfile,
  type Profile,
} from "@/lib/profile-store";
import {
  getRecordedOnPeriodFor,
  persistRecordedOnPeriodFor,
  todayKey,
} from "@/lib/daily-log-store";
import {
  isCycleStartCorrectionCandidate,
  isSameCalendarDate,
  scanCycleStartOverrides,
} from "@/lib/cycle-day-sheet";
import { Minus, Plus } from "lucide-react";

export const Route = createFileRoute("/_authenticated/profile")({
  component: ProfileScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="profile" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — your profile" },
      {
        name: "description",
        content: "View and gently update the details that make Bloom Within yours.",
      },
    ],
  }),
});

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: 0.05 * i, duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

function ProfileScreen() {
  const navigate = useNavigate();
  const [form, setForm] = useState<Profile>({ name: "", goals: [] });
  const [initialLastPeriod, setInitialLastPeriod] = useState<Date | null>(null);
  const [startIntention, setStartIntention] = useState<"correct" | "new_cycle">("new_cycle");
  const [clearPreviousStart, setClearPreviousStart] = useState(false);
  const [selectedNegativeKeys, setSelectedNegativeKeys] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const initial = readProfile();
    setForm(initial);
    setInitialLastPeriod(initial.lastPeriod ?? null);
  }, []);

  const hasLastPeriodChanged = Boolean(
    initialLastPeriod &&
    form.lastPeriod &&
    !isSameCalendarDate(initialLastPeriod, form.lastPeriod),
  );
  const parsedCycleLength = Number(form.cycleLength) || CYCLE_DEFAULT;
  const suggestedCorrection = Boolean(
    hasLastPeriodChanged &&
    initialLastPeriod &&
    form.lastPeriod &&
    isCycleStartCorrectionCandidate(initialLastPeriod, form.lastPeriod, parsedCycleLength),
  );
  const overrideScan =
    hasLastPeriodChanged && form.lastPeriod
      ? scanCycleStartOverrides({
          targetDate: form.lastPeriod,
          periodLengthDays: derive(form).periodLengthDays,
          previousLastPeriod: initialLastPeriod,
        })
      : null;

  useEffect(() => {
    if (!hasLastPeriodChanged) {
      setClearPreviousStart(false);
      setSelectedNegativeKeys([]);
      return;
    }
    const nextIntention = suggestedCorrection ? "correct" : "new_cycle";
    setStartIntention(nextIntention);
    setClearPreviousStart(Boolean(nextIntention === "correct" && overrideScan?.previousStartKey));
    setSelectedNegativeKeys([]);
  }, [hasLastPeriodChanged, suggestedCorrection, form.lastPeriod?.getTime()]);

  const update = <K extends keyof Profile>(key: K, value: Profile[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const toggleGoal = (goal: string) =>
    setForm((f) => ({
      ...f,
      goals: f.goals.includes(goal) ? f.goals.filter((g) => g !== goal) : [...f.goals, goal],
    }));

  const onSave = async () => {
    if (saving) return;
    setSaving(true);
    const result = await saveProfile(form, { rollbackOnFailure: true });
    if (!result.ok) {
      setSaving(false);
      return;
    }
    if (form.lastPeriod) {
      const startKey = todayKey(form.lastPeriod);
      if (getRecordedOnPeriodFor(startKey) !== true) {
        await persistRecordedOnPeriodFor(startKey, true, { emitAmbient: false });
      }
    }
    if (
      startIntention === "correct" &&
      clearPreviousStart &&
      overrideScan?.previousStartKey
    ) {
      await persistRecordedOnPeriodFor(overrideScan.previousStartKey, null, {
        emitAmbient: false,
      });
    }
    for (const key of selectedNegativeKeys) {
      await persistRecordedOnPeriodFor(key, null, { emitAmbient: false });
    }
    setSaving(false);
    setSaved(true);
    setTimeout(() => navigate({ to: "/me" }), 650);
  };

  return (
    <div className="relative min-h-screen overflow-hidden pb-24">
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-60 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-14">
        <motion.div
          variants={fadeUp}
          initial="hidden"
          animate="show"
          className="flex items-center justify-between"
        >
          <Link
            to="/me"
            className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft"
            aria-label="Back to Me"
          >
            <ChevronLeft className="h-4 w-4 text-petal" strokeWidth={1.6} />
          </Link>
          <div className="text-center">
            <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
              Held with care
            </p>
            <h1 className="mt-1 font-display text-xl font-medium leading-tight">
              <span className="bloom-heading-gradient">
                Your profile
              </span>
            </h1>
          </div>
          <div className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft">
            <Flower2 className="h-4 w-4 text-petal" strokeWidth={1.6} />
          </div>
        </motion.div>

        <motion.p
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="mt-5 text-center text-[12px] italic leading-snug text-muted-foreground"
        >
          A few soft details — change anything, anytime.
        </motion.p>

        {/* Name */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={2}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <SectionLabel icon={<Heart className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />}>
            Your name
          </SectionLabel>
          <input
            value={form.name}
            onChange={(e) => update("name", e.target.value)}
            placeholder="e.g. Rose"
            className="mt-3 w-full rounded-2xl border border-white/40 bg-white/40 px-4 py-3 text-[15px] text-foreground placeholder:text-muted-foreground/70 shadow-soft outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:border-white/10 dark:bg-white/5"
          />
        </motion.section>

        {/* Dates */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={3}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <SectionLabel
            icon={<CalendarHeart className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />}
          >
            Dates that matter
          </SectionLabel>
          <div className="mt-3 space-y-3">
            <DateField
              label="Date of birth"
              value={form.dob}
              onChange={(d) => update("dob", d)}
              dropdown
            />
            <DateField
              label="Last period start"
              value={form.lastPeriod}
              onChange={(d) => update("lastPeriod", d)}
            />
            {hasLastPeriodChanged && initialLastPeriod && (
              <div className="space-y-2.5 rounded-2xl border border-border/50 bg-white/40 p-3 text-[12px] dark:border-white/10 dark:bg-white/5">
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-white/50 p-1 dark:bg-white/5">
                  <button
                    type="button"
                    onClick={() => {
                      setStartIntention("correct");
                      setClearPreviousStart(Boolean(overrideScan?.previousStartKey));
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      startIntention === "correct"
                        ? "bg-gradient-to-br from-petal to-primary text-primary-foreground shadow-soft"
                        : "text-foreground/75"
                    }`}
                  >
                    Correct {format(initialLastPeriod, "MMM d")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartIntention("new_cycle");
                      setClearPreviousStart(false);
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      startIntention === "new_cycle"
                        ? "bg-gradient-to-br from-petal to-primary text-primary-foreground shadow-soft"
                        : "text-foreground/75"
                    }`}
                  >
                    Start new cycle
                  </button>
                </div>
                {startIntention === "correct" && overrideScan?.previousStartKey && (
                  <label className="flex cursor-pointer items-start gap-2.5 leading-snug text-foreground/80">
                    <input
                      type="checkbox"
                      checked={clearPreviousStart}
                      onChange={(e) => setClearPreviousStart(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                    />
                    <span>
                      Clear the previous cycle-start mark on {format(initialLastPeriod, "MMM d")}
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        Uncheck if {format(initialLastPeriod, "MMM d")} had independent bleeding.
                      </span>
                    </span>
                  </label>
                )}
                {overrideScan && overrideScan.conflictingNegativeOverrides.length > 0 && (
                  <div className="space-y-1.5 border-t border-border/30 pt-2">
                    <p className="text-[11px] font-medium text-foreground/85">
                      Conflicting &ldquo;Not today&rdquo; overrides in new window:
                    </p>
                    {overrideScan.conflictingNegativeOverrides.map((item) => {
                      const checked = selectedNegativeKeys.includes(item.dateKey);
                      return (
                        <label
                          key={item.dateKey}
                          className="flex cursor-pointer items-center gap-2 text-[11.5px] text-foreground/80"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedNegativeKeys((prev) =>
                                e.target.checked
                                  ? [...prev, item.dateKey]
                                  : prev.filter((k) => k !== item.dateKey),
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-border accent-primary"
                          />
                          <span>Clear &ldquo;Not today&rdquo; on {format(item.date, "MMM d")}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </motion.section>

        {/* Cycle length */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <SectionLabel icon={<Sparkles className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />}>
            Cycle length
          </SectionLabel>
          <CycleDayPicker value={form.cycleLength} onChange={(v) => update("cycleLength", v)} />
        </motion.section>

        {/* Period length */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <SectionLabel icon={<Sparkles className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />}>
            Period length
          </SectionLabel>
          <ChipGroup
            options={PERIOD_OPTIONS}
            value={form.periodLength}
            onChange={(v) => update("periodLength", v)}
          />
        </motion.section>

        {/* Goals */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={6}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <SectionLabel icon={<Heart className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />}>
            Wellness goals
          </SectionLabel>
          <p className="mt-1 text-[11px] italic text-muted-foreground">
            Choose anything that resonates today.
          </p>
          <div className="mt-3 flex flex-col gap-2.5">
            {GOAL_OPTIONS.map((opt) => {
              const selected = form.goals.includes(opt);
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => toggleGoal(opt)}
                  className={cn(
                    "flex items-center justify-between rounded-2xl px-4 py-3 text-left text-[14px] transition",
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
        </motion.section>

        {/* Save */}
        <motion.div variants={fadeUp} initial="hidden" animate="show" custom={7} className="mt-6">
          <motion.button
            type="button"
            onClick={onSave}
            whileTap={{ scale: 0.97 }}
            className="bg-gradient-hero shadow-float relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-full py-4 text-[15px] font-medium text-primary-foreground"
          >
            <span className="relative z-10">
              {saved ? "Saved, gently" : saving ? "Saving…" : "Save changes"}
            </span>
            <span className="relative z-10">
              <Check className="h-4 w-4" />
            </span>
            <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_0%,oklch(1_0_0/0.25),transparent_60%)]" />
          </motion.button>
          <p className="mt-3 text-center text-[11px] italic text-muted-foreground">
            Your details stay tucked safely on this device.
          </p>
        </motion.div>
      </main>
    </div>
  );
}

function SectionLabel({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-muted-foreground">
      {icon}
      <span className="text-[11px] uppercase tracking-wider">{children}</span>
    </div>
  );
}

function DateField({
  label,
  value,
  onChange,
  dropdown,
}: {
  label: string;
  value: Date | undefined;
  onChange: (d: Date | undefined) => void;
  dropdown?: boolean;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </p>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              "flex w-full items-center justify-between rounded-2xl border border-white/40 bg-white/40 px-4 py-3 text-left text-[14px] shadow-soft transition focus:border-primary/40 focus:ring-2 focus:ring-primary/20 dark:border-white/10 dark:bg-white/5",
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
            onSelect={onChange}
            captionLayout={dropdown ? "dropdown" : "label"}
            fromYear={1940}
            toYear={new Date().getFullYear()}
            disabled={(d) => d > new Date()}
            initialFocus
            className={cn("p-3 pointer-events-auto")}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ChipGroup({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {options.map((opt) => {
        const selected = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            className={cn(
              "rounded-full px-4 py-2 text-[12px] font-medium transition",
              selected
                ? "bg-gradient-hero text-primary-foreground shadow-soft"
                : "border border-white/40 bg-white/40 text-foreground/85 dark:border-white/10 dark:bg-white/5",
            )}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function parseDays(s: string | undefined): number {
  if (!s) return CYCLE_DEFAULT;
  const m = s.match(/\d+/);
  if (m) {
    const n = parseInt(m[0], 10);
    if (!isNaN(n)) return Math.min(CYCLE_MAX, Math.max(CYCLE_MIN, n));
  }
  return CYCLE_DEFAULT;
}

function CycleDayPicker({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  const days = parseDays(value);
  const set = (n: number) => {
    const clamped = Math.min(CYCLE_MAX, Math.max(CYCLE_MIN, n));
    onChange(formatCycleLength(clamped));
  };
  const pct = (days - CYCLE_MIN) / (CYCLE_MAX - CYCLE_MIN);
  return (
    <div className="mt-3">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/40 bg-white/40 px-3 py-3 shadow-soft dark:border-white/10 dark:bg-white/5">
        <button
          type="button"
          onClick={() => set(days - 1)}
          disabled={days <= CYCLE_MIN}
          aria-label="Fewer days"
          className="glass flex h-9 w-9 items-center justify-center rounded-full shadow-soft transition disabled:opacity-40"
        >
          <Minus className="h-4 w-4 text-petal" strokeWidth={1.7} />
        </button>
        <div className="flex flex-1 flex-col items-center">
          <span className="font-display text-2xl font-medium leading-none">
            <span className="bloom-heading-gradient">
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
          className="glass flex h-9 w-9 items-center justify-center rounded-full shadow-soft transition disabled:opacity-40"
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
        className="mt-3 w-full accent-primary"
        style={{
          background: `linear-gradient(to right, hsl(var(--primary) / 0.6) 0%, hsl(var(--primary) / 0.6) ${pct * 100}%, hsl(var(--muted)) ${pct * 100}%, hsl(var(--muted)) 100%)`,
        }}
      />
      <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <span>{CYCLE_MIN}</span>
        <span>{CYCLE_MAX}</span>
      </div>
    </div>
  );
}
