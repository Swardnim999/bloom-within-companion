import { useEffect, useState } from "react";
import { todayKey } from "@/lib/mood-store";

const MIDNIGHT_SAFETY_MARGIN_MS = 50;

/** Milliseconds until the next local calendar midnight (+50ms buffer), DST-safe. */
export function getMsUntilNextLocalMidnight(now: Date = new Date()): number {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    MIDNIGHT_SAFETY_MARGIN_MS,
  );
  return Math.max(MIDNIGHT_SAFETY_MARGIN_MS, nextMidnight.getTime() - now.getTime());
}

export function getGreetingForDate(d: Date): "Good morning" | "Good afternoon" | "Good evening" {
  const hours = d.getHours();
  return hours < 12 ? "Good morning" : hours < 18 ? "Good afternoon" : "Good evening";
}

export function shouldRefreshDateState(
  prev: Date | null,
  next: Date,
  includeGreetingBucket = false,
): boolean {
  if (!prev) return true;
  if (todayKey(prev) !== todayKey(next)) return true;
  return includeGreetingBucket && getGreetingForDate(prev) !== getGreetingForDate(next);
}

export interface LocalDayRolloverOptions {
  includeGreetingBucket?: boolean;
  now?: () => Date;
  onDateChange: (nextDate: Date) => void;
}

/**
 * Attaches a single local-midnight timer plus visibilitychange/focus checks
 * to keep date-dependent screens synchronized without polling.
 */
export function attachLocalDayRolloverListeners(options: LocalDayRolloverOptions): () => void {
  const nowFn = options.now ?? (() => new Date());
  const includeGreeting = Boolean(options.includeGreetingBucket);

  let current = nowFn();
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearScheduled = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const scheduleNextMidnight = (base: Date) => {
    if (disposed) return;
    clearScheduled();
    const delay = getMsUntilNextLocalMidnight(base);
    timerId = setTimeout(() => {
      timerId = null;
      if (disposed) return;
      checkAndUpdate();
      // Ensure the next rollover is armed even if the OS clamped or woke the timer slightly early.
      scheduleNextMidnight(nowFn());
    }, delay);
  };

  const checkAndUpdate = () => {
    if (disposed) return;
    const latest = nowFn();
    if (shouldRefreshDateState(current, latest, includeGreeting)) {
      current = latest;
      options.onDateChange(latest);
      scheduleNextMidnight(latest);
    }
  };

  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    checkAndUpdate();
  };

  const onFocus = () => {
    checkAndUpdate();
  };

  scheduleNextMidnight(current);

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("focus", onFocus);
  }

  return () => {
    disposed = true;
    clearScheduled();
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("focus", onFocus);
    }
  };
}

/**
 * React hook returning the client Date (`null` during SSR before mount)
 * and updating automatically on local midnight rollover or tab resume.
 */
export function useLocalDayRollover(includeGreetingBucket = true): Date | null {
  const [today, setToday] = useState<Date | null>(null);

  useEffect(() => {
    setToday(new Date());
    return attachLocalDayRolloverListeners({
      includeGreetingBucket,
      onDateChange: (next) => setToday(next),
    });
  }, [includeGreetingBucket]);

  return today;
}
