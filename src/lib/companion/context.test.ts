import { describe, it, expect } from "bun:test";
import {
  buildCompanionContext,
  extractFirstName,
  type CompanionContext,
  type RawCompanionSources,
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
    expect(serialized).not.toContain("session");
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
});
