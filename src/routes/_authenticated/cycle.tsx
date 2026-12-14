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
  useBloomReducedMotion,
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
import { useEffect, useMemo, useRef, useState } from "react";
import { useTodayMood, setMoodFor, labelToMood, todayKey } from "@/lib/mood-store";
import { useTodaySymptoms, setSymptomsFor } from "@/lib/symptoms-store";
import { SYMPTOM_GROUPS } from "@/lib/symptom-catalog";
import { useProfile } from "@/lib/profile-store";
import {
  calendarDayDiff,
  kindFor as sharedKindFor,
  cycleDayFor as sharedCycleDayFor,
  phaseLabel as sharedPhaseLabel,
  heroFor as sharedHeroFor,
  fertileWindow as sharedFertileWindow,
  type DayKind as SharedDayKind,
} from "@/lib/cycle";
import {
  applyPeriodToggleToDraft,
  applyStoreUpdateToDayDraft,
  categorizePeriodDate,
  evaluatePeriodToggleForDay,
  isCycleStartCorrectionCandidate,
  isSameCalendarDate,
  resolveCalendarDayCellState,
  resolveInitialDayDraft,
  runPeriodStartConfirmation,
  saveDaySheetCheckIn,
  scanCycleStartOverrides,
  type CalendarPeriodSource,
  type CycleStartOverrideScan,
  type DayDraft,
  type DayDraftStoreSource,
  type ResolveDayDraftParams,
} from "@/lib/cycle-day-sheet";
import { useAffirmation, resolveCycleAffirmationCategory } from "@/lib/affirmations";
import { buildGentleForTodayCards, type GentleCardRoute } from "@/lib/gentle-for-today";
import { useCompletedMoveSessions } from "@/lib/move";
import { getCachedUserId } from "@/lib/session";
import {
  getRecordedOnPeriodFor,
  fetchDailyLogsForMonth,
  todayKey as dailyDateKey,
} from "@/lib/daily-log-store";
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

function CycleScreen() {
  const { hasPersistentNav, hasAmbientBackdrop } = useAuthenticatedNav();
  const prefersReducedMotion = useBloomReducedMotion();
  const navigate = useNavigate();
  const [mood, setMood] = useTodayMood();
  const cycleMoodPulse = useMoodSelectionPulse(mood, todayKey());
  const [todaySymptoms] = useTodaySymptoms();
  const profile = useProfile();
  const [selectedDate, setSelectedDate] = useState<number | null>(null);
  const [draft, setDraft] = useState<DayDraft | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmingPeriod, setConfirmingPeriod] = useState(false);
  // Triggers calendar cell indicator refresh when period status changes without reinitializing Day Sheet draft.
  const [, setPeriodTick] = useState(0);
  const confirmingPeriodRef = useRef(false);
  const dirtyFieldsRef = useRef<{ note: boolean; onPeriod: boolean }>({
    note: false,
    onPeriod: false,
  });
  const activeDraftIdentityRef = useRef<string | null>(null);
  // Pending "Start Period" confirmation for the currently-selected day.
  const [pendingPeriod, setPendingPeriod] = useState<{
    dateKey: string;
    kind: "today" | "earlier" | "later" | "historical";
    selectedDate: Date;
    predictedDate: Date | null;
    wasExcludedOverride: boolean;
    intention: "correct" | "new_cycle";
    hasExistingCycleStart: boolean;
    existingCycleStartDate: Date | null;
    scan: CycleStartOverrideScan;
    clearPreviousStartRecord: boolean;
    selectedOverrideKeysToClear: string[];
  } | null>(null);
  const [cycleStartConflict, setCycleStartConflict] = useState<{
    attemptedAction: "not_today" | "use_estimate";
    date: Date;
  } | null>(null);
  const [chooseNewStartNotice, setChooseNewStartNotice] = useState(false);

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

  // Keep calendar indicators synchronized immediately when period status changes.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPeriodChange = () => setPeriodTick((t) => t + 1);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === "bloom.onPeriod.byDay.v1") {
        setPeriodTick((t) => t + 1);
      }
    };
    window.addEventListener("bloom-period-change", onPeriodChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("bloom-period-change", onPeriodChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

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
    // Never show "Now" while the user is on their menstrual period.
    if (
      hero.kind !== "period" &&
      calendarDayDiff(t, fertile.start) >= 0 &&
      calendarDayDiff(t, fertile.end) <= 0
    ) {
      return "Now";
    }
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
    return {
      kind,
      cycleDay: cd,
      dateObj,
      phaseLabel: sharedPhaseLabel(kind, cd, cycleLength),
    };
  }, [selectedDate, viewYear, viewMonth, profile]);

  // Is the selected date in the future (strictly after today)?
  const isFutureSelected = useMemo(() => {
    if (selectedDate === null) return false;
    const d = new Date(viewYear, viewMonth, selectedDate);
    d.setHours(0, 0, 0, 0);
    return d.getTime() > today.getTime();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, viewYear, viewMonth]);

  // Initialize draft when opening/switching a calendar date or user, and listen to targeted cache updates without clobbering unsaved notes or explicit onPeriod=false.
  useEffect(() => {
    if (selectedDate === null || !selectedDetail) {
      activeDraftIdentityRef.current = null;
      dirtyFieldsRef.current = { note: false, onPeriod: false };
      setDraft(null);
      setSaved(false);
      setPendingPeriod(null);
      setCycleStartConflict(null);
      return;
    }
    const key = dateKey(selectedDate);
    const identity = `${cachedUserId ?? "anon"}:${key}`;
    const isToday = isViewingCurrentMonth && selectedDate === todayDate;
    const params: ResolveDayDraftParams = {
      dateKey: key,
      calculatedKind: selectedDetail.kind,
      isFuture: isFutureSelected,
      isToday,
      todayMood: mood,
      todaySymptoms,
    };

    if (activeDraftIdentityRef.current !== identity) {
      activeDraftIdentityRef.current = identity;
      dirtyFieldsRef.current = { note: false, onPeriod: false };
      setPendingPeriod(null);
      setCycleStartConflict(null);
      setDraft(resolveInitialDayDraft(params));
      setSaved(false);
    }

    if (typeof window === "undefined") return;

    const handleStoreUpdate = (source: DayDraftStoreSource, eventDateKey?: string) => {
      if (eventDateKey && eventDateKey !== key && eventDateKey !== "*") return;
      if (eventDateKey === "*" && source === "notes") {
        // Explicit account/local clear wipes local caches when signed out; preserve only intentional active unsaved typing.
      }
      setDraft((prev) => {
        if (!prev || prev.dateKey !== key) return prev;
        return applyStoreUpdateToDayDraft(prev, {
          ...params,
          source,
          dirtyFields: dirtyFieldsRef.current,
        });
      });
    };

    const onMood = (e: Event) =>
      handleStoreUpdate("mood", (e as CustomEvent<{ dateKey?: string }>).detail?.dateKey);
    const onSymptoms = (e: Event) =>
      handleStoreUpdate("symptoms", (e as CustomEvent<{ dateKey?: string }>).detail?.dateKey);
    const onNotes = (e: Event) =>
      handleStoreUpdate("notes", (e as CustomEvent<{ dateKey?: string }>).detail?.dateKey);
    const onPeriod = (e: Event) =>
      handleStoreUpdate("period", (e as CustomEvent<{ dateKey?: string }>).detail?.dateKey);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key?.startsWith("bloom.")) {
        handleStoreUpdate("storage");
      }
    };

    window.addEventListener("bloom-mood-change", onMood);
    window.addEventListener("bloom-symptoms-change", onSymptoms);
    window.addEventListener("bloom-notes-change", onNotes);
    window.addEventListener("bloom-period-change", onPeriod);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("bloom-mood-change", onMood);
      window.removeEventListener("bloom-symptoms-change", onSymptoms);
      window.removeEventListener("bloom-notes-change", onNotes);
      window.removeEventListener("bloom-period-change", onPeriod);
      window.removeEventListener("storage", onStorage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, viewYear, viewMonth, isFutureSelected, cachedUserId]);

  // Live-sync: when editing today's sheet, propagate mood changes to shared store
  useEffect(() => {
    if (selectedDate === null || !draft) return;
    if (!isViewingCurrentMonth || selectedDate !== todayDate) return;
    if (draft.dateKey !== dateKey(selectedDate)) return;
    const key = labelToMood(draft.mood);
    if (key !== mood) setMoodFor(todayKey(), key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.mood, draft?.dateKey, selectedDate]);

  // Live-sync: when editing today's sheet, propagate symptom changes to shared store
  useEffect(() => {
    if (selectedDate === null || !draft) return;
    if (!isViewingCurrentMonth || selectedDate !== todayDate) return;
    if (draft.dateKey !== dateKey(selectedDate)) return;
    const a = draft.symptoms;
    const b = todaySymptoms;
    const same = a.length === b.length && a.every((x) => b.includes(x));
    if (!same) setSymptomsFor(todayKey(), a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.symptoms, draft?.dateKey, selectedDate]);

  const handleSave = async () => {
    if (selectedDate === null || !draft || saving) return;
    const key = dateKey(selectedDate);
    if (draft.dateKey !== key) return;
    setSaving(true);
    const result = await saveDaySheetCheckIn(draft);
    setSaving(false);
    // Only confirm and close once the backend has accepted the write.
    if (!result.ok) return;
    dirtyFieldsRef.current = { note: false, onPeriod: false };
    setSaved(true);
    setTimeout(() => setSelectedDate(null), 900);
  };

  /* ─── Start-Period confirmation flow ───────────────────────────────── */

  const requestPeriodConfirm = () => {
    if (selectedDate === null) return;
    const key = dateKey(selectedDate);
    const dateObj = new Date(viewYear, viewMonth, selectedDate);
    const prevStart = profile.lastPeriod;
    const hasExistingCycleStart = Boolean(
      prevStart && !isSameCalendarDate(prevStart, dateObj),
    );
    const scan = scanCycleStartOverrides({
      targetDate: dateObj,
      periodLengthDays: periodLength,
      previousLastPeriod: prevStart,
    });
    const suggestedCorrection = isCycleStartCorrectionCandidate(
      prevStart,
      dateObj,
      cycleLength,
      chooseNewStartNotice,
    );
    const intention: "correct" | "new_cycle" = suggestedCorrection ? "correct" : "new_cycle";
    setPendingPeriod({
      dateKey: key,
      kind: categorizePeriodDate(dateObj, profile.lastPeriod ? profile.nextPeriodDate : null),
      selectedDate: dateObj,
      predictedDate: profile.lastPeriod ? profile.nextPeriodDate : null,
      wasExcludedOverride: draft?.dateKey === key && draft.recordedOnPeriod === false,
      intention,
      hasExistingCycleStart,
      existingCycleStartDate: hasExistingCycleStart ? (prevStart ?? null) : null,
      scan,
      clearPreviousStartRecord: Boolean(scan.previousStartKey && intention === "correct"),
      // Never preselect deletion of independent bleeding or explicit negative overrides
      selectedOverrideKeysToClear: [],
    });
  };

  const confirmPeriodStart = async () => {
    if (!pendingPeriod || selectedDate === null || !draft || draft.dateKey !== pendingPeriod.dateKey) {
      return;
    }
    const clearPrevKey =
      pendingPeriod.intention === "correct" && pendingPeriod.clearPreviousStartRecord
        ? pendingPeriod.scan.previousStartKey
        : null;
    const isIntentionalNewCycleToday =
      pendingPeriod.intention === "new_cycle" &&
      isSameCalendarDate(pendingPeriod.selectedDate, today);

    await runPeriodStartConfirmation({
      dateKey: pendingPeriod.dateKey,
      targetDate: pendingPeriod.selectedDate,
      clearPreviousStartKey: clearPrevKey,
      keysToClear: pendingPeriod.selectedOverrideKeysToClear,
      emitAmbient: isIntentionalNewCycleToday,
      inFlightRef: confirmingPeriodRef,
      onConfirmingChange: setConfirmingPeriod,
      onApplySuccessState: (confirmedKey) => {
        dirtyFieldsRef.current.onPeriod = true;
        setDraft((prevDraft) =>
          prevDraft && prevDraft.dateKey === confirmedKey
            ? { ...prevDraft, onPeriod: true, recordedOnPeriod: true }
            : prevDraft,
        );
        setChooseNewStartNotice(false);
        setPendingPeriod(null);
        setSelectedDate(null);
      },
      onUndoDraftState: (
        undoneKey,
        prevRecordedOnPeriod,
        restoredPreviousStart,
        restoredSnapshots,
      ) => {
        setDraft((d) => {
          if (!d) return d;
          const snap = restoredSnapshots?.find((s) => s.dateKey === d.dateKey);
          if (snap) {
            return {
              ...d,
              recordedOnPeriod: snap.prevRecorded,
              onPeriod: snap.prevRecorded !== null ? snap.prevRecorded : false,
            };
          }
          if (d.dateKey === undoneKey) {
            return {
              ...d,
              recordedOnPeriod: prevRecordedOnPeriod,
              onPeriod: prevRecordedOnPeriod !== null ? prevRecordedOnPeriod : false,
            };
          }
          if (restoredPreviousStart && d.dateKey === restoredPreviousStart.dateKey) {
            return {
              ...d,
              recordedOnPeriod: restoredPreviousStart.recordedOnPeriod,
              onPeriod:
                restoredPreviousStart.recordedOnPeriod !== null
                  ? restoredPreviousStart.recordedOnPeriod
                  : false,
            };
          }
          return d;
        });
      },
    });
  };

  const cancelPeriodConfirm = () => {
    if (confirmingPeriodRef.current) return;
    setPendingPeriod(null);
  };

  const isSelectedCurrentCycleStart = Boolean(
    selectedDetail &&
    profile.lastPeriod &&
    isSameCalendarDate(selectedDetail.dateObj, profile.lastPeriod),
  );

  const handlePeriodToggle = (next: boolean | null) => {
    if (!draft || selectedDate === null || !selectedDetail) return;
    const key = dateKey(selectedDate);
    if (draft.dateKey !== key) return;
    const outcome = evaluatePeriodToggleForDay(
      draft,
      next,
      selectedDetail.kind,
      isSelectedCurrentCycleStart,
    );
    if (outcome.blocked) {
      setCycleStartConflict({
        attemptedAction: next === false ? "not_today" : "use_estimate",
        date: selectedDetail.dateObj,
      });
      return;
    }
    // Daily bleeding toggle (or clearing override) updates only this date without modifying the cycle start anchor.
    dirtyFieldsRef.current.onPeriod = true;
    setDraft((prevDraft) => (prevDraft && prevDraft.dateKey === key ? outcome.draft : prevDraft));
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
              <p className="text-[10px] uppercase tracking-[0.22em] opacity-80">
                {hero.kind === "ovulation" || hero.kind === "fertile"
                  ? `${hero.label} (est.)`
                  : hero.label}
              </p>
              <p className="mt-2 font-display text-lg leading-snug">{hero.title}</p>
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/45 px-3 py-1 text-[11px] backdrop-blur dark:bg-white/20">
                <Sparkles className="h-3 w-3" />
                {profile.lastPeriod
                  ? `Est. next period in ${daysToNext} days`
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
          <Legend dotClass="bg-gradient-to-br from-petal to-primary" label="Recorded" />
          <Legend
            dotClass="bg-gradient-to-br from-petal/45 via-primary/35 to-blush/35"
            label="Est. period"
          />
          <Legend dotClass="bg-gradient-to-br from-lavender to-secondary" label="Est. fertile" />
          <Legend
            dotClass="bg-gradient-to-br from-peach to-accent ring-2 ring-white/60 dark:ring-white/20"
            label="Est. ovulation"
          />
          <Legend
            dotClass="border border-dashed border-primary/60 bg-petal/15 dark:bg-primary/10"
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
          {chooseNewStartNotice && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/10 px-3.5 py-2 text-[11.5px] text-foreground/85">
              <span>
                Select a day on the calendar and tap &ldquo;Set as cycle start&rdquo; to update your
                cycle start date.
              </span>
              <button
                type="button"
                onClick={() => setChooseNewStartNotice(false)}
                className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="relative mt-2 grid grid-cols-7 gap-y-2">
            {Array.from({ length: firstWeekday }).map((_, i) => (
              <div key={`pad-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const date = i + 1;
              const recordedOnPeriod = getRecordedOnPeriodFor(dateKey(date));
              const cellState = resolveCalendarDayCellState(
                new Date(viewYear, viewMonth, date),
                profile,
                recordedOnPeriod,
              );
              const isToday = isViewingCurrentMonth && date === todayDate;
              return (
                <DayCell
                  key={date}
                  date={date}
                  kind={cellState.kind}
                  isRecordedPeriod={cellState.isRecordedPeriod}
                  periodSource={cellState.periodSource}
                  isToday={isToday}
                  delay={i * 0.008}
                  isSelected={selectedDate === date}
                  prefersReducedMotion={prefersReducedMotion}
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
              label="Period length"
              value={`${periodLength} days`}
              tone="from-blush/70 to-petal/40"
            />
            <InsightTile
              icon={<Flower2 className="h-3.5 w-3.5" />}
              label="Est. fertile window"
              value={fertileLabel}
              tone="from-lavender/70 to-secondary/40"
            />
            <InsightTile
              icon={<Heart className="h-3.5 w-3.5" />}
              label="Cycle length"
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
                        ? `Cycle day ${selectedDetail.cycleDay} · ${selectedDetail.phaseLabel} (est.)`
                        : "No cycle data yet — record a cycle start to unlock estimates"}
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
                    {/* Period toggle & explicit cycle-start action */}
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                          Period
                        </p>
                        {draft.recordedOnPeriod === true ? (
                          <span className="text-[10px] font-medium text-primary">
                            Recorded bleeding
                          </span>
                        ) : draft.recordedOnPeriod === null &&
                          (selectedDetail.kind === "period" ||
                            selectedDetail.kind === "predicted") ? (
                          <span className="text-[10px] text-muted-foreground/80">
                            {selectedDetail.kind === "predicted"
                              ? "Predicted future period"
                              : "Estimated from cycle"}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2 inline-flex rounded-full bg-white/55 p-1 shadow-soft dark:bg-white/5">
                        {[
                          { key: true, label: "On my period" },
                          { key: false, label: "Not today" },
                        ].map((opt) => {
                          const active = draft.recordedOnPeriod === opt.key;
                          return (
                            <button
                              key={String(opt.key)}
                              type="button"
                              aria-pressed={active}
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
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {isSelectedCurrentCycleStart ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-petal/35 bg-petal/10 px-3 py-1 text-[10.5px] text-foreground/80 dark:border-primary/30 dark:bg-primary/15">
                              <Check className="h-3 w-3 text-primary" strokeWidth={1.8} />
                              Cycle start date
                            </span>
                            {draft.recordedOnPeriod !== true && (
                              <button
                                type="button"
                                onClick={() => handlePeriodToggle(true)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[10.5px] font-medium text-primary transition hover:bg-primary/15"
                              >
                                <Check className="h-3 w-3" strokeWidth={1.8} />
                                Restore as period start
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setChooseNewStartNotice(false);
                              requestPeriodConfirm();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-border/50 bg-white/40 px-3 py-1 text-[10.5px] text-foreground/75 transition hover:border-petal/50 hover:text-foreground dark:border-white/10 dark:bg-white/5 dark:hover:border-primary/40"
                          >
                            <Sparkles className="h-3 w-3 text-primary/80" strokeWidth={1.6} />
                            {profile.lastPeriod ? "Set as cycle start" : "Start new cycle here"}
                          </button>
                        )}
                        {!isSelectedCurrentCycleStart && draft.recordedOnPeriod !== null && (
                          <button
                            type="button"
                            onClick={() => handlePeriodToggle(null)}
                            className="inline-flex items-center gap-1 rounded-full border border-border/40 bg-transparent px-2.5 py-1 text-[10.5px] text-muted-foreground transition hover:border-border hover:text-foreground dark:border-white/10"
                          >
                            Use cycle estimate
                          </button>
                        )}
                      </div>
                      {isSelectedCurrentCycleStart && draft.recordedOnPeriod !== true && (
                        <p className="mt-2 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                          This date is currently marked as your cycle start, but its bleeding status
                          does not match. Restore it as your period start or choose another start
                          date.
                        </p>
                      )}
                      {!isSelectedCurrentCycleStart &&
                        draft.recordedOnPeriod === false &&
                        (selectedDetail.kind === "period" ||
                          selectedDetail.kind === "predicted") && (
                          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                            Marked &ldquo;Not today&rdquo; — the estimated period highlight is
                            hidden for this day. Tap &ldquo;Use cycle estimate&rdquo; to show the
                            estimate again.
                          </p>
                        )}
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
                        onChange={(e) => {
                          dirtyFieldsRef.current.note = true;
                          const val = e.target.value;
                          setDraft((prevDraft) =>
                            prevDraft ? { ...prevDraft, note: val } : prevDraft,
                          );
                        }}
                        placeholder="A gentle word about today…"
                        rows={3}
                        className="mt-2 w-full resize-none rounded-2xl bg-white/55 p-3.5 text-[12px] italic leading-relaxed text-foreground/80 shadow-soft outline-none placeholder:text-muted-foreground/60 focus:ring-1 focus:ring-primary/30 dark:bg-white/5"
                      />
                    </div>

                    {/* Save */}
                    <motion.button
                      type="button"
                      disabled={saving}
                      whileTap={saving || prefersReducedMotion ? undefined : { scale: 0.97 }}
                      onClick={handleSave}
                      className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-hero py-3 text-[12px] font-medium text-primary-foreground shadow-float disabled:opacity-60"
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
              className="glass relative z-10 max-h-[86vh] w-full max-w-sm overflow-y-auto rounded-[2rem] p-6 shadow-float"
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
                  const {
                    kind,
                    selectedDate: sd,
                    predictedDate,
                    wasExcludedOverride,
                    intention,
                    hasExistingCycleStart,
                    existingCycleStartDate,
                    scan,
                    clearPreviousStartRecord,
                    selectedOverrideKeysToClear,
                  } = pendingPeriod;
                  const sel = fmtDate(sd);
                  const pred = predictedDate ? fmtDate(predictedDate) : "your estimated date";
                  const excludedNotice = wasExcludedOverride
                    ? `\n\nNote: You previously marked ${sel} as "Not today." Confirming will record this day as a period day and set it as the start of your cycle.`
                    : "";
                  const windowEndLabel = fmtDate(scan.windowEnd);
                  const allNegativeKeys = scan.conflictingNegativeOverrides.map((x) => x.dateKey);
                  const allNegativesSelected =
                    allNegativeKeys.length > 0 &&
                    allNegativeKeys.every((k) => selectedOverrideKeysToClear.includes(k));
                  const independentBleedingDates = [
                    ...scan.positiveRecordsInNewWindow,
                    ...scan.otherRecordedBleedingDates,
                  ];

                  const toggleOverrideKey = (overrideKey: string, checked: boolean) => {
                    setPendingPeriod((prev) => {
                      if (!prev) return prev;
                      const next = checked
                        ? Array.from(new Set([...prev.selectedOverrideKeysToClear, overrideKey]))
                        : prev.selectedOverrideKeysToClear.filter((k) => k !== overrideKey);
                      return { ...prev, selectedOverrideKeysToClear: next };
                    });
                  };

                  let title = "";
                  let message = "";
                  let confirmLabel = "Set Cycle Start";
                  if (intention === "correct" && existingCycleStartDate) {
                    title = "Correct cycle start date?";
                    message =
                      `Moving your cycle start from ${fmtDate(existingCycleStartDate)} to ${sel} will record ${sel} as your cycle start and recalculate your ${periodLength}-day expected period window (${sel} – ${windowEndLabel}) and future estimates.` +
                      excludedNotice;
                    confirmLabel = "Update Cycle Start";
                  } else if (kind === "today") {
                    title = "Set today as cycle start?";
                    message =
                      "This records today as the start of your cycle and recalculates your estimated period window, ovulation, and future predictions while preserving your prior cycle records. (Use the daily toggle to log single-day bleeding without moving your cycle start.)" +
                      excludedNotice;
                    confirmLabel = "Set Cycle Start";
                  } else if (kind === "earlier") {
                    title = "Cycle start earlier than estimated?";
                    message =
                      `Bloom Within estimated your next cycle start around ${pred}. Setting ${sel} as your cycle start will record it as a period day and recalculate your estimated cycle dates.` +
                      excludedNotice;
                    confirmLabel = "Update Cycle Start";
                  } else if (kind === "later") {
                    title = "Cycle start later than estimated?";
                    message =
                      `Cycles naturally shift from month to month. Setting ${sel} as your cycle start will record it as a period day and recalculate your estimated cycle dates and future predictions.` +
                      excludedNotice;
                    confirmLabel = "Update Cycle Start";
                  } else {
                    title = "Start new cycle on this date?";
                    message =
                      `Setting ${sel} as your cycle start will record it as a period day and recalculate your estimated ${periodLength}-day window (${sel} – ${windowEndLabel}) and future predictions while preserving your existing bleeding history.` +
                      excludedNotice;
                    confirmLabel = "Update Cycle Start";
                  }
                  return (
                    <>
                      <h3 className="mt-3 font-display text-xl font-medium leading-snug">
                        {title}
                      </h3>
                      {hasExistingCycleStart && existingCycleStartDate && (
                        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-white/50 p-1 shadow-soft dark:bg-white/5">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingPeriod((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      intention: "correct",
                                      clearPreviousStartRecord: Boolean(prev.scan.previousStartKey),
                                    }
                                  : prev,
                              )
                            }
                            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition ${
                              intention === "correct"
                                ? "bg-gradient-to-br from-petal to-primary text-primary-foreground shadow-soft"
                                : "text-foreground/75 hover:text-foreground"
                            }`}
                          >
                            Correct {fmtDate(existingCycleStartDate)}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingPeriod((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      intention: "new_cycle",
                                      clearPreviousStartRecord: false,
                                    }
                                  : prev,
                              )
                            }
                            className={`rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition ${
                              intention === "new_cycle"
                                ? "bg-gradient-to-br from-petal to-primary text-primary-foreground shadow-soft"
                                : "text-foreground/75 hover:text-foreground"
                            }`}
                          >
                            Start new cycle
                          </button>
                        </div>
                      )}
                      <p className="mt-3 whitespace-pre-line text-[13px] leading-relaxed text-foreground/75">
                        {message}
                      </p>
                      {intention === "correct" && scan.previousStartKey && scan.previousStartDate && (
                        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-2xl border border-border/50 bg-white/40 p-3 text-[12px] leading-snug text-foreground/80 dark:border-white/10 dark:bg-white/5">
                          <input
                            type="checkbox"
                            checked={clearPreviousStartRecord}
                            onChange={(e) =>
                              setPendingPeriod((prev) =>
                                prev ? { ...prev, clearPreviousStartRecord: e.target.checked } : prev,
                              )
                            }
                            className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                          />
                          <span>
                            Clear the previous cycle-start mark on {fmtDate(scan.previousStartDate)}
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">
                              Uncheck if {fmtDate(scan.previousStartDate)} had independent bleeding.
                            </span>
                          </span>
                        </label>
                      )}
                      {scan.conflictingNegativeOverrides.length > 0 && (
                        <div className="mt-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3 text-[12px] dark:bg-amber-400/10">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-foreground/90">
                              Conflicting &ldquo;Not today&rdquo; overrides ({sel} – {windowEndLabel})
                            </p>
                            {scan.conflictingNegativeOverrides.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingPeriod((prev) => {
                                    if (!prev) return prev;
                                    const next = allNegativesSelected
                                      ? prev.selectedOverrideKeysToClear.filter(
                                          (k) => !allNegativeKeys.includes(k),
                                        )
                                      : Array.from(
                                          new Set([
                                            ...prev.selectedOverrideKeysToClear,
                                            ...allNegativeKeys,
                                          ]),
                                        );
                                    return { ...prev, selectedOverrideKeysToClear: next };
                                  })
                                }
                                className="shrink-0 text-[11px] font-medium text-primary hover:underline"
                              >
                                {allNegativesSelected ? "Keep all" : "Select all"}
                              </button>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                            These dates were manually set to &ldquo;Not today&rdquo; and hide
                            estimated period days unless cleared:
                          </p>
                          <div className="mt-2 space-y-1.5">
                            {scan.conflictingNegativeOverrides.map((item) => {
                              const checked = selectedOverrideKeysToClear.includes(item.dateKey);
                              return (
                                <label
                                  key={item.dateKey}
                                  className="flex cursor-pointer items-center gap-2 text-[11.5px] text-foreground/85"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => toggleOverrideKey(item.dateKey, e.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                                  />
                                  <span>Clear &ldquo;Not today&rdquo; on {fmtDate(item.date)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {independentBleedingDates.length > 0 && (
                        <div className="mt-3 rounded-2xl border border-border/50 bg-white/35 p-3 text-[12px] dark:border-white/10 dark:bg-white/5">
                          <p className="font-medium text-foreground/85">
                            Independently recorded bleeding dates
                          </p>
                          <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                            Preserved by default. Select any date only if you want to clear it:
                          </p>
                          <div className="mt-2 space-y-1.5">
                            {independentBleedingDates.map((item) => {
                              const checked = selectedOverrideKeysToClear.includes(item.dateKey);
                              return (
                                <label
                                  key={item.dateKey}
                                  className="flex cursor-pointer items-center gap-2 text-[11.5px] text-foreground/80"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => toggleOverrideKey(item.dateKey, e.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                                  />
                                  <span>Clear bleeding record on {fmtDate(item.date)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div className="mt-6 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={confirmingPeriod}
                          onClick={cancelPeriodConfirm}
                          className="glass rounded-full px-5 py-2.5 text-[12px] text-foreground/80 shadow-soft transition hover:text-foreground disabled:opacity-60"
                        >
                          Cancel
                        </button>
                        <motion.button
                          type="button"
                          disabled={confirmingPeriod}
                          whileTap={
                            confirmingPeriod || prefersReducedMotion ? undefined : { scale: 0.97 }
                          }
                          onClick={confirmPeriodStart}
                          className="rounded-full bg-gradient-hero px-5 py-2.5 text-[12px] font-medium text-primary-foreground shadow-float disabled:opacity-60"
                        >
                          {confirmingPeriod ? "Saving…" : confirmLabel}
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

      {/* Cycle Start Conflict Dialog */}
      <AnimatePresence>
        {cycleStartConflict && (
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6 backdrop-blur-sm"
            onClick={() => setCycleStartConflict(null)}
          >
            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-label="Cycle start conflict"
              initial={prefersReducedMotion ? false : { scale: 0.96, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { scale: 0.96, opacity: 0, y: 10 }}
              transition={
                prefersReducedMotion ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
              }
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm overflow-hidden rounded-[28px] border border-border/50 bg-background/95 p-6 shadow-float backdrop-blur-xl dark:border-white/10"
            >
              <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                Cycle Start Consistency
              </p>
              <h3 className="mt-3 font-display text-xl font-medium leading-snug">
                {fmtDate(cycleStartConflict.date)} is your current cycle start
              </h3>
              <p className="mt-3 whitespace-pre-line text-[13px] leading-relaxed text-foreground/75">
                {cycleStartConflict.attemptedAction === "not_today"
                  ? "Your current cycle start date must stay recorded as a period day so your cycle anchor and predictions remain consistent."
                  : "Your current cycle start date cannot be cleared back to an unrecorded estimate while it remains the cycle anchor."}
                {"\n\n"}
                Keep this date as your cycle start, or choose a corrected cycle start date on the
                calendar.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCycleStartConflict(null)}
                  className="glass rounded-full px-4 py-2.5 text-[12px] text-foreground/80 shadow-soft transition hover:text-foreground"
                >
                  Keep current start
                </button>
                <motion.button
                  type="button"
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                  onClick={() => {
                    setCycleStartConflict(null);
                    setSelectedDate(null);
                    setChooseNewStartNotice(true);
                  }}
                  className="rounded-full bg-gradient-hero px-4 py-2.5 text-[12px] font-medium text-primary-foreground shadow-float"
                >
                  Choose another start date
                </motion.button>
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
  isRecordedPeriod = false,
  periodSource = "none",
  isToday,
  delay,
  isSelected,
  prefersReducedMotion = false,
  onSelect,
}: {
  date: number;
  kind: DayKind;
  isRecordedPeriod?: boolean;
  periodSource?: CalendarPeriodSource;
  isToday: boolean;
  delay: number;
  isSelected?: boolean;
  prefersReducedMotion?: boolean;
  onSelect?: () => void;
}) {
  const isPeriod = kind === "period" && isRecordedPeriod;
  const isEstimatedPeriod = kind === "period" && !isRecordedPeriod;
  const isFertile = kind === "fertile";
  const isOvulation = kind === "ovulation";
  const isPredicted = !isRecordedPeriod && kind === "predicted";
  const periodVisual = isPeriod
    ? "recorded"
    : isEstimatedPeriod
      ? "estimated"
      : isPredicted
        ? "predicted"
        : periodSource === "excluded"
          ? "excluded"
          : "none";

  return (
    <motion.button
      type="button"
      onClick={onSelect}
      data-day-kind={kind}
      data-period-source={periodSource}
      data-period-visual={periodVisual}
      initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
      transition={
        prefersReducedMotion ? { duration: 0 } : { delay, duration: 0.5, ease: [0.22, 1, 0.36, 1] }
      }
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

      {/* recorded period — soft petal with inner glow */}
      {isPeriod && (
        <>
          <span className="absolute inset-[18%] rounded-full bg-gradient-to-br from-petal/90 via-primary/80 to-blush/70 shadow-[0_8px_18px_-6px_oklch(0.72_0.13_5/0.55)]" />
          <span className="absolute inset-[28%] rounded-full bg-[radial-gradient(circle_at_35%_30%,oklch(1_0_0/0.45),transparent_60%)]" />
        </>
      )}

      {/* current-cycle expected period (unrecorded) — lighter solid pink */}
      {isEstimatedPeriod && (
        <span className="absolute inset-[18%] rounded-full bg-gradient-to-br from-petal/45 via-primary/35 to-blush/35 dark:from-petal/35 dark:via-primary/30 dark:to-blush/25" />
      )}

      {/* ovulation — luminous bloom with breathing pulse (static under reduced motion) */}
      {isOvulation && (
        <>
          {prefersReducedMotion ? (
            <span
              aria-hidden="true"
              data-ovulation-halo="static"
              className="absolute inset-[4%] rounded-full bg-[radial-gradient(circle,oklch(0.92_0.05_55/0.55),transparent_65%)] blur-md"
            />
          ) : (
            <motion.span
              aria-hidden="true"
              data-ovulation-halo="animated"
              animate={{ scale: [1, 1.18, 1], opacity: [0.55, 0.25, 0.55] }}
              transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }}
              className="absolute inset-[4%] rounded-full bg-[radial-gradient(circle,oklch(0.92_0.05_55/0.7),transparent_65%)] blur-md"
            />
          )}
          <span className="absolute inset-[16%] rounded-full bg-gradient-to-br from-peach via-accent to-blush shadow-[0_0_22px_oklch(0.9_0.1_55/0.55)] ring-1 ring-white/70 dark:ring-white/25" />
          <span className="absolute inset-[26%] rounded-full bg-[radial-gradient(circle_at_30%_25%,oklch(1_0_0/0.6),transparent_55%)]" />
        </>
      )}

      {/* future predicted period — delicate dashed halo */}
      {isPredicted && (
        <span className="absolute inset-[18%] rounded-full border border-dashed border-primary/55 bg-petal/15 dark:bg-primary/10" />
      )}

      {/* today — graceful outer ring */}
      {isToday && !isOvulation && (
        <span className="absolute inset-[8%] rounded-full ring-1 ring-foreground/30" />
      )}

      <span
        className={`relative z-10 font-display text-[12px] tabular-nums ${isPeriod
          ? "font-medium text-primary-foreground"
          : isEstimatedPeriod
            ? "font-normal text-foreground/85 dark:text-foreground/90"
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
