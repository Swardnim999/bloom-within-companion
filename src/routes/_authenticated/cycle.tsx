import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { BottomNav } from "@/components/bottom-nav";
import { useAuthenticatedNav } from "@/components/navigation/AuthenticatedNavContext";
import {
  EmotionalPulseIcon,
  EmotionalPulseRipple,
  useMoodSelectionPulse,
} from "@/components/motion/EmotionalPulse";
import {
  AffirmationLightWash,
  AffirmationQuoteText,
  AffirmationRefreshButton,
  useAffirmationReveal,
} from "@/components/motion/AffirmationReveal";
import {
  EMOTIONAL_PULSE_TIMING,
  ORGANIC_EASE,
  organicFadeUp,
} from "@/lib/motion/bloom-motion";
import { CompanionEntryButton } from "@/components/companion-entry-button";
import { AnimatePresence, motion } from "motion/react";
import {
  Sun,
  Sparkles,
  Flower2,
  Droplet,
  Heart,
  Home,
  CalendarDays,
  BookHeart,
  User,
  ChevronLeft,
  ChevronRight,
  Leaf,
  Wind,
  Zap,
  Cloud,
  Smile,
  Moon,
  CloudRain,
  Frown,
  X,
  NotebookPen,
  Check,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTodayMood, setMoodFor, labelToMood, moodToLabel, todayKey } from "@/lib/mood-store";
import { useTodaySymptoms, setSymptomsFor, getSymptomsFor } from "@/lib/symptoms-store";
import { SYMPTOM_GROUPS } from "@/lib/symptom-catalog";
import { useProfile, saveProfile, readProfile } from "@/lib/profile-store";
import {
  kindFor as sharedKindFor,
  cycleDayFor as sharedCycleDayFor,
  phaseLabel as sharedPhaseLabel,
  heroFor as sharedHeroFor,
  fertileWindow as sharedFertileWindow,
  type DayKind as SharedDayKind,
} from "@/lib/cycle";
import { useAffirmation, resolveCycleAffirmationCategory } from "@/lib/affirmations";
import { buildGentleForTodayCards, type GentleCardRoute } from "@/lib/gentle-for-today";
import { useCompletedMoveSessions } from "@/lib/move";
import { getCachedUserId } from "@/lib/session";
import {
  getNotesFor,
  setNotesFor,
  getOnPeriodFor,
  setOnPeriodFor,
  syncDailyLog,
  fetchDailyLogsForMonth,
} from "@/lib/daily-log-store";
import { getMoodFor } from "@/lib/mood-store";
import { setCompanionHandoff } from "@/lib/companion/ambient-handoff";

export const Route = createFileRoute("/_authenticated/cycle")({
  component: CycleScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="cycle" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — your cycle" },
      {
        name: "description",
        content:
          "A soft, immersive view of your monthly cycle. Track ovulation, fertile windows, and gentle wellness rituals.",
      },
    ],
  }),
});

const fadeUp = organicFadeUp;

type DayKind = SharedDayKind;

type DayDraft = {
  mood: string;
  symptoms: string[];
  note: string;
  onPeriod: boolean;
};

function loadDayFromCache(dateKey: string): DayDraft | null {
  if (typeof window === "undefined") return null;
  const mood = getMoodFor(dateKey);
  const symptoms = getSymptomsFor(dateKey);
  const note = getNotesFor(dateKey);
  const onPeriod = getOnPeriodFor(dateKey);
  if (!mood && symptoms.length === 0 && !note && !onPeriod) return null;
  return { mood: moodToLabel(mood) || "", symptoms, note, onPeriod };
}

function CycleScreen() {
  const { hasPersistentNav, hasAmbientBackdrop } = useAuthenticatedNav();
  const navigate = useNavigate();
  const [mood, setMood] = useTodayMood();
  const cycleMoodPulse = useMoodSelectionPulse(mood, todayKey());
  const [todaySymptoms] = useTodaySymptoms();
  const profile = useProfile();
  const [selectedDate, setSelectedDate] = useState<number | null>(null);
  const [draft, setDraft] = useState<DayDraft | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  // Bump to re-read per-day cache after hydration / external changes.
  const [cacheTick, setCacheTick] = useState(0);
  // Pending "Start Period" confirmation for the currently-selected day.
  const [pendingPeriod, setPendingPeriod] = useState<{
    kind: "today" | "earlier" | "later" | "historical";
    selectedDate: Date;
    predictedDate: Date | null;
  } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const bump = () => setCacheTick((t) => t + 1);
    window.addEventListener("bloom-mood-change", bump);
    window.addEventListener("bloom-symptoms-change", bump);
    window.addEventListener("bloom-notes-change", bump);
    window.addEventListener("bloom-period-change", bump);
    return () => {
      window.removeEventListener("bloom-mood-change", bump);
      window.removeEventListener("bloom-symptoms-change", bump);
      window.removeEventListener("bloom-notes-change", bump);
      window.removeEventListener("bloom-period-change", bump);
    };
  }, []);

  // Cycle config derived from the onboarding profile
  const cycleDay = profile.cycleDay;
  const cycleLength = profile.cycleLengthDays;
  const periodLength = profile.periodLengthDays;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayDate = today.getDate();

  // Viewable month state (defaults to current month)
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const isViewingCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
  const modalMoodKey = draft ? labelToMood(draft.mood) : null;
  const modalContextKey =
    selectedDate !== null ? `${viewYear}-${viewMonth + 1}-${selectedDate}` : "closed";
  const modalMoodPulse = useMoodSelectionPulse(modalMoodKey, modalContextKey);

  // On-demand hydration for the visible calendar month (safe deduplication in store)
  useEffect(() => {
    void fetchDailyLogsForMonth(viewYear, viewMonth);
  }, [viewYear, viewMonth]);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay(); // 0=Sun

  const getKind = (date: number): DayKind =>
    sharedKindFor(new Date(viewYear, viewMonth, date), profile);
  const getCycleDayFor = (date: number): number =>
    sharedCycleDayFor(new Date(viewYear, viewMonth, date), profile) ?? 1;

  const monthName = new Date(viewYear, viewMonth, 1).toLocaleString("default", {
    month: "long",
  });
  const hero = sharedHeroFor(profile);
  const completedMoveSessions = useCompletedMoveSessions();
  const cachedUserId = getCachedUserId();
  const gentleCards = useMemo(
    () =>
      buildGentleForTodayCards({
        kind: hero.kind,
        hasCycleData: Boolean(profile.lastPeriod),
        profile,
        symptoms: todaySymptoms,
        mood,
        completedSessions: completedMoveSessions,
        userId: cachedUserId,
      }),
    [hero.kind, profile, todaySymptoms, mood, completedMoveSessions, cachedUserId],
  );
  const cycleAffirmationCategory = resolveCycleAffirmationCategory(
    hero.kind,
    Boolean(profile.lastPeriod),
  );
  const cycleAffirmation = useAffirmation({
    surface: "cycle",
    category: cycleAffirmationCategory,
  });
  const cycleAffirmationReveal = useAffirmationReveal({
    index: cycleAffirmation.index,
    scopeKey: `cycle:${cycleAffirmationCategory}:${todayKey()}`,
  });
  const daysToNext = Math.max(0, cycleLength - cycleDay);
  const fertile = sharedFertileWindow(profile);
  const fertileLabel = useMemo(() => {
    if (!fertile) return "—";
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    // Never show "Now" while the user is on their menstrual period.
    if (hero.kind !== "period" && t >= fertile.start && t <= fertile.end) return "Now";
    const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return `${fmt(fertile.start)} – ${fmt(fertile.end)}`;
  }, [fertile?.start.getTime(), fertile?.end.getTime(), hero.kind]);

  const ringProgress = useMemo(
    () => (profile.lastPeriod ? (cycleDay / cycleLength) * 100 : 0),
    [cycleDay, cycleLength, profile.lastPeriod],
  );

  const dateKey = (d: number) => `${viewYear}-${viewMonth + 1}-${d}`;

  const goPrevMonth = () => {
    setSelectedDate(null);
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };
  const goNextMonth = () => {
    setSelectedDate(null);
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const selectedDetail = useMemo(() => {
    if (selectedDate === null) return null;
    const kind = getKind(selectedDate);
    const cd = getCycleDayFor(selectedDate);
    const dateObj = new Date(viewYear, viewMonth, selectedDate);
    return { kind, cycleDay: cd, dateObj, phaseLabel: sharedPhaseLabel(kind, cd) };
  }, [selectedDate, viewYear, viewMonth]);

  // Is the selected date in the future (strictly after today)?
  const isFutureSelected = useMemo(() => {
    if (selectedDate === null) return false;
    const d = new Date(viewYear, viewMonth, selectedDate);
    d.setHours(0, 0, 0, 0);
    return d.getTime() > today.getTime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, viewYear, viewMonth]);

  // Initialize draft when a date is selected
  useEffect(() => {
    if (selectedDate === null || !selectedDetail) {
      setDraft(null);
      setSaved(false);
      return;
    }
    const key = dateKey(selectedDate);
    const cached = loadDayFromCache(key);
    const isToday = isViewingCurrentMonth && selectedDate === todayDate;
    const sharedLabel = isToday && mood ? moodToLabel(mood) : null;
    // Never seed with placeholder mood/symptoms/notes. Past dates use their
    // saved log (cached) or start empty; future dates always start empty.
    const empty: DayDraft = {
      mood: "",
      symptoms: [],
      note: "",
      onPeriod: selectedDetail.kind === "period",
    };
    const base = isFutureSelected ? empty : (cached ?? empty);
    // Period toggle always initializes from the shared cycle calculation so
    // opening any day reflects the current engine (user can still toggle it).
    let next: DayDraft = {
      ...base,
      onPeriod: Boolean(base.onPeriod || selectedDetail.kind === "period"),
    };
    if (!isFutureSelected && sharedLabel) next = { ...next, mood: sharedLabel };
    if (isToday) next = { ...next, symptoms: todaySymptoms };
    setDraft(next);
    setSaved(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, cacheTick, isFutureSelected]);

  // Live-sync: when editing today's sheet, propagate mood changes to shared store
  useEffect(() => {
    if (selectedDate === null || !draft) return;
    if (!isViewingCurrentMonth || selectedDate !== todayDate) return;
    const key = labelToMood(draft.mood);
    if (key !== mood) setMoodFor(todayKey(), key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.mood, selectedDate]);

  // Live-sync: when editing today's sheet, propagate symptom changes to shared store
  useEffect(() => {
    if (selectedDate === null || !draft) return;
    if (!isViewingCurrentMonth || selectedDate !== todayDate) return;
    const a = draft.symptoms;
    const b = todaySymptoms;
    const same = a.length === b.length && a.every((x) => b.includes(x));
    if (!same) setSymptomsFor(todayKey(), a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.symptoms, selectedDate]);

  const handleSave = async () => {
    if (selectedDate === null || !draft || saving) return;
    setSaving(true);
    const key = dateKey(selectedDate);
    const moodKey = labelToMood(draft.mood);
    // Persist all three facets — write locally first for snappy UI, then
    // a single upsert syncs the row to Supabase so a future login restores it.
    setMoodFor(key, moodKey, false);
    setSymptomsFor(key, draft.symptoms, false);
    setNotesFor(key, draft.note, false);
    setOnPeriodFor(key, draft.onPeriod, false);
    const result = await syncDailyLog(
      key,
      {
        mood: moodKey,
        symptoms: draft.symptoms,
        notes: draft.note,
        on_period: draft.onPeriod,
      },
      "check-in",
    );
    setSaving(false);
    // Only confirm and close once the backend has accepted the write.
    if (!result.ok) return;
    setSaved(true);
    setTimeout(() => setSelectedDate(null), 900);
  };

  /* ─── Start-Period confirmation flow ───────────────────────────────── */

  const startOfDayMs = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };

  const categorizePeriodDate = (selected: Date): "today" | "earlier" | "later" | "historical" => {
    const s = startOfDayMs(selected);
    const t = startOfDayMs(new Date());
    const yesterday = t - 86400000;
    if (s === t || s === yesterday) return "today";
    if (s < yesterday) return "historical";
    const predicted = profile.nextPeriodDate ? startOfDayMs(profile.nextPeriodDate) : t;
    return s < predicted ? "earlier" : "later";
  };

  const requestPeriodConfirm = () => {
    if (selectedDate === null) return;
    const dateObj = new Date(viewYear, viewMonth, selectedDate);
    setPendingPeriod({
      kind: categorizePeriodDate(dateObj),
      selectedDate: dateObj,
      predictedDate: profile.lastPeriod ? profile.nextPeriodDate : null,
    });
  };

  const confirmPeriodStart = async () => {
    if (!pendingPeriod || selectedDate === null || !draft) return;
    const key = dateKey(selectedDate);
    // Capture previous state for undo.
    const prev = readProfile();
    const prevOn = getOnPeriodFor(key);
    const prevLastPeriod = prev.lastPeriod;
    // Apply: mark day + move the cycle anchor to the selected date.
    setDraft({ ...draft, onPeriod: true });
    setOnPeriodFor(key, true);
    const result = await saveProfile({ ...prev, lastPeriod: pendingPeriod.selectedDate });
    setPendingPeriod(null);
    setSelectedDate(null);
    if (!result.ok) return;
    toast.success("Cycle updated successfully.", {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          setOnPeriodFor(key, prevOn);
          void saveProfile({ ...readProfile(), lastPeriod: prevLastPeriod });
          setDraft((d) => (d ? { ...d, onPeriod: prevOn } : d));
        },
      },
    });
  };

  const cancelPeriodConfirm = () => {
    setPendingPeriod(null);
  };

  const handlePeriodToggle = (next: boolean) => {
    if (!draft) return;
    // Turning off just clears the flag for that day; no dialog per spec.
    if (!next) {
      setDraft({ ...draft, onPeriod: false });
      if (selectedDate !== null) setOnPeriodFor(dateKey(selectedDate), false);
      return;
    }
    // Not today → On my period: confirm before mutating the cycle engine.
    requestPeriodConfirm();
  };

  const fmtDate = (d: Date) => d.toLocaleDateString(undefined, { month: "long", day: "numeric" });

  return (
    <div className="relative min-h-screen overflow-hidden pb-32">
      {/* ambient glows (standalone fallback when persistent backdrop is inactive) */}
      {!hasAmbientBackdrop && (
        <>
          <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
          <div className="pointer-events-none absolute top-44 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
          <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />
        </>
      )}

      <main className="relative mx-auto max-w-md px-5 pt-14">
        {/* Header */}
        <motion.div
          variants={fadeUp}
          initial="hidden"
          animate="show"
          className="flex items-center justify-between"
        >
          <Link
            to="/dashboard"
            className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft"
            aria-label="Back"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.8} />
          </Link>
          <div className="text-center">
            <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
              Your cycle
            </p>
            <h1 className="mt-1 font-display text-xl font-medium">
              {monthName} {viewYear}
            </h1>
          </div>
          <CompanionEntryButton />
        </motion.div>

        {/* Current cycle day — hero ring */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="relative mt-6 overflow-hidden rounded-[2rem] bg-gradient-hero p-6 shadow-float"
        >
          <Flower2
            className="absolute -bottom-6 -right-6 h-32 w-32 text-white/20"
            strokeWidth={1}
          />
          <div className="flex items-center gap-5">
            {/* Ring */}
            <div className="relative h-32 w-32 shrink-0">
              <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  className="stroke-foreground/15 dark:stroke-white/25"
                  strokeWidth="6"
                />
                <motion.circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  className="stroke-foreground/80 dark:stroke-white"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 52}
                  initial={{ strokeDashoffset: 2 * Math.PI * 52 }}
                  animate={{
                    strokeDashoffset: 2 * Math.PI * 52 * (1 - ringProgress / 100),
                  }}
                  transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-primary-foreground">
                <span className="text-[10px] uppercase tracking-[0.22em] opacity-80">Day</span>
                <span className="font-display text-4xl font-medium leading-none">
                  {profile.lastPeriod ? cycleDay : "—"}
                </span>
                <span className="mt-1 text-[10px] opacity-80">
                  {profile.lastPeriod ? `of ${cycleLength}` : "not yet"}
                </span>
              </div>
            </div>
            <div className="flex-1 text-primary-foreground">
              <p className="text-[10px] uppercase tracking-[0.22em] opacity-80">{hero.label}</p>
              <p className="mt-2 font-display text-lg leading-snug">{hero.title}</p>
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/45 px-3 py-1 text-[11px] backdrop-blur dark:bg-white/20">
                <Sparkles className="h-3 w-3" />
                {profile.lastPeriod
                  ? `Next period in ${daysToNext} days`
                  : "Tap a past day below to record your period"}
              </div>
              {profile.lastPeriod && (
                <div className="mt-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setCompanionHandoff({
                        source: "surface",
                        surface: "cycle",
                        phase: hero.label.replace(/ phase/i, "").trim(),
                        cycleDay,
                      });
                      navigate({ to: "/companion" });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/40 px-3 py-1 text-[11px] font-medium text-primary-foreground backdrop-blur transition hover:bg-white/60 active:scale-[0.98] focus:outline-none focus-visible:ring-1 focus-visible:ring-primary/50 dark:bg-white/15 dark:hover:bg-white/25 dark:focus-visible:ring-white/60"
                  >
                    <Flower2 className="h-3 w-3" strokeWidth={1.5} />
                    <span>Explore this phase with Bloom ✿</span>
                  </motion.button>
                </div>
              )}
            </div>
          </div>
        </motion.section>

        {/* Legend */}
        <motion.div
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={2}
          className="mt-5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground"
        >
          <Legend dotClass="bg-gradient-to-br from-petal to-primary" label="Period" />
          <Legend dotClass="bg-gradient-to-br from-lavender to-secondary" label="Fertile" />
          <Legend
            dotClass="bg-gradient-to-br from-peach to-accent ring-2 ring-white/60 dark:ring-white/20"
            label="Ovulation"
          />
          <Legend
            dotClass="border border-dashed border-primary/60 bg-transparent"
            label="Predicted"
          />
        </motion.div>

        {/* Calendar — soft living timeline */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={3}
          className="glass relative mt-4 overflow-hidden rounded-[2.25rem] p-6 shadow-soft"
        >
          {/* layered inner gradient wash */}
          <div className="pointer-events-none absolute inset-0 opacity-80 [background:radial-gradient(120%_70%_at_10%_0%,oklch(0.92_0.06_15/0.35),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.88_0.08_300/0.3),transparent_60%)] dark:[background:radial-gradient(120%_70%_at_10%_0%,oklch(0.55_0.12_15/0.22),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.5_0.14_295/0.22),transparent_60%)]" />

          <div className="relative mb-5 flex items-center justify-between">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Previous month"
              className="glass flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
            <div className="text-center">
              <p className="text-[9px] uppercase tracking-[0.32em] text-muted-foreground/80">
                Month of
              </p>
              <p className="mt-0.5 font-display text-base font-light tracking-wide">
                {monthName} {viewYear}
              </p>
            </div>
            <button
              type="button"
              onClick={goNextMonth}
              aria-label="Next month"
              className="glass flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>
          </div>

          <div className="relative grid grid-cols-7 gap-1 text-center font-display text-[10px] font-light tracking-[0.24em] text-muted-foreground/70">
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <div key={i} className="py-1.5">
                {d}
              </div>
            ))}
          </div>
          <div className="relative mt-2 grid grid-cols-7 gap-y-2">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`pad-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const date = i + 1;
              const kind = getKind(date);
              const isToday = isViewingCurrentMonth && date === todayDate;
              return (
                <DayCell
                  key={date}
                  date={date}
                  kind={kind}
                  isToday={isToday}
                  delay={i * 0.008}
                  isSelected={selectedDate === date}
                  onSelect={() => setSelectedDate(date)}
                />
              );
            })}
          </div>
        </motion.section>

        {/* Phase strip */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="glass mt-4 rounded-3xl p-4 shadow-soft"
        >
          <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Cycle insights
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <InsightTile
              icon={<Droplet className="h-3.5 w-3.5" />}
              label="Last period"
              value={`${periodLength} days`}
              tone="from-blush/70 to-petal/40"
            />
            <InsightTile
              icon={<Flower2 className="h-3.5 w-3.5" />}
              label="Fertile window"
              value={fertileLabel}
              tone="from-lavender/70 to-secondary/40"
            />
            <InsightTile
              icon={<Heart className="h-3.5 w-3.5" />}
              label="Avg cycle"
              value={`${cycleLength} d`}
              tone="from-peach/70 to-accent/40"
            />
          </div>
        </motion.section>

        {/* Mood picker */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="mt-5"
        >
          <p className="mb-3 px-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            How are you feeling today?
          </p>
          <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              {
                key: "blooming",
                label: "Blooming",
                icon: Flower2,
                tone: "from-blush/70 to-petal/50 dark:from-blush/80 dark:to-primary/55",
              },
              { key: "radiant", label: "Radiant", icon: Sun, tone: "from-peach/70 to-accent/50" },
              { key: "calm", label: "Calm", icon: Wind, tone: "from-lavender/70 to-secondary/50" },
              {
                key: "tender",
                label: "Tender",
                icon: Heart,
                tone: "from-rose-300/70 to-pink-300/50 dark:from-rose-500/75 dark:to-pink-500/65",
              },
              {
                key: "reflective",
                label: "Reflective",
                icon: Moon,
                tone: "from-indigo-300/70 to-lavender/50 dark:from-indigo-500/75 dark:to-lavender/70",
              },
              {
                key: "heavy",
                label: "Heavy",
                icon: CloudRain,
                tone: "from-slate-400/70 to-slate-500/50",
              },
              {
                key: "low",
                label: "Low",
                icon: Frown,
                tone: "from-slate-300/70 to-slate-400/50 dark:from-slate-500/75 dark:to-slate-600/65",
              },
            ].map(({ key, label, icon: Icon, tone }) => {
              const active = mood === key;
              const isPulsing = cycleMoodPulse.pulsedMoodKey === key;
              return (
                <motion.button
                  key={key}
                  type="button"
                  whileTap={cycleMoodPulse.prefersReducedMotion ? undefined : { scale: 0.94 }}
                  transition={{ duration: EMOTIONAL_PULSE_TIMING.pressDuration, ease: ORGANIC_EASE }}
                  onClick={() => {
                    const next = active ? null : key;
                    cycleMoodPulse.markMoodSelected(next);
                    setMood(next);
                  }}
                  data-emotional-mood={key}
                  aria-pressed={active}
                  className={`relative flex min-w-[68px] flex-col items-center gap-1.5 rounded-2xl border p-3 transition-all duration-300 ${active
                    ? "border-primary/25 bg-gradient-to-br shadow-float dark:border-transparent"
                    : "glass border-white/30 shadow-soft dark:border-white/10"
                    } ${active ? tone : ""}`}
                >
                  <EmotionalPulseRipple
                    active={isPulsing}
                    pulseToken={cycleMoodPulse.pulseToken}
                    prefersReducedMotion={cycleMoodPulse.prefersReducedMotion}
                    className="rounded-2xl border border-petal/70 dark:border-white/55"
                  />
                  <EmotionalPulseIcon
                    active={isPulsing}
                    pulseToken={cycleMoodPulse.pulseToken}
                    prefersReducedMotion={cycleMoodPulse.prefersReducedMotion}
                  >
                    <Icon
                      className={`h-5 w-5 transition-colors duration-300 ${active ? "text-foreground dark:text-white" : "text-muted-foreground"}`}
                      strokeWidth={active ? 1.9 : 1.6}
                    />
                  </EmotionalPulseIcon>
                  <span
                    className={`text-[10px] leading-tight transition-colors duration-300 ${active ? "font-semibold text-foreground dark:text-white" : "text-muted-foreground"}`}
                  >
                    {label}
                  </span>
                  {active && (
                    <motion.span
                      layoutId="mood-glow"
                      className="absolute inset-0 -z-0 rounded-2xl opacity-30 blur-md"
                      transition={
                        cycleMoodPulse.prefersReducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 300, damping: 25 }
                      }
                    />
                  )}
                </motion.button>
              );
            })}
          </div>
          <AnimatePresence initial={false}>
            {mood && (
              <motion.div
                key="cycle-reflection-container"
                data-emotional-reflection="cycle"
                initial={cycleMoodPulse.prefersReducedMotion ? false : { opacity: 0.72, y: 3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={cycleMoodPulse.prefersReducedMotion ? undefined : { opacity: 0, y: -2 }}
                transition={
                  cycleMoodPulse.prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: EMOTIONAL_PULSE_TIMING.reflectionDuration, ease: ORGANIC_EASE }
                }
                className="mt-2 px-1"
              >
                <motion.p
                  key={mood}
                  initial={cycleMoodPulse.prefersReducedMotion ? false : { opacity: 0.72, y: 3 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    cycleMoodPulse.prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: EMOTIONAL_PULSE_TIMING.reflectionDuration, ease: ORGANIC_EASE }
                  }
                  className="min-h-[1.125rem] text-[11px] italic text-muted-foreground"
                >
                  {mood === "blooming" && "You are in full bloom — carry this energy gently."}
                  {mood === "radiant" && "Your light is shining bright today."}
                  {mood === "calm" && "A peaceful day is a gift — breathe it in."}
                  {mood === "tender" && "Honor your softness; it is a kind of strength."}
                  {mood === "reflective" && "Stillness has its own quiet wisdom. Listen in."}
                  {mood === "heavy" &&
                    "It's okay to feel the weight. You don't have to carry it alone."}
                  {mood === "low" && "Rest is productive. Be tender with yourself."}
                </motion.p>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>

        {/* Recommendations */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={6}
          className="mt-4 space-y-2.5"
        >
          <p className="px-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
            Gentle for today
          </p>
          {gentleCards.map((card) => (
            <RecCard
              key={card.key}
              icon={
                card.key === "nourish" ? (
                  <Leaf className="h-4 w-4" />
                ) : card.key === "move" ? (
                  <Wind className="h-4 w-4" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )
              }
              title={card.title}
              body={card.body}
              tone={card.tone}
              to={card.to}
              search={card.search}
            />
          ))}
        </motion.section>

        {/* Affirmation */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={7}
          className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-lavender p-6 shadow-float"
        >
          <AffirmationLightWash
            revealToken={cycleAffirmationReveal.revealToken}
            prefersReducedMotion={cycleAffirmationReveal.prefersReducedMotion}
          />
          <AffirmationRefreshButton
            onClick={() => cycleAffirmationReveal.triggerRefresh(cycleAffirmation.refresh)}
            revealToken={cycleAffirmationReveal.revealToken}
            prefersReducedMotion={cycleAffirmationReveal.prefersReducedMotion}
            className="absolute right-4 top-4 z-10 p-1 text-secondary-foreground/80 transition hover:text-secondary-foreground"
          />
          <Flower2
            className="absolute -bottom-3 -right-3 h-24 w-24 text-white/25"
            strokeWidth={1}
          />
          <p className="relative text-[11px] uppercase tracking-[0.22em] text-secondary-foreground/90">
            Cycle affirmation
          </p>
          <AffirmationQuoteText
            revealToken={cycleAffirmationReveal.revealToken}
            prefersReducedMotion={cycleAffirmationReveal.prefersReducedMotion}
            className="relative mt-3 min-h-[3.25rem] font-display text-lg italic leading-snug text-secondary-foreground"
          >
            "{cycleAffirmation.text}"
          </AffirmationQuoteText>
        </motion.section>
      </main>

      {/* Day detail bottom sheet */}
      <AnimatePresence>
        {selectedDate !== null && selectedDetail && (
          <motion.div
            key="day-sheet"
            className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              onClick={() => setSelectedDate(null)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm dark:bg-black/60"
            />
            <motion.div
              initial={{ y: 60, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 60, opacity: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="glass relative z-10 flex flex-col w-full max-w-md max-h-[88vh] sm:max-h-[85vh] overflow-hidden rounded-t-[2.25rem] sm:rounded-[2.25rem] bg-card/95 dark:bg-card/95 backdrop-blur-xl shadow-float"
            >
              <div className="pointer-events-none absolute inset-0 opacity-80 [background:radial-gradient(120%_70%_at_10%_0%,oklch(0.92_0.06_15/0.35),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.88_0.08_300/0.3),transparent_60%)] dark:[background:radial-gradient(120%_70%_at_10%_0%,oklch(0.55_0.12_15/0.22),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.5_0.14_295/0.22),transparent_60%)]" />

              {/* Pinned Sheet Header */}
              <div className="relative shrink-0 px-6 pt-5 pb-3 border-b border-border/30">
                <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-foreground/15" />
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
                      {selectedDetail.dateObj.toLocaleString("default", { weekday: "long" })}
                    </p>
                    <h2 className="mt-1 font-display text-2xl font-medium">
                      {selectedDetail.dateObj.toLocaleString("default", { month: "long" })}{" "}
                      {selectedDate}
                    </h2>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {profile.lastPeriod
                        ? `Cycle day ${selectedDetail.cycleDay} · ${selectedDetail.phaseLabel}`
                        : "No cycle data yet — record your last period to unlock insights"}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedDate(null)}
                    aria-label="Close"
                    className="glass flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
                  >
                    <X className="h-4 w-4" strokeWidth={1.6} />
                  </button>
                </div>
              </div>

              {/* Scrollable Content Body */}
              <div className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-4 pb-8 sm:pb-6">
                {draft && isFutureSelected && (
                  <div className="py-4">
                    <div className="glass rounded-3xl border border-white/40 p-5 text-center shadow-soft dark:border-white/10">
                      <p className="font-display text-sm italic leading-relaxed text-foreground/75">
                        When this day arrives, you'll be able to record how you're feeling.
                      </p>
                    </div>
                  </div>
                )}

                {draft && !isFutureSelected && (
                  <>
                    {/* Period toggle */}
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                        Period
                      </p>
                      <div className="mt-2 inline-flex rounded-full bg-white/55 p-1 shadow-soft dark:bg-white/5">
                        {[
                          { key: true, label: "On my period" },
                          { key: false, label: "Not today" },
                        ].map((opt) => {
                          const active = draft.onPeriod === opt.key;
                          return (
                            <button
                              key={String(opt.key)}
                              onClick={() => handlePeriodToggle(opt.key)}
                              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] transition-all ${active
                                ? "bg-gradient-to-br from-petal to-primary text-primary-foreground shadow-soft"
                                : "text-foreground/70"
                                }`}
                            >
                              <Droplet className="h-3 w-3" strokeWidth={1.7} />
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Mood */}
                    <div className="mt-5">
                      <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                        Mood
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {MOOD_OPTIONS.map(({ label, icon: Icon }) => {
                          const optionKey = labelToMood(label);
                          const active = draft.mood === label;
                          const isPulsing =
                            optionKey !== null && modalMoodPulse.pulsedMoodKey === optionKey;
                          return (
                            <motion.button
                              key={label}
                              type="button"
                              whileTap={
                                modalMoodPulse.prefersReducedMotion ? undefined : { scale: 0.94 }
                              }
                              transition={{
                                duration: EMOTIONAL_PULSE_TIMING.pressDuration,
                                ease: ORGANIC_EASE,
                              }}
                              onClick={() => {
                                modalMoodPulse.markMoodSelected(optionKey);
                                setDraft({ ...draft, mood: label });
                              }}
                              data-emotional-mood={optionKey ?? label}
                              aria-pressed={active}
                              className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] transition-all duration-300 ${active
                                ? "bg-gradient-to-br from-lavender to-secondary text-secondary-foreground shadow-soft"
                                : "glass border border-white/40 text-foreground/70 dark:border-white/10"
                                }`}
                            >
                              <EmotionalPulseRipple
                                active={isPulsing}
                                pulseToken={modalMoodPulse.pulseToken}
                                prefersReducedMotion={modalMoodPulse.prefersReducedMotion}
                                className="rounded-full border border-petal/70 dark:border-white/55"
                              />
                              <EmotionalPulseIcon
                                active={isPulsing}
                                pulseToken={modalMoodPulse.pulseToken}
                                prefersReducedMotion={modalMoodPulse.prefersReducedMotion}
                              >
                                <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
                              </EmotionalPulseIcon>
                              {label}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Symptoms */}
                    <div className="mt-5">
                      <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                        Symptoms
                      </p>
                      <div className="mt-2 space-y-3">
                        {SYMPTOM_GROUPS.map((g) => (
                          <div key={g.key}>
                            <p className="mb-1.5 px-0.5 text-[10px] uppercase tracking-[0.18em] text-muted-foreground/80">
                              {g.label}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {[...g.items]
                                .sort(
                                  (a, b) =>
                                    Number(draft.symptoms.includes(b)) -
                                    Number(draft.symptoms.includes(a)),
                                )
                                .map((s) => {
                                  const active = draft.symptoms.includes(s);
                                  return (
                                    <button
                                      key={s}
                                      onClick={() =>
                                        setDraft({
                                          ...draft,
                                          symptoms: active
                                            ? draft.symptoms.filter((x) => x !== s)
                                            : [...draft.symptoms, s],
                                        })
                                      }
                                      className={`rounded-full border px-3 py-1 text-[11px] transition-all ${active
                                        ? "border-transparent bg-gradient-to-br from-blush/70 to-peach/60 text-foreground shadow-soft"
                                        : "glass border-white/40 text-foreground/70 dark:border-white/10"
                                        }`}
                                    >
                                      {s}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Notes */}
                    <div className="mt-5">
                      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                        <NotebookPen className="h-3 w-3" /> Notes
                      </p>
                      <textarea
                        value={draft.note}
                        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                        placeholder="A gentle word about today…"
                        rows={3}
                        className="mt-2 w-full resize-none rounded-2xl bg-white/55 p-3.5 text-[12px] italic leading-relaxed text-foreground/80 shadow-soft outline-none placeholder:text-muted-foreground/60 focus:ring-1 focus:ring-primary/30 dark:bg-white/5"
                      />
                    </div>

                    {/* Save */}
                    <motion.button
                      whileTap={{ scale: 0.97 }}
                      onClick={handleSave}
                      className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-hero py-3 text-[12px] font-medium text-primary-foreground shadow-float"
                    >
                      {saved ? (
                        <>
                          <Check className="h-4 w-4" strokeWidth={2} />
                          Saved with care
                        </>
                      ) : (
                        <>
                          <Heart className="h-3.5 w-3.5" strokeWidth={1.8} />
                          Save this day
                        </>
                      )}
                    </motion.button>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Start-Period confirmation dialog */}
      <AnimatePresence>
        {pendingPeriod && (
          <motion.div
            key="period-confirm"
            className="fixed inset-0 z-50 flex items-center justify-center px-6"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              onClick={cancelPeriodConfirm}
              className="absolute inset-0 bg-foreground/30 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="glass relative z-10 w-full max-w-sm overflow-hidden rounded-[2rem] p-6 shadow-float"
            >
              <div className="pointer-events-none absolute inset-0 opacity-80 [background:radial-gradient(120%_70%_at_10%_0%,oklch(0.92_0.06_15/0.35),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.88_0.08_300/0.3),transparent_60%)] dark:[background:radial-gradient(120%_70%_at_10%_0%,oklch(0.55_0.12_15/0.22),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.5_0.14_295/0.22),transparent_60%)]" />
              <div className="relative">
                <div className="flex items-center gap-2 text-primary">
                  <Droplet className="h-4 w-4" strokeWidth={1.8} />
                  <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
                    Cycle update
                  </p>
                </div>
                {(() => {
                  const { kind, selectedDate: sd, predictedDate } = pendingPeriod;
                  const sel = fmtDate(sd);
                  const pred = predictedDate ? fmtDate(predictedDate) : "your predicted date";
                  let title = "";
                  let message = "";
                  let confirmLabel = "Start Period";
                  if (kind === "today") {
                    title = "Start a new period?";
                    message =
                      "This will mark today as the first day of your new cycle and update your future cycle predictions.";
                    confirmLabel = "Start Period";
                  } else if (kind === "earlier") {
                    title = "Your period started earlier than expected.";
                    message = `No worries — cycles naturally vary.\n\nBloom Within predicted your next period for ${pred}. If your period actually started on ${sel}, we'll gently update your cycle and future predictions.`;
                    confirmLabel = "Update Cycle";
                  } else if (kind === "later") {
                    title = "Your period started later than expected.";
                    message = `That's completely normal — cycles can shift from month to month.\n\nWe'll use ${sel} as the beginning of your new cycle and update future predictions.`;
                    confirmLabel = "Update Cycle";
                  } else {
                    title = "Update your cycle history?";
                    message = `Recording a period on ${sel} will recalculate your cycle history and future predictions.`;
                    confirmLabel = "Update History";
                  }
                  return (
                    <>
                      <h3 className="mt-3 font-display text-xl font-medium leading-snug">
                        {title}
                      </h3>
                      <p className="mt-3 whitespace-pre-line text-[13px] leading-relaxed text-foreground/75">
                        {message}
                      </p>
                      <div className="mt-6 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={cancelPeriodConfirm}
                          className="glass rounded-full px-5 py-2.5 text-[12px] text-foreground/80 shadow-soft transition hover:text-foreground"
                        >
                          Cancel
                        </button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.97 }}
                          onClick={confirmPeriodStart}
                          className="rounded-full bg-gradient-hero px-5 py-2.5 text-[12px] font-medium text-primary-foreground shadow-float"
                        >
                          {confirmLabel}
                        </motion.button>
                      </div>
                    </>
                  );
                })()}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Standalone fallback BottomNav when rendered outside persistent AuthenticatedLayoutShell */}
      {!hasPersistentNav && <BottomNav currentTab="cycle" />}
    </div>
  );
}

function Legend({ dotClass, label }: { dotClass: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
      <span>{label}</span>
    </div>
  );
}

function DayCell({
  date,
  kind,
  isToday,
  delay,
  isSelected,
  onSelect,
}: {
  date: number;
  kind: DayKind;
  isToday: boolean;
  delay: number;
  isSelected?: boolean;
  onSelect?: () => void;
}) {
  const isPeriod = kind === "period";
  const isFertile = kind === "fertile";
  const isOvulation = kind === "ovulation";
  const isPredicted = kind === "predicted";

  return (
    <motion.button
      type="button"
      onClick={onSelect}
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={{ scale: 0.92 }}
      transition={{ delay, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="relative flex aspect-square items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      aria-label={`Day ${date}`}
    >
      {isSelected && (
        <span className="absolute inset-[6%] rounded-full ring-1 ring-primary/60 ring-offset-1 ring-offset-transparent" />
      )}

      {/* fertile halo — soft gradient ring connecting the window */}
      {isFertile && (
        <span className="absolute inset-[14%] rounded-full bg-[radial-gradient(circle_at_30%_30%,oklch(0.86_0.06_305/0.55),oklch(0.86_0.06_305/0.12)_70%)] blur-[2px] dark:bg-[radial-gradient(circle_at_30%_30%,oklch(0.6_0.12_295/0.55),oklch(0.6_0.12_295/0.15)_70%)]" />
      )}

      {/* period — soft petal with inner glow */}
      {isPeriod && (
        <>
          <span className="absolute inset-[18%] rounded-full bg-gradient-to-br from-petal/90 via-primary/80 to-blush/70 shadow-[0_8px_18px_-6px_oklch(0.72_0.13_5/0.55)]" />
          <span className="absolute inset-[28%] rounded-full bg-[radial-gradient(circle_at_35%_30%,oklch(1_0_0/0.45),transparent_60%)]" />
        </>
      )}

      {/* ovulation — luminous bloom with breathing pulse */}
      {isOvulation && (
        <>
          <motion.span
            animate={{ scale: [1, 1.18, 1], opacity: [0.55, 0.25, 0.55] }}
            transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
            className="absolute inset-[4%] rounded-full bg-[radial-gradient(circle,oklch(0.92_0.05_55/0.7),transparent_65%)] blur-md"
          />
          <span className="absolute inset-[16%] rounded-full bg-gradient-to-br from-peach via-accent to-blush shadow-[0_0_22px_oklch(0.9_0.1_55/0.55)] ring-1 ring-white/70 dark:ring-white/25" />
          <span className="absolute inset-[26%] rounded-full bg-[radial-gradient(circle_at_30%_25%,oklch(1_0_0/0.6),transparent_55%)]" />
        </>
      )}

      {/* predicted — delicate dotted halo */}
      {isPredicted && (
        <span className="absolute inset-[18%] rounded-full border border-dashed border-primary/45" />
      )}

      {/* today — graceful outer ring */}
      {isToday && !isOvulation && (
        <span className="absolute inset-[8%] rounded-full ring-1 ring-foreground/30" />
      )}

      <span
        className={`relative z-10 font-display text-[12px] tabular-nums ${isPeriod
          ? "font-medium text-primary-foreground"
          : isOvulation
            ? "font-medium text-accent-foreground"
            : isFertile
              ? "font-normal text-secondary-foreground dark:text-foreground"
              : isPredicted
                ? "font-light text-primary/80 dark:text-primary"
                : "font-light text-foreground/65"
          } ${isToday ? "font-semibold tracking-tight" : "tracking-wide"}`}
      >
        {date}
      </span>

      {/* today subtle underdot for non-special days */}
      {isToday && kind === "none" && (
        <span className="absolute bottom-[12%] h-[3px] w-[3px] rounded-full bg-foreground/50" />
      )}
    </motion.button>
  );
}

const MOOD_OPTIONS = [
  { label: "Blooming", icon: Flower2 },
  { label: "Radiant", icon: Sun },
  { label: "Calm", icon: Wind },
  { label: "Tender", icon: Heart },
  { label: "Reflective", icon: Moon },
  { label: "Heavy", icon: CloudRain },
  { label: "Low", icon: Frown },
] as const;

function InsightTile({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div className={`rounded-2xl bg-gradient-to-br ${tone} p-3 shadow-soft`}>
      <div className="flex items-center gap-1.5 text-foreground/70">
        {icon}
        <span className="text-[10px] uppercase tracking-wider">{label}</span>
      </div>
      <p className="mt-1.5 font-display text-base font-medium">{value}</p>
    </div>
  );
}

function RecCard({
  icon,
  title,
  body,
  tone,
  to,
  search,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
  tone: string;
  to?: GentleCardRoute;
  search?: { activityId: string };
}) {
  const inner = (
    <>
      <div
        className={`pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br ${tone} opacity-70`}
      />
      <div className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-white/60 text-primary shadow-soft dark:bg-white/10">
        {icon}
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <p className="font-display text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{body}</p>
      </div>
      {to && (
        <ChevronRight className="relative z-10 mt-1 h-4 w-4 shrink-0 text-muted-foreground/60" />
      )}
    </>
  );

  if (!to) {
    return (
      <div className="glass relative flex items-start gap-3 overflow-hidden rounded-3xl p-4 shadow-soft">
        {inner}
      </div>
    );
  }

  return (
    <motion.div whileTap={{ scale: 0.98 }}>
      <Link
        to={to}
        search={search}
        className="glass relative flex items-start gap-3 overflow-hidden rounded-3xl p-4 shadow-soft transition hover:brightness-[1.02]"
      >
        {inner}
      </Link>
    </motion.div>
  );
}
