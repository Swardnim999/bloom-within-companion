import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export type JournalEntry = {
  id: string;
  createdAt: number;
  dateLabel: string;
  mood: string | null;
  text: string;
};

const STORAGE_KEY = "bloom.journal.entries.v1";
const EVENT = "bloom-journal-change";

function formatShortDate(ts: number) {
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function relativeDateLabel(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return formatShortDate(ts);
}

function readLocal(): JournalEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as JournalEntry[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(entries: JournalEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: entries }));
}

export function getEntries(): JournalEntry[] {
  return readLocal();
}

async function getUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

function fromRow(row: { id: string; mood: string | null; text: string; created_at: string }): JournalEntry {
  const ts = new Date(row.created_at).getTime();
  return { id: row.id, createdAt: ts, dateLabel: formatShortDate(ts), mood: row.mood, text: row.text };
}

export async function hydrateJournalFromCloud(): Promise<void> {
  const userId = await getUserId();
  if (!userId) return;
  const { data, error } = await supabase
    .from("journal_entries")
    .select("id, mood, text, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return;
  writeLocal(data.map(fromRow));
}

export async function addJournalEntry(input: { mood: string | null; text: string }): Promise<JournalEntry | null> {
  const text = input.text.trim();
  if (!text) return null;
  const userId = await getUserId();
  if (!userId) return null;
  const { data, error } = await supabase
    .from("journal_entries")
    .insert({ user_id: userId, mood: input.mood, text })
    .select("id, mood, text, created_at")
    .single();
  if (error || !data) return null;
  const entry = fromRow(data);
  writeLocal([entry, ...readLocal()]);
  return entry;
}

export async function deleteJournalEntry(id: string): Promise<void> {
  // optimistic local removal
  writeLocal(readLocal().filter((e) => e.id !== id));
  const userId = await getUserId();
  if (!userId) return;
  await supabase.from("journal_entries").delete().eq("id", id).eq("user_id", userId);
}

export function clearLocalJournal() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: [] }));
}

export function countCurrentMonthJournalDays(entries: JournalEntry[]): number {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const days = new Set<string>();
  for (const entry of entries) {
    const d = new Date(entry.createdAt);
    if (d.getFullYear() === year && d.getMonth() === month) {
      days.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
    }
  }
  return days.size;
}

export function useJournalEntries() {
  const [entries, setEntries] = useState<JournalEntry[]>(() => readLocal());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setEntries(readLocal());
    void hydrateJournalFromCloud().finally(() => {
      setEntries(readLocal());
      setHydrated(true);
    });
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as JournalEntry[];
      setEntries(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setEntries(readLocal());
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const add = useCallback(async (input: { mood: string | null; text: string }) => {
    return addJournalEntry(input);
  }, []);

  const remove = useCallback(async (id: string) => {
    await deleteJournalEntry(id);
  }, []);

  return { entries, hydrated, add, remove };
}
