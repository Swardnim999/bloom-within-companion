import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { BottomNav } from "@/components/bottom-nav";
import { useAuthenticatedNav } from "@/components/navigation/AuthenticatedNavContext";
import { organicFadeUp } from "@/lib/motion/bloom-motion";
import {
  AffirmationLightWash,
  AffirmationQuoteText,
  AffirmationRefreshButton,
  useAffirmationReveal,
} from "@/components/motion/AffirmationReveal";
import { CompanionEntryButton } from "@/components/companion-entry-button";
import { motion, AnimatePresence } from "motion/react";
import {
  Moon,
  Sparkles,
  Flower2,
  Home,
  CalendarDays,
  BookHeart,
  User,
  Heart,
  Wind,
  Star,
  Droplets,
  Feather,
  ChevronRight,
  Settings as SettingsIcon,
  UtensilsCrossed,
} from "lucide-react";
import { useProfile, displayName } from "@/lib/profile-store";
import {
  useJournalEntries,
  relativeDateLabel,
  type JournalEntry,
  countCurrentMonthJournalDays,
} from "@/lib/journal-store";
import { moodToLabel } from "@/lib/mood-store";
import { useHydrationStats } from "@/lib/daily-log-store";
import {
  useSelfCareTimeline,
  useTodaySelfCareCheckIns,
  type TimelineIcon,
} from "@/lib/self-care-timeline";
import { useRestfulDays, RESTFUL_EXPLANATION } from "@/lib/restful-days";
import {
  usePhaseInsights,
  NOT_ENOUGH_YET,
  type PhaseName,
  type PhaseInsight,
  type Tally,
} from "@/lib/emotional-patterns";
import { setCompanionHandoff } from "@/lib/companion/ambient-handoff";
import { getLocalAffirmationDateKey, useAffirmation } from "@/lib/affirmations";

export const Route = createFileRoute("/_authenticated/me")({
  component: MeScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="me" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — your sanctuary" },
      {
        name: "description",
        content: "A gentle self-care sanctuary. Reflect on your wellness and feel held.",
      },
    ],
  }),
});

const fadeUp = organicFadeUp;

const reflectionStyles = [
  { icon: Feather, tone: "from-blush/60 to-petal/30" },
  { icon: Wind, tone: "from-lavender/60 to-secondary/30" },
  { icon: Heart, tone: "from-peach/60 to-accent/30" },
];

type HabitKey = "hydration" | "journal" | "selfcare" | "rest";

const habitTemplates: {
  key: HabitKey;
  icon: typeof Droplets;
  label: string;
  tone: string;
}[] = [
  {
    key: "hydration",
    icon: Droplets,
    label: "Hydration",
    tone: "from-lavender/70 to-secondary/40",
  },
  {
    key: "journal",
    icon: BookHeart,
    label: "Journal moments",
    tone: "from-blush/70 to-petal/40",
  },
  {
    key: "selfcare",
    icon: Heart,
    label: "Self-care",
    tone: "from-peach/70 to-accent/40",
  },
  {
    key: "rest",
    icon: Moon,
    label: "Restful days",
    tone: "from-secondary/70 to-lavender/40",
  },
];

const emotionalPatterns: { phase: PhaseName; tone: string }[] = [
  { phase: "Follicular", tone: "from-peach/50 to-blush/30" },
  { phase: "Ovulation", tone: "from-blush/50 to-petal/30" },
  { phase: "Luteal", tone: "from-lavender/50 to-secondary/30" },
  { phase: "Menstrual", tone: "from-secondary/50 to-lavender/30" },
];

export function NourishSanctuaryCard() {
  return (
    <Link
      to="/nourish"
      aria-label="Open Nourish plan and meals"
      className="group glass relative flex items-center justify-between overflow-hidden rounded-3xl p-5 shadow-soft transition hover:shadow-glow focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
    >
      <div className="pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br from-blush/40 via-lavender/30 to-petal/20 opacity-70" />
      <div className="relative z-10 flex items-center gap-3.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/70 text-petal shadow-soft backdrop-blur-md dark:bg-white/10">
          <UtensilsCrossed className="h-5 w-5" strokeWidth={1.7} />
        </div>
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-[oklch(0.50_0.14_8)] dark:text-petal">
              Nourish
            </span>
            <span className="inline-block h-1 w-1 rounded-full bg-petal/60" />
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              Today's plan
            </span>
          </div>
          <p className="mt-0.5 font-display text-base font-medium text-foreground">
            Mindful meals & rhythm
          </p>
          <p className="text-xs text-muted-foreground">
            Gentle, peaceful daily nourishment tailored to you
          </p>
        </div>
      </div>
      <ChevronRight className="relative z-10 h-4 w-4 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
    </Link>
  );
}

export function MeScreen() {
  const { hasPersistentNav, hasAmbientBackdrop } = useAuthenticatedNav();
  const [openHabit, setOpenHabit] = useState<HabitKey | null>(null);
  const [openPhase, setOpenPhase] = useState<PhaseName | null>(null);
  const personalAffirmation = useAffirmation({ surface: "me", category: "personal" });
  const personalAffirmationReveal = useAffirmationReveal({
    index: personalAffirmation.index,
    scopeKey: `me:personal:${getLocalAffirmationDateKey()}`,
  });
  const profile = useProfile();
  const [isHydrated, setIsHydrated] = useState(false);

  useState(() => {
    if (typeof window !== "undefined") {
      setIsHydrated(true);
    }
  });

  const name = isHydrated ? displayName(profile, "friend") : "friend";
  const { entries: journal } = useJournalEntries();
  const journalDays = countCurrentMonthJournalDays(journal);
  const navigate = useNavigate();
  const hydration = useHydrationStats();
  const todaySelfCare = useTodaySelfCareCheckIns();
  const restfulDays = useRestfulDays(30);
  const phaseInsights = usePhaseInsights(profile);
  const supportedReflections = Object.values(phaseInsights)
    .filter((insight) => insight.hasData)
    .slice(0, reflectionStyles.length)
    .map((insight, i) => ({
      ...reflectionStyles[i],
      text: insight.gentleInsight ?? insight.cardNote,
    }));
  const reflections = supportedReflections.length
    ? supportedReflections
    : [{ ...reflectionStyles[0], text: NOT_ENOUGH_YET }];
  const habitItems = habitTemplates.map((h) => {
    if (h.key === "journal") {
      return {
        ...h,
        value: journalDays === 0 ? "No journal moments yet" : `${journalDays} journal days`,
      };
    }
    if (h.key === "hydration") {
      return {
        ...h,
        value: !hydration.hasData
          ? "No sips yet"
          : hydration.streak > 0
            ? `Streak: ${hydration.streak} ${hydration.streak === 1 ? "day" : "days"}`
            : `${hydration.weeklyAverage} avg / day`,
      };
    }
    if (h.key === "selfcare") {
      return {
        ...h,
        value:
          todaySelfCare === 0
            ? "No moments today"
            : `${todaySelfCare} ${todaySelfCare === 1 ? "moment" : "moments"} today`,
      };
    }
    return {
      ...h,
      value:
        restfulDays.length === 0
          ? "No restful days yet"
          : `${restfulDays.length} ${restfulDays.length === 1 ? "restful day" : "restful days"}`,
    };
  });

  return (
    <div className="relative min-h-screen overflow-hidden pb-32">
      {/* ambient glows (standalone fallback when persistent backdrop is inactive) */}
      {!hasAmbientBackdrop && (
        <>
          <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
          <div className="pointer-events-none absolute top-60 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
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
          <div>
            <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
              Your sanctuary
            </p>
            <h1 className="mt-1 font-display text-2xl font-medium leading-tight">
              <span className="bloom-heading-gradient">
                A space for you
              </span>
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <CompanionEntryButton />
            <Link
              to="/settings"
              className="glass flex h-10 w-10 items-center justify-center rounded-full shadow-soft transition hover:shadow-glow"
              aria-label="Open settings"
            >
              <SettingsIcon className="h-4 w-4 text-petal" strokeWidth={1.6} />
            </Link>
          </div>
        </motion.div>

        {/* Profile / identity card */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="mt-6"
        >
          <Link
            to="/profile"
            aria-label="Open your profile"
            className="group relative block overflow-hidden rounded-[2rem] bg-gradient-hero p-6 shadow-float transition hover:shadow-glow focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <div className="pointer-events-none absolute inset-0 opacity-60 [background:radial-gradient(140%_100%_at_10%_0%,oklch(1_0.05_15/0.35),transparent_60%),radial-gradient(120%_90%_at_90%_100%,oklch(0.88_0.08_305/0.35),transparent_60%)] dark:[background:radial-gradient(140%_100%_at_10%_0%,oklch(0.55_0.15_12/0.45),transparent_60%),radial-gradient(120%_90%_at_90%_100%,oklch(0.48_0.16_300/0.4),transparent_60%)]" />
            <div className="pointer-events-none absolute inset-0 rounded-[2rem] ring-1 ring-inset ring-white/30 dark:ring-white/10" />
            <Flower2 className="absolute -top-4 -right-4 h-28 w-28 text-white/20" strokeWidth={1} />
            <Star className="absolute bottom-4 left-6 h-3 w-3 text-white/40" />
            <Star className="absolute top-10 right-16 h-2 w-2 text-white/60" />

            <div className="relative flex items-center gap-4">
              <motion.div
                whileHover={{ scale: 1.04, rotate: 2 }}
                className="relative flex h-16 w-16 items-center justify-center rounded-3xl bg-white/45 shadow-glow ring-1 ring-white/60 backdrop-blur-md dark:bg-white/25 dark:ring-white/35"
              >
                <Flower2 className="h-8 w-8 text-primary-foreground dark:text-white" strokeWidth={1.4} />
                <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-[oklch(0.50_0.14_8)] shadow-soft dark:text-rose-500">
                  <Heart className="h-2.5 w-2.5 fill-current" />
                </span>
              </motion.div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-primary-foreground/90">
                  Welcome back, gently
                </p>
                <p className="mt-1 font-display text-xl font-medium leading-tight text-primary-foreground">
                  Hi, {name}
                </p>
                <p className="mt-1 text-[12px] italic leading-snug text-primary-foreground/90">
                  Tap to tend to your details
                </p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-primary-foreground/85 transition-transform group-hover:translate-x-0.5" />
            </div>
          </Link>
        </motion.section>

        {/* Nourish meal plan entry */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={2}
          className="mt-5"
        >
          <NourishSanctuaryCard />
        </motion.section>

        {/* Emotional reflections */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={2}
          className="glass mt-5 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />
            <span className="text-[11px] uppercase tracking-wider">A gentle reflection</span>
          </div>
          <div className="mt-3 space-y-2.5">
            {reflections.map(({ icon: Icon, text, tone }, i) => (
              <motion.div
                key={i}
                whileHover={{ x: 2 }}
                className={`flex items-start gap-3 rounded-2xl bg-gradient-to-br ${tone} p-3.5 shadow-soft`}
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/65 text-primary shadow-soft dark:bg-white/10">
                  <Icon className="h-4 w-4" strokeWidth={1.6} />
                </div>
                <p className="pt-1 text-[13px] italic leading-snug text-foreground/85">{text}</p>
              </motion.div>
            ))}
          </div>
        </motion.section>

        {/* Wellness habits */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={3}
          className="mt-5"
        >
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="font-display text-base font-medium">Gentle care, gently kept</h2>
            <span className="text-[11px] text-muted-foreground">This moon</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {habitItems.map(({ key, icon: Icon, label, value, tone }) => (
              <motion.button
                key={key}
                type="button"
                onClick={() => {
                  if (key === "journal") {
                    navigate({ to: "/journal" });
                  } else {
                    setOpenHabit(key);
                  }
                }}
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.98 }}
                className="glass relative overflow-hidden rounded-2xl p-4 text-left shadow-soft transition hover:shadow-glow"
              >
                <div
                  className={`pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br ${tone} opacity-60`}
                />
                <div className="relative z-10 flex h-9 w-9 items-center justify-center rounded-xl bg-white/70 text-primary shadow-soft dark:bg-white/10">
                  <Icon className="h-4 w-4" strokeWidth={1.6} />
                </div>
                <p className="relative z-10 mt-3 text-[10px] uppercase tracking-wider text-muted-foreground">
                  {label}
                </p>
                <p className="relative z-10 mt-0.5 font-display text-lg font-medium">{value}</p>
              </motion.button>
            ))}
          </div>
        </motion.section>

        <HabitSheet openKey={openHabit} onClose={() => setOpenHabit(null)} journal={journal} />

        {/* Emotional patterns */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="glass mt-5 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Moon className="h-3.5 w-3.5 text-lavender" strokeWidth={1.6} />
            <span className="text-[11px] uppercase tracking-wider">Emotional patterns</span>
          </div>
          <p className="mt-2 text-[12px] italic text-muted-foreground">
            A poem of how you've been moving through your cycle.
          </p>
          <div className="mt-3 space-y-2.5">
            {emotionalPatterns.map((p, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setOpenPhase(p.phase)}
                aria-label={`Open ${p.phase} reflection`}
                className={`relative flex w-full items-center justify-between rounded-2xl bg-gradient-to-br ${p.tone} p-3.5 text-left shadow-soft transition hover:brightness-[1.03] active:scale-[0.99]`}
              >
                <div>
                  <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                    {p.phase}
                  </p>
                  <p className="mt-0.5 text-[13px] italic leading-snug text-foreground/85">
                    {phaseInsights[p.phase].cardNote}
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/70" />
              </button>
            ))}
          </div>
        </motion.section>

        <PhaseSheet
          insight={openPhase ? phaseInsights[openPhase] : null}
          onClose={() => setOpenPhase(null)}
        />

        {/* Gentle affirmation */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="relative mt-5 overflow-hidden rounded-3xl bg-gradient-peach p-6 text-center shadow-float"
        >
          <AffirmationLightWash
            revealToken={personalAffirmationReveal.revealToken}
            prefersReducedMotion={personalAffirmationReveal.prefersReducedMotion}
          />
          <Star className="absolute left-6 top-6 h-3 w-3 text-white/60" />
          <Star className="absolute right-8 top-10 h-2 w-2 text-white/70" />
          <Flower2 className="absolute -bottom-4 -left-4 h-24 w-24 text-white/20" strokeWidth={1} />

          <AffirmationRefreshButton
            onClick={() => personalAffirmationReveal.triggerRefresh(personalAffirmation.refresh)}
            revealToken={personalAffirmationReveal.revealToken}
            prefersReducedMotion={personalAffirmationReveal.prefersReducedMotion}
            className="absolute right-3 top-3 z-10 p-1 text-accent-foreground/80 transition hover:text-accent-foreground"
          />

          <AffirmationQuoteText
            revealToken={personalAffirmationReveal.revealToken}
            prefersReducedMotion={personalAffirmationReveal.prefersReducedMotion}
            className="relative min-h-[3rem] pt-5 font-display text-[15px] italic leading-relaxed text-accent-foreground"
          >
            &ldquo;{personalAffirmation.text}&rdquo;
          </AffirmationQuoteText>
        </motion.section>
      </main>

      {/* Standalone fallback BottomNav when rendered outside persistent AuthenticatedLayoutShell */}
      {!hasPersistentNav && <BottomNav currentTab="me" />}
    </div>
  );
}

const habitMeta: Record<
  HabitKey,
  { title: string; subtitle: string; tone: string; icon: typeof Droplets }
> = {
  hydration: {
    title: "Your hydration, gently held",
    subtitle: "Your hydration story starts with one glass",
    tone: "from-lavender/60 to-secondary/30",
    icon: Droplets,
  },
  journal: {
    title: "Recent journal moments",
    subtitle: "A few pages from this week",
    tone: "from-blush/60 to-petal/30",
    icon: BookHeart,
  },
  selfcare: {
    title: "Your self-care timeline",
    subtitle: "Small, kind things you chose",
    tone: "from-peach/60 to-accent/30",
    icon: Heart,
  },
  rest: {
    title: "Restful days, softly counted",
    subtitle: "Gentle days from your last 30\u00a0days.",
    tone: "from-secondary/60 to-lavender/30",
    icon: Moon,
  },
};

function HabitSheet({
  openKey,
  onClose,
  journal,
}: {
  openKey: HabitKey | null;
  onClose: () => void;
  journal: JournalEntry[];
}) {
  const hydration = useHydrationStats();
  const metaFor = (key: HabitKey) =>
    key === "hydration"
      ? {
          ...habitMeta.hydration,
          subtitle: hydration.hasData
            ? `7-day flow · current streak ${hydration.streak} ${hydration.streak === 1 ? "day" : "days"}`
            : "Your hydration story starts with one glass",
        }
      : habitMeta[key];

  return (
    <AnimatePresence>
      {openKey && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/20 px-4 pb-4 backdrop-blur-sm sm:items-center"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="glass relative max-h-[82vh] w-full max-w-md overflow-hidden rounded-3xl p-6 shadow-float"
          >
            <div
              className={`pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br ${habitMeta[openKey].tone} opacity-60`}
            />
            <SheetHeader meta={metaFor(openKey)} onClose={onClose} />
            <div className="relative z-10 mt-5 max-h-[58vh] overflow-y-auto pr-1">
              {openKey === "hydration" && <HydrationView />}
              {openKey === "journal" && <JournalView entries={journal} />}
              {openKey === "selfcare" && <SelfCareView />}
              {openKey === "rest" && <RestView />}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function SheetHeader({
  meta,
  onClose,
}: {
  meta: { title: string; subtitle: string; icon: typeof Droplets };
  onClose: () => void;
}) {
  const Icon = meta.icon;
  return (
    <div className="relative z-10 flex items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/70 text-primary shadow-soft dark:bg-white/10">
          <Icon className="h-4 w-4" strokeWidth={1.6} />
        </div>
        <div>
          <h3 className="font-display text-lg font-medium leading-tight">{meta.title}</h3>
          <p className="mt-0.5 text-[11px] italic text-muted-foreground">{meta.subtitle}</p>
        </div>
      </div>
      <button
        onClick={onClose}
        className="rounded-full p-1 text-muted-foreground transition hover:text-foreground"
        aria-label="Close"
      >
        <span className="text-lg leading-none">×</span>
      </button>
    </div>
  );
}

function HydrationView() {
  const max = 8;
  const { history, streak, weeklyAverage, today, hasData } = useHydrationStats();
  if (!hasData) {
    return (
      <div className="rounded-2xl bg-white/55 p-6 text-center shadow-soft dark:bg-white/5">
        <p className="font-display text-base">No sips recorded yet</p>
        <p className="mt-2 text-[12px] italic text-muted-foreground">
          Add a glass on your Home screen and your hydration will gather here.
        </p>
      </div>
    );
  }
  return (
    <div>
      <div className="flex items-end justify-between gap-2 rounded-2xl bg-white/55 p-4 shadow-soft dark:bg-white/5">
        {history.map((d, i) => {
          const pct = Math.min(1, d.glasses / max);
          return (
            <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
              <div className="relative flex h-24 w-full items-end justify-center">
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${pct * 100}%` }}
                  transition={{ delay: 0.05 * i, duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  className="w-3 rounded-full bg-gradient-to-t from-lavender to-secondary shadow-soft"
                />
              </div>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                {d.day}
              </span>
              <span className="text-[10px] text-foreground/70">{d.glasses}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white/55 p-3 shadow-soft dark:bg-white/5">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Current streak
          </p>
          <p className="mt-1 font-display text-lg">{streak === 1 ? "1 day" : `${streak} days`}</p>
        </div>
        <div className="rounded-2xl bg-white/55 p-3 shadow-soft dark:bg-white/5">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Weekly average
          </p>
          <p className="mt-1 font-display text-lg">
            {weeklyAverage} / {max}
          </p>
        </div>
      </div>
      <p className="mt-4 text-center text-[12px] italic text-muted-foreground">
        {today > 0
          ? `${today} ${today === 1 ? "glass" : "glasses"} today. Sips of care add up.`
          : "No sips yet today. Be gentle — there's still time."}
      </p>
    </div>
  );
}

function JournalView({ entries }: { entries: JournalEntry[] }) {
  const recent = entries.slice(0, 6);
  return (
    <div className="space-y-2.5">
      {recent.length === 0 ? (
        <div className="rounded-2xl bg-white/55 p-5 text-center shadow-soft dark:bg-white/5">
          <p className="font-display text-[15px] text-foreground/85">No moments yet</p>
          <p className="mt-1 text-[12px] italic text-muted-foreground">
            Your first words will bloom here, gently.
          </p>
        </div>
      ) : (
        recent.map((e, i) => (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 * i, duration: 0.4 }}
            className="rounded-2xl bg-white/55 p-3.5 shadow-soft dark:bg-white/5"
          >
            <div className="flex items-center justify-between">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                {relativeDateLabel(e.createdAt)}
              </p>
              {e.mood && (
                <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] italic text-primary dark:bg-white/10">
                  {moodToLabel(e.mood)}
                </span>
              )}
            </div>
            <p className="mt-1.5 line-clamp-3 text-[13px] italic leading-snug text-foreground/85">
              &ldquo;{e.text}&rdquo;
            </p>
          </motion.div>
        ))
      )}
      <Link
        to="/journal"
        className="mt-2 flex items-center justify-center gap-1.5 rounded-2xl bg-white/55 py-2.5 text-[12px] text-primary shadow-soft dark:bg-white/5"
      >
        Open journal <ChevronRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

const TIMELINE_ICONS: Record<TimelineIcon, typeof Heart> = {
  journal: BookHeart,
  wellness: Heart,
  water: Droplets,
  mood: Sparkles,
  symptoms: Feather,
  period: Flower2,
};

function SelfCareView() {
  const timeline = useSelfCareTimeline();

  if (timeline.length === 0) {
    return (
      <div className="rounded-2xl bg-white/55 p-5 text-center shadow-soft dark:bg-white/5">
        <Heart className="mx-auto h-5 w-5 text-primary" strokeWidth={1.6} />
        <p className="mt-2 text-[13px] italic leading-relaxed text-foreground/85">
          Your timeline is still a blank page. Log a mood, a glass of water, or a few words — it
          will gather here, gently.
        </p>
      </div>
    );
  }

  return (
    <div className="relative pl-4">
      <div className="absolute left-1.5 top-2 bottom-2 w-px bg-foreground/15" />
      <div className="space-y-3">
        {timeline.map((s, i) => {
          const Icon = TIMELINE_ICONS[s.icon];
          return (
            <motion.div
              key={s.id}
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.4 }}
              className="relative rounded-2xl bg-white/55 p-3 shadow-soft dark:bg-white/5"
            >
              <span className="absolute -left-[14px] top-4 h-2.5 w-2.5 rounded-full bg-gradient-to-br from-peach to-accent shadow-soft" />
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/70 text-primary shadow-soft dark:bg-white/10">
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.6} />
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {s.time}
                  </p>
                  <p className="text-[13px] italic text-foreground/85">{s.text}</p>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

function RestView() {
  const restfulDays = useRestfulDays(30);
  return (
    <div>
      <div className="rounded-2xl bg-white/55 p-4 shadow-soft dark:bg-white/5">
        <p className="text-[12px] italic leading-relaxed text-foreground/85">
          {RESTFUL_EXPLANATION}
        </p>
      </div>
      <p className="mt-4 px-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
        Recent restful days
      </p>
      {restfulDays.length === 0 ? (
        <div className="mt-2 rounded-2xl bg-white/55 p-5 text-center shadow-soft dark:bg-white/5">
          <Moon className="mx-auto h-5 w-5 text-primary/70" strokeWidth={1.4} />
          <p className="mt-2 text-[13px] italic text-foreground/80">
            No restful days yet — your first gentle one is waiting.
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Log a mood, a sip of water or a soft moment, and it will appear here.
          </p>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          {restfulDays.map((d, i) => (
            <motion.div
              key={d.dayStart}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 * i, duration: 0.4 }}
              className="flex items-start gap-3 rounded-2xl bg-white/55 p-3 shadow-soft dark:bg-white/5"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/70 text-primary shadow-soft dark:bg-white/10">
                <Moon className="h-3.5 w-3.5" strokeWidth={1.6} />
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {d.date}
                </p>
                <p className="text-[13px] italic text-foreground/85">{d.note}</p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

function TallyRow({ label, items, empty }: { label: string; items: Tally[]; empty: string }) {
  return (
    <div className="mt-3">
      <p className="px-1 text-[10px] uppercase tracking-[0.22em] text-muted-foreground">{label}</p>
      {items.length === 0 ? (
        <p className="mt-1 px-1 text-[12px] italic text-muted-foreground">{empty}</p>
      ) : (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {items.map((t) => (
            <span
              key={t.label}
              className="rounded-full bg-white/65 px-3 py-1 text-[11px] text-foreground/80 shadow-soft dark:bg-white/10"
            >
              {t.label} · {t.count}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function PhaseSheet({ insight, onClose }: { insight: PhaseInsight | null; onClose: () => void }) {
  const navigate = useNavigate();
  return (
    <AnimatePresence>
      {insight && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/20 px-4 pb-4 backdrop-blur-sm sm:items-center"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="glass relative max-h-[82vh] w-full max-w-md overflow-hidden rounded-3xl p-6 shadow-float"
          >
            <div className="pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br from-lavender/60 to-secondary/30 opacity-60" />
            <SheetHeader
              meta={{
                title: `Your ${insight.phase.toLowerCase()} phase`,
                subtitle: insight.hasData
                  ? `${insight.daysLogged} ${insight.daysLogged === 1 ? "day" : "days"} of check-ins, softly gathered`
                  : "Your patterns are still unfolding",
                icon: Moon,
              }}
              onClose={onClose}
            />
            <div className="relative z-10 mt-5 max-h-[58vh] overflow-y-auto pr-1">
              {!insight.hasData ? (
                <div className="rounded-2xl bg-white/55 p-6 text-center shadow-soft dark:bg-white/5">
                  <Flower2 className="mx-auto h-5 w-5 text-primary/70" strokeWidth={1.4} />
                  <p className="mt-2 text-[13px] italic leading-relaxed text-foreground/80">
                    {NOT_ENOUGH_YET}
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl bg-white/55 p-4 shadow-soft dark:bg-white/5">
                    <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                      Gentle reflection
                    </p>
                    <p className="mt-1.5 text-[12px] italic leading-relaxed text-foreground/85">
                      {insight.reflection}
                    </p>
                  </div>

                  <TallyRow
                    label="Common moods"
                    items={insight.moods}
                    empty="No moods logged in this phase yet."
                  />
                  <TallyRow
                    label="Common symptoms"
                    items={insight.symptoms}
                    empty="No symptoms logged in this phase yet."
                  />
                  <TallyRow
                    label="Self-care habits"
                    items={insight.wellness}
                    empty="No self-care habits logged in this phase yet."
                  />

                  <div className="mt-4 rounded-2xl bg-white/55 p-4 shadow-soft dark:bg-white/5">
                    <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                      Journaling pattern
                    </p>
                    <p className="mt-1.5 text-[12px] italic text-foreground/85">
                      {insight.journalSummary}
                    </p>
                  </div>

                  <div className="mt-3 rounded-2xl bg-white/55 p-4 shadow-soft dark:bg-white/5">
                    <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                      Movement in this phase
                    </p>
                    <p className="mt-1.5 text-[12px] italic text-foreground/85">
                      {insight.movementSummary}
                    </p>
                    {insight.movementActivities.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {insight.movementActivities.map((item) => (
                          <span
                            key={item.label}
                            className="inline-flex items-center gap-1 rounded-full bg-white/75 px-2.5 py-1 text-[11px] text-foreground/85 shadow-soft dark:bg-white/10"
                          >
                            <span>{item.label}</span>
                            <span className="text-[10px] text-muted-foreground">· {item.count}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {insight.gentleInsight && (
                    <div className="mt-3 flex items-start gap-3 rounded-2xl bg-white/55 p-4 shadow-soft dark:bg-white/5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/70 text-primary shadow-soft dark:bg-white/10">
                        <Sparkles className="h-3.5 w-3.5" strokeWidth={1.6} />
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                          Gentle insight
                        </p>
                        <p className="mt-0.5 text-[12px] italic text-foreground/85">
                          {insight.gentleInsight}
                        </p>
                      </div>
                    </div>
                  )}

                  {insight.daysLogged > 0 && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => {
                        const topMood = insight.moods.length > 0 ? insight.moods[0].label : null;
                        const topSymptom =
                          insight.symptoms.length > 0 ? insight.symptoms[0].label : null;
                        setCompanionHandoff({
                          source: "surface",
                          surface: "emotional_patterns",
                          phase: insight.phase.toLowerCase(),
                          topMood,
                          topSymptom,
                        });
                        onClose();
                        navigate({ to: "/companion" });
                      }}
                      className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-gradient-hero py-3 text-[12px] font-medium text-primary-foreground shadow-float transition active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Explore this pattern with Bloom 🌸</span>
                    </motion.button>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
