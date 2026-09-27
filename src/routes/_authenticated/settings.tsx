import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion, AnimatePresence } from "motion/react";
import {
  Moon,
  Sun,
  Sparkles,
  Heart,
  Wind,
  Bell,
  BellOff,
  ChevronLeft,
  Feather,
  Fingerprint,
  Lock,
  Download,
  Clock,
  Waves,
  LogOut,
} from "lucide-react";
import { useEffect, useState } from "react";
import { clearProfile } from "@/lib/profile-store";
import { clearLocalJournal } from "@/lib/journal-store";
import { clearLocalDailyLogs } from "@/lib/daily-log-store";
import { clearLocalMoods } from "@/lib/mood-store";
import { clearLocalSymptoms } from "@/lib/symptoms-store";
import { supabase } from "@/integrations/supabase/client";
import { useSettings, type AffirmationFrequency, type ReminderTime } from "@/lib/settings-store";
import { downloadBloomArchive } from "@/lib/data-export";
import { clearLocalSettings } from "@/lib/settings-store";
import { clearConversationStore } from "@/lib/companion/conversation-store";
import { clearLocalNourish } from "@/lib/nourish/nourish-store";
import { getLastKnownUserId, clearLastKnownUserId } from "@/lib/session";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/settings")({
  component: SettingsScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="settings" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — gentle settings" },
      {
        name: "description",
        content:
          "Tune your sanctuary. Theme, comfort, privacy, and reminders — all softly arranged.",
      },
    ],
  }),
});

function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof document === "undefined") return "dark";
    return document.documentElement.classList.contains("dark") ? "dark" : "light";
  });
  useEffect(() => {
    const stored = localStorage.getItem("bloom-theme") as "light" | "dark" | null;
    const next = stored ?? (document.documentElement.classList.contains("dark") ? "dark" : "light");
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
  }, []);
  const toggle = () =>
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      localStorage.setItem("bloom-theme", next);
      return next;
    });
  return { theme, toggle };
}

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: 0.05 * i, duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

function SettingsScreen() {
  const { theme, toggle } = useTheme();
  const { settings, update } = useSettings();
  const change = <K extends keyof typeof settings>(key: K, value: (typeof settings)[K]) => {
    void update(key, value);
  };

  return (
    <div className="relative min-h-screen overflow-hidden pb-24">
      {/* ambient glows */}
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-60 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-32 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-14">
        {/* Header */}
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
              Tune your sanctuary
            </p>
            <h1 className="mt-1 font-display text-xl font-medium leading-tight">
              <span className="bg-gradient-to-r from-petal to-lavender bg-clip-text text-transparent">
                Settings
              </span>
            </h1>
          </div>
          <motion.button
            onClick={toggle}
            whileTap={{ scale: 0.9 }}
            className="glass relative flex h-10 w-10 items-center justify-center rounded-full shadow-soft"
            aria-label="Toggle theme"
          >
            <AnimatePresence mode="wait" initial={false}>
              {theme === "dark" ? (
                <motion.span
                  key="moon"
                  initial={{ rotate: -90, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  exit={{ rotate: 90, opacity: 0 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <Moon className="h-4 w-4 text-petal" />
                </motion.span>
              ) : (
                <motion.span
                  key="sun"
                  initial={{ rotate: 90, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  exit={{ rotate: -90, opacity: 0 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <Sun className="h-4 w-4 text-petal" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        </motion.div>

        {/* Intro whisper */}
        <motion.p
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="mt-5 text-center text-[12px] italic leading-snug text-muted-foreground"
        >
          Soft choices, made with care. Tune Bloom until it feels like home.
        </motion.p>

        {/* Comfort preferences */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={3}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Heart className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />
            <span className="text-[11px] uppercase tracking-wider">Comfort preferences</span>
          </div>
          <div className="mt-3 space-y-2">
            <ComfortRow
              icon={<Feather className="h-4 w-4" />}
              label="Comfort mode"
              hint="Softer visual tone and gentler pacing"
              active={settings.comfortMode}
              onToggle={() => change("comfortMode", !settings.comfortMode)}
            />
            <ComfortRow
              icon={<Waves className="h-4 w-4" />}
              label="Reduced motion"
              hint="Lower motion, fewer accents"
              active={settings.reducedMotion}
              onToggle={() => change("reducedMotion", !settings.reducedMotion)}
            />
          </div>
        </motion.section>

        {/* Notifications & reminders */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Bell className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />
            <span className="text-[11px] uppercase tracking-wider">Notifications & reminders</span>
          </div>
          <div className="mt-3 space-y-2">
            <ComfortRow
              icon={<Bell className="h-4 w-4" />}
              label="Gentle reminders"
              active={false}
              disabled
              hint="Not available in this web app yet"
              onToggle={() => undefined}
            />
            <ComfortRow
              icon={<Wind className="h-4 w-4" />}
              label="Calming notifications"
              active={false}
              disabled
              hint="Not available in this web app yet"
              onToggle={() => undefined}
            />
            <ComfortRow
              icon={<BellOff className="h-4 w-4" />}
              label="Quiet hours"
              hint="Not available in this web app yet"
              active={false}
              disabled
              onToggle={() => undefined}
            />
          </div>

          {/* Reminder time */}
          <div className="mt-4 rounded-2xl bg-gradient-to-br from-peach/40 to-blush/30 p-3.5 shadow-soft dark:from-peach/20 dark:to-blush/10">
            <div className="flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                When to whisper
              </p>
            </div>
            <div className="mt-2 flex gap-2">
              {(["morning", "midday", "evening"] as ReminderTime[]).map((t) => {
                const active = settings.reminderTime === t;
                return (
                  <motion.button
                    key={t}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => undefined}
                    disabled
                    className={`relative flex-1 rounded-full px-3 py-1.5 text-[11px] font-medium capitalize transition-all opacity-50 ${
                      active
                        ? "text-primary-foreground"
                        : "bg-white/50 text-muted-foreground dark:bg-white/5"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="reminder-pill"
                        className="absolute inset-0 -z-0 rounded-full bg-gradient-hero shadow-soft"
                      />
                    )}
                    <span className="relative z-10">{t}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Affirmation frequency */}
          <div className="mt-3 rounded-2xl bg-gradient-to-br from-lavender/40 to-blush/30 p-3.5 shadow-soft dark:from-lavender/20 dark:to-blush/10">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Affirmation frequency
            </p>
            <div className="mt-2 flex gap-2">
              {(["daily", "gentle", "quiet"] as AffirmationFrequency[]).map((f) => {
                const active = settings.affirmationFrequency === f;
                return (
                  <motion.button
                    key={f}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => undefined}
                    disabled
                    className={`relative flex-1 rounded-full px-3 py-1.5 text-[11px] font-medium capitalize transition-all opacity-50 ${
                      active
                        ? "text-primary-foreground"
                        : "bg-white/50 text-muted-foreground dark:bg-white/5"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="affirm-pill"
                        className="absolute inset-0 -z-0 rounded-full bg-gradient-hero shadow-soft"
                      />
                    )}
                    <span className="relative z-10">{f}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </motion.section>

        {/* Privacy & biometrics */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Lock className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />
            <span className="text-[11px] uppercase tracking-wider">Privacy & safekeeping</span>
          </div>
          <div className="mt-3 space-y-2">
            <ComfortRow
              icon={<Lock className="h-4 w-4" />}
              label="Private mode"
              hint="Hide sensitive content from previews"
              active={settings.privateMode}
              onToggle={() => change("privateMode", !settings.privateMode)}
            />
            <ComfortRow
              icon={<Fingerprint className="h-4 w-4" />}
              label="Biometric unlock"
              hint="Not available in this web app yet"
              active={false}
              disabled
              onToggle={() => undefined}
            />
          </div>
        </motion.section>

        {/* Export data */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={6}
          className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-lavender p-5 shadow-float"
        >
          <Sparkles className="absolute right-5 top-5 h-4 w-4 text-secondary-foreground/60" />
          <div className="flex items-center gap-2 text-secondary-foreground/80">
            <Download className="h-3 w-3" strokeWidth={1.6} />
            <span className="text-[10px] uppercase tracking-[0.22em]">
              Your story, in your hands
            </span>
          </div>
          <h2 className="mt-2 font-display text-lg font-medium text-secondary-foreground">
            Export your data
          </h2>
          <p className="mt-1 text-[12px] italic leading-snug text-secondary-foreground/85">
            A gentle archive of your reflections, cycles, and care — yours to keep.
          </p>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            whileHover={{ y: -1 }}
            onClick={() => {
              if (downloadBloomArchive()) toast.success("Your Bloom archive is ready to download.");
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/40 px-4 py-2 text-[12px] font-medium text-secondary-foreground shadow-soft backdrop-blur-md ring-1 ring-white/40 dark:bg-white/10 dark:ring-white/10"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
            Download my archive
          </motion.button>
        </motion.section>

        {/* Log out */}
        <LogOutBlock />

        {/* Closing whisper */}
        <motion.p
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={7}
          className="mt-6 text-center text-[12px] italic leading-snug text-muted-foreground"
        >
          Every setting is a small act of care.
        </motion.p>
      </main>
    </div>
  );
}

function ComfortRow({
  icon,
  label,
  hint,
  active,
  disabled = false,
  onToggle,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  active: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      aria-pressed={active}
      className="flex w-full items-center gap-3 rounded-2xl bg-white/40 p-3 text-left shadow-soft ring-1 ring-white/40 backdrop-blur-md transition hover:bg-white/55 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white/5 dark:ring-white/10 dark:hover:bg-white/10"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blush/60 to-lavender/40 text-primary shadow-soft">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium leading-tight">{label}</p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
      </div>
      <motion.span
        animate={{ backgroundColor: active ? "oklch(0.78 0.13 12)" : "oklch(0.9 0.02 20 / 0.5)" }}
        className="relative flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 shadow-soft"
      >
        <motion.span
          animate={{ x: active ? 20 : 0 }}
          transition={{ type: "spring", stiffness: 400, damping: 28 }}
          className="block h-5 w-5 rounded-full bg-white shadow-soft"
        />
      </motion.span>
    </button>
  );
}

function LogOutBlock() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const onLogOut = async () => {
    // Stop in-flight queries, then drop every cached authenticated payload.
    await queryClient.cancelQueries();
    queryClient.clear();
    // Capture user id before ending session to clear user-scoped local caches
    const userId = getLastKnownUserId();
    // End the session, then wipe local copies of private per-user data.
    await supabase.auth.signOut();
    clearProfile();
    clearLocalSettings();
    clearLocalJournal();
    clearLocalDailyLogs();
    clearLocalMoods();
    clearLocalSymptoms();
    clearConversationStore();
    clearLocalNourish(userId);
    clearLastKnownUserId();
    // Replace history so Back cannot restore a usable protected screen.
    navigate({ to: "/sign-in", search: { redirect: undefined }, replace: true });
  };
  return (
    <motion.section variants={fadeUp} initial="hidden" animate="show" custom={7} className="mt-6">
      <AnimatePresence mode="wait" initial={false}>
        {!confirming ? (
          <motion.button
            key="logout"
            type="button"
            onClick={() => setConfirming(true)}
            whileTap={{ scale: 0.98 }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="glass flex w-full items-center justify-center gap-2 rounded-full px-5 py-3.5 text-[13px] font-medium text-foreground/80 shadow-soft ring-1 ring-white/40 transition hover:text-foreground dark:ring-white/10"
          >
            <LogOut className="h-4 w-4 text-petal" strokeWidth={1.7} />
            Log out
          </motion.button>
        ) : (
          <motion.div
            key="confirm"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="glass rounded-3xl p-5 text-center shadow-soft"
          >
            <p className="font-display text-[15px] font-medium leading-snug">Step away for now?</p>
            <p className="mt-1 text-[12px] italic leading-snug text-muted-foreground">
              We'll keep your sanctuary just as you left it.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="flex-1 rounded-full bg-white/40 px-4 py-2.5 text-[12px] font-medium text-foreground/80 shadow-soft ring-1 ring-white/40 transition hover:bg-white/55 dark:bg-white/5 dark:ring-white/10"
              >
                Stay a while
              </button>
              <button
                type="button"
                onClick={onLogOut}
                className="bg-gradient-hero flex-1 rounded-full px-4 py-2.5 text-[12px] font-medium text-primary-foreground shadow-soft"
              >
                Yes, log out
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <p className="mt-3 text-center text-[11px] italic text-muted-foreground">
        You are always welcome back.
      </p>
    </motion.section>
  );
}
