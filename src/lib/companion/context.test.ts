import { describe, it, expect } from "bun:test";
import {
  buildCompanionContext,
  extractFirstName,
  normalizeDateKeyToISO,
  formatDateToISO,
  resolveCompanionReferenceDate,
  getMovementHistoryWindow,
  COMPANION_MOVEMENT_WINDOW_DAYS,
  type CompanionContext,
  type RawCompanionSources,
  type CompanionCompletedSessionSummary,
} from "./context";
import { kindFor, cycleDayFor, phaseLabel, heroFor, periodStatusFor } from "@/lib/cycle";
import { derive, type Profile } from "@/lib/profile-store";

describe("Milestone 1B — Bloom Companion Context Layer", () => {
  /* ── 1. Complete / Normal Context ── */
  it("builds a complete and accurate companion context when full data is provided", () => {
    const lastPeriod = new Date();
    lastPeriod.setDate(lastPeriod.getDate() - 3); // Cycle day 4 (Menstrual phase)

    const profile: Profile = {
      name: "Maya Lin",
      lastPeriod,
      cycleLength: "28",
      periodLength: "5 days",
      goals: ["Track my cycle", "Understand my moods"],
    };

    const derived = derive(profile);
    const today = new Date();

    const sources: RawCompanionSources = {
      profile: derived,
      todayDate: today,
      todayMood: "tender",
      todaySymptoms: ["cramps", "fatigue", "hydrated", "warm bath", "anxious"],
      todayWaterGlasses: 4,
      hydrationStreak: 5,
      hydrationWeeklyAverage: 5.2,
      isRestfulDay: true,
      restfulDaysCountPastMonth: 12,
      phaseInsight: {
        phase: "Menstrual",
        daysLogged: 8,
        hasData: true,
        cardNote: "Tender days often pair with gentle care.",
        reflection: "You've checked in on 8 days during your menstrual phase.",
        gentleInsight: "Hydration stays steady through most of your days in this phase.",
        moods: [{ label: "Tender", count: 4 }],
        symptoms: [{ label: "Cramps", count: 3 }],
        wellness: [{ label: "Warm bath", count: 2 }],
      },
    };

    const ctx = buildCompanionContext(sources);

    // User identity & goals
    expect(ctx.user.firstName).toBe("Maya");
    expect(ctx.user.goals).toEqual(["Track my cycle", "Understand my moods"]);

    // Cycle calculations matches cycle.ts
    expect(ctx.cycle.hasCycleData).toBe(true);
    expect(ctx.cycle.cycleDay).toBe(4);
    expect(ctx.cycle.phase).toBe("period");
    expect(ctx.cycle.phaseLabel).toBe("Menstrual phase");
    expect(ctx.cycle.status).toBe("On your period");
    expect(ctx.cycle.isFertile).toBe(false);
    expect(ctx.cycle.isOvulation).toBe(false);
    expect(ctx.cycle.cycleLengthDays).toBe(28);
    expect(ctx.cycle.periodLengthDays).toBe(5);

    // Today's check-in
    expect(ctx.today.mood).toEqual({ key: "tender", label: "Tender" });
    expect(ctx.today.symptoms.all).toContain("cramps");
    expect(ctx.today.symptoms.all).toContain("warm bath");
    expect(ctx.today.symptoms.physical).toContain("cramps");
    expect(ctx.today.symptoms.physical).toContain("fatigue");
    expect(ctx.today.symptoms.emotional).toContain("anxious");
    expect(ctx.today.symptoms.wellness).toContain("hydrated");
    expect(ctx.today.symptoms.wellness).toContain("warm bath");

    // Hydration (neutral values, no invented boolean judgment)
    expect(ctx.today.hydration.glasses).toBe(4);
    expect(ctx.today.hydration.hasLoggedToday).toBe(true);
    expect(ctx.today.hydration.streak).toBe(5);
    expect(ctx.today.hydration.weeklyAverage).toBe(5.2);

    // Self-care
    expect(ctx.today.selfCare.wellnessActivitiesLogged).toContain("warm bath");
    expect(ctx.today.selfCare.isRestfulDay).toBe(true);

    // Patterns
    expect(ctx.patterns.currentPhaseInsight).not.toBeNull();
    expect(ctx.patterns.currentPhaseInsight?.phase).toBe("Menstrual");
    expect(ctx.patterns.currentPhaseInsight?.daysLogged).toBe(8);
    expect(ctx.patterns.currentPhaseInsight?.cardNote).toBe(
      "Tender days often pair with gentle care.",
    );
    expect(ctx.patterns.restfulDaysCountPastMonth).toBe(12);
  });

  /* ── 2. Missing Cycle Information ── */
  it("handles missing cycle information with an honest neutral/unknown state rather than guessing", () => {
    const profileWithoutCycle: Profile = {
      name: "Chloe",
      goals: ["Learn body patterns"],
      // No lastPeriod!
    };

    const ctx = buildCompanionContext({ profile: profileWithoutCycle });

    expect(ctx.cycle.hasCycleData).toBe(false);
    expect(ctx.cycle.cycleDay).toBeNull();
    expect(ctx.cycle.phase).toBeNull();
    expect(ctx.cycle.phaseLabel).toBeNull();
    expect(ctx.cycle.status).toBe("No cycle data");
    expect(ctx.cycle.isFertile).toBe(false);
    expect(ctx.cycle.isOvulation).toBe(false);
    expect(ctx.cycle.daysToNextPeriod).toBeNull();
    expect(ctx.cycle.cycleLengthDays).toBeNull();
    expect(ctx.cycle.periodLengthDays).toBeNull();
    expect(ctx.cycle.hero.title).toBe("Your cycle awaits");
    expect(ctx.cycle.hero.subtitle).toBe("Add your last period to begin.");
  });

  /* ── 3. Missing Today's Mood ── */
  it("handles missing today's mood gracefully with null", () => {
    const ctx = buildCompanionContext({
      todayMood: null,
    });

    expect(ctx.today.mood).toBeNull();

    const ctxEmptyStr = buildCompanionContext({
      todayMood: "   ",
    });
    expect(ctxEmptyStr.today.mood).toBeNull();
  });

  /* ── 4. Missing Symptoms ── */
  it("handles missing symptoms with empty arrays", () => {
    const ctx = buildCompanionContext({
      todaySymptoms: undefined,
    });

    expect(ctx.today.symptoms.all).toEqual([]);
    expect(ctx.today.symptoms.physical).toEqual([]);
    expect(ctx.today.symptoms.emotional).toEqual([]);
    expect(ctx.today.symptoms.wellness).toEqual([]);
    expect(ctx.today.selfCare.wellnessActivitiesLogged).toEqual([]);
  });

  /* ── 5. Missing Hydration ── */
  it("handles missing hydration with 0 and neutral status without crashing", () => {
    const ctx = buildCompanionContext({
      todayWaterGlasses: undefined,
      hydrationStreak: undefined,
      hydrationWeeklyAverage: undefined,
    });

    expect(ctx.today.hydration.glasses).toBe(0);
    expect(ctx.today.hydration.hasLoggedToday).toBe(false);
    expect(ctx.today.hydration.streak).toBe(0);
    expect(ctx.today.hydration.weeklyAverage).toBeNull();
  });

  /* ── 6. Empty / Incomplete Profile ── */
  it("handles empty or null profile with safe fallbacks", () => {
    const ctxNull = buildCompanionContext({ profile: null });

    expect(ctxNull.user.firstName).toBeNull();
    expect(ctxNull.user.goals).toEqual([]);
    expect(ctxNull.cycle.hasCycleData).toBe(false);

    const ctxEmpty = buildCompanionContext({});
    expect(ctxEmpty.user.firstName).toBeNull();
    expect(ctxEmpty.user.goals).toEqual([]);
    expect(ctxEmpty.cycle.hasCycleData).toBe(false);
  });

  /* ── 7. Privacy & Sensitive Fields Exclusion ── */
  it("strictly excludes user UUID, email, password, auth tokens, session, and DB credentials", () => {
    // Simulated raw payload that might contain sensitive metadata from Supabase
    const maliciousSources: RawCompanionSources & Record<string, unknown> = {
      profile: {
        name: "Aria Montgomery",
        goals: ["Build self-care habits"],
      },
      user_id: "e58ed763-928c-4155-bee9-fdbaaadc15f3",
      userId: "e58ed763-928c-4155-bee9-fdbaaadc15f3",
      email: "aria@example.com",
      password: "super-secret-password",
      access_token: "jwt.access.token",
      refresh_token: "jwt.refresh.token",
      session: { user: { id: "123" } },
      supabase_key: "sbp_secret",
      raw_auth_metadata: { role: "authenticated" },
    };

    const ctx = buildCompanionContext(maliciousSources);
    const serialized = JSON.stringify(ctx);

    // Verify none of the sensitive keywords or values appear in the serialized context
    expect(serialized).not.toContain("e58ed763-928c-4155-bee9-fdbaaadc15f3");
    expect(serialized).not.toContain("aria@example.com");
    expect(serialized).not.toContain("super-secret-password");
    expect(serialized).not.toContain("jwt.access.token");
    expect(serialized).not.toContain("jwt.refresh.token");
    expect(serialized).not.toContain("sbp_secret");
    expect(serialized).not.toContain("user_id");
    expect(serialized).not.toContain("userId");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("access_token");
    expect(serialized).not.toContain('"session":');
    expect((ctx as Record<string, unknown>).session).toBeUndefined();
  });

  /* ── 8. Journal Text Exclusion ── */
  it("never includes journal text in the CompanionContext", () => {
    const sourcesWithJournal: RawCompanionSources & Record<string, unknown> = {
      profile: { name: "Elena", goals: [] },
      journalEntries: [
        {
          id: "journal-1",
          text: "This is my deep private journal reflection that must NEVER reach the AI.",
          mood: "tender",
          createdAt: Date.now(),
        },
      ],
      journal_text: "Deep private secret thoughts",
    };

    const ctx = buildCompanionContext(sourcesWithJournal);
    const serialized = JSON.stringify(ctx);

    expect(serialized).not.toContain("deep private journal reflection");
    expect(serialized).not.toContain("Deep private secret thoughts");
    expect(serialized).not.toContain("journalEntries");
    expect(serialized).not.toContain("journal_text");
  });

  /* ── 9. Daily Log Notes Exclusion ── */
  it("never includes unstructured daily-log notes in the CompanionContext", () => {
    const sourcesWithNotes: RawCompanionSources & Record<string, unknown> = {
      profile: { name: "Elena", goals: [] },
      notes: "Private note written in daily log: felt anxious after meeting.",
      dailyNotes: "More private notes",
    };

    const ctx = buildCompanionContext(sourcesWithNotes);
    const serialized = JSON.stringify(ctx);

    expect(serialized).not.toContain("Private note written in daily log");
    expect(serialized).not.toContain("More private notes");
    expect(serialized).not.toContain("notes");
  });

  /* ── 10. Centralized Cycle Calculations Integration ── */
  it("derives cycle values directly from existing cycle utilities rather than recreating math", () => {
    const lastPeriod = new Date();
    lastPeriod.setDate(lastPeriod.getDate() - 13); // Day 14 (Ovulation for 28-day cycle)

    const profile: Profile = {
      name: "Sonia",
      lastPeriod,
      cycleLength: "28",
      periodLength: "5 days",
      goals: ["Track my cycle"],
    };

    const derived = derive(profile);
    const today = new Date();

    const expectedDay = cycleDayFor(today, derived);
    const expectedKind = kindFor(today, derived);
    const expectedLabel = phaseLabel(expectedKind, expectedDay);
    const expectedHero = heroFor(derived);
    const expectedStatus = periodStatusFor(expectedKind);

    const ctx = buildCompanionContext({ profile: derived, todayDate: today });

    expect(ctx.cycle.cycleDay).toBe(expectedDay);
    expect(ctx.cycle.phase).toBe(expectedKind);
    expect(ctx.cycle.phaseLabel).toBe(expectedLabel);
    expect(ctx.cycle.status).toBe(expectedStatus);
    expect(ctx.cycle.hero.title).toBe(expectedHero.title);
    expect(ctx.cycle.hero.subtitle).toBe(expectedHero.subtitle);
  });

  /* ── 11. Date of Birth and Age Bracket Omitted ── */
  it("omits date of birth and age brackets entirely (minimum necessary data)", () => {
    const profileWithDob: Profile & Record<string, unknown> = {
      name: "Hannah Abbott",
      dob: new Date(1995, 4, 12),
      date_of_birth: "1995-05-12",
      goals: [],
    };

    const ctx = buildCompanionContext({ profile: profileWithDob });
    const serialized = JSON.stringify(ctx);

    expect(serialized).not.toContain("1995");
    expect(serialized).not.toContain("dob");
    expect(serialized).not.toContain("date_of_birth");
    expect(serialized).not.toContain("ageBracket");
    expect(ctx.user).toEqual({
      firstName: "Hannah",
      goals: [],
    });
  });

  /* ── 12. Neutral Hydration Reporting ── */
  it("reports hydration neutrally without inventing boolean wellness judgments", () => {
    const ctx = buildCompanionContext({
      todayWaterGlasses: 7,
      hydrationStreak: 3,
      hydrationWeeklyAverage: 6.5,
    });

    expect(ctx.today.hydration.glasses).toBe(7);
    expect(ctx.today.hydration.hasLoggedToday).toBe(true);
    expect(ctx.today.hydration.streak).toBe(3);
    expect(ctx.today.hydration.weeklyAverage).toBe(6.5);
    // Explicitly confirm no invented boolean threshold property exists on hydration
    expect((ctx.today.hydration as Record<string, unknown>).isHydrated).toBeUndefined();
  });

  /* ── 13. First Name Extraction ── */
  it("extracts first name cleanly across multiple formats and whitespace", () => {
    expect(extractFirstName("Maya")).toBe("Maya");
    expect(extractFirstName("Maya Lin")).toBe("Maya");
    expect(extractFirstName("  Maya   Lin  ")).toBe("Maya");
    expect(extractFirstName("Dr. Maya")).toBe("Dr.");
    expect(extractFirstName("")).toBeNull();
    expect(extractFirstName("   ")).toBeNull();
    expect(extractFirstName(null)).toBeNull();
    expect(extractFirstName(undefined)).toBeNull();
  });

  /* ── 14. Symptom Categorization ── */
  it("accurately categorizes symptoms into physical, emotional, and wellness groups", () => {
    const ctx = buildCompanionContext({
      todaySymptoms: ["cramps", "headache", "anxious", "lonely", "mindful breath", "hydrated"],
    });

    expect(ctx.today.symptoms.physical).toEqual(["cramps", "headache"]);
    expect(ctx.today.symptoms.emotional).toEqual(["anxious", "lonely"]);
    expect(ctx.today.symptoms.wellness).toEqual(["mindful breath", "hydrated"]);
    expect(ctx.today.selfCare.wellnessActivitiesLogged).toEqual(["mindful breath", "hydrated"]);
  });

  /* ── 15. Client Reader & Dev Inspection Safety ── */
  it("readCurrentCompanionContext gracefully handles non-browser/SSR environments", async () => {
    const { readCurrentCompanionContext, inspectCompanionContext } =
      await import("./client-context");

    const clientCtx = readCurrentCompanionContext();
    expect(clientCtx).toBeDefined();
    expect(clientCtx.user).toBeDefined();
    expect(clientCtx.cycle).toBeDefined();
    expect(clientCtx.today).toBeDefined();
    expect(clientCtx.patterns).toBeDefined();

    // Verification that dev inspector does not throw
    expect(() => inspectCompanionContext(clientCtx)).not.toThrow();
  });

  /* ── 16. Today's Completed Movement Context & Sanitization ── */
  describe("16. Today's Completed Movement Context & Privacy", () => {
    it("provides safe neutral defaults when no movement data is provided", () => {
      const ctx = buildCompanionContext();
      expect(ctx.today.movement).toEqual({
        completedCount: 0,
        totalDurationMinutes: 0,
        sessions: [],
      });
    });

    it("sanitizes a single completed session matching today", () => {
      const today = new Date();
      const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 1,
          totalDurationMinutes: 5,
          sessions: [
            {
              activityId: "move-neck-shoulder-unwind",
              activityName: "Neck & Shoulder Gentle Unwind",
              category: "stretching",
              durationMinutes: 5,
              completedAt: Date.now(),
              dateKey: todayISO,
            },
          ],
        },
      });

      expect(ctx.today.movement.completedCount).toBe(1);
      expect(ctx.today.movement.totalDurationMinutes).toBe(5);
      expect(ctx.today.movement.sessions.length).toBe(1);
      expect(ctx.today.movement.sessions[0].activityId).toBe("move-neck-shoulder-unwind");
      expect(ctx.today.movement.sessions[0].activityName).toBe("Neck & Shoulder Gentle Unwind");
      expect(ctx.today.movement.sessions[0].category).toBe("stretching");
      expect(ctx.today.movement.sessions[0].durationMinutes).toBe(5);
      expect(typeof ctx.today.movement.sessions[0].completedAt).toBe("number");
    });

    it("caps session summaries at 3 while preserving accurate total count and duration", () => {
      const today = new Date();
      const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      const sessions = [
        {
          activityId: "move-neck-shoulder-unwind",
          activityName: "Neck & Shoulder Gentle Unwind",
          category: "stretching",
          durationMinutes: 5,
          completedAt: Date.now() - 3000,
          dateKey: todayISO,
        },
        {
          activityId: "move-evening-restorative",
          activityName: "Evening Restorative Flow",
          category: "yoga",
          durationMinutes: 10,
          completedAt: Date.now() - 2000,
          dateKey: todayISO,
        },
        {
          activityId: "move-crescent-side-stretch",
          activityName: "Standing Crescent Side Bend",
          category: "mobility",
          durationMinutes: 5,
          completedAt: Date.now() - 1000,
          dateKey: todayISO,
        },
        {
          activityId: "move-pelvic-tilt",
          activityName: "Gentle Pelvic Tilts",
          category: "period_supportive",
          durationMinutes: 5,
          completedAt: Date.now(),
          dateKey: todayISO,
        },
      ];

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 4,
          totalDurationMinutes: 25,
          sessions,
        },
      });

      expect(ctx.today.movement.completedCount).toBe(4);
      expect(ctx.today.movement.totalDurationMinutes).toBe(25);
      expect(ctx.today.movement.sessions.length).toBe(3);
      expect(ctx.today.movement.sessions.map((s) => s.activityId)).toEqual([
        "move-neck-shoulder-unwind",
        "move-evening-restorative",
        "move-crescent-side-stretch",
      ]);
    });

    it("filters out movement sessions from other days (dateKey or completedAt mismatch)", () => {
      const today = new Date("2026-10-21T12:00:00Z");
      const yesterday = new Date("2026-10-20T12:00:00Z");
      const yesterdayISO = "2026-10-20";
      const todayISO = "2026-10-21";

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 2,
          totalDurationMinutes: 15,
          sessions: [
            {
              activityId: "yesterday-activity",
              activityName: "Yesterday Flow",
              durationMinutes: 10,
              completedAt: yesterday.getTime(),
              dateKey: yesterdayISO,
            },
            {
              activityId: "today-activity",
              activityName: "Today Flow",
              durationMinutes: 5,
              completedAt: today.getTime(),
              dateKey: todayISO,
            },
            {
              activityId: "timestamp-yesterday-activity",
              activityName: "Timestamp Yesterday Flow",
              durationMinutes: 10,
              completedAt: yesterday.getTime(),
              // no dateKey, completedAt timestamp is yesterday
            },
          ],
        },
      });

      expect(ctx.today.movement.sessions.length).toBe(1);
      expect(ctx.today.movement.sessions[0].activityId).toBe("today-activity");
    });

    it("handles malformed, missing, and corrupted movement data safely", () => {
      const corruptedSources: RawCompanionSources[] = [
        { todayMovement: null },
        { todayMovement: undefined },
        {
          todayMovement: {} as unknown as NonNullable<RawCompanionSources["todayMovement"]>,
        },
        {
          todayMovement: "invalid-string" as unknown as NonNullable<
            RawCompanionSources["todayMovement"]
          >,
        },
        {
          todayMovement: {
            completedCount: -5,
            totalDurationMinutes: -10,
            sessions: [
              null as unknown as CompanionCompletedSessionSummary,
              {} as unknown as CompanionCompletedSessionSummary,
              { activityId: "" } as unknown as CompanionCompletedSessionSummary,
              { activityName: "" } as unknown as CompanionCompletedSessionSummary,
              {
                activityId: 123,
                activityName: 456,
              } as unknown as CompanionCompletedSessionSummary,
            ],
          },
        },
      ];

      for (const src of corruptedSources) {
        const ctx = buildCompanionContext(src);
        expect(ctx.today.movement).toBeDefined();
        expect(ctx.today.movement.completedCount).toBeGreaterThanOrEqual(0);
        expect(ctx.today.movement.totalDurationMinutes).toBeGreaterThanOrEqual(0);
        expect(Array.isArray(ctx.today.movement.sessions)).toBe(true);
      }
    });

    it("strictly strips private fields, user IDs, UUIDs, and notes from movement context", () => {
      const today = new Date();
      const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

      const ctx = buildCompanionContext({
        todayDate: today,
        todayMovement: {
          completedCount: 1,
          totalDurationMinutes: 5,
          sessions: [
            {
              activityId: "move-neck-shoulder-unwind",
              activityName: "Neck & Shoulder Gentle Unwind",
              category: "stretching",
              durationMinutes: 5,
              completedAt: Date.now(),
              dateKey: todayISO,
              // Extraneous / private properties:
              userId: "user-uuid-12345",
              notes: "Felt very sore after work today",
              rawId: "session-uuid-67890",
            } as unknown as CompanionCompletedSessionSummary,
          ],
        },
      });

      const serialized = JSON.stringify(ctx.today.movement);
      expect(serialized).not.toContain("user-uuid-12345");
      expect(serialized).not.toContain("Felt very sore");
      expect(serialized).not.toContain("session-uuid-67890");
      expect(serialized).not.toContain("notes");
      expect(serialized).not.toContain("userId");

      const sessionObj = ctx.today.movement.sessions[0] as Record<string, unknown>;
      expect(sessionObj.userId).toBeUndefined();
      expect(sessionObj.notes).toBeUndefined();
      expect(sessionObj.rawId).toBeUndefined();
    });

    /* ── Date Key Normalization Regression Tests (P0 Movement Audit Fix) ── */
    describe("dateKey normalization (P0 audit fix)", () => {
      it("normalizeDateKeyToISO utility normalizes both padded and unpadded local dates correctly", () => {
        expect(normalizeDateKeyToISO("2026-9-5")).toBe("2026-09-05");
        expect(normalizeDateKeyToISO("2026-09-05")).toBe("2026-09-05");
        expect(normalizeDateKeyToISO("2026-10-5")).toBe("2026-10-05");
        expect(normalizeDateKeyToISO("2026-9-15")).toBe("2026-09-15");
        expect(normalizeDateKeyToISO("  2026-9-5  ")).toBe("2026-09-05");
        expect(normalizeDateKeyToISO("2024-2-29")).toBe("2024-02-29"); // leap year valid
      });

      it("normalizeDateKeyToISO safely returns null for invalid dates and malformed formats", () => {
        expect(normalizeDateKeyToISO("2026-2-29")).toBeNull(); // 2026 is not a leap year
        expect(normalizeDateKeyToISO("2026-02-30")).toBeNull(); // Feb 30 does not exist
        expect(normalizeDateKeyToISO("2026-04-31")).toBeNull(); // April only has 30 days
        expect(normalizeDateKeyToISO("2026-13-01")).toBeNull(); // month > 12
        expect(normalizeDateKeyToISO("2026-00-05")).toBeNull(); // month < 1
        expect(normalizeDateKeyToISO("2026-09-00")).toBeNull(); // day < 1
        expect(normalizeDateKeyToISO("2026-09-32")).toBeNull(); // day > 31
        expect(normalizeDateKeyToISO("invalid-date")).toBeNull();
        expect(normalizeDateKeyToISO("2026/09/05")).toBeNull();
        expect(normalizeDateKeyToISO("")).toBeNull();
        expect(normalizeDateKeyToISO("   ")).toBeNull();
        expect(normalizeDateKeyToISO(null)).toBeNull();
        expect(normalizeDateKeyToISO(undefined)).toBeNull();
        expect(normalizeDateKeyToISO(12345)).toBeNull();
      });

      it("accepts movement sessions with an unpadded date key (e.g. 2026-9-5) matching current local date", () => {
        const testDate = new Date(2026, 8, 5, 14, 0, 0); // Month 8 is September (single-digit month 9, single-digit day 5)
        const unpaddedKey = "2026-9-5";

        const ctx = buildCompanionContext({
          todayDate: testDate,
          todayMovement: {
            completedCount: 1,
            totalDurationMinutes: 10,
            sessions: [
              {
                activityId: "move-unpadded-session",
                activityName: "Unpadded Flow",
                category: "stretching",
                durationMinutes: 10,
                completedAt: testDate.getTime(),
                dateKey: unpaddedKey,
              },
            ],
          },
        });

        expect(ctx.today.movement.sessions.length).toBe(1);
        expect(ctx.today.movement.sessions[0].activityId).toBe("move-unpadded-session");
        expect(ctx.today.movement.sessions[0].activityName).toBe("Unpadded Flow");
        expect(ctx.today.movement.totalDurationMinutes).toBe(10);
      });

      it("accepts movement sessions with a padded date key (e.g. 2026-09-05) matching the same date", () => {
        const testDate = new Date(2026, 8, 5, 14, 0, 0);
        const paddedKey = "2026-09-05";

        const ctx = buildCompanionContext({
          todayDate: testDate,
          todayMovement: {
            completedCount: 1,
            totalDurationMinutes: 15,
            sessions: [
              {
                activityId: "move-padded-session",
                activityName: "Padded Flow",
                category: "yoga",
                durationMinutes: 15,
                completedAt: testDate.getTime(),
                dateKey: paddedKey,
              },
            ],
          },
        });

        expect(ctx.today.movement.sessions.length).toBe(1);
        expect(ctx.today.movement.sessions[0].activityId).toBe("move-padded-session");
        expect(ctx.today.movement.sessions[0].activityName).toBe("Padded Flow");
        expect(ctx.today.movement.totalDurationMinutes).toBe(15);
      });

      it("rejects movement sessions with date keys from a different date (both padded and unpadded)", () => {
        const testDate = new Date(2026, 8, 5, 14, 0, 0); // 2026-09-05

        const ctx = buildCompanionContext({
          todayDate: testDate,
          todayMovement: {
            completedCount: 3,
            totalDurationMinutes: 25,
            sessions: [
              {
                activityId: "yesterday-unpadded",
                activityName: "Yesterday Unpadded",
                durationMinutes: 5,
                dateKey: "2026-9-4",
              },
              {
                activityId: "yesterday-padded",
                activityName: "Yesterday Padded",
                durationMinutes: 10,
                dateKey: "2026-09-04",
              },
              {
                activityId: "future-date",
                activityName: "Future Date",
                durationMinutes: 10,
                dateKey: "2026-9-6",
              },
            ],
          },
        });

        expect(ctx.today.movement.sessions.length).toBe(0);
      });

      it("safely rejects movement sessions with invalid dates without crashing", () => {
        const testDate = new Date(2026, 8, 5, 14, 0, 0); // 2026-09-05

        const invalidKeys = [
          "invalid-date",
          "2026-02-30",
          "2026-04-31",
          "2026-13-01",
          "",
          "   ",
          12345 as unknown as string,
        ];

        for (const invalidKey of invalidKeys) {
          const ctx = buildCompanionContext({
            todayDate: testDate,
            todayMovement: {
              completedCount: 1,
              totalDurationMinutes: 5,
              sessions: [
                {
                  activityId: "invalid-key-session",
                  activityName: "Invalid Key Flow",
                  durationMinutes: 5,
                  completedAt: testDate.getTime(),
                  dateKey: invalidKey,
                },
              ],
            },
          });

          expect(ctx.today.movement.sessions.length).toBe(0);
        }
      });
    });

    describe("30-Day Movement History Window & Payload Bounding", () => {
      it("calculates canonical 30-day window [today - 29 days, today] across calendar boundaries", () => {
        expect(COMPANION_MOVEMENT_WINDOW_DAYS).toBe(30);

        // Standard month boundary: Oct 23, 2026 -> Sept 24, 2026
        const octDate = new Date("2026-10-23T12:00:00");
        const octWindow = getMovementHistoryWindow(octDate);
        expect(octWindow.endDateISO).toBe("2026-10-23");
        expect(octWindow.startDateISO).toBe("2026-09-24");

        // Leap year boundary: Mar 1, 2024 -> Feb 1, 2024
        const leapDate = new Date("2024-03-01T12:00:00");
        const leapWindow = getMovementHistoryWindow(leapDate);
        expect(leapWindow.endDateISO).toBe("2024-03-01");
        expect(leapWindow.startDateISO).toBe("2024-02-01");

        // Year boundary: Jan 15, 2027 -> Dec 17, 2026
        const yearDate = new Date("2027-01-15T12:00:00");
        const yearWindow = getMovementHistoryWindow(yearDate);
        expect(yearWindow.endDateISO).toBe("2027-01-15");
        expect(yearWindow.startDateISO).toBe("2026-12-17");
      });

      it("strictly limits transmitted movement history to the 30-day window", () => {
        const refDate = new Date("2026-10-23T12:00:00");
        const cutoffDateISO = "2026-09-24"; // Day 29 (30th day, inclusive)
        const olderDateISO = "2026-09-23"; // Day 30 (outside 30-day window)

        const ctx = buildCompanionContext({
          todayDate: refDate,
          movementHistory: [
            {
              id: "sess-today",
              activityId: "move-walk",
              activityName: "Mindful Walk",
              durationMinutes: 15,
              dateKey: "2026-10-23",
            },
            {
              id: "sess-recent",
              activityId: "move-stretch",
              activityName: "Gentle Stretch",
              durationMinutes: 10,
              dateKey: "2026-10-10",
            },
            {
              id: "sess-cutoff",
              activityId: "move-pelvic",
              activityName: "Pelvic Tilts",
              durationMinutes: 8,
              dateKey: cutoffDateISO,
            },
            {
              id: "sess-older",
              activityId: "move-older",
              activityName: "Older Walk",
              durationMinutes: 20,
              dateKey: olderDateISO,
            },
          ],
        });

        // Cutoff date and recent dates must be retained
        expect(ctx.movementHistory?.["2026-10-23"]).toBeDefined();
        expect(ctx.movementHistory?.["2026-10-10"]).toBeDefined();
        expect(ctx.movementHistory?.[cutoffDateISO]).toBeDefined();

        // Older date (outside 30-day window) must be excluded
        expect(ctx.movementHistory?.[olderDateISO]).toBeUndefined();
      });

      it("mirrors today's movement in movementHistory even if not in history payload", () => {
        const refDate = new Date("2026-10-23T12:00:00");
        const ctx = buildCompanionContext({
          todayDate: refDate,
          todayMovement: {
            completedCount: 1,
            totalDurationMinutes: 10,
            sessions: [
              {
                activityId: "move-today",
                activityName: "Today Flow",
                durationMinutes: 10,
                completedAt: Date.now(),
                dateKey: "2026-10-23",
              },
            ],
          },
          movementHistory: [],
        });

        expect(ctx.movementHistory?.["2026-10-23"]).toBeDefined();
        expect(ctx.movementHistory?.["2026-10-23"].completedCount).toBe(1);
      });

      it("resolves client calendar date when valid, avoiding timezone boundary shifts", () => {
        // Simulated: Client is on 2026-10-23 at 10 PM. Server clock is already 2026-10-24 at 5 AM.
        const simulatedServerDate = new Date("2026-10-24T05:00:00Z");
        const { referenceDate, referenceDateISO } = resolveCompanionReferenceDate(
          "2026-10-23",
          simulatedServerDate,
        );

        expect(referenceDateISO).toBe("2026-10-23");
        expect(formatDateToISO(referenceDate)).toBe("2026-10-23");
        // Check that noon hour was set to avoid midnight DST drift
        expect(referenceDate.getHours()).toBe(12);
      });

      it("safely falls back to server date when clientDate is absent, null, or invalid", () => {
        const simulatedServerDate = new Date(2026, 9, 24, 5, 0, 0); // 2026-10-24
        const expectedISO = "2026-10-24";

        // Absent / undefined
        const resUndefined = resolveCompanionReferenceDate(undefined, simulatedServerDate);
        expect(resUndefined.referenceDateISO).toBe(expectedISO);

        // Null
        const resNull = resolveCompanionReferenceDate(null, simulatedServerDate);
        expect(resNull.referenceDateISO).toBe(expectedISO);

        // Malformed / impossible date (e.g. Feb 31, non-leap year Feb 29)
        const resMalformed = resolveCompanionReferenceDate("2026-02-31", simulatedServerDate);
        expect(resMalformed.referenceDateISO).toBe(expectedISO);

        const resNonLeap = resolveCompanionReferenceDate("2026-02-29", simulatedServerDate);
        expect(resNonLeap.referenceDateISO).toBe(expectedISO);
      });
    });
  });
});
