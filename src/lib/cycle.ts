// Single source of truth for cycle calculations across Bloom Within.
// All screens (Dashboard, Cycle, Calendar day sheet, Journal cycle context,
// hero cards, next-period predictions, fertile window) derive from here.

import {
  calendarDayDiff,
  CYCLE_DEFAULT,
  type DerivedProfile,
} from "@/lib/profile-store";

export { calendarDayDiff };

export type DayKind =
  | "period"
  | "predicted"
  | "ovulation"
  | "fertile"
  | "follicular"
  | "luteal"
  | "none";

// Fertile window offsets around ovulation (skipping -1 and 0 which are the
// day-before and ovulation day themselves — day 0 is tagged "ovulation").
const FERTILE_OFFSETS = [-4, -3, -2, 1, 2] as const;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Local calendar date for cycle day 1 of the current cycle. */
export function currentPeriodStart(
  profile: DerivedProfile,
  referenceDate: Date = new Date(),
): Date | null {
  if (!profile.lastPeriod) return null;
  const today = startOfDay(referenceDate);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - (profile.cycleDay - 1));
}

/** Days from cycle-day-1 anchor to the given calendar date (can be negative). */
function diffFromAnchor(date: Date, anchor: Date): number {
  return calendarDayDiff(date, anchor);
}

/** Cycle day (1..cycleLengthDays) for any date. Returns null without lastPeriod. */
export function cycleDayFor(
  date: Date,
  profile: DerivedProfile,
  referenceDate: Date = new Date(),
): number | null {
  const anchor = currentPeriodStart(profile, referenceDate);
  if (!anchor) return null;
  const diff = diffFromAnchor(date, anchor);
  const pos =
    ((diff % profile.cycleLengthDays) + profile.cycleLengthDays) % profile.cycleLengthDays;
  return pos + 1;
}

/** Kind of day for the calendar / hero (estimated cycle model). */
export function kindFor(
  date: Date,
  profile: DerivedProfile,
  referenceDate: Date = new Date(),
): DayKind {
  const anchor = currentPeriodStart(profile, referenceDate);
  if (!anchor) return "none";
  const { cycleLengthDays, periodLengthDays } = profile;
  const diff = diffFromAnchor(date, anchor);
  const isBeforeRecordedLastPeriod = Boolean(
    profile.lastPeriod && calendarDayDiff(date, startOfDay(profile.lastPeriod)) < 0,
  );
  const pos = ((diff % cycleLengthDays) + cycleLengthDays) % cycleLengthDays;
  if (pos < periodLengthDays) {
    // Only project future cycles as "predicted"; never paint past dates prior to the recorded anchor as predicted.
    if (diff < 0 || isBeforeRecordedLastPeriod) return "none";
    return diff < cycleLengthDays ? "period" : "predicted";
  }
  const ovulationOffset = cycleLengthDays - 14;
  if (pos === ovulationOffset) return "ovulation";
  if (FERTILE_OFFSETS.some((o) => ovulationOffset + o === pos)) return "fertile";
  if (pos < ovulationOffset) return "follicular";
  return "luteal";
}

/** Human-readable phase label — same wording everywhere. */
export function phaseLabel(
  kind: DayKind,
  cycleDay: number | null,
  cycleLengthDays: number = CYCLE_DEFAULT,
): string {
  switch (kind) {
    case "period":
      return "Menstrual phase";
    case "predicted":
      return "Predicted period";
    case "ovulation":
      return "Ovulation";
    case "fertile":
      return "Fertile window";
    case "follicular":
      return "Follicular phase";
    case "luteal":
      return "Luteal phase";
    default: {
      if (cycleDay == null) return "—";
      const ovulationDay = Math.max(1, cycleLengthDays - 14 + 1);
      if (cycleDay < ovulationDay) return "Follicular phase";
      return "Luteal phase";
    }
  }
}

/** Short status label ("On your period", etc.) used by day sheet. */
export function periodStatusFor(kind: DayKind): string {
  switch (kind) {
    case "period":
      return "On your period";
    case "predicted":
      return "Predicted period";
    case "ovulation":
      return "Estimated ovulation";
    case "fertile":
      return "Estimated fertile window";
    default:
      return "No bleeding";
  }
}

/** Hero card copy for today — respects "On your period" during period days. */
export function heroFor(
  profile: DerivedProfile,
  referenceDate: Date = new Date(),
): {
  kind: DayKind;
  cycleDay: number | null;
  label: string;
  title: string;
  subtitle: string;
} {
  const today = startOfDay(referenceDate);
  const cd = cycleDayFor(today, profile, today);
  const kind = kindFor(today, profile, today);
  const label = phaseLabel(kind, cd, profile.cycleLengthDays);
  let title = "Your cycle awaits";
  let subtitle = "Add your last period to begin.";
  switch (kind) {
    case "period":
      title = "On your period";
      subtitle = "Rest gently — your body is releasing.";
      break;
    case "predicted":
      title = "Your period is near";
      subtitle = "Slow down and prepare a soft landing.";
      break;
    case "ovulation":
      title = "Estimated ovulation day.";
      subtitle = "Estimated peak energy — shine gently.";
      break;
    case "fertile":
      title = "Estimated fertile window.";
      subtitle = "Estimated rising energy — be kind to yourself.";
      break;
    case "follicular":
      title = "A fresh chapter is unfolding.";
      subtitle = "Light and curious — you reach outward.";
      break;
    case "luteal":
      title = "An inward season.";
      subtitle = "Tenderness is welcome here.";
      break;
    default:
      break;
  }
  return { kind, cycleDay: cd, label, title, subtitle };
}

/** Fertile window range (start & end dates) for the current cycle. */
export function fertileWindow(
  profile: DerivedProfile,
  referenceDate: Date = new Date(),
): { start: Date; end: Date } | null {
  const anchor = currentPeriodStart(profile, referenceDate);
  if (!anchor) return null;
  const ovulationOffset = profile.cycleLengthDays - 14;
  const start = new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate() + ovulationOffset - 4,
  );
  const end = new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate() + ovulationOffset + 2,
  );
  return { start, end };
}

/** Cycle context for an arbitrary timestamp — used by Journal / Moments Kept. */
export function cycleInfoAt(
  ts: number,
  profile: DerivedProfile,
  referenceDate: Date = new Date(),
): { day: number; phase: string } | null {
  if (!profile.lastPeriod) return null;
  const date = new Date(ts);
  const day = cycleDayFor(date, profile, referenceDate);
  if (day == null) return null;
  const kind = kindFor(date, profile, referenceDate);
  return { day, phase: phaseLabel(kind, day, profile.cycleLengthDays) };
}
