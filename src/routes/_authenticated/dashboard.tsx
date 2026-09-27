import { createFileRoute, Link } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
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
import { useEffect, useState } from "react";
import { useTodayMood, todayKey } from "@/lib/mood-store";
import { useTodaySymptoms } from "@/lib/symptoms-store";
import { useWaterFor } from "@/lib/daily-log-store";
import { SYMPTOM_GROUPS } from "@/lib/symptom-catalog";
import { useProfile, displayName } from "@/lib/profile-store";
import { heroFor, fertileWindow } from "@/lib/cycle";

const fadeUp = {
  hidden: { opacity: 0, y: 14 },
  show: (i: number = 0) => ({
    opacity: 1,
    y: 0,
    transition: { delay: 0.05 * i, duration: 0.6, ease: [0.22, 1, 0.36, 1] as const },
  }),
};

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
  const [mood, setMood] = useTodayMood();
  const [water, setWater] = useWaterFor(todayKey());
  const [symptoms, setSymptoms] = useTodaySymptoms();
  const profile = useProfile();
  const name = displayName(profile, "love");
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    setToday(new Date());
  }, []);
  const dateLabel = today
    ? today.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })
    : "";
  const hours = today ? today.getHours() : 8;
  const greeting = hours < 12 ? "Good morning" : hours < 18 ? "Good afternoon" : "Good evening";
  const nextPeriodLabel = profile.lastPeriod
    ? profile.nextPeriodDate.toLocaleDateString(undefined, { month: "long", day: "numeric" })
    : "—";
  const hero = heroFor(profile);
  const fertile = fertileWindow(profile);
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
      {/* ambient glows */}
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-40 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-40 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-14">
        {/* Greeting */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={0}
          className="flex items-start justify-between"
        >
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{dateLabel}</p>
            <h1 className="mt-2 font-display text-3xl font-medium leading-tight">
              {greeting},
              <br />
              <span className="bg-gradient-to-r from-petal to-lavender bg-clip-text text-transparent">
                {name} ✿
              </span>
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              A gentle day to listen to your body.
            </p>
          </div>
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
                  className="fill-none stroke-white/30"
                />
                <motion.circle
                  cx="50"
                  cy="50"
                  r="42"
                  strokeWidth="6"
                  strokeLinecap="round"
                  className="fill-none stroke-white"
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
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/25 px-3 py-1 text-[11px] backdrop-blur">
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
              <span className="text-[11px] uppercase tracking-wider">Next period</span>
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
              <span className="text-[11px] uppercase tracking-wider">Fertile</span>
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
              return (
                <motion.button
                  key={id}
                  whileTap={{ scale: 0.88 }}
                  onClick={() => setMood(id)}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-2xl transition-all ${
                      active
                        ? "bg-gradient-peach text-accent-foreground shadow-glow"
                        : "bg-white/60 text-muted-foreground dark:bg-white/5"
                    }`}
                  >
                    <Icon className="h-4.5 w-4.5" strokeWidth={1.6} />
                  </span>
                  <span
                    className={`text-[10px] ${
                      active ? "text-foreground" : "text-muted-foreground"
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
            <Link to="/symptoms" className="text-[11px] text-petal">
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
                              className={`shrink-0 rounded-full px-4 py-2 text-xs capitalize transition-all ${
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
              whileTap={{ scale: 0.9 }}
              onClick={() => setWater(Math.min(8, water + 1))}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-lavender text-primary-foreground shadow-soft"
              aria-label="Add a glass"
            >
              <Plus className="h-4 w-4" />
            </motion.button>
          </div>
          <div className="mt-4 flex justify-between gap-1.5">
            {Array.from({ length: 8 }).map((_, i) => {
              const filled = i < water;
              return (
                <motion.button
                  key={i}
                  whileTap={{ scale: 0.85 }}
                  onClick={() => setWater(i + 1)}
                  className="flex-1"
                  aria-label={`Glass ${i + 1}`}
                >
                  <div
                    className={`flex h-12 items-end justify-center rounded-2xl transition-all ${
                      filled
                        ? "bg-gradient-to-b from-lavender/60 to-petal/70 shadow-soft"
                        : "bg-white/50 dark:bg-white/5"
                    }`}
                  >
                    <Droplet
                      className={`mb-1.5 h-3.5 w-3.5 ${
                        filled ? "text-primary-foreground" : "text-muted-foreground/60"
                      }`}
                      fill={filled ? "currentColor" : "none"}
                    />
                  </div>
                </motion.button>
              );
            })}
          </div>
        </motion.section>

        {/* Affirmation */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={7}
          className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-peach p-6 shadow-float"
        >
          <Sparkles className="absolute right-5 top-5 h-4 w-4 text-accent-foreground/60" />
          <Flower2
            className="absolute -bottom-3 -right-3 h-24 w-24 text-white/30"
            strokeWidth={1}
          />
          <p className="text-[11px] uppercase tracking-[0.22em] text-accent-foreground/70">
            Daily affirmation
          </p>
          <p className="mt-3 font-display text-lg italic leading-snug text-accent-foreground">
            "My body is wise. I move at the pace of my own bloom."
          </p>
        </motion.section>
      </main>

      {/* Bottom nav */}
      <motion.nav
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.4, duration: 0.6, ease: "easeOut" }}
        className="fixed inset-x-0 bottom-0 z-20 pb-6"
      >
        <div className="mx-auto flex max-w-md items-center justify-around px-5">
          <div className="glass relative flex w-full items-center justify-around rounded-full px-3 py-3 shadow-float">
            {[
              { icon: Home, label: "Home", to: "/dashboard" as const, active: true },
              { icon: CalendarDays, label: "Cycle", to: "/cycle" as const },
              { icon: BookHeart, label: "Journal", to: "/journal" as const },
              { icon: Sparkles, label: "Companion", to: "/companion" as const },
              { icon: User, label: "Me", to: "/me" as const },
            ].map(({ icon: Icon, label, to, active }) => (
              <Link
                key={label}
                to={to}
                className={`relative flex flex-col items-center gap-0.5 rounded-full px-2.5 sm:px-3.5 py-1.5 transition-all ${
                  active ? "text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-0 -z-0 rounded-full bg-gradient-hero shadow-soft"
                  />
                )}
                <Icon className="relative z-10 h-4.5 w-4.5" strokeWidth={1.7} />
                <span className="relative z-10 text-[10px]">{label}</span>
              </Link>
            ))}
          </div>
        </div>
      </motion.nav>
    </div>
  );
}
