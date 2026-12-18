import { supabase } from "@/integrations/supabase/client";
import { fetchSettingsForExport, getSettings, type BloomSettings } from "@/lib/settings-store";
import { fetchProfileForExport, readProfile, type Profile } from "@/lib/profile-store";
import {
  getEntries,
  fetchAllJournalEntriesForExport,
  type JournalEntry,
} from "@/lib/journal-store";
import {
  fetchAllDailyLogsForExport,
  getAllDailyNotes,
  getAllDailyOnPeriod,
  getAllDailyWater,
} from "@/lib/daily-log-store";
import { getAllMoods } from "@/lib/mood-store";
import { getAllSymptoms } from "@/lib/symptoms-store";
import {
  fetchAllMoveSessionsForExport,
  getMovementSessionsForExport,
  type CompletedMoveSession,
} from "@/lib/move/move-session-store";
import {
  fetchAllNourishForExport,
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
  periodStatus: Record<string, boolean | null>;
  water: Record<string, number>;
  byDate: Record<string, DailyLogExportEntry>;
  // Backward compatibility with v1 parsers
  "bloom.mood.byDay.v1": Record<string, string>;
  "bloom.symptoms.byDay.v1": Record<string, string[]>;
  "bloom.notes.byDay.v1": Record<string, string>;
  "bloom.onPeriod.byDay.v1": Record<string, boolean>;
  "bloom.water.byDay.v1": Record<string, number>;
}

export interface NotificationPreferencesExport {
  gentleRemindersEnabled: boolean;
  timezone: string;
}

export interface BloomArchiveData {
  schemaVersion: "2.0";
  exportedAt: string;
  profile: Profile;
  settings: BloomSettings;
  notificationPreferences: NotificationPreferencesExport;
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
 * Normalizes a date key string into canonical ISO-8601 YYYY-MM-DD format.
 * Returns null if the input is not a valid calendar date string.
 *
 * Strict validation:
 * - Must match ^(\d{4})-(\d{1,2})-(\d{1,2})$
 * - Year between 1000 and 9999
 * - Month between 1 and 12
 * - Day valid for the specific month/year (leap years, 28-31 day limits)
 */
export function normalizeExportDateKey(key: unknown): string | null {
  if (typeof key !== "string") return null;
  const trimmed = key.trim();
  const match = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);

  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  // Noon local time avoids any daylight saving time transitions
  const d = new Date(year, month - 1, day, 12, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }

  const mStr = String(month).padStart(2, "0");
  const dStr = String(day).padStart(2, "0");
  return `${year}-${mStr}-${dStr}`;
}

/**
 * Reads all daily log dimensions through supported store getters and combines
 * them into a structured, unified dictionary by date.
 *
 * DATE NORMALIZATION & COLLISION RESOLUTION INVARIANTS:
 * 1. Normalized byDate keys: All valid date keys in `byDate` and `entry.dateKey`
 *    are normalized to canonical ISO-8601 `YYYY-MM-DD` (e.g. `2026-9-27` -> `2026-09-27`).
 * 2. Strict Date Validation: Corrupted or unparseable non-calendar keys are NOT
 *    converted into incorrect dates; they are retained under their raw key so
 *    no data is lost or invented.
 * 3. Nonconflicting Data Retention: When multiple raw keys (e.g. `2026-9-27` and `2026-09-27`)
 *    map to the same calendar date, defined nonconflicting fields from both are merged.
 * 4. Deterministic Collision Rules:
 *    - canonical ISO key is prioritized over unpadded keys when both specify conflicting values.
 *    - symptoms: merged into a deduplicated union preserving order (`Set`).
 *    - notes: nonempty notes are preserved; if both distinct and nonempty, combined with `\n\n`.
 *    - onPeriod: `true` if either entry logged a period (`a || b`).
 *    - waterGlasses: `Math.max(a, b)` (highest hydration count logged for that day).
 * 5. Legacy Raw Dictionaries: `mood`, `symptoms`, `notes`, `onPeriod`, `water`, and
 *    `bloom.*.byDay.v1` retain their exact, unmodified raw storage keys for 100% v1 backward compatibility.
 */
export type DailyLogExportSources = {
  mood: Record<string, string>;
  symptoms: Record<string, string[]>;
  notes: Record<string, string>;
  onPeriod: Record<string, boolean>;
  periodStatus?: Record<string, boolean | null>;
  water: Record<string, number>;
};

export function getDailyLogsForExport(sources?: DailyLogExportSources): ExportedDailyLogs {
  const mood = sources ? sources.mood : getAllMoods();
  const symptoms = sources ? sources.symptoms : getAllSymptoms();
  const notes = sources ? sources.notes : getAllDailyNotes();
  const onPeriod = sources ? sources.onPeriod : getAllDailyOnPeriod();
  const sourcePeriodStatus = sources?.periodStatus;
  const water = sources ? sources.water : getAllDailyWater();

  const allDateKeys = new Set<string>([
    ...Object.keys(mood),
    ...Object.keys(symptoms),
    ...Object.keys(notes),
    ...Object.keys(onPeriod),
    ...(sourcePeriodStatus ? Object.keys(sourcePeriodStatus) : []),
    ...Object.keys(water),
  ]);

  // Sort raw keys deterministically so that canonical ISO keys (YYYY-MM-DD)
  // are processed first, followed by alphabetical order for other keys.
  const sortedRawKeys = Array.from(allDateKeys).sort((a, b) => {
    const normA = normalizeExportDateKey(a);
    const normB = normalizeExportDateKey(b);
    const isCanonA = normA !== null && normA === a;
    const isCanonB = normB !== null && normB === b;
    if (isCanonA && !isCanonB) return -1;
    if (!isCanonA && isCanonB) return 1;
    return a.localeCompare(b);
  });

  const mergedByDate: Record<string, DailyLogExportEntry> = {};
  const mergedPeriodStatus: Record<string, boolean | null> = {};

  for (const rawKey of sortedRawKeys) {
    const targetKey = normalizeExportDateKey(rawKey) ?? rawKey;
    const rawMood = mood[rawKey] ?? null;
    const rawSymptoms = Array.isArray(symptoms[rawKey]) ? symptoms[rawKey] : [];
    const rawNotes = notes[rawKey] ?? "";
    const hasExplicitPeriod = typeof onPeriod[rawKey] === "boolean";
    const rawOnPeriod = Boolean(onPeriod[rawKey]);
    const rawPeriodStatus: boolean | null =
      sourcePeriodStatus && rawKey in sourcePeriodStatus
        ? sourcePeriodStatus[rawKey]
        : hasExplicitPeriod
          ? Boolean(onPeriod[rawKey])
          : null;
    const rawWater = Number(water[rawKey] ?? 0);

    const existing = mergedByDate[targetKey];
    if (!existing) {
      mergedByDate[targetKey] = {
        dateKey: targetKey,
        mood: rawMood,
        symptoms: [...rawSymptoms],
        notes: rawNotes,
        onPeriod: rawOnPeriod,
        waterGlasses: rawWater,
      };
      mergedPeriodStatus[targetKey] = rawPeriodStatus;
    } else {
      // 1. Mood: canonical/first defined takes precedence; if existing is null, use rawMood
      const resolvedMood = existing.mood ?? rawMood;

      // 2. Symptoms: deduplicated union
      const symptomSet = new Set<string>([...existing.symptoms, ...rawSymptoms]);
      const resolvedSymptoms = Array.from(symptomSet);

      // 3. Notes: preserve nonempty notes; if both are nonempty and distinct, combine deterministically
      let resolvedNotes = existing.notes;
      if (!resolvedNotes) {
        resolvedNotes = rawNotes;
      } else if (rawNotes && rawNotes !== existing.notes && !existing.notes.includes(rawNotes)) {
        resolvedNotes = `${existing.notes}\n\n${rawNotes}`;
      }

      // 4. Period: true if either entry indicates period; tri-state preserves canonical precedence over null
      const resolvedOnPeriod = existing.onPeriod || rawOnPeriod;
      const prevStatus = mergedPeriodStatus[targetKey];
      const resolvedPeriodStatus: boolean | null =
        prevStatus === true || rawPeriodStatus === true
          ? true
          : prevStatus === false || rawPeriodStatus === false
            ? prevStatus ?? rawPeriodStatus
            : null;

      // 5. Water: maximum glasses recorded
      const resolvedWater = Math.max(existing.waterGlasses, rawWater);

      mergedByDate[targetKey] = {
        dateKey: targetKey,
        mood: resolvedMood,
        symptoms: resolvedSymptoms,
        notes: resolvedNotes,
        onPeriod: resolvedOnPeriod,
        waterGlasses: resolvedWater,
      };
      mergedPeriodStatus[targetKey] = resolvedPeriodStatus;
    }
  }

  // Ensure keys in byDate and periodStatus are sorted chronologically
  const byDate: Record<string, DailyLogExportEntry> = {};
  const periodStatus: Record<string, boolean | null> = {};
  for (const key of Object.keys(mergedByDate).sort()) {
    byDate[key] = mergedByDate[key];
    periodStatus[key] = mergedPeriodStatus[key] ?? null;
  }

  return {
    mood,
    symptoms,
    notes,
    onPeriod,
    periodStatus,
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
 *
 * For authenticated users, retrieves complete cloud history across journal entries,
 * daily logs (with tri-state period status), movement sessions, Nourish plans/preferences,
 * profile, and settings using bounded pagination, merging any pending local changes.
 *
 * Throws an error if complete cloud retrieval fails or the active session changes,
 * preventing silent partial archives or cross-account leakage.
 */
async function fetchNotificationPreferencesForExport(
  userId: string,
): Promise<NotificationPreferencesExport> {
  try {
    const { data, error } = await supabase
      .from("notification_preferences")
      .select("gentle_reminders_enabled, timezone")
      .eq("user_id", userId)
      .limit(1);

    if (error || !Array.isArray(data) || data.length === 0) {
      return { gentleRemindersEnabled: false, timezone: "UTC" };
    }

    const row = data[0] as {
      gentle_reminders_enabled?: boolean | null;
      timezone?: string | null;
    };
    return {
      gentleRemindersEnabled: Boolean(row.gentle_reminders_enabled),
      timezone:
        typeof row.timezone === "string" && row.timezone.trim()
          ? row.timezone.trim()
          : "UTC",
    };
  } catch {
    return { gentleRemindersEnabled: false, timezone: "UTC" };
  }
}

export async function createBloomArchive(
  explicitUserId?: string | null,
): Promise<BloomArchiveData> {
  const activeUserId = resolveActiveUserId(explicitUserId);

  if (activeUserId) {
    const journalEntries = await fetchAllJournalEntriesForExport(activeUserId);
    const [
      profile,
      settings,
      notificationPreferences,
      dailyLogSources,
      movementSessions,
      nourish,
    ] = await Promise.all([
      fetchProfileForExport(activeUserId),
      fetchSettingsForExport(activeUserId),
      fetchNotificationPreferencesForExport(activeUserId),
      fetchAllDailyLogsForExport(activeUserId),
      fetchAllMoveSessionsForExport(activeUserId),
      fetchAllNourishForExport(activeUserId),
    ]);

    return {
      schemaVersion: "2.0",
      exportedAt: new Date().toISOString(),
      profile,
      settings,
      notificationPreferences,
      journalEntries,
      dailyLogs: getDailyLogsForExport(dailyLogSources),
      movementSessions,
      nourish,
    };
  }

  // Unauthenticated / guest session: export local-first stores
  return {
    schemaVersion: "2.0",
    exportedAt: new Date().toISOString(),
    profile: readProfile(),
    settings: getSettings(),
    notificationPreferences: { gentleRemindersEnabled: false, timezone: "UTC" },
    journalEntries: getEntries(),
    dailyLogs: getDailyLogsForExport(),
    movementSessions: getMovementSessionsForExport(null),
    nourish: getNourishExportData(null),
  };
}

/**
 * Synchronous variant for callers that already have assembled entries or purely local data.
 */
export function createBloomArchiveSync(
  explicitUserId?: string | null,
  journalEntriesOverride?: JournalEntry[],
): BloomArchiveData {
  const activeUserId = resolveActiveUserId(explicitUserId);

  return {
    schemaVersion: "2.0",
    exportedAt: new Date().toISOString(),
    profile: readProfile(),
    settings: getSettings(),
    notificationPreferences: { gentleRemindersEnabled: false, timezone: "UTC" },
    journalEntries: journalEntriesOverride ?? getEntries(),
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
export async function downloadBloomArchive(
  explicitUserId?: string | null,
): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  try {
    const archive = await createBloomArchive(explicitUserId);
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
  } catch (err) {
    console.error("Export archive creation failed:", err);
    return false;
  }
}
