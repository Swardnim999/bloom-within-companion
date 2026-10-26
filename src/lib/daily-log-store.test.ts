import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  hydrateDailyLogsFromCloud,
  fetchDailyLogsForMonth,
  clearLocalDailyLogs,
  getNotesFor,
  setNotesFor,
  getOnPeriodFor,
  setOnPeriodFor,
  getWaterFor,
  setWaterFor,
  DAILY_LOG_HYDRATION_WINDOW_DAYS,
  getDailyLogHydrationCutoffISO,
  resetHydratedDailyLogMonths,
} from "./daily-log-store";
import { getMoodFor, setMoodFor, clearLocalMoods } from "./mood-store";
import { getSymptomsFor, setSymptomsFor, clearLocalSymptoms } from "./symptoms-store";
import { supabase } from "@/integrations/supabase/client";
import { setCachedUserId } from "@/lib/session";
import { handleAuthUserTransition } from "@/lib/auth-session-cleanup";

describe("Milestone B1 — Daily Log Bounded Hydration & On-Demand Month Loading", () => {
  let storage: Record<string, string> = {};
  let origWindow: typeof globalThis.window;
  let origFrom: typeof supabase.from;
  let origGetSession: typeof supabase.auth.getSession;

  const testUserId = "user-daily-log-test";

  beforeEach(() => {
    storage = {};
    origWindow = globalThis.window;
    origFrom = supabase.from;
    origGetSession = supabase.auth.getSession;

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

    // @ts-expect-error test mock
    globalThis.location = { hostname: "localhost" };
    (globalThis as unknown as { localStorage: unknown }).localStorage = mockStorage;

    globalThis.window = {
      location: { hostname: "localhost" },
      localStorage: mockStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;

    // @ts-expect-error mock auth session
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: testUserId } } },
      error: null,
    });

    setCachedUserId(testUserId);
    clearLocalDailyLogs();
    clearLocalMoods();
    clearLocalSymptoms();
  });

  afterEach(() => {
    supabase.from = origFrom;
    supabase.auth.getSession = origGetSession;
    setCachedUserId(null);
    clearLocalDailyLogs();
    clearLocalMoods();
    clearLocalSymptoms();
    globalThis.window = origWindow;
  });

  it("1. getDailyLogHydrationCutoffISO calculates exactly 90 days in the past", () => {
    // Reference date: 2026-10-26
    const ref = new Date(2026, 9, 26, 12, 0, 0); // Month 9 is October (0-indexed)
    const cutoff = getDailyLogHydrationCutoffISO(DAILY_LOG_HYDRATION_WINDOW_DAYS, ref);

    // 90 days before Oct 26, 2026:
    // Oct: 26 days
    // Sep: 30 days
    // Aug: 31 days
    // Jul: 3 days -> July 28, 2026
    expect(cutoff).toBe("2026-07-28");
  });

  it("2. hydrateDailyLogsFromCloud queries with 90-day cutoff, user scope, and descending order", async () => {
    let capturedTable = "";
    let capturedUserId = "";
    let capturedGteDate = "";
    let capturedOrderCol = "";
    let capturedOrderAsc: boolean | undefined = undefined;

    // @ts-expect-error mock
    supabase.from = mock((table: string) => {
      capturedTable = table;
      return {
        select: () => ({
          eq: (col: string, val: string) => {
            if (col === "user_id") capturedUserId = val;
            return {
              gte: (dateCol: string, dateVal: string) => {
                if (dateCol === "log_date") capturedGteDate = dateVal;
                return {
                  order: (orderCol: string, opts: { ascending: boolean }) => {
                    capturedOrderCol = orderCol;
                    capturedOrderAsc = opts.ascending;
                    return Promise.resolve({
                      data: [
                        {
                          log_date: "2026-10-20",
                          mood: "blooming",
                          symptoms: ["radiant energy"],
                          notes: "Felt great today",
                          on_period: false,
                          water_glasses: 8,
                        },
                      ],
                      error: null,
                    });
                  },
                };
              },
            };
          },
        }),
      };
    });

    await hydrateDailyLogsFromCloud();

    expect(capturedTable).toBe("daily_logs");
    expect(capturedUserId).toBe(testUserId);
    expect(capturedGteDate).toBe(getDailyLogHydrationCutoffISO());
    expect(capturedOrderCol).toBe("log_date");
    expect(capturedOrderAsc).toBe(false);

    // Verify hydrated record merged into local caches
    expect(getMoodFor("2026-10-20")).toBe("blooming");
    expect(getSymptomsFor("2026-10-20")).toEqual(["radiant energy"]);
    expect(getNotesFor("2026-10-20")).toBe("Felt great today");
    expect(getWaterFor("2026-10-20")).toBe(8);
  });

  it("3. local-first merge preserves unsynced local data and does not overwrite with cloud data", async () => {
    // Set a local check-in first
    setMoodFor("2026-10-25", "tender", false);
    setNotesFor("2026-10-25", "Local unsynced note", false);

    // Mock cloud returning a different value for the same date
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: [
                {
                  log_date: "2026-10-25",
                  mood: "heavy",
                  symptoms: ["fatigue"],
                  notes: "Stale cloud note",
                  on_period: true,
                  water_glasses: 2,
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    }));

    await hydrateDailyLogsFromCloud();

    // Local-first: local values WIN
    expect(getMoodFor("2026-10-25")).toBe("tender");
    expect(getNotesFor("2026-10-25")).toBe("Local unsynced note");
    // Cloud-only fields that local didn't set are filled in
    expect(getOnPeriodFor("2026-10-25")).toBe(true);
    expect(getWaterFor("2026-10-25")).toBe(2);
  });

  it("4. local-only records outside the 90-day window remain completely untouched", async () => {
    // Set a historical check-in from 6 months ago locally
    setNotesFor("2026-04-10", "Old spring note", false);
    setMoodFor("2026-04-10", "reflective", false);

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: [],
              error: null,
            }),
          }),
        }),
      }),
    }));

    await hydrateDailyLogsFromCloud();

    // Historical entry survives hydration intact
    expect(getNotesFor("2026-04-10")).toBe("Old spring note");
    expect(getMoodFor("2026-04-10")).toBe("reflective");
  });

  it("5. network errors leave local daily logs completely intact without clearing", async () => {
    setNotesFor("2026-10-26", "Offline safe note", false);
    setWaterFor("2026-10-26", 5, false);

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: null,
              error: { message: "Failed to fetch", status: 0 },
            }),
          }),
        }),
      }),
    }));

    await hydrateDailyLogsFromCloud();

    expect(getNotesFor("2026-10-26")).toBe("Offline safe note");
    expect(getWaterFor("2026-10-26")).toBe(5);
  });

  it("6. fetchDailyLogsForMonth queries the exact half-open monthly boundary", async () => {
    let capturedGte = "";
    let capturedLt = "";

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: (col: string, val: string) => {
            if (col === "log_date") capturedGte = val;
            return {
              lt: (ltCol: string, ltVal: string) => {
                if (ltCol === "log_date") capturedLt = ltVal;
                return {
                  order: async () => ({
                    data: [
                      {
                        log_date: "2026-03-15",
                        mood: "calm",
                        symptoms: [],
                        notes: "March note",
                        on_period: false,
                        water_glasses: 4,
                      },
                    ],
                    error: null,
                  }),
                };
              },
            };
          },
        }),
      }),
    }));

    // Month 2 is March in 0-indexed JS convention (0 = Jan, 1 = Feb, 2 = Mar)
    await fetchDailyLogsForMonth(2026, 2);

    expect(capturedGte).toBe("2026-03-01");
    expect(capturedLt).toBe("2026-04-01");
    expect(getNotesFor("2026-3-15")).toBe("March note");
    expect(getMoodFor("2026-3-15")).toBe("calm");
  });

  it("7. fetchDailyLogsForMonth handles December-to-January year transitions correctly", async () => {
    let capturedGte = "";
    let capturedLt = "";

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: (col: string, val: string) => {
            if (col === "log_date") capturedGte = val;
            return {
              lt: (ltCol: string, ltVal: string) => {
                if (ltCol === "log_date") capturedLt = ltVal;
                return {
                  order: async () => ({
                    data: [],
                    error: null,
                  }),
                };
              },
            };
          },
        }),
      }),
    }));

    // Month 11 is December 2026
    await fetchDailyLogsForMonth(2026, 11);

    expect(capturedGte).toBe("2026-12-01");
    expect(capturedLt).toBe("2027-01-01");
  });

  it("8. fetchDailyLogsForMonth handles February leap years correctly", async () => {
    let capturedGte = "";
    let capturedLt = "";

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: (col: string, val: string) => {
            if (col === "log_date") capturedGte = val;
            return {
              lt: (ltCol: string, ltVal: string) => {
                if (ltCol === "log_date") capturedLt = ltVal;
                return {
                  order: async () => ({
                    data: [],
                    error: null,
                  }),
                };
              },
            };
          },
        }),
      }),
    }));

    // Month 1 is February in leap year 2028
    await fetchDailyLogsForMonth(2028, 1);

    expect(capturedGte).toBe("2028-02-01");
    expect(capturedLt).toBe("2028-03-01");
  });

  it("9. fetchDailyLogsForMonth deduplicates already-hydrated months and avoids repeated network requests", async () => {
    let queryCount = 0;

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            lt: () => ({
              order: async () => {
                queryCount++;
                return { data: [], error: null };
              },
            }),
          }),
        }),
      }),
    }));

    // First call fetches from cloud
    await fetchDailyLogsForMonth(2026, 5);
    expect(queryCount).toBe(1);

    // Second call for same month does not make a network request
    await fetchDailyLogsForMonth(2026, 5);
    expect(queryCount).toBe(1);
  });

  it("10. failed month requests are not cached as hydrated and can be retried", async () => {
    let queryCount = 0;

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            lt: () => ({
              order: async () => {
                queryCount++;
                if (queryCount === 1) {
                  return { data: null, error: { message: "Network offline" } };
                }
                return {
                  data: [
                    {
                      log_date: "2026-06-12",
                      mood: "radiant",
                      symptoms: [],
                      notes: "Recovered note",
                      on_period: false,
                      water_glasses: 6,
                    },
                  ],
                  error: null,
                };
              },
            }),
          }),
        }),
      }),
    }));

    // First attempt fails
    await fetchDailyLogsForMonth(2026, 5);
    expect(queryCount).toBe(1);
    expect(getNotesFor("2026-6-12")).toBe("");

    // Second attempt retries because error wasn't cached
    await fetchDailyLogsForMonth(2026, 5);
    expect(queryCount).toBe(2);
    expect(getNotesFor("2026-6-12")).toBe("Recovered note");
  });

  it("11. user switch during in-flight month request prevents stale data commitment", async () => {
    let resolveSlowFetch: (val: unknown) => void = () => {};
    const slowFetchPromise = new Promise((resolve) => {
      resolveSlowFetch = resolve;
    });

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            lt: () => ({
              order: () => slowFetchPromise,
            }),
          }),
        }),
      }),
    }));

    // Start fetch for testUserId (User A)
    const pendingFetch = fetchDailyLogsForMonth(2026, 4);

    // While fetch is running, User switches to User B!
    setCachedUserId("user-b");
    // @ts-expect-error mock auth session
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: "user-b" } } },
      error: null,
    });

    // Resolve User A's slow response
    resolveSlowFetch({
      data: [
        {
          log_date: "2026-05-10",
          mood: "blooming",
          symptoms: [],
          notes: "User A private note",
          on_period: false,
          water_glasses: 8,
        },
      ],
      error: null,
    });

    await pendingFetch;

    // Stale User A note must NOT have been written to local storage
    expect(getNotesFor("2026-5-10")).toBe("");
  });
});
