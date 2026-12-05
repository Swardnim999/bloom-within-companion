import { useCallback, useEffect, useState } from "react";
import type { DayKind } from "@/lib/cycle";
import { getCachedUserId } from "@/lib/session";

export type AffirmationCategory =
  | "daily"
  | "menstrual"
  | "follicular"
  | "ovulation"
  | "luteal"
  | "unknown"
  | "personal"
  | "journal";

export type AffirmationSurface = "home" | "cycle" | "me" | "journal";

export const AFFIRMATIONS: Record<AffirmationCategory, readonly string[]> = Object.freeze({
  daily: Object.freeze([
    "My body is wise. I move at the pace of my own bloom.",
    "I honor today's energy just as it arrives.",
    "Small, tender acts of care are enough for today.",
    "I can move slowly and still be right on time.",
    "I listen to what my body needs before asking it for more.",
    "Today asks for presence, not perfection.",
    "I meet this morning with quiet patience and warmth.",
    "I let today unfold at a gentle, human pace.",
  ]),
  menstrual: Object.freeze([
    "Rest is welcome here — my body knows how to release and renew.",
    "I offer myself warmth, stillness, and unhurried care today.",
    "Softening into rest is a quiet form of strength.",
    "My slower rhythm today deserves patience and tenderness.",
    "I do not need to push through what asks to be held gently.",
    "Warmth, comfort, and breath are enough right now.",
    "I listen closely to my body's invitation to pause.",
    "Even in quiet seasons, my body is taking care of me.",
  ]),
  follicular: Object.freeze([
    "A fresh season is opening within me, and I step into it gently.",
    "Curiosity feels light and welcome as my energy returns.",
    "I let new ideas and quiet vitality bloom at my own speed.",
    "I welcome lightness without rushing ahead of myself.",
    "Each morning brings room for gentle renewal.",
    "I stay rooted in my body as my outward energy gathers.",
    "I give myself permission to begin again softly.",
  ]),
  ovulation: Object.freeze([
    "I let my natural warmth and presence shine without strain.",
    "My voice and vitality deserve to be felt clearly today.",
    "I welcome connection with others while staying anchored in myself.",
    "Confidence can feel calm, open, and grounded.",
    "I appreciate the steadiness and brightness within me today.",
    "I share my energy freely where it feels genuine and kind.",
    "I feel at home in my body's expressive season.",
  ]),
  luteal: Object.freeze([
    "Turning inward is wise — I do not have to explain my need for quiet.",
    "I protect my peace and choose gentler commitments today.",
    "Tenderness and slower pacing are welcome in this season.",
    "I hold my shifting moods with steadiness and self-compassion.",
    "Simplifying today is an act of respect for my body.",
    "I let go of extra noise so I can hear what matters most.",
    "My sensitivity helps me care well for my boundaries.",
  ]),
  unknown: Object.freeze([
    "I trust the wisdom of my rhythms — every phase is a gift.",
    "Even without every answer mapped out, I can listen closely to today.",
    "My body speaks in gentle cues, and I am learning its language.",
    "I honor my natural ebb and flow with curiosity and kindness.",
    "I meet myself right where I am in this moment.",
    "Patience with my body builds trust one day at a time.",
    "Every season of rest and movement belongs in my story.",
  ]),
  personal: Object.freeze([
    "I bloom in my own time, and that is enough.",
    "Rest is not a reward. It is a right.",
    "I am allowed to take up space.",
    "I trust the pace of my own becoming.",
    "My softness is my strength.",
    "I am learning to receive as easily as I give.",
    "My worth does not rise and fall with my productivity.",
    "I speak to myself with the warmth I offer someone I love.",
  ]),
  journal: Object.freeze([
    "I am allowed to take up space. My feelings are valid.",
    "I choose to meet myself with kindness, not criticism.",
    "My body is a home, not a project.",
    "Naming what I feel honestly is a quiet act of courage.",
    "Nothing written here needs to be tidy to be meaningful.",
    "My thoughts deserve a safe, unhurried place to land.",
    "I can witness my emotions gently without trying to fix them all at once.",
    "Every honest page deepens my friendship with myself.",
  ]),
});

const CATEGORY_SALT: Record<AffirmationCategory, number> = {
  daily: 0,
  menstrual: 1,
  follicular: 2,
  ovulation: 3,
  luteal: 4,
  unknown: 5,
  personal: 0,
  journal: 0,
};

const STORAGE_PREFIX = "bloom.affirmations.v1.";
const EVENT = "bloom-affirmation-change";
const MAX_STORED_SCOPES = 12;

type StoredAffirmationState = {
  dateKey: string;
  selections: Record<string, number>;
};

export function getLocalAffirmationDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDaySerial(dateKey: string): number {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateKey);
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return 0;
  return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

export function resolveCycleAffirmationCategory(
  kind: DayKind,
  hasCycleData: boolean,
): AffirmationCategory {
  if (!hasCycleData) return "unknown";
  switch (kind) {
    case "period":
      return "menstrual";
    case "follicular":
      return "follicular";
    case "ovulation":
    case "fertile":
      return "ovulation";
    case "luteal":
    case "predicted":
      return "luteal";
    default:
      return "unknown";
  }
}

export function getAffirmationPool(category: AffirmationCategory): readonly string[] {
  return AFFIRMATIONS[category];
}

export function getDailyDefaultAffirmationIndex(
  category: AffirmationCategory,
  dateKey: string = getLocalAffirmationDateKey(),
): number {
  const pool = AFFIRMATIONS[category];
  if (pool.length <= 1) return 0;
  const serial = getDaySerial(dateKey) + CATEGORY_SALT[category];
  return ((serial % pool.length) + pool.length) % pool.length;
}

export function getNextAffirmationIndex(currentIndex: number, poolLength: number): number {
  if (poolLength <= 1) return 0;
  const safeCurrent = Number.isInteger(currentIndex) && currentIndex >= 0 ? currentIndex : 0;
  return (safeCurrent + 1) % poolLength;
}

export function getAffirmationScopeKey(
  surface: AffirmationSurface,
  category: AffirmationCategory,
): string {
  return surface === "cycle" ? `cycle:${category}` : surface;
}

export function getAffirmationStorageKey(userId?: string | null): string {
  const clean = typeof userId === "string" ? userId.trim() : "";
  return `${STORAGE_PREFIX}${clean || "anon"}`;
}

function readStoredState(storageKey: string, dateKey: string): StoredAffirmationState {
  if (typeof window === "undefined" || !window.localStorage) {
    return { dateKey, selections: {} };
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { dateKey, selections: {} };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { dateKey, selections: {} };
    }
    const rec = parsed as { dateKey?: unknown; selections?: unknown };
    if (rec.dateKey !== dateKey) {
      return { dateKey, selections: {} };
    }
    const cleanSelections: Record<string, number> = {};
    if (rec.selections && typeof rec.selections === "object" && !Array.isArray(rec.selections)) {
      for (const [k, v] of Object.entries(rec.selections as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isInteger(v) && v >= 0) {
          cleanSelections[k] = v;
        }
        if (Object.keys(cleanSelections).length >= MAX_STORED_SCOPES) break;
      }
    }
    return { dateKey, selections: cleanSelections };
  } catch {
    return { dateKey, selections: {} };
  }
}

function writeStoredSelection(
  storageKey: string,
  scopeKey: string,
  index: number,
  dateKey: string,
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const current = readStoredState(storageKey, dateKey);
    const nextSelections: Record<string, number> = {
      ...current.selections,
      [scopeKey]: index,
    };
    const entries = Object.entries(nextSelections).slice(-MAX_STORED_SCOPES);
    const payload: StoredAffirmationState = {
      dateKey,
      selections: Object.fromEntries(entries),
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
    window.dispatchEvent(
      new CustomEvent(EVENT, { detail: { storageKey, scopeKey, index, dateKey } }),
    );
  } catch {
    /* Gracefully degrade to in-memory state if localStorage is unavailable or full */
  }
}

export function getAffirmationForDay(params: {
  surface: AffirmationSurface;
  category: AffirmationCategory;
  userId?: string | null;
  dateKey?: string;
}): { index: number; text: string; total: number } {
  const dateKey = params.dateKey ?? getLocalAffirmationDateKey();
  const pool = getAffirmationPool(params.category);
  const scopeKey = getAffirmationScopeKey(params.surface, params.category);
  const storageKey = getAffirmationStorageKey(params.userId);
  const stored = readStoredState(storageKey, dateKey).selections[scopeKey];
  const index =
    typeof stored === "number" && Number.isInteger(stored) && stored >= 0 && stored < pool.length
      ? stored
      : getDailyDefaultAffirmationIndex(params.category, dateKey);
  return {
    index,
    text: pool[index] ?? pool[0] ?? "",
    total: pool.length,
  };
}

export function cycleAffirmationSelection(params: {
  surface: AffirmationSurface;
  category: AffirmationCategory;
  currentIndex: number;
  userId?: string | null;
  dateKey?: string;
}): { index: number; text: string } {
  const dateKey = params.dateKey ?? getLocalAffirmationDateKey();
  const pool = getAffirmationPool(params.category);
  const nextIndex = getNextAffirmationIndex(params.currentIndex, pool.length);
  const scopeKey = getAffirmationScopeKey(params.surface, params.category);
  const storageKey = getAffirmationStorageKey(params.userId);
  writeStoredSelection(storageKey, scopeKey, nextIndex, dateKey);
  return {
    index: nextIndex,
    text: pool[nextIndex] ?? pool[0] ?? "",
  };
}

export function clearLocalAffirmations(userId?: string | null): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    if (userId && userId.trim()) {
      window.localStorage.removeItem(getAffirmationStorageKey(userId));
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        if (!userId || key === getAffirmationStorageKey(userId) || key === getAffirmationStorageKey(null)) {
          keysToRemove.push(key);
        }
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { cleared: true } }));
  } catch {
    /* ignore storage cleanup errors */
  }
}

export function useAffirmation(options: {
  surface: AffirmationSurface;
  category: AffirmationCategory;
  userId?: string | null;
  dateKey?: string;
}): {
  text: string;
  index: number;
  refresh: () => void;
} {
  const { surface, category } = options;
  const effectiveDateKey = options.dateKey ?? getLocalAffirmationDateKey();
  const effectiveUserId = options.userId !== undefined ? options.userId : getCachedUserId();
  const pool = getAffirmationPool(category);
  const scopeKey = getAffirmationScopeKey(surface, category);
  const storageKey = getAffirmationStorageKey(effectiveUserId);

  // Deterministic SSR & initial client render: never read localStorage or call Math.random here.
  const [index, setIndex] = useState<number>(() =>
    getDailyDefaultAffirmationIndex(category, effectiveDateKey),
  );

  useEffect(() => {
    const syncFromStorage = () => {
      const next = getAffirmationForDay({
        surface,
        category,
        userId: effectiveUserId,
        dateKey: effectiveDateKey,
      });
      setIndex(next.index);
    };

    syncFromStorage();

    const onAffirmationEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { storageKey?: string; scopeKey?: string; dateKey?: string; index?: number; cleared?: boolean }
        | undefined;
      if (detail?.cleared) {
        setIndex(getDailyDefaultAffirmationIndex(category, effectiveDateKey));
        return;
      }
      if (
        detail?.storageKey === storageKey &&
        detail?.scopeKey === scopeKey &&
        detail?.dateKey === effectiveDateKey &&
        typeof detail.index === "number" &&
        detail.index >= 0 &&
        detail.index < pool.length
      ) {
        setIndex(detail.index);
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === storageKey) {
        syncFromStorage();
      }
    };

    window.addEventListener(EVENT, onAffirmationEvent);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onAffirmationEvent);
      window.removeEventListener("storage", onStorage);
    };
  }, [surface, category, effectiveUserId, effectiveDateKey, storageKey, scopeKey, pool.length]);

  const refresh = useCallback(() => {
    const { index: nextIndex } = cycleAffirmationSelection({
      surface,
      category,
      currentIndex: index,
      userId: effectiveUserId,
      dateKey: effectiveDateKey,
    });
    setIndex(nextIndex);
  }, [surface, category, index, effectiveUserId, effectiveDateKey]);

  const safeIndex = index >= 0 && index < pool.length ? index : 0;
  return {
    text: pool[safeIndex] ?? pool[0] ?? "",
    index: safeIndex,
    refresh,
  };
}
