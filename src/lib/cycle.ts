// Single source of truth for cycle calculations across Bloom Within.
// All screens (Dashboard, Cycle, Calendar day sheet, Journal cycle context,
// hero cards, next-period predictions, fertile window) derive from here.

import type { DerivedProfile } from "@/lib/profile-store";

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
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Local calendar date for cycle day 1 of the current cycle. */
export function currentPeriodStart(profile: DerivedProfile): Date | null {
  if (!profile.lastPeriod) return null;
  const today = startOfDay(new Date());
  const d = new Date(today);
  d.setDate(today.getDate() - (profile.cycleDay - 1));
  return startOfDay(d);
}

/** Days from cycle-day-1 anchor to the given date (can be negative). */
function diffFromAnchor(date: Date, anchor: Date): number {
  const d = startOfDay(date);
  return Math.floor((d.getTime() - anchor.getTime()) / 86400000);
}

/** Cycle day (1..cycleLengthDays) for any date. Returns null without lastPeriod. */
export function cycleDayFor(date: Date, profile: DerivedProfile): number | null {
  const anchor = currentPeriodStart(profile);
  if (!anchor) return null;
  const diff = diffFromAnchor(date, anchor);
  const pos =
    ((diff % profile.cycleLengthDays) + profile.cycleLengthDays) % profile.cycleLengthDays;
  return pos + 1;
}

/** Kind of day for the calendar / hero. */
export function kindFor(date: Date, profile: DerivedProfile): DayKind {
  const anchor = currentPeriodStart(profile);
  if (!anchor) return "none";
  const { cycleLengthDays, periodLengthDays } = profile;
  const diff = diffFromAnchor(date, anchor);
  const pos = ((diff % cycleLengthDays) + cycleLengthDays) % cycleLengthDays;
  if (pos < periodLengthDays) {
    // Actual period only for the current cycle; other cycles are predictions.
    return diff >= 0 && diff < cycleLengthDays ? "period" : "predicted";
  }
  const ovulationOffset = cycleLengthDays - 14;
  if (pos === ovulationOffset) return "ovulation";
  if (FERTILE_OFFSETS.some((o) => ovulationOffset + o === pos)) return "fertile";
  if (pos <= 13) return "follicular";
  return "luteal";
}

/** Human-readable phase label — same wording everywhere. */
export function phaseLabel(kind: DayKind, cycleDay: number | null): string {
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
    default:
      if (cycleDay == null) return "—";
      if (cycleDay <= 13) return "Follicular phase";
      return "Luteal phase";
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
      return "Ovulating today";
    case "fertile":
      return "High fertility";
    default:
      return "No bleeding";
  }
}

/** Hero card copy for today — respects "On your period" during period days. */
export function heroFor(profile: DerivedProfile): {
  kind: DayKind;
  cycleDay: number | null;
  label: string;
  title: string;
  subtitle: string;
} {
  const today = new Date();
  const cd = cycleDayFor(today, profile);
  const kind = kindFor(today, profile);
  const label = phaseLabel(kind, cd);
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
      title = "You are at your most radiant.";
      subtitle = "Energy peaks today — shine gently.";
      break;
    case "fertile":
      title = "You are in your fertile window.";
      subtitle = "Energy is rising — be kind to yourself.";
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
export function fertileWindow(profile: DerivedProfile): { start: Date; end: Date } | null {
  const anchor = currentPeriodStart(profile);
  if (!anchor) return null;
  const ovulationOffset = profile.cycleLengthDays - 14;
  const start = new Date(anchor);
  start.setDate(anchor.getDate() + ovulationOffset - 4);
  const end = new Date(anchor);
  end.setDate(anchor.getDate() + ovulationOffset + 2);
  return { start, end };
}

/** Cycle context for an arbitrary timestamp — used by Journal / Moments Kept. */
export function cycleInfoAt(
  ts: number,
  profile: DerivedProfile,
): { day: number; phase: string } | null {
  if (!profile.lastPeriod) return null;
  const date = new Date(ts);
  const day = cycleDayFor(date, profile);
  if (day == null) return null;
  const kind = kindFor(date, profile);
  return { day, phase: phaseLabel(kind, day) };
}
