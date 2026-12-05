import { describe, it, expect } from "bun:test";
import { buildGentleForTodayCards, getMovementGuidance } from "./gentle-for-today";
import { getActivityById } from "./move";
import type { DerivedProfile } from "./profile-store";

const BASE_PROFILE: DerivedProfile = {
  name: "Aria",
  cycleLengthDays: 28,
  periodLengthDays: 5,
  cycleDay: 1,
  daysToNextPeriod: 27,
  nextPeriodDate: new Date(2026, 4, 29),
  goals: [],
  lastPeriod: new Date(2026, 4, 1),
  cycleLength: "28 days",
  periodLength: "5 days",
};

describe("Gentle for Today — Phase-aware guidance & real Move/Nourish/Journal links", () => {
  it("provides phase-aware nourishment without hormonal claims and links to /nourish", () => {
    const menstrual = buildGentleForTodayCards({
      kind: "period",
      hasCycleData: true,
      profile: BASE_PROFILE,
      symptoms: [],
      mood: "calm",
    });
    const ovulation = buildGentleForTodayCards({
      kind: "ovulation",
      hasCycleData: true,
      profile: BASE_PROFILE,
      symptoms: [],
      mood: "radiant",
    });
    const missing = buildGentleForTodayCards({
      kind: "none",
      hasCycleData: false,
      profile: { ...BASE_PROFILE, lastPeriod: undefined },
      symptoms: [],
      mood: null,
    });

    for (const set of [menstrual, ovulation, missing]) {
      const nourish = set[0];
      expect(nourish.to).toBe("/nourish");
      expect(nourish.body.toLowerCase()).not.toContain("hormonal");
      expect(nourish.body.toLowerCase()).not.toContain("cure");
    }
    expect(menstrual[0].title).not.toBe(ovulation[0].title);
    expect(missing[0].title).toBe("Nourish with care");
  });

  it("recommends a real eligible Move & Flow exercise with duration and links cleanly", () => {
    const card = getMovementGuidance({
      profile: { ...BASE_PROFILE, cycleDay: 2 },
      symptoms: ["cramps"],
      mood: "heavy",
    });

    expect(card.to).toBe("/move");
    expect(card.search?.activityId).toBeDefined();
    const activity = getActivityById(card.search!.activityId);
    expect(activity).toBeDefined();
    expect(card.title).toBe(activity!.name);
    const expectedMins = Math.max(1, Math.round(activity!.durationSeconds / 60));
    expect(card.body).toContain(`${expectedMins} min`);
  });

  it("shows an honest non-interactive fallback when no safe exercise recommendation exists", () => {
    // Combining severe bleeding / heavy discomfort / low energy triggers safety exclusions
    const card = getMovementGuidance({
      profile: { ...BASE_PROFILE, cycleDay: 1 },
      symptoms: ["severe pain", "heavy bleeding", "dizziness", "fever"],
      mood: "low",
    });

    // If catalog yields 0 eligible options under strict symptoms, fallback must have no /move link;
    // otherwise every returned recommendation must still resolve cleanly in the catalog.
    if (!card.to) {
      expect(card.title).toBe("Rest & stillness today");
      expect(card.search).toBeUndefined();
    } else {
      expect(getActivityById(card.search!.activityId)).toBeDefined();
    }
  });

  it("connects the self-care card to /journal without prescriptive mood claims", () => {
    const cards = buildGentleForTodayCards({
      kind: "luteal",
      hasCycleData: true,
      profile: BASE_PROFILE,
      symptoms: [],
      mood: null,
    });

    const selfCare = cards[2];
    expect(selfCare.to).toBe("/journal");
    expect(selfCare.body.toLowerCase()).not.toContain("you feel moody");
  });
});
