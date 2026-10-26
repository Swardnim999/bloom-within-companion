import { getSettings, type BloomSettings } from "@/lib/settings-store";
import { readProfile, type Profile } from "@/lib/profile-store";
import { getEntries, type JournalEntry } from "@/lib/journal-store";
import {
  getAllDailyNotes,
  getAllDailyOnPeriod,
  getAllDailyWater,
} from "@/lib/daily-log-store";
import { getAllMoods } from "@/lib/mood-store";
import { getAllSymptoms } from "@/lib/symptoms-store";
import {
  getMovementSessionsForExport,
  type CompletedMoveSession,
} from "@/lib/move/move-session-store";
import {
  getNourishExportData,
  type NourishExportData,
} from "@/lib/nourish/nourish-store";
import { getCachedUserId, getLastKnownUserId } from "@/lib/session";
import { getActiveStorageUserId } from "@/lib/auth-session-cleanup";

/**
 * Milestone D1: Comprehensive Data Export & Archive Synchronization
 *
 * Provides a complete, versioned ("2.0"), privacy-safe JSON backup archive of all
 * user-owned health and wellness data across Bloom Within:
 * - Profile and baseline cycle configuration
 * - Settings and sanctuary preferences
 * - Journal reflections and Moments Kept
 * - Daily check-in logs (mood, symptoms, water, notes, period flags)
 * - Move & Flow completed movement flows
 * - Nourish preferences, meal plans, and meal swap history
 *
 * PRIVACY & INTEGRITY GUARANTEES:
 * 1. Account Isolation: Only exports records belonging to the active authenticated session.
 * 2. Zero Secret Leakage: Never includes tokens, API keys, passwords, or unrelated storage.
 * 3. Safe Fallbacks: Returns predictable empty arrays and default objects for empty accounts.
 * 4. Resource Cleanup: Automatically releases DOM elements and revokes Blob object URLs.
 */

export interface DailyLogExportEntry {
  dateKey: string;
  mood: string | null;
  symptoms: string[];
  notes: string;
  onPeriod: boolean;
  waterGlasses: number;
}

export interface ExportedDailyLogs {
  mood: Record<string, string>;
  symptoms: Record<string, string[]>;
  notes: Record<string, string>;
  onPeriod: Record<string, boolean>;
  water: Record<string, number>;
  byDate: Record<string, DailyLogExportEntry>;
  // Backward compatibility with v1 parsers
  "bloom.mood.byDay.v1": Record<string, string>;
  "bloom.symptoms.byDay.v1": Record<string, string[]>;
  "bloom.notes.byDay.v1": Record<string, string>;
  "bloom.onPeriod.byDay.v1": Record<string, boolean>;
  "bloom.water.byDay.v1": Record<string, number>;
}

export interface BloomArchiveData {
  schemaVersion: "2.0";
  exportedAt: string;
  profile: Profile;
  settings: BloomSettings;
  journalEntries: JournalEntry[];
  dailyLogs: ExportedDailyLogs;
  movementSessions: CompletedMoveSession[];
  nourish: NourishExportData;
}

/**
 * Resolves the currently active user ID for user-scoped data retrieval.
 */
export function resolveActiveUserId(explicitUserId?: string | null): string | null {
  if (explicitUserId && explicitUserId.trim()) return explicitUserId.trim();
  const cached = getCachedUserId();
  if (cached && cached.trim()) return cached.trim();
  const active = getActiveStorageUserId();
  if (active && active.trim()) return active.trim();
  const lastKnown = getLastKnownUserId();
  if (lastKnown && lastKnown.trim()) return lastKnown.trim();
  return null;
}

/**
 * Reads all daily log dimensions through supported store getters and combines
 * them into a structured, unified dictionary by date.
 */
export function getDailyLogsForExport(): ExportedDailyLogs {
  const mood = getAllMoods();
  const symptoms = getAllSymptoms();
  const notes = getAllDailyNotes();
  const onPeriod = getAllDailyOnPeriod();
  const water = getAllDailyWater();

  const allDateKeys = new Set<string>([
    ...Object.keys(mood),
    ...Object.keys(symptoms),
    ...Object.keys(notes),
    ...Object.keys(onPeriod),
    ...Object.keys(water),
  ]);

  const byDate: Record<string, DailyLogExportEntry> = {};
  for (const dateKey of allDateKeys) {
    byDate[dateKey] = {
      dateKey,
      mood: mood[dateKey] ?? null,
      symptoms: Array.isArray(symptoms[dateKey]) ? [...symptoms[dateKey]] : [],
      notes: notes[dateKey] ?? "",
      onPeriod: Boolean(onPeriod[dateKey]),
      waterGlasses: Number(water[dateKey] ?? 0),
    };
  }

  return {
    mood,
    symptoms,
    notes,
    onPeriod,
    water,
    byDate,
    "bloom.mood.byDay.v1": mood,
    "bloom.symptoms.byDay.v1": symptoms,
    "bloom.notes.byDay.v1": notes,
    "bloom.onPeriod.byDay.v1": onPeriod,
    "bloom.water.byDay.v1": water,
  };
}

/**
 * Creates the complete in-memory versioned Bloom archive data structure.
 */
export function createBloomArchive(explicitUserId?: string | null): BloomArchiveData {
  const activeUserId = resolveActiveUserId(explicitUserId);

  return {
    schemaVersion: "2.0",
    exportedAt: new Date().toISOString(),
    profile: readProfile(),
    settings: getSettings(),
    journalEntries: getEntries(),
    dailyLogs: getDailyLogsForExport(),
    movementSessions: getMovementSessionsForExport(activeUserId),
    nourish: getNourishExportData(activeUserId),
  };
}

/**
 * Initiates the browser download of the user's complete Bloom archive.
 * Creates one JSON Blob, triggers the download, and cleans up the object URL.
 * Returns true if the download was initiated, false otherwise.
 */
export function downloadBloomArchive(explicitUserId?: string | null): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  try {
    const archive = createBloomArchive(explicitUserId);
    const jsonString = JSON.stringify(archive, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    const dateStr = new Date().toISOString().slice(0, 10);
    anchor.download = `bloom-within-archive-${dateStr}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
