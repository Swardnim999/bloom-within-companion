import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  reportSaveFailure,
  saveFailed,
  saveOk,
  type SaveFailure,
  type SaveResult,
} from "@/lib/save-feedback";
import { getCurrentUserId, getSessionState, isNetworkError } from "@/lib/session";
import { emitJournalSaved } from "@/lib/companion/events";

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
  return getCurrentUserId();
}

/** Failure to use when we can't identify the signed-in user. */
async function noUserFailure(): Promise<SaveFailure> {
  const state = await getSessionState();
  if (state.status === "offline") {
    return saveFailed("offline", "You're offline");
  }
  return saveFailed("auth", "Not signed in");
}

function fromRow(row: {
  id: string;
  mood: string | null;
  text: string;
  created_at: string;
}): JournalEntry {
  const ts = new Date(row.created_at).getTime();
  return {
    id: row.id,
    createdAt: ts,
    dateLabel: formatShortDate(ts),
    mood: row.mood,
    text: row.text,
  };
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

export async function addJournalEntry(input: {
  mood: string | null;
  text: string;
}): Promise<JournalEntry | null> {
  const text = input.text.trim();
  if (!text) return null;
  const userId = await getUserId();
  if (!userId) {
    reportSaveFailure("entry", await noUserFailure());
    return null;
  }
  try {
    const { data, error } = await supabase
      .from("journal_entries")
      .insert({ user_id: userId, mood: input.mood, text })
      .select("id, mood, text, created_at")
      .single();
    if (error || !data) {
      reportSaveFailure(
        "entry",
        isNetworkError(error)
          ? saveFailed("offline", "You're offline")
          : saveFailed("error", error?.message ?? "No row returned"),
      );
      return null;
    }
    const entry = fromRow(data);
    writeLocal([entry, ...readLocal()]);
    emitJournalSaved(input.mood);
    return entry;
  } catch (e) {
    reportSaveFailure(
      "entry",
      isNetworkError(e)
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", e instanceof Error ? e.message : "Unknown error"),
    );
    return null;
  }
}

export async function deleteJournalEntry(id: string): Promise<SaveResult> {
  const before = readLocal();
  // optimistic local removal
  writeLocal(before.filter((e) => e.id !== id));
  const restore = () => writeLocal(before);
  const userId = await getUserId();
  if (!userId) {
    restore();
    const result = await noUserFailure();
    reportSaveFailure("entry", result);
    return result;
  }
  try {
    const { error } = await supabase
      .from("journal_entries")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);
    if (error) {
      restore();
      const result = isNetworkError(error)
        ? saveFailed("offline", "You're offline")
        : saveFailed("error", error.message);
      reportSaveFailure("entry", result);
      return result;
    }
    return saveOk;
  } catch (e) {
    restore();
    const result = isNetworkError(e)
      ? saveFailed("offline", "You're offline")
      : saveFailed("error", e instanceof Error ? e.message : "Unknown error");
    reportSaveFailure("entry", result);
    return result;
  }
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
    return deleteJournalEntry(id);
  }, []);

  return { entries, hydrated, add, remove };
}
