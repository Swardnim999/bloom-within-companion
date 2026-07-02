import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeft, BookHeart, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { useJournalEntries, type JournalEntry } from "@/lib/journal-store";

export const Route = createFileRoute("/journal/all")({
  component: AllEntriesScreen,
  head: () => ({
    meta: [
      { title: "Bloom — journal history" },
      {
        name: "description",
        content: "Your complete journal history, gently held month by month.",
      },
    ],
  }),
});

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

function formatDay(ts: number) {
  return new Date(ts).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function monthKey(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}`;
}

function monthLabel(ts: number) {
  return new Date(ts).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function groupByMonth(entries: JournalEntry[]): Array<{ key: string; label: string; entries: JournalEntry[] }> {
  const sorted = [...entries].sort((a, b) => b.createdAt - a.createdAt);
  const groups: Array<{ key: string; label: string; entries: JournalEntry[] }> = [];
  const index = new Map<string, number>();
  for (const e of sorted) {
    const k = monthKey(e.createdAt);
    if (!index.has(k)) {
      index.set(k, groups.length);
      groups.push({ key: k, label: monthLabel(e.createdAt), entries: [] });
    }
    groups[index.get(k)!].entries.push(e);
  }
  return groups;
}

function EntryCard({ entry }: { entry: JournalEntry }) {
  const [expanded, setExpanded] = useState(false);
  const tone = toneFor(entry.mood);
  const isLong = entry.text.length > 140 || entry.text.includes("\n");

  return (
    <motion.button
      layout
      onClick={() => setExpanded((v) => !v)}
      whileTap={{ scale: 0.99 }}
      className="glass relative flex w-full items-start gap-3 overflow-hidden rounded-2xl p-4 text-left shadow-soft"
    >
      <div className={`pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br ${tone} opacity-60`} />
      <div className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/60 text-primary shadow-soft dark:bg-white/10">
        <BookHeart className="h-4 w-4" strokeWidth={1.6} />
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {formatDay(entry.createdAt)}
          </p>
          {entry.mood && (
            <span className="text-[10px] capitalize text-muted-foreground/80">· {entry.mood}</span>
          )}
        </div>
        <p
          className={`mt-1 whitespace-pre-wrap text-sm leading-snug text-foreground ${
            expanded ? "" : "line-clamp-2"
          }`}
        >
          {entry.text}
        </p>
        {isLong && (
          <div className="mt-1.5 flex items-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
            <ChevronDown
              className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`}
              strokeWidth={2}
            />
            {expanded ? "Less" : "Read more"}
          </div>
        )}
      </div>
    </motion.button>
  );
}

function AllEntriesScreen() {
  const { entries, hydrated } = useJournalEntries();
  const groups = useMemo(() => groupByMonth(entries), [entries]);

  return (
    <div className="relative min-h-screen overflow-hidden pb-16">
      <div className="pointer-events-none absolute -top-32 -left-20 h-80 w-80 rounded-full bg-blush/60 blur-3xl" />
      <div className="pointer-events-none absolute top-52 -right-24 h-72 w-72 rounded-full bg-lavender/60 blur-3xl" />
      <div className="pointer-events-none absolute bottom-20 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-peach/50 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-14">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="flex items-center gap-3"
        >
          <Link
            to="/journal"
            aria-label="Back to journal"
            className="glass flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground shadow-soft transition hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
              Your history
            </p>
            <h1 className="mt-1 font-display text-2xl font-medium leading-tight">
              <span className="bg-gradient-to-r from-petal to-lavender bg-clip-text text-transparent">
                Journal history
              </span>
            </h1>
          </div>
        </motion.div>

        <div className="mt-6 mb-3 flex items-center justify-between px-1">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
            {entries.length === 0
              ? "Nothing yet"
              : `${entries.length} ${entries.length === 1 ? "moment" : "moments"}`}
          </span>
        </div>

        {hydrated && entries.length === 0 && (
          <div className="glass rounded-2xl p-6 text-center text-[12px] italic text-muted-foreground shadow-soft">
            No moments yet. Your first words will bloom here, gently.
          </div>
        )}

        <div className="space-y-6">
          <AnimatePresence initial={false}>
            {groups.map((group) => (
              <motion.section
                key={group.key}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <h2 className="mb-2 px-1 font-display text-sm text-muted-foreground">
                  {group.label}
                </h2>
                <div className="space-y-2.5">
                  {group.entries.map((e) => (
                    <EntryCard key={e.id} entry={e} />
                  ))}
                </div>
              </motion.section>
            ))}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
