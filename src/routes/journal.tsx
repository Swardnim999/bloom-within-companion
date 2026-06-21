import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, AnimatePresence } from "motion/react";
import {
  Sparkles,
  Flower2,
  Home,
  CalendarDays,
  BookHeart,
  User,
  PenLine,
  Heart,
  Wind,
  Sun,
  Moon,
  CloudRain,
  Frown,
  Save,
  Feather,
  Lock,
  X,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTodayMood } from "@/lib/mood-store";
import { useJournalEntries, type JournalEntry } from "@/lib/journal-store";


export const Route = createFileRoute("/journal")({
  component: JournalScreen,
  head: () => ({
    meta: [
      { title: "Bloom — your journal" },
      {
        name: "description",
        content:
          "A quiet emotional sanctuary. Reflect, feel, and bloom at your own pace.",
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


const moods = [
  { key: "blooming", label: "Blooming", icon: Flower2, tone: "from-blush/80 to-petal/60", text: "rose" },
  { key: "radiant", label: "Radiant", icon: Sun, tone: "from-peach/80 to-accent/60", text: "peach" },
  { key: "calm", label: "Calm", icon: Wind, tone: "from-lavender/80 to-secondary/60", text: "lavender" },
  { key: "tender", label: "Tender", icon: Heart, tone: "from-rose-300/80 to-pink-300/60", text: "pink" },
  { key: "reflective", label: "Reflective", icon: Moon, tone: "from-indigo-300/80 to-lavender/60", text: "indigo" },
  { key: "heavy", label: "Heavy", icon: CloudRain, tone: "from-slate-400/80 to-slate-500/60", text: "slate" },
  { key: "low", label: "Low", icon: Frown, tone: "from-slate-300/80 to-slate-400/60", text: "slate" },
];

const prompts = [
  "What emotion is asking to be felt today?",
  "What does your body need right now?",
  "Write a letter to your future self.",
  "What are you releasing this week?",
  "Describe a moment that felt like home.",
  "What does self-love look like for you today?",
];

const affirmations = [
  "I am allowed to take up space. My feelings are valid.",
  "I choose to meet myself with kindness, not criticism.",
  "My body is a home, not a project.",
  "I bloom in my own time, and that is enough.",
  "Rest is not a reward. It is a right.",
];

type JournalEntry = {
  id: string;
  createdAt: number;
  dateLabel: string;
  mood: string | null;
  text: string;
};

const STORAGE_KEY = "bloom.journal.entries.v1";
const MOOD_TONES: Record<string, string> = {
  blooming: "from-blush/70 to-petal/40",
  radiant: "from-peach/70 to-accent/40",
  calm: "from-lavender/70 to-secondary/40",
  tender: "from-rose-300/70 to-pink-300/40",
  reflective: "from-indigo-300/70 to-lavender/40",
  heavy: "from-slate-400/70 to-slate-500/40",
  low: "from-slate-300/70 to-slate-400/40",
};
const toneFor = (m: string | null) =>
  (m && MOOD_TONES[m]) || "from-blush/60 to-lavender/40";

const formatShortDate = (ts: number) =>
  new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function JournalScreen() {
  const [mood, setMood] = useTodayMood();
  const [entry, setEntry] = useState("");
  const [saved, setSaved] = useState(false);
  const [promptIndex, setPromptIndex] = useState(0);
  const [affirmationIndex] = useState(() => Math.floor(Math.random() * affirmations.length));
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [openEntry, setOpenEntry] = useState<JournalEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as JournalEntry[];
        if (Array.isArray(parsed)) setEntries(parsed);
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      // ignore
    }
  }, [entries, hydrated]);

  const handleSave = () => {
    const text = entry.trim();
    if (!text) return;
    const now = Date.now();
    const newEntry: JournalEntry = {
      id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: now,
      dateLabel: formatShortDate(now),
      mood,
      text,
    };
    setEntries((prev) => [newEntry, ...prev]);
    setEntry("");
    setSaved(true);
    setTimeout(() => setSaved(false), 2200);
  };

  const handleDelete = (id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
    setConfirmDeleteId(null);
    setOpenEntry((curr) => (curr?.id === id ? null : curr));
  };

  const recentEntries = useMemo(() => entries.slice(0, 8), [entries]);


  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <div className="relative min-h-screen overflow-hidden pb-32">
      {/* ambient glows */}
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-52 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-20 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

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
              {today}
            </p>
            <h1 className="mt-1 font-display text-2xl font-medium leading-tight">
              <span className="bg-gradient-to-r from-petal to-lavender bg-clip-text text-transparent">
                Your Journal
              </span>
            </h1>
          </div>
        </motion.div>


        {/* Emotional check-in hero */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={1}
          className="relative mt-6 overflow-hidden rounded-[2rem] bg-gradient-hero p-6 shadow-float"
        >
          {/* depth layers */}
          <div className="pointer-events-none absolute inset-0 opacity-60 [background:radial-gradient(140%_100%_at_10%_0%,oklch(1_0.05_15/0.35),transparent_60%),radial-gradient(120%_90%_at_90%_100%,oklch(0.88_0.08_305/0.35),transparent_60%)] dark:[background:radial-gradient(140%_100%_at_10%_0%,oklch(0.55_0.15_12/0.45),transparent_60%),radial-gradient(120%_90%_at_90%_100%,oklch(0.48_0.16_300/0.4),transparent_60%)]" />
          <div className="pointer-events-none absolute inset-0 rounded-[2rem] ring-1 ring-inset ring-white/30 dark:ring-white/10" />

          <Flower2
            className="absolute -bottom-6 -right-6 h-32 w-32 text-white/20"
            strokeWidth={1}
          />
          <div className="relative">
            <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-primary-foreground/90">
              Emotional check-in
            </p>
            <p className="mt-2 font-display text-xl font-medium leading-snug text-primary-foreground">
              How is your heart today?
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              {moods.map(({ key, label, icon: Icon, tone }) => {
                const active = mood === key;
                return (
                  <motion.button
                    key={key}
                    whileTap={{ scale: 0.93 }}
                    whileHover={{ scale: active ? 1 : 1.04 }}
                    onClick={() => setMood(active ? null : key)}
                    className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-all ${
                      active
                        ? `bg-gradient-to-br ${tone} text-white shadow-glow ring-1 ring-white/40`
                        : "bg-white/25 text-primary-foreground/90 shadow-soft ring-1 ring-white/20 backdrop-blur-md dark:bg-white/10 dark:text-primary-foreground/85 dark:ring-white/10"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.6} />
                    {label}
                    {active && (
                      <motion.span
                        layoutId="mood-active-ring"
                        className="absolute inset-0 rounded-full ring-2 ring-white/30"
                        transition={{ type: "spring", stiffness: 300, damping: 28 }}
                      />
                    )}
                  </motion.button>
                );
              })}
            </div>
            <AnimatePresence>
              {mood && (
                <motion.div
                  initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: 4, filter: "blur(4px)" }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                  className="mt-4 rounded-2xl bg-white/15 p-3.5 ring-1 ring-white/20 backdrop-blur-md dark:bg-black/20 dark:ring-white/10"
                >
                  <p className="text-[13px] font-light italic leading-relaxed text-primary-foreground/95">
                    {mood === "blooming" && "You are unfolding beautifully. Carry this feeling."}
                    {mood === "radiant" && "Your energy is magnetic today. Shine softly."}
                    {mood === "calm" && "Peace is not the absence of feeling — it is presence."}
                    {mood === "tender" && "Softness is not weakness. It is a kind of power."}
                    {mood === "reflective" && "Stillness has its own quiet wisdom. Listen in."}
                    {mood === "heavy" && "It's okay to feel the weight. You don't have to carry it alone."}
                    {mood === "low" && "Low days are part of the bloom. Be gentle with yourself."}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>

        {/* Writing area */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={2}
          className="glass relative mt-5 overflow-hidden rounded-[2rem] p-5 shadow-soft"
        >
          {/* soft inner glow */}
          <div className="pointer-events-none absolute inset-0 opacity-70 [background:radial-gradient(120%_70%_at_0%_0%,oklch(0.92_0.06_15/0.25),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.88_0.08_300/0.2),transparent_60%)] dark:[background:radial-gradient(120%_70%_at_0%_0%,oklch(0.55_0.12_15/0.18),transparent_55%),radial-gradient(110%_80%_at_100%_100%,oklch(0.5_0.14_295/0.18),transparent_60%)]" />

          <div className="relative">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-muted-foreground">
                <PenLine className="h-3.5 w-3.5 text-petal" strokeWidth={1.6} />
                <span className="text-[11px] uppercase tracking-wider">Write freely</span>
              </div>
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={handleSave}
                className="flex h-8 items-center gap-1.5 rounded-full bg-gradient-hero px-3 text-[11px] text-primary-foreground shadow-soft"
              >
                <Save className="h-3 w-3" />
                Save
              </motion.button>
            </div>

            {/* Rotating prompt */}
            <div className="mt-3 flex items-center gap-2">
              <Sparkles className="h-3 w-3 text-lavender" />
              <button
                onClick={() => setPromptIndex((i) => (i + 1) % prompts.length)}
                className="text-[11px] italic text-muted-foreground transition hover:text-foreground"
              >
                {prompts[promptIndex]}
              </button>
            </div>

            <textarea
              value={entry}
              onChange={(e) => setEntry(e.target.value)}
              placeholder="This space is yours. No judgment, no rules — just you."
              className="mt-3 min-h-[140px] w-full resize-none rounded-2xl border border-white/40 bg-white/40 p-4 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-petal/50 dark:border-white/10 dark:bg-white/5 dark:placeholder:text-muted-foreground/40"
            />

            <AnimatePresence>
              {saved && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="mt-3 flex items-center gap-2 text-[11px] text-petal"
                >
                  <Heart className="h-3 w-3 fill-current" />
                  Entry saved gently. Your words are safe here.
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>

        {/* Wellness insights */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={3}
          className="glass mt-4 rounded-3xl p-5 shadow-soft"
        >
          <div className="flex items-center gap-2 text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-peach" strokeWidth={1.6} />
            <span className="text-[11px] uppercase tracking-wider">Gentle insight</span>
          </div>
          <div className="mt-3 space-y-2.5">
            <InsightRow
              icon={<Feather className="h-4 w-4" />}
              text="Journaling during your luteal phase can ease emotional tension."
              tone="from-blush/50 to-petal/30"
            />
            <InsightRow
              icon={<Heart className="h-4 w-4" />}
              text="Naming your emotions reduces their intensity by up to 30%."
              tone="from-lavender/50 to-secondary/30"
            />
            <InsightRow
              icon={<Flower2 className="h-4 w-4" />}
              text="Your cycle influences creativity — ovulation is a peak for self-expression."
              tone="from-peach/50 to-accent/30"
            />
          </div>
        </motion.section>

        {/* Past entries */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={4}
          className="mt-5"
        >
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="font-display text-base font-medium">Recent entries</h2>
            <span className="text-[11px] text-muted-foreground">
              {entries.length === 0
                ? "Nothing yet"
                : `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`}
            </span>
          </div>
          <div className="space-y-2.5">
            {recentEntries.length === 0 && (
              <div className="glass rounded-2xl p-4 text-center text-[12px] italic text-muted-foreground shadow-soft">
                Your first words will bloom here.
              </div>
            )}
            {recentEntries.map((e) => {
              const tone = toneFor(e.mood);
              const isConfirming = confirmDeleteId === e.id;
              return (
                <motion.div
                  key={e.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => !isConfirming && setOpenEntry(e)}
                  className="glass relative flex items-start gap-3 overflow-hidden rounded-2xl p-4 shadow-soft cursor-pointer"
                >
                  <div
                    className={`pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br ${tone} opacity-60`}
                  />
                  <div className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/60 text-primary shadow-soft dark:bg-white/10">
                    <BookHeart className="h-4 w-4" strokeWidth={1.6} />
                  </div>
                  <div className="relative z-10 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {e.dateLabel}
                      </p>
                      {e.mood && (
                        <span className="text-[10px] capitalize text-muted-foreground/80">
                          · {e.mood}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-sm leading-snug text-foreground">
                      {e.text}
                    </p>
                  </div>
                  <div
                    className="relative z-10 flex shrink-0 items-center"
                    onClick={(ev) => ev.stopPropagation()}
                  >
                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleDelete(e.id)}
                          className="rounded-full bg-rose-400/90 px-2.5 py-1 text-[10px] font-medium text-white shadow-soft"
                        >
                          Release
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-full bg-white/60 px-2.5 py-1 text-[10px] text-foreground shadow-soft dark:bg-white/10"
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(e.id)}
                        aria-label="Delete entry"
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/60 text-muted-foreground shadow-soft transition hover:text-rose-400 dark:bg-white/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </motion.section>


        {/* Affirmation */}
        <motion.section
          variants={fadeUp}
          initial="hidden"
          animate="show"
          custom={5}
          className="relative mt-4 overflow-hidden rounded-3xl bg-gradient-lavender p-6 shadow-float"
        >
          <Sparkles className="absolute right-5 top-5 h-4 w-4 text-secondary-foreground/60" />
          <Flower2
            className="absolute -bottom-3 -right-3 h-24 w-24 text-white/25"
            strokeWidth={1}
          />
          <div className="flex items-center gap-2 text-secondary-foreground/70">
            <Lock className="h-3 w-3" strokeWidth={1.6} />
            <span className="text-[10px] uppercase tracking-[0.22em]">For you</span>
          </div>
          <p className="mt-3 font-display text-lg italic leading-snug text-secondary-foreground">
            "{affirmations[affirmationIndex]}"
          </p>
        </motion.section>
      </main>

      {/* Read entry modal */}
      <AnimatePresence>
        {openEntry && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-30 flex items-end justify-center bg-black/30 backdrop-blur-sm sm:items-center"
            onClick={() => setOpenEntry(null)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0, scale: 0.98 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 30, opacity: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="glass relative w-full max-w-md overflow-hidden rounded-t-[2rem] p-6 shadow-float sm:m-5 sm:rounded-[2rem]"
            >
              <div
                className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${toneFor(openEntry.mood)} opacity-50`}
              />
              <Flower2 className="pointer-events-none absolute -bottom-6 -right-6 h-32 w-32 text-white/20" strokeWidth={1} />
              <div className="relative">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                      {new Date(openEntry.createdAt).toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                      })}
                    </p>
                    {openEntry.mood && (
                      <p className="mt-1 font-display text-lg capitalize text-foreground">
                        Feeling {openEntry.mood}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => setOpenEntry(null)}
                    aria-label="Close"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/60 text-muted-foreground shadow-soft dark:bg-white/10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-4 max-h-[55vh] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                  {openEntry.text}
                </div>
                <div className="mt-5 flex items-center justify-end gap-2">
                  {confirmDeleteId === openEntry.id ? (
                    <>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-full bg-white/60 px-3 py-1.5 text-[11px] text-foreground shadow-soft dark:bg-white/10"
                      >
                        Keep
                      </button>
                      <button
                        onClick={() => handleDelete(openEntry.id)}
                        className="rounded-full bg-rose-400/90 px-3 py-1.5 text-[11px] font-medium text-white shadow-soft"
                      >
                        Release entry
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => setConfirmDeleteId(openEntry.id)}
                      className="flex items-center gap-1.5 rounded-full bg-white/60 px-3 py-1.5 text-[11px] text-muted-foreground shadow-soft transition hover:text-rose-400 dark:bg-white/10"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>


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
              { icon: Home, label: "Home", to: "/dashboard" as const },
              { icon: CalendarDays, label: "Cycle", to: "/cycle" as const },
              { icon: BookHeart, label: "Journal", to: "/journal" as const, active: true },
              { icon: User, label: "Me", to: "/me" as const },
            ].map(({ icon: Icon, label, to, active }) => (
              <Link
                key={label}
                to={to}
                className={`relative flex flex-col items-center gap-0.5 rounded-full px-4 py-1.5 transition-all ${
                  active ? "text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-0 -z-0 rounded-full bg-gradient-hero shadow-soft"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4" strokeWidth={1.7} />
                <span className="relative z-10 text-[10px]">{label}</span>
              </Link>
            ))}
          </div>
        </div>
      </motion.nav>
    </div>
  );
}

function InsightRow({
  icon,
  text,
  tone,
}: {
  icon: React.ReactNode;
  text: string;
  tone: string;
}) {
  return (
    <div className={`flex items-start gap-3 rounded-2xl bg-gradient-to-br ${tone} p-3 shadow-soft`}>
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/60 text-primary shadow-soft dark:bg-white/10">
        {icon}
      </div>
      <p className="text-[12px] leading-snug text-foreground/85">{text}</p>
    </div>
  );
}
