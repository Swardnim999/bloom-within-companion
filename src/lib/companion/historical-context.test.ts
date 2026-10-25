import { describe, it, expect } from "bun:test";
import {
  deriveHistoricalContext,
  mergeDailyRecords,
  mergeNourishContext,
  type DailyRecordInput,
} from "./historical-context";
import { analyzeRelevance } from "./context-relevance";
import { buildCompanionContext, type CompanionContext } from "./context";
import { formatContextForPrompt, buildBloomSystemPrompt } from "./persona";
import type { Profile } from "@/lib/profile-store";

describe("Milestone 1D — Historical Context, Relevance, & Server Precedence", () => {
  const referenceToday = new Date(2026, 8, 16); // 2026-09-16 (local)
  const todayISO = "2026-09-16";

  const sampleProfile: Profile = {
    name: "Elena Rostova",
    goals: ["Support cycle awareness", "Gentle self-care"],
    lastPeriod: new Date(2026, 8, 1),
    cycleLength: "28",
    periodLength: "5",
  };

  /* ── 1. Empty History ── */
  it("scenario 1: handles empty history with honest neutral zero-state", () => {
    const historical = deriveHistoricalContext([], {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.totalDaysWithLogs).toBe(0);
    expect(historical.periodDays).toBe(30);
    expect(historical.mood).toBeNull();
    expect(historical.symptoms).toBeNull();
    expect(historical.hydration).toBeNull();
    expect(historical.wellness).toBeNull();
    expect(historical.cycle?.hasCycleData).toBe(true);

    const context: CompanionContext = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const prompt = formatContextForPrompt(context);
    expect(prompt).toContain("Recent Historical Patterns");
    expect(prompt).toContain("No moods have been logged in the past 30 days");
    expect(prompt).toContain("No symptoms have been logged in the past 30 days");
    expect(prompt).toContain("No water intake has been logged in the past 30 days");
  });

  /* ── 2. One Logged Day (Single Point, No False Trends) ── */
  it("scenario 2: treats a single logged day as a single data point without inventing recurring habits", () => {
    const singleRecord: DailyRecordInput[] = [
      {
        date: "2026-09-16",
        mood: "calm",
        symptoms: ["headache"],
        waterGlasses: 6,
      },
    ];

    const historical = deriveHistoricalContext(singleRecord, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.totalDaysWithLogs).toBe(1);
    expect(historical.mood?.loggedDays).toBe(1);
    expect(historical.mood?.dominantMood?.key).toBe("calm");
    expect(historical.mood?.frequencies).toEqual([{ key: "calm", label: "Calm", daysLogged: 1 }]);
    expect(historical.mood?.recentSequence).toEqual(["calm"]);

    expect(historical.symptoms?.loggedDays).toBe(1);
    expect(historical.symptoms?.frequent[0].key).toBe("headache");

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      todayMood: "calm",
      todaySymptoms: ["headache"],
      historical,
    });

    const prompt = formatContextForPrompt(context);
    expect(prompt).toContain(
      "Only 1 day of mood recorded. This is a single data point, NOT a recurring trend",
    );
    expect(prompt).toContain(
      "Only 1 day with symptoms recorded. This is a single data point, NOT a trend or recurring pattern",
    );
  });

  /* ── 3. Multiple Days with Repeated Mood ── */
  it("scenario 3: computes mood frequencies, percentages, dominant mood, and sequence correctly", () => {
    const records: DailyRecordInput[] = [
      { date: "2026-09-12", mood: "calm" },
      { date: "2026-09-13", mood: "calm" },
      { date: "2026-09-14", mood: "tender" },
      { date: "2026-09-15", mood: "calm" },
      { date: "2026-09-16", mood: "tender" },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.mood?.loggedDays).toBe(5);
    expect(historical.mood?.dominantMood?.key).toBe("calm");
    expect(historical.mood?.frequencies).toEqual([
      { key: "calm", label: "Calm", daysLogged: 3 },
      { key: "tender", label: "Tender", daysLogged: 2 },
    ]);
    expect(historical.mood?.recentSequence).toEqual(["calm", "calm", "tender", "calm", "tender"]);
  });

  /* ── 4. Repeated Symptoms & Frequency Sorting ── */
  it("scenario 4: sorts symptoms descending by frequency and separates recent from 30-day", () => {
    const records: DailyRecordInput[] = [
      // Within past 7 days (>= 2026-09-09)
      { date: "2026-09-16", symptoms: ["headache", "bloating"] },
      { date: "2026-09-15", symptoms: ["headache", "fatigue"] },
      { date: "2026-09-14", symptoms: ["headache"] },
      // Older than 7 days (< 2026-09-09)
      { date: "2026-09-02", symptoms: ["headache", "cramps"] },
      { date: "2026-09-01", symptoms: ["cramps"] },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.symptoms?.loggedDays).toBe(5);
    const frequent = historical.symptoms?.frequent ?? [];
    expect(frequent[0].key).toBe("headache");
    expect(frequent[0].daysLogged).toBe(4);
    expect(frequent[0].category).toBe("physical");

    expect(frequent[1].key).toBe("cramps");
    expect(frequent[1].daysLogged).toBe(2);

    // Recent symptoms (past 7 days only)
    const recent = historical.symptoms?.recentSymptoms ?? [];
    expect(recent).toContain("headache");
    expect(recent).toContain("bloating");
    expect(recent).toContain("fatigue");
    expect(recent).not.toContain("cramps"); // cramps was only logged > 7 days ago
  });

  /* ── 5. Hydration Averages and Streak ── */
  it("scenario 5: computes 30-day average, 7-day average, and consecutive streak accurately over logged days", () => {
    const records: DailyRecordInput[] = [
      { date: "2026-09-16", waterGlasses: 8 },
      { date: "2026-09-15", waterGlasses: 6 },
      { date: "2026-09-14", waterGlasses: 7 },
      { date: "2026-09-13", waterGlasses: 5 },
      { date: "2026-09-10", waterGlasses: 4 }, // break in streak on 09-12 & 09-11
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.hydration?.loggedDays).toBe(5);
    expect(historical.hydration?.recentLoggedDays).toBe(5);
    // 30-day average: (8 + 6 + 7 + 5 + 4) / 5 = 6.0
    expect(historical.hydration?.averageGlasses).toBe(6);
    // Past 7-day average over logged days: (8 + 6 + 7 + 5 + 4) / 5 = 6.0 (NOT 30 / 7 = 4.3!)
    expect(historical.hydration?.recentAverageGlasses).toBe(6);
    // Consecutive streak counting back from 16: 16 (8), 15 (6), 14 (7), 13 (5), then 12 is 0 -> streak = 4
    expect(historical.hydration?.streak).toBe(4);
  });

  /* ── 5a. Single Logged Day in Past 7 Days ── */
  it("scenario 5a: handles 1 logged day with 6 glasses without dividing across 7 calendar days", () => {
    const records: DailyRecordInput[] = [{ date: "2026-09-16", waterGlasses: 6 }];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.hydration?.loggedDays).toBe(1);
    expect(historical.hydration?.recentLoggedDays).toBe(1);
    expect(historical.hydration?.averageGlasses).toBe(6);
    // Past 7-day average MUST be 6.0 across the 1 logged day, NOT 6 / 7 = 0.9!
    expect(historical.hydration?.recentAverageGlasses).toBe(6);
    expect(historical.hydration?.streak).toBe(1);

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const prompt = formatContextForPrompt(context);
    expect(prompt).toContain("1 day logged with 6 glasses");
    expect(prompt).toContain("Unlogged days are unrecorded, NOT zero glasses");
    expect(prompt).not.toContain("0.9 glasses");
  });

  /* ── 5b. 3 Logged Days with Values ── */
  it("scenario 5b: computes 7-day average over actual logged days when 3 days have values", () => {
    const records: DailyRecordInput[] = [
      { date: "2026-09-16", waterGlasses: 6 },
      { date: "2026-09-14", waterGlasses: 8 },
      { date: "2026-09-12", waterGlasses: 4 },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.hydration?.loggedDays).toBe(3);
    expect(historical.hydration?.recentLoggedDays).toBe(3);
    // (6 + 8 + 4) / 3 = 6.0 (NOT 18 / 7 = 2.6!)
    expect(historical.hydration?.recentAverageGlasses).toBe(6);

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const prompt = formatContextForPrompt(context);
    expect(prompt).toContain("Past 7-day average: 6 glasses/day across the 3 days actually logged");
    expect(prompt).toContain("Unlogged days are unrecorded, NOT zero glasses");
  });

  /* ── 5c. Unlogged Days Mixed with Logged Days Across 30 Days ── */
  it("scenario 5c: never treats unlogged days as zero consumption in multi-week averages", () => {
    const records: DailyRecordInput[] = [
      { date: "2026-09-16", waterGlasses: 8 },
      { date: "2026-09-10", waterGlasses: 6 },
      { date: "2026-09-01", waterGlasses: 7 },
      { date: "2026-08-25", waterGlasses: 5 },
      // remaining 26 days are unlogged
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.hydration?.loggedDays).toBe(4);
    // Average across the 4 logged days: (8 + 6 + 7 + 5) / 4 = 26 / 4 = 6.5 (NOT 26 / 30 = 0.9!)
    expect(historical.hydration?.averageGlasses).toBe(6.5);
  });

  /* ── 5d. Explicitly Logged 0 Glasses vs Unlogged Days ── */
  it("scenario 5d: distinguishes explicitly logged 0 glasses from unlogged days", () => {
    const records: DailyRecordInput[] = [
      { date: "2026-09-16", waterGlasses: 6 },
      { date: "2026-09-15", waterGlasses: 0 }, // explicitly logged 0
      // other 5 days in past 7 days are unlogged (null/undefined)
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    // 2 days were logged: 1 with 6 glasses, 1 with 0 glasses
    expect(historical.hydration?.loggedDays).toBe(2);
    expect(historical.hydration?.recentLoggedDays).toBe(2);
    // Average across the 2 logged days: (6 + 0) / 2 = 3.0 (NOT (6 + 0) / 7 = 0.9!)
    expect(historical.hydration?.recentAverageGlasses).toBe(3);
    // Streak: 2026-09-16 has 6 (> 0), but 2026-09-15 is 0 (<= 0) -> streak breaks at 1
    expect(historical.hydration?.streak).toBe(1);
    // The day with 0 glasses is counted as an actual logged check-in
    expect(historical.totalDaysWithLogs).toBe(2);
  });

  /* ── 6. Restful-Day Count Without Journal Text ── */
  it("scenario 6: determines restful days strictly using daily log criteria without accessing journal text", () => {
    const records: DailyRecordInput[] = [
      // Day 1: Calm mood + 6 glasses water = 2 criteria -> RESTFUL
      { date: "2026-09-16", mood: "calm", waterGlasses: 6 },
      // Day 2: Tender mood + gentle movement (symptom) + 7 glasses = 3 criteria -> RESTFUL
      { date: "2026-09-15", mood: "tender", symptoms: ["gentle movement"], waterGlasses: 7 },
      // Day 3: Anxious mood + 2 glasses water = 0 criteria -> NOT restful
      { date: "2026-09-14", mood: "anxious", waterGlasses: 2 },
      // Day 4: 8 glasses water alone = 1 criterion (< 2) -> NOT restful
      { date: "2026-09-13", waterGlasses: 8 },
      // Day 5: Restful sleep + warm bath (2 gentle wellness) = 1 criterion (wellness present) -> NOT restful (needs 2 distinct categories)
      { date: "2026-09-12", symptoms: ["restful sleep", "warm bath"] },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.wellness?.restfulDaysCount).toBe(2);
    expect(historical.wellness?.frequentActivities).toContain("Gentle movement");
    expect(historical.wellness?.frequentActivities).toContain("Restful sleep");
  });

  /* ── 7. Sparse / Missing Data ── */
  it("scenario 7: handles sparse data gracefully without synthesizing artificial dates", () => {
    const sparseRecords: DailyRecordInput[] = [
      { date: "2026-09-02", mood: "energetic", waterGlasses: 5 },
      { date: "2026-09-15", mood: "fatigued", symptoms: ["cramps"] },
    ];

    const historical = deriveHistoricalContext(sparseRecords, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(historical.totalDaysWithLogs).toBe(2);
    expect(historical.periodDays).toBe(30);

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const prompt = formatContextForPrompt(context);
    expect(prompt).toContain("Sparse logging notice: User has logged 2 of the past 30 days");
    expect(prompt).toContain("Acknowledge data limits naturally if asked");
  });

  /* ── 8. Absolute Journal Privacy ── */
  it("scenario 8: guarantees zero journal text or private notes ever enter historical context or prompt", () => {
    const records: DailyRecordInput[] = [
      {
        date: "2026-09-16",
        mood: "calm",
        symptoms: ["headache"],
        waterGlasses: 6,
      },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const serializedContext = JSON.stringify(context);
    expect(serializedContext).not.toContain("journal");
    expect(serializedContext).not.toContain("entry");
    expect(serializedContext).not.toContain("notes");

    const prompt = buildBloomSystemPrompt(context);
    expect(prompt).toContain("Journal entries in Bloom Within are strictly private");
    expect(prompt).not.toContain("secret");
    expect(prompt).not.toContain("diary");
  });

  /* ── 9. Absolute Identity Privacy ── */
  it("scenario 9: excludes UUIDs, emails, auth tokens, passwords, and DOB from historical context", () => {
    const historical = deriveHistoricalContext([], {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const json = JSON.stringify(context);
    expect(json).not.toContain("user_id");
    expect(json).not.toContain("password");
    expect(json).not.toContain("token");
    expect(json).not.toContain("email");
    expect(json).not.toContain("birth");
  });

  /* ── 10. Deterministic Output ── */
  it("scenario 10: guarantees identical derivation and prompt generation across repeated runs", () => {
    const records: DailyRecordInput[] = [
      { date: "2026-09-14", mood: "calm", symptoms: ["headache"], waterGlasses: 5 },
      { date: "2026-09-15", mood: "tender", symptoms: ["bloating"], waterGlasses: 7 },
    ];

    const hist1 = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });
    const hist2 = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    expect(JSON.stringify(hist1)).toBe(JSON.stringify(hist2));

    const ctx1 = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical: hist1,
    });
    const ctx2 = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical: hist2,
    });

    const p1 = formatContextForPrompt(ctx1);
    const p2 = formatContextForPrompt(ctx2);

    expect(p1).toBe(p2);
  });

  /* ── 11. Relevant-Context Selection (Focused Topic) ── */
  it("scenario 11: isolates specific symptom in historical context when user asks about that symptom", () => {
    const plan = analyzeRelevance("I've had a headache so often this week, is that normal?", []);

    expect(plan.includeHistoricalSymptoms).toBe(true);
    expect(plan.specificSymptomFilter).toContain("headache");

    const records: DailyRecordInput[] = [
      { date: "2026-09-16", symptoms: ["headache", "bloating"] },
      { date: "2026-09-15", symptoms: ["headache", "fatigue"] },
      { date: "2026-09-14", symptoms: ["headache", "cramps"] },
      { date: "2026-09-10", symptoms: ["bloating", "nausea"] },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const prompt = formatContextForPrompt(context, plan);

    // Should include headache count
    expect(prompt).toContain("Recent Headache Pattern: Logged on 3 of 4 recorded days");
    // Should NOT dump unrelated bloating, fatigue, cramps, nausea tables when user specifically asked about headache
    expect(prompt).not.toContain("Nausea");
  });

  /* ── 12. Irrelevant-Context Exclusion ── */
  it("scenario 12: excludes historical symptom and hydration context when user asks about cycle only", () => {
    const plan = analyzeRelevance("What phase of my cycle is this?", []);

    expect(plan.includeCycle).toBe(true);
    expect(plan.includeHistoricalSymptoms).toBe(false);
    expect(plan.includeHistoricalHydration).toBe(false);
    expect(plan.includeHistoricalWellness).toBe(false);

    const records: DailyRecordInput[] = [
      { date: "2026-09-16", symptoms: ["headache"], waterGlasses: 8 },
      { date: "2026-09-15", symptoms: ["cramps"], waterGlasses: 7 },
    ];

    const historical = deriveHistoricalContext(records, {
      periodDays: 30,
      today: referenceToday,
      profile: sampleProfile,
    });

    const context = buildCompanionContext({
      profile: sampleProfile,
      todayDate: referenceToday,
      historical,
    });

    const prompt = formatContextForPrompt(context, plan);

    expect(prompt).toContain("Cycle: Day 16");
    expect(prompt).not.toContain("Recent Symptoms");
    expect(prompt).not.toContain("Recent Hydration");
  });

  /* ── 13. Server-Over-Client Merge Precedence ── */
  it("scenario 13: enforces strict server precedence for past dates and allows client only for today's unsynced state", () => {
    // Server has authoritative records for historical dates
    const serverRecords: DailyRecordInput[] = [
      {
        date: "2026-09-10",
        mood: "reflective",
        symptoms: ["headache"],
        waterGlasses: 7,
      },
      {
        date: "2026-09-15",
        mood: "calm",
        symptoms: ["fatigue"],
        waterGlasses: 6,
      },
    ];

    // Client provides today's unsynced check-in
    const clientCheckIn = {
      todayMood: "joyful",
      todaySymptoms: ["light energy"],
      todayWaterGlasses: 8,
      onPeriod: false,
    };

    const merged = mergeDailyRecords({
      serverRecords,
      clientCheckIn,
      todayISO,
    });

    // 1. Historical dates match server exactly
    const day10 = merged.find((r) => r.date === "2026-09-10");
    expect(day10).toBeDefined();
    expect(day10?.mood).toBe("reflective");
    expect(day10?.waterGlasses).toBe(7);

    const day15 = merged.find((r) => r.date === "2026-09-15");
    expect(day15).toBeDefined();
    expect(day15?.mood).toBe("calm");

    // 2. Today's date bridges client's unsynced check-in
    const dayToday = merged.find((r) => r.date === todayISO);
    expect(dayToday).toBeDefined();
    expect(dayToday?.mood).toBe("joyful");
    expect(dayToday?.symptoms).toEqual(["light energy"]);
    expect(dayToday?.waterGlasses).toBe(8);

    // 3. Past dates cannot be fabricated by client
    expect(merged.length).toBe(3); // 2 server + 1 today client bridge
  });

  /* ── 14. Authoritative Nourish Server-Over-Client Merge Precedence ── */
  describe("scenario 14: authoritative Nourish server merge precedence & safe fallback", () => {
    it("enforces strict server preference precedence over client claims", () => {
      const serverPreferences = {
        dietaryPreference: "vegan",
        cuisines: ["asian"],
        cookingTime: "quick",
        wellnessGoal: "balanced_eating",
        allergies: ["peanuts"],
        avoidedFoods: ["refined sugar"],
        likedFoods: ["tofu"],
      };

      const clientNourish = {
        preferencesConfigured: true,
        dietaryPreference: "pescatarian", // Untrusted client override attempt
        cuisines: ["continental"],
        cookingTime: "any",
        wellnessGoal: "more_energy",
        todayPlan: null,
        swapCountToday: 0,
      };

      const merged = mergeNourishContext({
        serverPreferences,
        serverPlan: null,
        clientNourish,
      });

      expect(merged).not.toBeNull();
      // Server values MUST prevail
      expect(merged?.preferences?.dietaryPreference).toBe("vegan");
      expect(merged?.preferences?.cuisines).toEqual(["asian"]);
      expect(merged?.preferences?.cookingTime).toBe("quick");
      expect(merged?.preferences?.wellnessGoal).toBe("balanced_eating");
      expect(merged?.preferencesConfigured).toBe(true);
      // Allergies must NOT be exposed in merged preferences
      expect((merged?.preferences as any)?.allergies).toBeUndefined();
    });

    it("falls back to client preferences when server preferences are absent (offline / newly created)", () => {
      const clientNourish = {
        preferencesConfigured: true,
        dietaryPreference: "vegetarian",
        cuisines: ["south_indian"],
        cookingTime: "quick",
        wellnessGoal: "more_energy",
        todayPlan: null,
        swapCountToday: 0,
      };

      const merged = mergeNourishContext({
        serverPreferences: null,
        serverPlan: null,
        clientNourish,
      });

      expect(merged).not.toBeNull();
      expect(merged?.preferences?.dietaryPreference).toBe("vegetarian");
      expect(merged?.preferences?.cuisines).toEqual(["south_indian"]);
      expect(merged?.preferencesConfigured).toBe(true);
    });

    it("enforces server plan precedence when server record exists and falls back to client plan when absent", () => {
      const serverPlan = {
        breakfast: { name: "Server Quinoa Porridge", calories: 350 },
        lunch: null,
        snack: null,
        dinner: null,
        swaps: [{ id: "swap-1" }],
      };

      const clientNourish = {
        preferencesConfigured: true,
        dietaryPreference: "vegan",
        todayPlan: {
          breakfast: { name: "Client Avocado Toast", calories: 300 },
        },
        swapCountToday: 0,
      };

      // When serverPlan is present
      const mergedWithServerPlan = mergeNourishContext({
        serverPreferences: null,
        serverPlan,
        clientNourish,
      });

      expect((mergedWithServerPlan?.todayPlan?.breakfast as any)?.name).toBe("Server Quinoa Porridge");
      expect(mergedWithServerPlan?.swapCountToday).toBe(1);

      // When serverPlan is absent (offline / unsynced today's plan)
      const mergedFallback = mergeNourishContext({
        serverPreferences: null,
        serverPlan: null,
        clientNourish,
      });

      expect((mergedFallback?.todayPlan?.breakfast as any)?.name).toBe("Client Avocado Toast");
      expect(mergedFallback?.swapCountToday).toBe(0);
    });

    it("treats allergy presence on server as preferencesConfigured = true while keeping allergies isolated", () => {
      const serverPreferences = {
        dietaryPreference: null,
        cuisines: [],
        cookingTime: null,
        wellnessGoal: null,
        allergies: ["tree nuts", "shellfish"], // Only allergies configured
        avoidedFoods: [],
        likedFoods: [],
      };

      const merged = mergeNourishContext({
        serverPreferences,
        serverPlan: null,
        clientNourish: null,
      });

      expect(merged?.preferencesConfigured).toBe(true);
      expect((merged?.preferences as any)?.allergies).toBeUndefined();
    });

    it("returns null cleanly for completely empty accounts without crashing", () => {
      const merged = mergeNourishContext({
        serverPreferences: null,
        serverPlan: null,
        clientNourish: null,
      });

      expect(merged).toBeNull();
    });
  });
});
