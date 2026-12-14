import { describe, it, expect, beforeEach, afterEach, mock } from "bun:test";
import {
  hydrateDailyLogsFromCloud,
  fetchDailyLogsForMonth,
  clearLocalDailyLogs,
  getNotesFor,
  setNotesFor,
  getOnPeriodFor,
  getRecordedOnPeriodFor,
  persistRecordedOnPeriodFor,
  setOnPeriodFor,
  setRecordedOnPeriodFor,
  getPendingDailyLogs,
  syncPendingDailyLogsToCloud,
  syncDailyLog,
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

  it("12. persists tri-state period_status (true, false, null) across cloud writes and fresh hydration", async () => {
    const cloudByDate: Record<string, Record<string, unknown>> = {};
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      upsert: async (row: Record<string, unknown>) => {
        cloudByDate[String(row.log_date)] = {
          ...(cloudByDate[String(row.log_date)] ?? {}),
          ...row,
        };
        return { error: null };
      },
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: Object.values(cloudByDate),
              error: null,
            }),
          }),
        }),
      }),
    }));

    // Seed legacy default check-in row (`on_period: false, period_status: null`) + explicit true/false/cleared
    cloudByDate["2026-12-06"] = {
      log_date: "2026-12-06",
      mood: "calm",
      symptoms: [],
      notes: "Ordinary check-in",
      on_period: false,
      period_status: null,
      water_glasses: 4,
    };

    await persistRecordedOnPeriodFor("2026-12-1", true, { emitAmbient: false });
    await persistRecordedOnPeriodFor("2026-12-3", false, { emitAmbient: false });
    await persistRecordedOnPeriodFor("2026-12-5", true, { emitAmbient: false });
    await persistRecordedOnPeriodFor("2026-12-5", null, { emitAmbient: false });

    expect(cloudByDate["2026-12-01"]?.period_status).toBe(true);
    expect(cloudByDate["2026-12-03"]?.period_status).toBe(false);
    expect(cloudByDate["2026-12-05"]?.period_status).toBeNull();
    expect(cloudByDate["2026-12-05"]?.on_period).toBe(false);

    // Simulate sign-out / fresh device hydration
    clearLocalDailyLogs();
    await hydrateDailyLogsFromCloud();

    expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
    expect(getRecordedOnPeriodFor("2026-12-3")).toBe(false);
    // Cleared Dec 5 override and legacy default Dec 6 check-in remain null (unrecorded)
    expect(getRecordedOnPeriodFor("2026-12-5")).toBeNull();
    expect(getRecordedOnPeriodFor("2026-12-6")).toBeNull();
    expect(getNotesFor("2026-12-6")).toBe("Ordinary check-in");
  });

  it("13. prevents stale local false from resurrecting cleared cloud period_status: null when no pending outbox entry exists", async () => {
    setOnPeriodFor("2026-12-4", false, false);
    const upserts: Array<Record<string, unknown>> = [];

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: [
                {
                  log_date: "2026-12-04",
                  mood: "calm",
                  symptoms: ["cramps"],
                  notes: "Cleared on Device B",
                  on_period: false,
                  period_status: null,
                  water_glasses: 4,
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        upserts.push(row);
        return { error: null };
      },
    }));

    await hydrateDailyLogsFromCloud();
    await new Promise((r) => setTimeout(r, 20));

    expect(getRecordedOnPeriodFor("2026-12-4")).toBeNull();
    expect(getOnPeriodFor("2026-12-4")).toBe(false);
    expect(getMoodFor("2026-12-4")).toBe("calm");
    expect(getSymptomsFor("2026-12-4")).toEqual(["cramps"]);
    expect(getNotesFor("2026-12-4")).toBe("Cleared on Device B");
    expect(getWaterFor("2026-12-4")).toBe(4);
    expect(upserts.length).toBe(0);
    expect(Object.keys(getPendingDailyLogs(testUserId)).length).toBe(0);
  });

  it("14. clears stale local true when cloud period_status is null and no pending outbox entry exists", async () => {
    setOnPeriodFor("2026-12-5", true, false);
    const upserts: Array<Record<string, unknown>> = [];

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: [
                {
                  log_date: "2026-12-05",
                  mood: "tender",
                  symptoms: [],
                  notes: "Period removed on Device B",
                  on_period: false,
                  period_status: null,
                  water_glasses: 2,
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        upserts.push(row);
        return { error: null };
      },
    }));

    await hydrateDailyLogsFromCloud();
    await new Promise((r) => setTimeout(r, 20));

    expect(getRecordedOnPeriodFor("2026-12-5")).toBeNull();
    expect(getOnPeriodFor("2026-12-5")).toBe(false);
    expect(getMoodFor("2026-12-5")).toBe("tender");
    expect(getNotesFor("2026-12-5")).toBe("Period removed on Device B");
    expect(upserts.length).toBe(0);
    expect(Object.keys(getPendingDailyLogs(testUserId)).length).toBe(0);
  });

  it("15. preserves genuine offline pending period mutations (true, false, null) during hydration and flushes them on retry", async () => {
    let failUpserts = true;
    const upserts: Array<Record<string, unknown>> = [];

    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: [
                {
                  log_date: "2026-12-01",
                  mood: "joyful",
                  symptoms: [],
                  notes: "Cloud note",
                  on_period: false,
                  period_status: null,
                  water_glasses: 3,
                },
                {
                  log_date: "2026-12-02",
                  mood: "calm",
                  symptoms: ["fatigue"],
                  notes: "",
                  on_period: true,
                  period_status: true,
                  water_glasses: 5,
                },
                {
                  log_date: "2026-12-03",
                  mood: "grounded",
                  symptoms: [],
                  notes: "",
                  on_period: true,
                  period_status: true,
                  water_glasses: 6,
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        if (failUpserts) {
          return { error: { message: "offline" } };
        }
        upserts.push(row);
        return { error: null };
      },
    }));

    // Seed cloud values locally, then apply failed offline period mutations
    setRecordedOnPeriodFor("2026-12-3", true, false);
    const rTrue = await persistRecordedOnPeriodFor("2026-12-1", true);
    const rFalse = await persistRecordedOnPeriodFor("2026-12-2", false);
    const rNull = await persistRecordedOnPeriodFor("2026-12-3", null);
    expect(rTrue.localOk).toBe(true);
    expect(rTrue.syncResult.ok).toBe(false);
    expect(rFalse.localOk).toBe(true);
    expect(rFalse.syncResult.ok).toBe(false);
    expect(rNull.localOk).toBe(true);
    expect(rNull.syncResult.ok).toBe(false);
    expect(Object.keys(getPendingDailyLogs(testUserId)).length).toBe(3);

    // Hydration while still offline must preserve pending period mutations AND hydrate non-pending fields
    await hydrateDailyLogsFromCloud();
    // Allow the background sync triggered at the end of hydration to settle while still offline
    await new Promise((r) => setTimeout(r, 20));

    expect(getRecordedOnPeriodFor("2026-12-1")).toBe(true);
    expect(getRecordedOnPeriodFor("2026-12-2")).toBe(false);
    expect(getRecordedOnPeriodFor("2026-12-3")).toBeNull();
    expect(getMoodFor("2026-12-1")).toBe("joyful");
    expect(getNotesFor("2026-12-1")).toBe("Cloud note");
    expect(getWaterFor("2026-12-1")).toBe(3);
    expect(getSymptomsFor("2026-12-2")).toEqual(["fatigue"]);
    expect(Object.keys(getPendingDailyLogs(testUserId)).length).toBe(3);

    // Restore connectivity and flush pending queue
    failUpserts = false;
    const synced = await syncPendingDailyLogsToCloud();
    expect(synced).toBe(3);

    expect(Object.keys(getPendingDailyLogs(testUserId)).length).toBe(0);
    expect(upserts.some((u) => u.log_date === "2026-12-01" && u.period_status === true && u.on_period === true)).toBe(true);
    expect(upserts.some((u) => u.log_date === "2026-12-02" && u.period_status === false && u.on_period === false)).toBe(true);
    expect(upserts.some((u) => u.log_date === "2026-12-03" && u.period_status === null && u.on_period === false)).toBe(true);
  });

  it("16. isolates pending period outboxes and hydration across account switching while preserving unrelated check-ins", async () => {
    const userA = "user-a-period-isolation";
    const userB = "user-b-period-isolation";
    const upserts: Array<{ userId: unknown; date: unknown; status: unknown }> = [];

    // @ts-expect-error mock auth
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userA } } },
      error: null,
    });
    setCachedUserId(userA);
    clearLocalDailyLogs();

    // User A performs an offline period update that queues in User A's outbox
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      upsert: async () => ({ error: { message: "network error" } }),
    }));
    const pendingWrite = await persistRecordedOnPeriodFor("2026-12-8", false);
    expect(pendingWrite.localOk).toBe(true);
    expect(pendingWrite.syncResult.ok).toBe(false);
    expect(Object.keys(getPendingDailyLogs(userA)).length).toBe(1);

    // Switch to User B via auth cleanup
    // @ts-expect-error mock auth
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userB } } },
      error: null,
    });
    handleAuthUserTransition(userB);
    setCachedUserId(userB);

    // User B must not see User A's local period override or pending queue
    expect(getRecordedOnPeriodFor("2026-12-8")).toBeNull();
    expect(Object.keys(getPendingDailyLogs(userB)).length).toBe(0);

    // Hydrate User B from cloud (has unrelated mood/notes with period_status: null)
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: async () => ({
              data: [
                {
                  log_date: "2026-12-08",
                  mood: "reflective",
                  symptoms: ["headache"],
                  notes: "User B note",
                  on_period: false,
                  period_status: null,
                  water_glasses: 7,
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        upserts.push({ userId: row.user_id, date: row.log_date, status: row.period_status });
        return { error: null };
      },
    }));

    await hydrateDailyLogsFromCloud();
    expect(getRecordedOnPeriodFor("2026-12-8")).toBeNull();
    expect(getMoodFor("2026-12-8")).toBe("reflective");
    expect(getSymptomsFor("2026-12-8")).toEqual(["headache"]);
    expect(getNotesFor("2026-12-8")).toBe("User B note");
    expect(getWaterFor("2026-12-8")).toBe(7);
    expect(upserts.length).toBe(0);

    // Switch back to User A and verify User A's pending offline mutation still flushes for User A only
    // @ts-expect-error mock auth
    supabase.auth.getSession = async () => ({
      data: { session: { user: { id: userA } } },
      error: null,
    });
    handleAuthUserTransition(userA);
    setCachedUserId(userA);
    expect(Object.keys(getPendingDailyLogs(userA)).length).toBe(1);

    await syncPendingDailyLogsToCloud();
    expect(Object.keys(getPendingDailyLogs(userA)).length).toBe(0);
    expect(upserts).toEqual([{ userId: userA, date: "2026-12-08", status: false }]);
  });

  it("17. dual-writes period_status and on_period while leaving unrelated check-in writes partial without period_status", async () => {
    const upserts: Array<Record<string, unknown>> = [];
    // @ts-expect-error mock
    supabase.from = mock(() => ({
      upsert: async (row: Record<string, unknown>) => {
        upserts.push(row);
        return { error: null };
      },
    }));

    setMoodFor("2026-12-9", "calm", false);
    const noteRes = await syncDailyLog("2026-12-9", { notes: "Just checking in", water_glasses: 5 });
    expect(noteRes.ok).toBe(true);

    const periodTrueRes = await persistRecordedOnPeriodFor("2026-12-10", true);
    const periodFalseRes = await persistRecordedOnPeriodFor("2026-12-11", false);
    const periodNullRes = await persistRecordedOnPeriodFor("2026-12-12", null);
    expect(periodTrueRes.syncResult.ok).toBe(true);
    expect(periodFalseRes.syncResult.ok).toBe(true);
    expect(periodNullRes.syncResult.ok).toBe(true);

    expect(upserts.length).toBe(4);
    expect(upserts[0]?.period_status).toBeUndefined();
    expect(upserts[0]?.on_period).toBeUndefined();
    expect(upserts[0]?.notes).toBe("Just checking in");
    expect(upserts[1]).toEqual({
      user_id: testUserId,
      log_date: "2026-12-10",
      on_period: true,
      period_status: true,
    });
    expect(upserts[2]).toEqual({
      user_id: testUserId,
      log_date: "2026-12-11",
      on_period: false,
      period_status: false,
    });
    expect(upserts[3]).toEqual({
      user_id: testUserId,
      log_date: "2026-12-12",
      on_period: false,
      period_status: null,
    });
  });
});
