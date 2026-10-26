import { createFileRoute, Link } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeft, BookHeart, ChevronDown, Flower2, X, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useJournalEntries, type JournalEntry } from "@/lib/journal-store";
import { useProfile } from "@/lib/profile-store";
import { cycleInfoAt } from "@/lib/cycle";

export const Route = createFileRoute("/_authenticated/moments-kept")({
  component: MomentsKeptScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="journal" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Bloom — Moments Kept" },
      {
        name: "description",
        content: "A quiet collection of your reflections.",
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
const toneFor = (m: string | null) => (m && MOOD_TONES[m]) || "from-blush/60 to-lavender/40";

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

function groupByMonth(entries: JournalEntry[]) {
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

// Cycle info is derived from the shared cycle module (single source of truth).

function EntryCard({
  entry,
  onOpen,
  cycle,
}: {
  entry: JournalEntry;
  onOpen: () => void;
  cycle: { day: number; phase: string } | null;
}) {
  const tone = toneFor(entry.mood);
  return (
    <motion.button
      layout
      onClick={onOpen}
      whileTap={{ scale: 0.99 }}
      className="glass relative flex w-full items-start gap-3 overflow-hidden rounded-2xl p-4 text-left shadow-soft"
    >
      <div
        className={`pointer-events-none absolute inset-0 -z-0 bg-gradient-to-br ${tone} opacity-60`}
      />
      <div className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/60 text-primary shadow-soft dark:bg-white/10">
        <BookHeart className="h-4 w-4" strokeWidth={1.6} />
      </div>
      <div className="relative z-10 min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {formatDay(entry.createdAt)}
          </p>
          {entry.mood && (
            <span className="text-[10px] capitalize text-muted-foreground/80">· {entry.mood}</span>
          )}
        </div>
        {cycle && (
          <p className="mt-0.5 text-[10px] text-muted-foreground/80">
            Cycle day {cycle.day} · {cycle.phase}
          </p>
        )}
        <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm leading-snug text-foreground">
          {entry.text}
        </p>
      </div>
    </motion.button>
  );
}

export function MomentsKeptScreen() {
  const {
    entries,
    hydrated,
    remove,
    hasMore,
    loadingMore,
    loadMoreError,
    loadOlder,
  } = useJournalEntries();
  const profile = useProfile();
  const groups = useMemo(() => groupByMonth(entries), [entries]);
  const currentKey = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${now.getMonth()}`;
  }, []);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [openEntry, setOpenEntry] = useState<JournalEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const toggle = (key: string) => {
    const isOpen = collapsed[key] !== undefined ? !collapsed[key] : key === currentKey;
    setCollapsed((c) => ({ ...c, [key]: isOpen }));
  };
  const isExpanded = (key: string) =>
    collapsed[key] !== undefined ? !collapsed[key] : key === currentKey;

  const cycleFor = (ts: number) => cycleInfoAt(ts, profile);

  const handleDelete = (id: string) => {
    void remove(id);
    setConfirmDeleteId(null);
    setOpenEntry((c) => (c?.id === id ? null : c));
  };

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
          className="flex items-start gap-3"
        >
          <Link
            to="/journal"
            aria-label="Back to journal"
            className="glass mt-1 flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground shadow-soft transition hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
              Your reflections
            </p>
            <h1 className="mt-1 font-display text-2xl font-medium leading-tight">
              <span className="bg-gradient-to-r from-petal to-lavender bg-clip-text text-transparent">
                Moments Kept
              </span>
            </h1>
            <p className="mt-1 text-[12px] italic text-muted-foreground">
              A quiet collection of your reflections.
            </p>
          </div>
        </motion.div>

        {hydrated && entries.length === 0 && (
          <div className="glass mt-8 rounded-2xl p-6 text-center text-[12px] italic text-muted-foreground shadow-soft">
            No moments yet. Your first words will bloom here, gently.
          </div>
        )}

        <div className="mt-6 space-y-5">
          {groups.map((group) => {
            const expanded = isExpanded(group.key);
            return (
              <motion.section key={group.key} layout>
                <button
                  onClick={() => toggle(group.key)}
                  className="glass flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left shadow-soft"
                >
                  <div>
                    <p className="font-display text-sm text-foreground">{group.label}</p>
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      {group.entries.length} {group.entries.length === 1 ? "moment" : "moments"}
                    </p>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-muted-foreground transition-transform ${
                      expanded ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div
                      key="content"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="mt-2.5 space-y-2.5">
                        {group.entries.map((e) => (
                          <EntryCard
                            key={e.id}
                            entry={e}
                            cycle={cycleFor(e.createdAt)}
                            onOpen={() => setOpenEntry(e)}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.section>
            );
          })}
        </div>

        {loadMoreError && (
          <p className="mt-4 text-center text-xs text-rose-500/90 dark:text-rose-400/90">
            {loadMoreError}
          </p>
        )}

        {hasMore && (
          <div className="mt-6 flex justify-center pb-6">
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingMore}
              aria-label="Load older moments"
              className="glass inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium text-foreground/80 shadow-soft transition hover:bg-white/40 hover:text-foreground active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/10"
            >
              {loadingMore ? (
                <>
                  <span className="h-3 w-3 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  <span>Gathering past moments...</span>
                </>
              ) : (
                <span>Load older moments</span>
              )}
            </button>
          </div>
        )}
      </main>

      {/* Read entry modal */}
      <AnimatePresence>
        {openEntry && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-30 flex items-end justify-center bg-black/30 backdrop-blur-sm sm:items-center"
            onClick={() => {
              setOpenEntry(null);
              setConfirmDeleteId(null);
            }}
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
              <Flower2
                className="pointer-events-none absolute -bottom-6 -right-6 h-32 w-32 text-white/20"
                strokeWidth={1}
              />
              <div className="relative">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                      {formatDay(openEntry.createdAt)}
                    </p>
                    {openEntry.mood && (
                      <p className="mt-1 font-display text-lg capitalize text-foreground">
                        Feeling {openEntry.mood}
                      </p>
                    )}
                    {(() => {
                      const c = cycleFor(openEntry.createdAt);
                      return c ? (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          Cycle day {c.day} · {c.phase}
                        </p>
                      ) : null;
                    })()}
                  </div>
                  <button
                    onClick={() => {
                      setOpenEntry(null);
                      setConfirmDeleteId(null);
                    }}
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
    </div>
  );
}
