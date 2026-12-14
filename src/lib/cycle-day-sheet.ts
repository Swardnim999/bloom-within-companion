import { toast } from "sonner";
import { calendarDayDiff, kindFor as sharedKindFor, type DayKind } from "@/lib/cycle";
import {
  getAllDailyOnPeriod,
  getNotesFor,
  getRecordedOnPeriodFor,
  persistRecordedOnPeriodFor,
  setNotesFor,
  setOnPeriodFor,
  setRecordedOnPeriodFor,
  syncDailyLog,
  todayKey as dailyDateKey,
} from "@/lib/daily-log-store";
import { getMoodFor, labelToMood, moodToLabel, setMoodFor } from "@/lib/mood-store";
import {
  readProfile,
  saveProfile,
  type DerivedProfile,
  type Profile,
  type SaveProfileOptions,
} from "@/lib/profile-store";
import { reportSaveFailure, saveFailed, type SaveResult } from "@/lib/save-feedback";
import { getCachedUserId } from "@/lib/session";
import { getSymptomsFor, setSymptomsFor } from "@/lib/symptoms-store";

export type CalendarPeriodSource = "recorded" | "predicted" | "excluded" | "none";

export type CalendarDayCellState = {
  kind: DayKind;
  periodSource: CalendarPeriodSource;
  isRecordedPeriod: boolean;
};

/**
 * Resolves the visual calendar cell state for a date:
 * - Explicit user-recorded bleeding (`recordedOnPeriod === true`) renders as a recorded period day.
 * - Explicit "Not today" (`recordedOnPeriod === false`) suppresses predicted period highlighting.
 * - Unrecorded dates (`recordedOnPeriod === null`) retain predicted indicators without being marked recorded.
 * - Estimated cycle phase calculations (`sharedKindFor`, `phaseLabel`) remain independent of daily toggles.
 */
export function resolveCalendarDayCellState(
  date: Date,
  profile: DerivedProfile,
  recordedOnPeriod: boolean | null,
  referenceDate: Date = new Date(),
): CalendarDayCellState {
  const calculatedKind = sharedKindFor(date, profile, referenceDate);
  if (recordedOnPeriod === true) {
    return { kind: "period", periodSource: "recorded", isRecordedPeriod: true };
  }
  if (recordedOnPeriod === false) {
    if (calculatedKind === "period" || calculatedKind === "predicted") {
      return {
        kind: profile.lastPeriod ? "follicular" : "none",
        periodSource: "excluded",
        isRecordedPeriod: false,
      };
    }
    return { kind: calculatedKind, periodSource: "excluded", isRecordedPeriod: false };
  }
  const isPredictedPeriod = calculatedKind === "period" || calculatedKind === "predicted";
  return {
    kind: calculatedKind,
    periodSource: isPredictedPeriod ? "predicted" : "none",
    isRecordedPeriod: false,
  };
}

/**
 * Compatibility helper returning resolved calendar `DayKind`.
 */
export function resolveCalendarDayKind(
  date: Date,
  profile: DerivedProfile,
  recordedOnPeriod: boolean | null,
  referenceDate: Date = new Date(),
): DayKind {
  return resolveCalendarDayCellState(date, profile, recordedOnPeriod, referenceDate).kind;
}

export type DayDraft = {
  dateKey: string;
  mood: string;
  symptoms: string[];
  note: string;
  onPeriod: boolean;
  recordedOnPeriod: boolean | null;
};

export type DayDraftStoreSource = "mood" | "symptoms" | "notes" | "period" | "storage";

export type ResolveDayDraftParams = {
  dateKey: string;
  calculatedKind: DayKind;
  isFuture: boolean;
  isToday: boolean;
  todayMood: string | null;
  todaySymptoms: string[];
};

export function resolveInitialDayDraft(params: ResolveDayDraftParams): DayDraft {
  const { dateKey, calculatedKind, isFuture, isToday, todayMood, todaySymptoms } = params;
  if (isFuture) {
    return {
      dateKey,
      mood: "",
      symptoms: [],
      note: "",
      onPeriod: calculatedKind === "period",
      recordedOnPeriod: null,
    };
  }
  const cachedMood = getMoodFor(dateKey);
  const cachedSymptoms = getSymptomsFor(dateKey);
  const cachedNote = getNotesFor(dateKey);
  const recordedOnPeriod = getRecordedOnPeriodFor(dateKey);
  const resolvedMood =
    (isToday && todayMood ? moodToLabel(todayMood) : null) ||
    (cachedMood ? moodToLabel(cachedMood) : null) ||
    "";

  return {
    dateKey,
    mood: resolvedMood,
    symptoms: isToday ? [...todaySymptoms] : [...cachedSymptoms],
    note: cachedNote,
    // Explicit false ("Not today") must override calculated period status while missing (null) falls back to predicted.
    onPeriod: recordedOnPeriod !== null ? recordedOnPeriod : calculatedKind === "period",
    recordedOnPeriod,
  };
}

export function applyStoreUpdateToDayDraft(
  current: DayDraft,
  params: ResolveDayDraftParams & {
    source: DayDraftStoreSource;
    dirtyFields: { note: boolean; onPeriod: boolean };
  },
): DayDraft {
  if (params.isFuture || current.dateKey !== params.dateKey) {
    return current;
  }
  const { source, dirtyFields, dateKey, calculatedKind } = params;
  if (source === "mood") {
    const nextMoodKey = getMoodFor(dateKey);
    const nextMood = (nextMoodKey ? moodToLabel(nextMoodKey) : null) || "";
    return nextMood === current.mood ? current : { ...current, mood: nextMood };
  }
  if (source === "symptoms") {
    const nextSymptoms = getSymptomsFor(dateKey);
    const same =
      nextSymptoms.length === current.symptoms.length &&
      nextSymptoms.every((s, idx) => s === current.symptoms[idx]);
    return same ? current : { ...current, symptoms: [...nextSymptoms] };
  }
  if (source === "period") {
    if (dirtyFields.onPeriod) return current;
    const recorded = getRecordedOnPeriodFor(dateKey);
    const nextOnPeriod = recorded !== null ? recorded : calculatedKind === "period";
    return nextOnPeriod === current.onPeriod && recorded === current.recordedOnPeriod
      ? current
      : { ...current, onPeriod: nextOnPeriod, recordedOnPeriod: recorded };
  }
  if (source === "notes") {
    if (dirtyFields.note) return current;
    const nextNote = getNotesFor(dateKey);
    return nextNote === current.note ? current : { ...current, note: nextNote };
  }
  const recorded = getRecordedOnPeriodFor(dateKey);
  const nextNote = dirtyFields.note ? current.note : getNotesFor(dateKey);
  const nextOnPeriod = dirtyFields.onPeriod
    ? current.onPeriod
    : recorded !== null
      ? recorded
      : calculatedKind === "period";
  const nextRecordedOnPeriod = dirtyFields.onPeriod ? current.recordedOnPeriod : recorded;
  const nextMoodKey = getMoodFor(dateKey);
  const nextMood = (nextMoodKey ? moodToLabel(nextMoodKey) : null) || "";
  const nextSymptoms = getSymptomsFor(dateKey);
  return {
    ...current,
    mood: nextMood,
    symptoms: [...nextSymptoms],
    note: nextNote,
    onPeriod: nextOnPeriod,
    recordedOnPeriod: nextRecordedOnPeriod,
  };
}

export function isSameCalendarDate(a?: Date | null, b?: Date | null): boolean {
  if (!a || !b) return false;
  return calendarDayDiff(a, b) === 0;
}

/**
 * Distinguishes correcting a recently recorded cycle start from logging a genuinely new cycle.
 * Returns true when the user entered via the explicit correction flow or when the new start date
 * is within the current cycle window rather than a full cycle later.
 */
export function isCycleStartCorrectionCandidate(
  prevLastPeriod: Date | null | undefined,
  targetDate: Date,
  cycleLengthDays: number,
  explicitCorrectionFlow = false,
): boolean {
  if (!prevLastPeriod || isSameCalendarDate(prevLastPeriod, targetDate)) {
    return false;
  }
  if (explicitCorrectionFlow) {
    return true;
  }
  const diff = Math.abs(calendarDayDiff(targetDate, prevLastPeriod));
  const newCycleThreshold = Math.max(14, Math.floor(cycleLengthDays * 0.6));
  return diff < newCycleThreshold;
}

export type CycleStartToggleOutcome =
  | { blocked: true; reason: "cycle_start_conflict"; draft: DayDraft }
  | { blocked: false; draft: DayDraft };

/**
 * Applies a daily period toggle (`true`, `false`, or `null` to reset to estimate),
 * enforcing the invariant that the current cycle start date cannot be marked "Not today"
 * or cleared back to unrecorded estimate without updating the cycle start first.
 */
export function evaluatePeriodToggleForDay(
  draft: DayDraft,
  next: boolean | null,
  calculatedKind: DayKind,
  isCurrentCycleStart: boolean,
): CycleStartToggleOutcome {
  if (isCurrentCycleStart && (next === false || next === null)) {
    return { blocked: true, reason: "cycle_start_conflict", draft };
  }
  return {
    blocked: false,
    draft: applyPeriodToggleToDraft(draft, next, calculatedKind),
  };
}

export function applyPeriodToggleToDraft(
  draft: DayDraft,
  next: boolean | null,
  calculatedKind: DayKind,
): DayDraft {
  if (next === null) {
    setRecordedOnPeriodFor(draft.dateKey, null, true, { emitAmbient: false });
    return {
      ...draft,
      recordedOnPeriod: null,
      onPeriod: calculatedKind === "period",
    };
  }
  // Daily calendar Day Sheet toggles record single-day bleeding without triggering "A new cycle begins" nudges.
  setOnPeriodFor(draft.dateKey, next, true, { emitAmbient: false });
  return {
    ...draft,
    recordedOnPeriod: next,
    onPeriod: next,
  };
}

export type WindowOverrideItem = {
  dateKey: string;
  date: Date;
  status: boolean;
};

export type CycleStartOverrideScan = {
  windowStart: Date;
  windowEnd: Date;
  previousStartKey: string | null;
  previousStartDate: Date | null;
  previousStartRecorded: boolean;
  conflictingNegativeOverrides: WindowOverrideItem[];
  positiveRecordsInNewWindow: WindowOverrideItem[];
  otherRecordedBleedingDates: WindowOverrideItem[];
};

function parseDateKeyToLocalDate(key: string): Date | null {
  const parts = key.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}

/**
 * Inspects daily period overrides in relation to a target cycle start date, previous cycle start,
 * and expected period window length (`periodLengthDays`). Used by the confirmation dialog so users
 * can explicitly choose which conflicting overrides to clear in a single operation.
 */
export function scanCycleStartOverrides(params: {
  targetDate: Date;
  periodLengthDays: number;
  previousLastPeriod?: Date | null;
  allPeriodRecords?: Record<string, boolean>;
}): CycleStartOverrideScan {
  const windowStart = new Date(
    params.targetDate.getFullYear(),
    params.targetDate.getMonth(),
    params.targetDate.getDate(),
  );
  const windowEnd = new Date(
    windowStart.getFullYear(),
    windowStart.getMonth(),
    windowStart.getDate() + Math.max(1, params.periodLengthDays) - 1,
  );
  const targetKey = dailyDateKey(windowStart);
  const all = params.allPeriodRecords ?? getAllDailyOnPeriod();

  const previousStartDate = params.previousLastPeriod
    ? new Date(
        params.previousLastPeriod.getFullYear(),
        params.previousLastPeriod.getMonth(),
        params.previousLastPeriod.getDate(),
      )
    : null;
  const previousStartKey =
    previousStartDate && !isSameCalendarDate(previousStartDate, windowStart)
      ? dailyDateKey(previousStartDate)
      : null;
  const previousStartRecorded = Boolean(previousStartKey && all[previousStartKey] === true);

  const conflictingNegativeOverrides: WindowOverrideItem[] = [];
  const positiveRecordsInNewWindow: WindowOverrideItem[] = [];
  const otherRecordedBleedingDates: WindowOverrideItem[] = [];

  for (let i = 0; i < Math.max(1, params.periodLengthDays); i++) {
    const d = new Date(windowStart.getFullYear(), windowStart.getMonth(), windowStart.getDate() + i);
    const k = dailyDateKey(d);
    if (k === targetKey) continue;
    const val = Object.prototype.hasOwnProperty.call(all, k) ? all[k] : undefined;
    if (val === false) {
      conflictingNegativeOverrides.push({ dateKey: k, date: d, status: false });
    } else if (val === true && k !== previousStartKey) {
      positiveRecordsInNewWindow.push({ dateKey: k, date: d, status: true });
    }
  }

  // Also surface recent positive bleeding records near the correction span (e.g. previous window or nearby)
  const sortedEntries = Object.entries(all)
    .filter(([, val]) => val === true)
    .map(([k]) => ({ dateKey: k, date: parseDateKeyToLocalDate(k) }))
    .filter((item): item is { dateKey: string; date: Date } => item.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const newWindowKeys = new Set([
    targetKey,
    ...positiveRecordsInNewWindow.map((x) => x.dateKey),
  ]);

  for (const item of sortedEntries) {
    if (newWindowKeys.has(item.dateKey) || item.dateKey === previousStartKey) continue;
    const diffFromTarget = calendarDayDiff(item.date, windowStart);
    const diffFromPrev = previousStartDate ? calendarDayDiff(item.date, previousStartDate) : 999;
    if (Math.abs(diffFromTarget) <= 14 || Math.abs(diffFromPrev) <= 14) {
      otherRecordedBleedingDates.push({ dateKey: item.dateKey, date: item.date, status: true });
    }
  }

  return {
    windowStart,
    windowEnd,
    previousStartKey: previousStartRecorded ? previousStartKey : null,
    previousStartDate: previousStartRecorded ? previousStartDate : null,
    previousStartRecorded,
    conflictingNegativeOverrides,
    positiveRecordsInNewWindow,
    otherRecordedBleedingDates,
  };
}

/**
 * Persists mood, symptoms, and note edits from the Day Sheet without converting
 * an unrecorded (`recordedOnPeriod === null`) date into a manually recorded period day.
 */
export async function saveDaySheetCheckIn(draft: DayDraft): Promise<SaveResult> {
  const moodKey = labelToMood(draft.mood);
  setMoodFor(draft.dateKey, moodKey, false);
  setSymptomsFor(draft.dateKey, draft.symptoms, false);
  setNotesFor(draft.dateKey, draft.note, false);
  if (draft.recordedOnPeriod !== null) {
    setOnPeriodFor(draft.dateKey, draft.recordedOnPeriod, false, { emitAmbient: false });
  }
  return syncDailyLog(
    draft.dateKey,
    {
      mood: moodKey,
      symptoms: draft.symptoms,
      notes: draft.note,
      ...(draft.recordedOnPeriod !== null
        ? { on_period: draft.recordedOnPeriod, period_status: draft.recordedOnPeriod }
        : {}),
    },
    "check-in",
  );
}

export function categorizePeriodDate(
  selected: Date,
  nextPeriodDate?: Date | null,
  referenceDate: Date = new Date(),
): "today" | "earlier" | "later" | "historical" {
  const diffFromToday = calendarDayDiff(selected, referenceDate);
  if (diffFromToday === 0 || diffFromToday === -1) return "today";
  if (diffFromToday < -1) return "historical";
  if (!nextPeriodDate) return "earlier";
  return calendarDayDiff(selected, nextPeriodDate) < 0 ? "earlier" : "later";
}

export type DailySnapshotEntry = {
  dateKey: string;
  prevRecorded: boolean | null;
};

export type PeriodStartConfirmationDeps = {
  dateKey: string;
  targetDate: Date;
  clearPreviousStartKey?: string | null;
  keysToClear?: string[];
  emitAmbient?: boolean;
  inFlightRef: { current: boolean };
  getActiveUserIdFn?: () => string | null;
  readProfileFn?: () => Profile;
  getRecordedOnPeriodFn?: (key: string) => boolean | null;
  setOnPeriodFn?: (
    key: string,
    on: boolean,
    sync?: boolean,
    options?: { emitAmbient?: boolean },
  ) => boolean;
  setRecordedOnPeriodFn?: (
    key: string,
    recorded: boolean | null,
    sync?: boolean,
    options?: { emitAmbient?: boolean },
  ) => boolean;
  persistRecordedOnPeriodFn?: (
    key: string,
    recorded: boolean | null,
    options?: { emitAmbient?: boolean },
  ) => Promise<{ localOk: boolean; syncResult: SaveResult }>;
  saveProfileFn?: (p: Profile, options?: SaveProfileOptions) => Promise<SaveResult>;
  reportFailureFn?: (context: string, failure: ReturnType<typeof saveFailed>) => void;
  notifySuccessFn?: (undoHandler: () => Promise<void> | void, meta?: { partialSyncFailure: boolean }) => void;
  onConfirmingChange?: (confirming: boolean) => void;
  onApplySuccessState?: (dateKey: string, clearedKeys?: string[]) => void;
  onUndoDraftState?: (
    dateKey: string,
    prevRecorded: boolean | null,
    restoredPreviousStart?: { dateKey: string; recordedOnPeriod: boolean | null } | null,
    restoredSnapshots?: DailySnapshotEntry[],
  ) => void;
};

/**
 * Coordinates the multi-step cycle-start confirmation flow:
 * - Captures a complete pre-mutation snapshot of the previous anchor and all affected daily records.
 * - Guards against concurrent submissions and mid-operation account switching.
 * - Persists the profile update first (rolling back on failure before any daily record changes).
 * - Updates target & selected conflicting daily records only after profile persistence succeeds,
 *   awaiting cloud sync and reporting any partial daily-log failure honestly without claiming atomicity.
 * - Undo awaits full restoration of both the anchor and every modified daily record without emitting
 *   new-cycle notifications.
 */
export async function runPeriodStartConfirmation(
  deps: PeriodStartConfirmationDeps,
): Promise<{
  status: "skipped" | "failed" | "succeeded";
  result?: SaveResult;
  partialSyncFailure?: boolean;
}> {
  if (deps.inFlightRef.current) {
    return { status: "skipped" };
  }

  const getActiveUserIdFn = deps.getActiveUserIdFn ?? getCachedUserId;
  const readProfileFn = deps.readProfileFn ?? readProfile;
  const getRecordedFn = deps.getRecordedOnPeriodFn ?? getRecordedOnPeriodFor;
  const hasCustomSetters = Boolean(deps.setOnPeriodFn || deps.setRecordedOnPeriodFn);
  const persistRecordedFn =
    deps.persistRecordedOnPeriodFn ??
    (hasCustomSetters
      ? async (
          key: string,
          recorded: boolean | null,
          options?: { emitAmbient?: boolean },
        ) => {
          const ok =
            recorded !== null && deps.setOnPeriodFn
              ? deps.setOnPeriodFn(key, recorded, true, options)
              : deps.setRecordedOnPeriodFn
                ? deps.setRecordedOnPeriodFn(key, recorded, true, options)
                : setRecordedOnPeriodFor(key, recorded, true, options);
          return {
            localOk: ok,
            syncResult: ok
              ? ({ ok: true } as SaveResult)
              : saveFailed("error", "Unable to update daily status."),
          };
        }
      : persistRecordedOnPeriodFor);
  const saveProfileFn = deps.saveProfileFn ?? saveProfile;
  const reportFailureFn = deps.reportFailureFn ?? reportSaveFailure;

  const opUserId = getActiveUserIdFn();
  const prev = readProfileFn();
  const prevLastPeriod = prev.lastPeriod;

  const rawClearKeys = [
    ...(deps.clearPreviousStartKey ? [deps.clearPreviousStartKey] : []),
    ...(deps.keysToClear ?? []),
  ];
  const uniqueClearKeys = Array.from(new Set(rawClearKeys)).filter((k) => k && k !== deps.dateKey);

  // Capture complete snapshot BEFORE mutating anything
  const dailySnapshots: DailySnapshotEntry[] = [
    { dateKey: deps.dateKey, prevRecorded: getRecordedFn(deps.dateKey) },
    ...uniqueClearKeys.map((k) => ({ dateKey: k, prevRecorded: getRecordedFn(k) })),
  ];
  const prevRecordedOnPeriod = dailySnapshots[0].prevRecorded;
  const primaryClearedKey = uniqueClearKeys[0] ?? null;
  const primaryClearedPrev = primaryClearedKey ? getRecordedFn(primaryClearedKey) : null;

  deps.inFlightRef.current = true;
  deps.onConfirmingChange?.(true);
  let result: SaveResult;
  try {
    result = await saveProfileFn(
      { ...prev, lastPeriod: deps.targetDate },
      { rollbackOnFailure: true },
    );
  } catch (err) {
    reportFailureFn(
      "profile",
      saveFailed("error", err instanceof Error ? err.message : "Unable to update cycle right now."),
    );
    deps.inFlightRef.current = false;
    deps.onConfirmingChange?.(false);
    return { status: "failed" };
  }

  // Stale account guard: abort if user switched accounts while profile write was in flight
  if (opUserId && getActiveUserIdFn() !== opUserId) {
    deps.inFlightRef.current = false;
    deps.onConfirmingChange?.(false);
    return {
      status: "failed",
      result: saveFailed("auth", "Account session changed while saving cycle start."),
    };
  }

  deps.inFlightRef.current = false;
  deps.onConfirmingChange?.(false);

  if (!result.ok) {
    return { status: "failed", result };
  }

  // Persist daily-log updates and await their results explicitly
  const targetWrite = await persistRecordedFn(deps.dateKey, true, {
    emitAmbient: Boolean(deps.emitAmbient),
  });
  let partialSyncFailure = !targetWrite.localOk || !targetWrite.syncResult.ok;

  for (const clearKey of uniqueClearKeys) {
    const clearWrite = await persistRecordedFn(clearKey, null, { emitAmbient: false });
    if (!clearWrite.localOk || !clearWrite.syncResult.ok) {
      partialSyncFailure = true;
    }
  }

  deps.onApplySuccessState?.(deps.dateKey, uniqueClearKeys);

  let undoInFlight = false;
  const undoHandler = async () => {
    if (undoInFlight) return;
    if (opUserId && getActiveUserIdFn() !== opUserId) {
      if (!deps.notifySuccessFn) {
        toast.error("Cannot undo because the signed-in account changed.");
      }
      return;
    }
    undoInFlight = true;
    try {
      // Trigger local restorations synchronously before awaiting cloud writes so both sync and awaited Undo callers observe consistent local state immediately.
      const dailyPromises = dailySnapshots.map((snap) =>
        persistRecordedFn(snap.dateKey, snap.prevRecorded, {
          emitAmbient: false,
        }),
      );
      const profilePromise = saveProfileFn(
        { ...readProfileFn(), lastPeriod: prevLastPeriod },
        { rollbackOnFailure: false },
      );

      const [dailyResults, profileUndoResult] = await Promise.all([
        Promise.all(dailyPromises),
        profilePromise,
      ]);
      const undoSyncFailed = dailyResults.some((res) => !res.localOk || !res.syncResult.ok);

      if (!profileUndoResult.ok || undoSyncFailed) {
        partialSyncFailure = true;
        if (!deps.notifySuccessFn) {
          toast.warning(
            "Local cycle state restored, though one or more cloud sync writes are still queued.",
          );
        }
      }
      deps.onUndoDraftState?.(
        deps.dateKey,
        prevRecordedOnPeriod,
        primaryClearedKey
          ? { dateKey: primaryClearedKey, recordedOnPeriod: primaryClearedPrev }
          : null,
        dailySnapshots,
      );
    } finally {
      undoInFlight = false;
    }
  };

  if (deps.notifySuccessFn) {
    deps.notifySuccessFn(undoHandler, { partialSyncFailure });
  } else if (partialSyncFailure) {
    toast.warning(
      "Cycle start saved, though some daily log cloud sync writes are queued for retry.",
      {
        duration: 7000,
        action: {
          label: "Undo",
          onClick: () => {
            void undoHandler();
          },
        },
      },
    );
  } else {
    toast.success("Cycle start updated. Future estimates recalculated.", {
      duration: 6000,
      action: {
        label: "Undo",
        onClick: () => {
          void undoHandler();
        },
      },
    });
  }

  return { status: "succeeded", result, partialSyncFailure };
}
