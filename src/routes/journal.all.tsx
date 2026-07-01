import { createFileRoute, Link } from "@tanstack/react-router";
import { motion, AnimatePresence } from "motion/react";
import { ArrowLeft, BookHeart, Flower2, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useJournalEntries, type JournalEntry, relativeDateLabel } from "@/lib/journal-store";

export const Route = createFileRoute("/journal/all")({
  component: AllEntriesScreen,
  head: () => ({
    meta: [
      { title: "Bloom — all journal entries" },
      {
        name: "description",
        content: "Your complete journal history. Every moment, gently held.",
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

function AllEntriesScreen() {
  const { entries, hydrated, remove } = useJournalEntries();
  const [openEntry, setOpenEntry] = useState<JournalEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleDelete = (id: string) => {
    void remove(id);
    setConfirmDeleteId(null);
    setOpenEntry((curr) => (curr?.id === id ? null : curr));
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
                All entries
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

        <div className="space-y-2.5">
          {hydrated && entries.length === 0 && (
            <div className="glass rounded-2xl p-6 text-center text-[12px] italic text-muted-foreground shadow-soft">
              No moments yet. Your first words will bloom here, gently.
            </div>
          )}
          {entries.map((e) => {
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
                      {relativeDateLabel(e.createdAt)}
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
      </main>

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
    </div>
  );
}
