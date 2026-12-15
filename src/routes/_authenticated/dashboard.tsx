import { createFileRoute, Link } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { BottomNav } from "@/components/bottom-nav";
import { useAuthenticatedNav } from "@/components/navigation/AuthenticatedNavContext";
import { HydrationGlassGrid } from "@/components/hydration/HydrationGlassIndicator";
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
  LIVING_HYDRATION_TIMING,
  ORGANIC_EASE,
  organicFadeUp,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";
import { CompanionEntryButton } from "@/components/companion-entry-button";
import { motion } from "motion/react";
import {
  Sparkles,
  Flower2,
  Droplet,
  Heart,
  Plus,
  Home,
  CalendarDays,
  BookHeart,
  User,
  Frown,
  Sun,
  Wind,
  Moon,
  CloudRain,
} from "lucide-react";
import { useMemo } from "react";
import { useMoodFor, todayKey } from "@/lib/mood-store";
import { useSymptomsFor } from "@/lib/symptoms-store";
import { useWaterFor } from "@/lib/daily-log-store";
import { SYMPTOM_GROUPS } from "@/lib/symptom-catalog";
import { useProfile, derive, displayName } from "@/lib/profile-store";
import { heroFor, fertileWindow } from "@/lib/cycle";
import { getLocalAffirmationDateKey, useAffirmation } from "@/lib/affirmations";
import { getGreetingForDate, useLocalDayRollover } from "@/lib/date-rollover";

const fadeUp = organicFadeUp;

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: HomeDashboard,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="dashboard" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — your gentle cycle companion" },
      {
        name: "description",
        content:
          "A soft, intimate period and wellness companion. Track your cycle, mood, and self-care with calm.",
      },
    ],
  }),
});

function HomeDashboard() {
  const { hasPersistentNav, hasAmbientBackdrop } = useAuthenticatedNav();
  const prefersReducedMotion = useBloomReducedMotion();
  const today = useLocalDayRollover(true);
  const waterDateKey = today ? todayKey(today) : todayKey();
  const affirmationDateKey = today
    ? getLocalAffirmationDateKey(today)
    : getLocalAffirmationDateKey();
  const [mood, setMood] = useMoodFor(waterDateKey);
  const [water, setWater] = useWaterFor(waterDateKey);
  const moodPulse = useMoodSelectionPulse(mood, waterDateKey);
  const [symptoms, setSymptoms] = useSymptomsFor(waterDateKey);
  const baseProfile = useProfile();
  const profile = useMemo(
    () => (today ? derive(baseProfile, today) : baseProfile),
    [baseProfile, today],
  );
  const dailyAffirmation = useAffirmation({
    surface: "home",
    category: "daily",
    dateKey: affirmationDateKey,
  });
  const dailyAffirmationReveal = useAffirmationReveal({
    index: dailyAffirmation.index,
    scopeKey: `home:daily:${waterDateKey}`,
  });
  const name = displayName(profile, "love");
  const dateLabel = today
    ? today.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })
    : "";
  const greeting = today ? getGreetingForDate(today) : "Good morning";
  const nextPeriodLabel = profile.lastPeriod
    ? profile.nextPeriodDate.toLocaleDateString(undefined, { month: "long", day: "numeric" })
    : "—";
  const hero = heroFor(profile, today ?? undefined);
  const fertile = fertileWindow(profile, today ?? undefined);
  const fertileLabel = fertile
    ? `${fertile.start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${fertile.end.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
    : "—";
  const fertileHeadline = !profile.lastPeriod
    ? "—"
    : hero.kind === "ovulation"
      ? "Peak"
      : hero.kind === "fertile"
        ? "High"
        : hero.kind === "period" || hero.kind === "predicted"
          ? "Low"
          : "Rising";

  const toggleSymptom = (s: string) => {
    const next = symptoms.includes(s) ? symptoms.filter((x) => x !== s) : [...symptoms, s];
    setSymptoms(next);
  };

  return (
    <div className="relative min-h-screen overflow-hidden pb-32">
      {/* ambient glows (standalone fallback when persistent backdrop is inactive) */}
      {!hasAmbientBackdrop && (
        <>
          <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
          <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
          <div className="pointer-events-none absolute bottom-40 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />
        </>
      )}

      <main className="relative mx-auto max-w-md px-5 pt-14">
        {/* Greeting */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={0}
          className="flex items-start justify-between gap-3"
        >
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{dateLabel}</p>
            <h1 className="mt-2 font-display text-3xl font-medium leading-tight">
              {greeting},
              <br />
              <span className="bloom-heading-gradient">
                {name} ✿
              </span>
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              A gentle day to listen to your body.
            </p>
          </div>
          <CompanionEntryButton />
        </motion.section>

        {/* Cycle day hero card */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="relative mt-7 overflow-hidden rounded-3xl bg-gradient-hero p-6 shadow-float"
        >
          <div className="absolute -right-8 -top-8 h-40 w-40 rounded-full bg-white/30 blur-2xl" />
          <div className="absolute -bottom-10 -left-6 h-32 w-32 rounded-full bg-lavender/50 blur-2xl" />

          <div className="relative flex items-center gap-5">
            {/* Circular progress */}
            <motion.div
              initial={{ rotate: -30, opacity: 0 }}
              animate={{ rotate: 0, opacity: 1 }}
              transition={{ duration: 0.9, ease: "easeOut" }}
              className="relative h-28 w-28 shrink-0"
            >
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  strokeWidth="6"
                  className="fill-none stroke-foreground/15 dark:stroke-white/25"
                />
                <motion.circle
                  cx="50"
                  cy="50"
                  r="42"
                  strokeWidth="6"
                  strokeLinecap="round"
                  className="fill-none stroke-foreground/80 dark:stroke-white"
                  initial={{ pathLength: 0 }}
                  animate={{
                    pathLength: profile.lastPeriod ? profile.cycleDay / profile.cycleLengthDays : 0,
                  }}
                  transition={{ duration: 1.4, ease: "easeOut" }}
                  style={{
                    pathLength: profile.lastPeriod ? profile.cycleDay / profile.cycleLengthDays : 0,
                  }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-primary-foreground">
                <span className="font-display text-3xl font-medium leading-none">
                  {profile.lastPeriod ? profile.cycleDay : "—"}
                </span>
                <span className="mt-1 text-[10px] uppercase tracking-[0.18em] opacity-80">Day</span>
              </div>
            </motion.div>

            <div className="text-primary-foreground">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/45 px-3 py-1 text-[11px] backdrop-blur dark:bg-white/20">
                <Sparkles className="h-3 w-3" />
                {hero.label}
              </div>
              <p className="mt-3 font-display text-lg leading-snug">{hero.title}</p>
              <p className="mt-1 text-xs opacity-85">{hero.subtitle}</p>
            </div>
          </div>
        </motion.section>

        {/* Next period + Fertility */}
        <section className="mt-4 grid grid-cols-2 gap-3">
          <motion.div
            variants={fadeUp}
            initial="hidden"
            animate="show"
            custom={2}
            className="glass rounded-3xl p-4 shadow-soft"
          >
            <div className="flex items-center gap-2 text-muted-foreground">
              <Droplet className="h-3.5 w-3.5 text-petal" />
              <span className="text-[11px] uppercase tracking-wider">Est. next period</span>
            </div>
            {profile.lastPeriod ? (
              <>
                <p className="mt-3 font-display text-2xl">in {profile.daysToNextPeriod} days</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {nextPeriodLabel} · {profile.periodLengthDays} day flow
                </p>
              </>
            ) : (
              <>
                <p className="mt-3 font-display text-2xl">Not yet</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Record your last period to begin
                </p>
              </>
            )}
          </motion.div>

          <motion.div
            variants={fadeUp}
            initial="hidden"
            animate="show"
            custom={3}
            className="glass rounded-3xl p-4 shadow-soft"
          >
            <div className="flex items-center gap-2 text-muted-foreground">
              <Flower2 className="h-3.5 w-3.5 text-lavender" />
              <span className="text-[11px] uppercase tracking-wider">Est. fertile</span>
            </div>
            <p className="mt-3 font-display text-2xl">{fertileHeadline}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Window · {fertileLabel}</p>
          </motion.div>
        </section>

        {/* Mood tracker */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-medium">How are you feeling?</h2>
            <span className="text-[11px] text-muted-foreground">Today</span>
          </div>
          <div className="mt-4 flex justify-between">
            {[
              { id: "blooming", icon: Flower2, label: "Blooming" },
              { id: "radiant", icon: Sun, label: "Radiant" },
              { id: "calm", icon: Wind, label: "Calm" },
              { id: "tender", icon: Heart, label: "Tender" },
              { id: "reflective", icon: Moon, label: "Reflective" },
              { id: "heavy", icon: CloudRain, label: "Heavy" },
              { id: "low", icon: Frown, label: "Low" },
            ].map(({ id, icon: Icon, label }) => {
              const active = mood === id;
              const isPulsing = moodPulse.pulsedMoodKey === id;
              return (
                <motion.button
                  key={id}
                  type="button"
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                  transition={{ duration: EMOTIONAL_PULSE_TIMING.pressDuration, ease: ORGANIC_EASE }}
                  onClick={() => {
                    moodPulse.markMoodSelected(id);
                    setMood(id);
                  }}
                  data-emotional-mood={id}
                  aria-pressed={active}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span
                    className={`relative flex h-11 w-11 items-center justify-center rounded-2xl transition-all duration-300 ${active
                      ? "bg-gradient-peach text-accent-foreground shadow-glow"
                      : "bg-white/60 text-muted-foreground dark:bg-white/5"
                      }`}
                  >
                    <EmotionalPulseRipple
                      active={isPulsing}
                      pulseToken={moodPulse.pulseToken}
                      prefersReducedMotion={prefersReducedMotion}
                      className="rounded-2xl border border-petal/70 dark:border-peach/70"
                    />
                    <EmotionalPulseIcon
                      active={isPulsing}
                      pulseToken={moodPulse.pulseToken}
                      prefersReducedMotion={prefersReducedMotion}
                    >
                      <Icon className="h-4.5 w-4.5" strokeWidth={1.6} />
                    </EmotionalPulseIcon>
                  </span>
                  <span
                    className={`text-[10px] transition-colors duration-300 ${active ? "font-medium text-foreground" : "text-muted-foreground"
                      }`}
                  >
                    {label}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </motion.section>

        {/* Symptoms */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="mt-4"
        >
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="font-display text-base font-medium">Log symptoms</h2>
            <Link to="/symptoms" className="text-[11px] font-medium text-[oklch(0.50_0.14_8)] dark:text-petal">
              View all
            </Link>
          </div>
          {(() => {
            const GROUPS = SYMPTOM_GROUPS.map((g) => ({ ...g }));
            return (
              <div className="space-y-3">
                {GROUPS.map((g) => (
                  <div key={g.key}>
                    <p className="mb-1.5 px-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                      {g.label}
                    </p>
                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                      {[...g.items]
                        .sort((a, b) => Number(symptoms.includes(b)) - Number(symptoms.includes(a)))
                        .map((s) => {
                          const active = symptoms.includes(s);
                          return (
                            <motion.button
                              layout
                              whileTap={{ scale: 0.94 }}
                              key={s}
                              onClick={() => toggleSymptom(s)}
                              className={`shrink-0 rounded-full px-4 py-2 text-xs capitalize transition-all ${active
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
                  </div>
                ))}
              </div>
            );
          })()}

          {symptoms.length > 0 && (
            <p className="mt-2 px-1 text-[11px] text-muted-foreground">
              {symptoms.length} noted today · held with care
            </p>
          )}
        </motion.section>

        {/* Water intake */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={6}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-medium">Water</h2>
              <p className="text-xs text-muted-foreground">{water} of 8 glasses · keep flowing</p>
            </div>
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.91 }}
              transition={{ duration: LIVING_HYDRATION_TIMING.pressDuration, ease: ORGANIC_EASE }}
              onClick={() => setWater(Math.min(8, water + 1))}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-lavender text-secondary-foreground shadow-soft"
              aria-label="Add a glass"
            >
              <Plus className="h-4 w-4" />
            </motion.button>
          </div>
          <HydrationGlassGrid
            water={water}
            dateKey={waterDateKey}
            onSelectGlasses={(count) => setWater(count)}
          />
        </motion.section>

        {/* Affirmation */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={7}
          className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-peach p-6 shadow-float"
        >
          <AffirmationLightWash
            revealToken={dailyAffirmationReveal.revealToken}
            prefersReducedMotion={dailyAffirmationReveal.prefersReducedMotion}
          />
          <AffirmationRefreshButton
            onClick={() => dailyAffirmationReveal.triggerRefresh(dailyAffirmation.refresh)}
            revealToken={dailyAffirmationReveal.revealToken}
            prefersReducedMotion={dailyAffirmationReveal.prefersReducedMotion}
            className="absolute right-4 top-4 z-10 p-1 text-accent-foreground/80 transition hover:text-accent-foreground"
          />
          <Flower2
            className="absolute -bottom-3 -right-3 h-24 w-24 text-white/30"
            strokeWidth={1}
          />
          <p className="relative text-[11px] uppercase tracking-[0.22em] text-accent-foreground/90">
            Daily affirmation
          </p>
          <AffirmationQuoteText
            revealToken={dailyAffirmationReveal.revealToken}
            prefersReducedMotion={dailyAffirmationReveal.prefersReducedMotion}
            className="relative mt-3 min-h-[3.25rem] font-display text-lg italic leading-snug text-accent-foreground"
          >
            "{dailyAffirmation.text}"
          </AffirmationQuoteText>
        </motion.section>
      </main>

      {/* Standalone fallback BottomNav when rendered outside persistent AuthenticatedLayoutShell */}
      {!hasPersistentNav && <BottomNav currentTab="home" />}
    </div>
  );
}
