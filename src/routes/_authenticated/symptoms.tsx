import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeft, Check, Sparkles, Heart, Flower2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/symptoms")({
  component: SymptomsScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="cycle" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — log your symptoms" },
      {
        name: "description",
        content:
          "Gently note how your body and heart feel today. Select what resonates and save with care.",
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

import { SYMPTOM_GROUPS, type SymptomCategory } from "@/lib/symptom-catalog";

const CATEGORY_ICONS: Record<SymptomCategory, React.ComponentType<{ className?: string }>> = {
  physical: Flower2,
  emotional: Heart,
  wellness: Sparkles,
};

import {
  getSymptomsFor,
  setSymptomsFor,
  SYMPTOMS_EVENT,
  SYMPTOMS_STORAGE_KEY,
  todayKey,
} from "@/lib/symptoms-store";
import { AUTH_CLEANUP_EVENT } from "@/lib/auth-session-cleanup";
import { useLocalDayRollover } from "@/lib/date-rollover";

export function loadTodaysSymptoms(): string[] {
  return getSymptomsFor(todayKey());
}

export interface SymptomsSaveScheduleDeps {
  saveTimerRef: { current: ReturnType<typeof setTimeout> | null };
  targetDateKey: string;
  getCurrentDateKey: () => string;
  sessionEpoch: number;
  getSessionEpoch: () => number;
  isMounted: () => boolean;
  onNavigate: () => void;
  delayMs?: number;
}

export function scheduleSymptomsSaveRedirect(deps: SymptomsSaveScheduleDeps): void {
  if (deps.saveTimerRef.current !== null) {
    clearTimeout(deps.saveTimerRef.current);
    deps.saveTimerRef.current = null;
  }
  deps.saveTimerRef.current = setTimeout(() => {
    deps.saveTimerRef.current = null;
    if (
      !deps.isMounted() ||
      deps.getSessionEpoch() !== deps.sessionEpoch ||
      deps.getCurrentDateKey() !== deps.targetDateKey
    ) {
      return;
    }
    deps.onNavigate();
  }, deps.delayMs ?? 900);
}

function SymptomsScreen() {
  const navigate = useNavigate();
  const today = useLocalDayRollover(false);
  const activeDateKey = today ? todayKey(today) : todayKey();
  const [selected, setSelected] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  const mountedRef = useRef(true);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionEpochRef = useRef(0);
  const activeDateKeyRef = useRef(activeDateKey);
  const prevDateKeyRef = useRef<string | null>(null);

  activeDateKeyRef.current = activeDateKey;

  const clearPendingSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingSaveTimer();
    };
  }, [clearPendingSaveTimer]);

  useEffect(() => {
    if (prevDateKeyRef.current !== null && prevDateKeyRef.current !== activeDateKey) {
      clearPendingSaveTimer();
      setSaved(false);
    }
    prevDateKeyRef.current = activeDateKey;
    setSelected(getSymptomsFor(activeDateKey));

    const onSymptomsChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { dateKey?: string; symptoms?: string[] }
        | undefined;
      if (detail?.dateKey === activeDateKey && Array.isArray(detail.symptoms)) {
        setSelected(detail.symptoms);
      } else if (detail?.dateKey === "*") {
        setSelected(getSymptomsFor(activeDateKey));
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SYMPTOMS_STORAGE_KEY) {
        setSelected(getSymptomsFor(activeDateKey));
      }
    };

    const onAuthCleanup = () => {
      sessionEpochRef.current += 1;
      clearPendingSaveTimer();
      setSaved(false);
      setSelected(getSymptomsFor(activeDateKey));
    };

    window.addEventListener(SYMPTOMS_EVENT, onSymptomsChange);
    window.addEventListener("storage", onStorage);
    window.addEventListener(AUTH_CLEANUP_EVENT, onAuthCleanup);
    return () => {
      window.removeEventListener(SYMPTOMS_EVENT, onSymptomsChange);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(AUTH_CLEANUP_EVENT, onAuthCleanup);
    };
  }, [activeDateKey, clearPendingSaveTimer]);

  const toggle = (s: string) =>
    setSelected((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const totalSelected = selected.length;
  const summary = useMemo(() => {
    if (totalSelected === 0) return "Nothing to note yet — and that's okay.";
    if (totalSelected === 1) return "One gentle note for today.";
    return `${totalSelected} gentle notes for today.`;
  }, [totalSelected]);

  const save = () => {
    const targetDateKey = activeDateKeyRef.current;
    const capturedEpoch = sessionEpochRef.current;
    setSymptomsFor(targetDateKey, selected);
    setSaved(true);
    scheduleSymptomsSaveRedirect({
      saveTimerRef,
      targetDateKey,
      getCurrentDateKey: () => activeDateKeyRef.current,
      sessionEpoch: capturedEpoch,
      getSessionEpoch: () => sessionEpochRef.current,
      isMounted: () => mountedRef.current,
      onNavigate: () => navigate({ to: "/dashboard" }),
    });
  };

  return (
    <div className="relative min-h-screen overflow-hidden pb-40">
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-20 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-14">
        <motion.header
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={0}
          className="flex items-center justify-between"
        >
          <button
            onClick={() => navigate({ to: "/dashboard" })}
            aria-label="Back to dashboard"
            className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Today</p>
          <div className="h-10 w-10" />
        </motion.header>

        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="mt-6"
        >
          <h1 className="font-display text-3xl font-medium leading-tight">
            How are you
            <br />
            <span className="bloom-heading-gradient">
              feeling today?
            </span>
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Tap whatever resonates. Nothing here is wrong.
          </p>
        </motion.section>

        {SYMPTOM_GROUPS.map((cat, idx) => {
          const Icon = CATEGORY_ICONS[cat.key];

          return (
            <motion.section
              key={cat.key}
              variants={fadeUp}
              initial="hidden"
              animate="show"
              custom={2 + idx}
              className="glass mt-6 rounded-3xl p-5 shadow-soft"
            >
              <div className="mb-4 flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-blush/70 to-lavender/70">
                  <Icon className="h-4 w-4 text-foreground/80" />
                </div>
                <div>
                  <h2 className="font-display text-base font-medium">{cat.label}</h2>
                  <p className="text-[11px] text-muted-foreground">{cat.whisper}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {[...cat.items]
                  .sort((a, b) => Number(selected.includes(b)) - Number(selected.includes(a)))
                  .map((s) => {
                    const active = selected.includes(s);
                    return (
                      <motion.button
                        layout
                        whileTap={{ scale: 0.94 }}
                        key={s}
                        onClick={() => toggle(s)}
                        className={`rounded-full px-4 py-2 text-xs capitalize transition-all ${
                          active
                            ? "bg-primary text-primary-foreground shadow-soft"
                            : "glass text-foreground"
                        }`}
                      >
                        {active ? "✓ " : "+ "}
                        {s}
                      </motion.button>
                    );
                  })}
              </div>
            </motion.section>
          );
        })}

        <motion.p
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={6}
          className="mt-6 text-center text-xs text-muted-foreground"
        >
          {summary}
        </motion.p>
      </main>

      {/* Save bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 px-5 pb-6 pt-4">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
        <motion.button
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          whileTap={{ scale: 0.97 }}
          onClick={save}
          className="relative mx-auto flex w-full max-w-md items-center justify-center gap-2 rounded-full bg-primary px-6 py-4 text-sm font-medium text-primary-foreground shadow-float"
        >
          <AnimatePresence mode="wait">
            {saved ? (
              <motion.span
                key="saved"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex items-center gap-2"
              >
                <Check className="h-4 w-4" /> Saved with care
              </motion.span>
            ) : (
              <motion.span
                key="save"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                Save today's reflections
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>
      </div>
    </div>
  );
}
