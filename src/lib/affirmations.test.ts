import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import {
  AFFIRMATIONS,
  clearLocalAffirmations,
  cycleAffirmationSelection,
  getAffirmationForDay,
  getAffirmationPool,
  getAffirmationStorageKey,
  getDailyDefaultAffirmationIndex,
  getLocalAffirmationDateKey,
  getNextAffirmationIndex,
  resolveCycleAffirmationCategory,
  type AffirmationCategory,
} from "./affirmations";
import { handleAuthUserTransition } from "./auth-session-cleanup";
import { setCachedUserId } from "./session";

describe("Shared Affirmation Library & Selection", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    const mockStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = String(val);
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
      clear: () => {
        storage = {};
      },
      key: (i: number) => Object.keys(storage)[i] ?? null,
      get length() {
        return Object.keys(storage).length;
      },
    };
    globalThis.window = {
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    setCachedUserId(null);
    globalThis.window = origWindow;
  });

  it("contains approximately 60 completely unique affirmations distributed across all 8 categories", () => {
    const categories: AffirmationCategory[] = [
      "daily",
      "menstrual",
      "follicular",
      "ovulation",
      "luteal",
      "unknown",
      "personal",
      "journal",
    ];
    const all: string[] = [];
    for (const cat of categories) {
      const pool = getAffirmationPool(cat);
      expect(pool.length).toBeGreaterThanOrEqual(7);
      all.push(...pool);
    }
    expect(all.length).toBe(60);
    expect(new Set(all).size).toBe(60);
  });

  it("rotates deterministically across consecutive local calendar days without repeating", () => {
    const categories: AffirmationCategory[] = [
      "daily",
      "menstrual",
      "follicular",
      "ovulation",
      "luteal",
      "unknown",
      "personal",
      "journal",
    ];
    const days = ["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"];
    for (const cat of categories) {
      for (let i = 1; i < days.length; i++) {
        const prev = getDailyDefaultAffirmationIndex(cat, days[i - 1]);
        const next = getDailyDefaultAffirmationIndex(cat, days[i]);
        expect(next).not.toBe(prev);
      }
    }
  });

  it("never repeats the current affirmation when refreshing and wraps safely", () => {
    for (const len of [2, 5, 7, 8]) {
      for (let i = 0; i < len; i++) {
        const next = getNextAffirmationIndex(i, len);
        expect(next).not.toBe(i);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(len);
      }
    }
  });

  it("persists refreshed selection on reload for the same local day and resets on next day", () => {
    const day1 = "2026-05-10";
    const day2 = "2026-05-11";
    const initial = getAffirmationForDay({
      surface: "home",
      category: "daily",
      userId: "user-1",
      dateKey: day1,
    });
    const refreshed = cycleAffirmationSelection({
      surface: "home",
      category: "daily",
      currentIndex: initial.index,
      userId: "user-1",
      dateKey: day1,
    });
    expect(refreshed.index).not.toBe(initial.index);

    const reloaded = getAffirmationForDay({
      surface: "home",
      category: "daily",
      userId: "user-1",
      dateKey: day1,
    });
    expect(reloaded.index).toBe(refreshed.index);
    expect(reloaded.text).toBe(refreshed.text);

    const nextDay = getAffirmationForDay({
      surface: "home",
      category: "daily",
      userId: "user-1",
      dateKey: day2,
    });
    expect(nextDay.index).toBe(getDailyDefaultAffirmationIndex("daily", day2));
  });

  it("isolates selections by user and surface with bounded storage growth", () => {
    const today = "2026-05-10";
    const baseHomeA = getAffirmationForDay({
      surface: "home",
      category: "daily",
      userId: "user-a",
      dateKey: today,
    });
    const nextHomeA = cycleAffirmationSelection({
      surface: "home",
      category: "daily",
      currentIndex: baseHomeA.index,
      userId: "user-a",
      dateKey: today,
    });

    const homeB = getAffirmationForDay({
      surface: "home",
      category: "daily",
      userId: "user-b",
      dateKey: today,
    });
    const meA = getAffirmationForDay({
      surface: "me",
      category: "personal",
      userId: "user-a",
      dateKey: today,
    });

    expect(homeB.index).toBe(baseHomeA.index);
    expect(meA.index).toBe(getDailyDefaultAffirmationIndex("personal", today));
    expect(nextHomeA.index).not.toBe(baseHomeA.index);

    // Bounded storage: writing on a later day replaces yesterday's key in-place
    cycleAffirmationSelection({
      surface: "home",
      category: "daily",
      currentIndex: 0,
      userId: "user-a",
      dateKey: "2026-05-11",
    });
    const rawUserA = JSON.parse(storage[getAffirmationStorageKey("user-a")]);
    expect(rawUserA.dateKey).toBe("2026-05-11");
    expect(Object.keys(storage).filter((k) => k.includes("user-a")).length).toBe(1);

    // Account switch cleans prior user's affirmation selections
    handleAuthUserTransition("user-a");
    expect(storage[getAffirmationStorageKey("user-a")]).toBeDefined();
    handleAuthUserTransition("user-b");
    expect(storage[getAffirmationStorageKey("user-a")]).toBeUndefined();
  });

  it("resolves cycle-phase-aware categories and neutral pool when cycle data is missing", () => {
    expect(resolveCycleAffirmationCategory("period", true)).toBe("menstrual");
    expect(resolveCycleAffirmationCategory("follicular", true)).toBe("follicular");
    expect(resolveCycleAffirmationCategory("ovulation", true)).toBe("ovulation");
    expect(resolveCycleAffirmationCategory("fertile", true)).toBe("ovulation");
    expect(resolveCycleAffirmationCategory("luteal", true)).toBe("luteal");
    expect(resolveCycleAffirmationCategory("predicted", true)).toBe("luteal");
    expect(resolveCycleAffirmationCategory("period", false)).toBe("unknown");
    expect(resolveCycleAffirmationCategory("none", false)).toBe("unknown");

    // Switching phase on the same day keeps cycle scopes separate
    const today = "2026-06-01";
    cycleAffirmationSelection({
      surface: "cycle",
      category: "luteal",
      currentIndex: 0,
      userId: "user-1",
      dateKey: today,
    });
    const menstrualDay = getAffirmationForDay({
      surface: "cycle",
      category: "menstrual",
      userId: "user-1",
      dateKey: today,
    });
    expect(AFFIRMATIONS.menstrual).toContain(menstrualDay.text);
  });

  it("is SSR-safe without window and gracefully handles corrupted or throwing localStorage", () => {
    // No window (SSR)
    // @ts-expect-error testing SSR environment
    globalThis.window = undefined;
    const ssrRes = getAffirmationForDay({
      surface: "home",
      category: "daily",
      dateKey: "2026-07-04",
    });
    expect(ssrRes.index).toBe(getDailyDefaultAffirmationIndex("daily", "2026-07-04"));
    expect(ssrRes.text).toBe(AFFIRMATIONS.daily[ssrRes.index]);

    // Corrupted JSON & invalid indices
    storage[getAffirmationStorageKey("user-corrupt")] = "{not-valid-json";
    globalThis.window = {
      localStorage: {
        getItem: (key: string) => storage[key] ?? null,
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        removeItem: () => {
          throw new Error("SecurityError");
        },
        key: () => null,
        length: 0,
      },
      dispatchEvent: () => true,
    } as unknown as typeof window;

    const fallback = getAffirmationForDay({
      surface: "me",
      category: "personal",
      userId: "user-corrupt",
      dateKey: "2026-07-04",
    });
    expect(fallback.index).toBe(getDailyDefaultAffirmationIndex("personal", "2026-07-04"));

    storage[getAffirmationStorageKey("user-corrupt")] = JSON.stringify({
      dateKey: "2026-07-04",
      selections: { me: 999 },
    });
    const clampedFallback = getAffirmationForDay({
      surface: "me",
      category: "personal",
      userId: "user-corrupt",
      dateKey: "2026-07-04",
    });
    expect(clampedFallback.index).toBe(getDailyDefaultAffirmationIndex("personal", "2026-07-04"));

    // Should not throw when storage write/remove throws
    expect(() =>
      cycleAffirmationSelection({
        surface: "me",
        category: "personal",
        currentIndex: 0,
        userId: "user-corrupt",
        dateKey: "2026-07-04",
      }),
    ).not.toThrow();
    expect(() => clearLocalAffirmations("user-corrupt")).not.toThrow();

    // Format helper sanity
    expect(getLocalAffirmationDateKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
