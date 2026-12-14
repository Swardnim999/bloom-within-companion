import { describe, it, expect, afterEach } from "bun:test";
import { setSystemTime } from "bun:test";
import {
  calendarDayDiff,
  currentPeriodStart,
  cycleDayFor,
  cycleInfoAt,
  fertileWindow,
  heroFor,
  kindFor,
  phaseLabel,
  type DayKind,
} from "./cycle";
import {
  derive,
  fromDateOnly,
  toDateOnly,
  type Profile,
} from "./profile-store";
import { buildCompanionContext } from "./companion/context";
import { deriveHistoricalContext } from "./companion/historical-context";

const makeProfile = (
  lastPeriod: Date,
  cycleLengthDays: number,
  periodLength = "4–5 days",
): Profile => ({
  name: "Maya",
  goals: ["Track my cycle"],
  lastPeriod,
  cycleLength: String(cycleLengthDays),
  periodLength,
});

describe("Batch A — Cycle Phase Classification, DST Arithmetic & Date Consistency", () => {
  afterEach(() => {
    setSystemTime();
  });

  describe("1. Shorter, Standard & Longer Cycle Phase Boundaries", () => {
    it("classifies a 22-day cycle cleanly: menstrual precedence (1-5), fertile (6-7), follicular (8), ovulation (9), fertile (10-11), luteal (12-22)", () => {
      const anchor = new Date(2026, 5, 1); // June 1, 2026
      setSystemTime(new Date(2026, 5, 1, 12, 0, 0));
      const derived = derive(makeProfile(anchor, 22), anchor);

      const expected: Array<[number, DayKind]> = [
        [0, "period"], // Day 1
        [4, "period"], // Day 5 (overlaps ovulationOffset - 4 = 4, menstrual takes precedence)
        [5, "fertile"], // Day 6 (ovulationOffset - 3)
        [6, "fertile"], // Day 7 (ovulationOffset - 2)
        [7, "follicular"], // Day 8 (pre-ovulation)
        [8, "ovulation"], // Day 9 (22 - 14 = 8)
        [9, "fertile"], // Day 10
        [10, "fertile"], // Day 11
        [11, "luteal"], // Day 12 (previously misclassified as follicular by pos <= 13)
        [13, "luteal"], // Day 14 (previously misclassified as follicular by pos <= 13)
        [21, "luteal"], // Day 22
        [22, "predicted"], // Next cycle Day 1
      ];

      for (const [offset, kind] of expected) {
        const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + offset);
        expect(kindFor(d, derived, anchor)).toBe(kind);
      }
    });

    it("classifies a 25-day cycle accurately around ovulation (offset 11, Day 12)", () => {
      const anchor = new Date(2026, 5, 1);
      const derived = derive(makeProfile(anchor, 25), anchor);

      expect(kindFor(new Date(2026, 5, 1), derived, anchor)).toBe("period"); // Day 1
      expect(kindFor(new Date(2026, 5, 6), derived, anchor)).toBe("follicular"); // Day 6 (offset 5)
      expect(kindFor(new Date(2026, 5, 8), derived, anchor)).toBe("fertile"); // Day 8 (offset 7)
      expect(kindFor(new Date(2026, 5, 11), derived, anchor)).toBe("follicular"); // Day 11 (offset 10 < 11)
      expect(kindFor(new Date(2026, 5, 12), derived, anchor)).toBe("ovulation"); // Day 12 (offset 11)
      expect(kindFor(new Date(2026, 5, 13), derived, anchor)).toBe("fertile"); // Day 13 (offset 12)
      expect(kindFor(new Date(2026, 5, 15), derived, anchor)).toBe("luteal"); // Day 15 (offset 14)
      expect(kindFor(new Date(2026, 5, 25), derived, anchor)).toBe("luteal"); // Day 25 (offset 24)
    });

    it("preserves 28-day cycle classifications identically across the entire cycle", () => {
      const anchor = new Date(2026, 5, 1);
      const derived = derive(makeProfile(anchor, 28), anchor);

      expect(kindFor(new Date(2026, 5, 1), derived, anchor)).toBe("period"); // offset 0
      expect(kindFor(new Date(2026, 5, 5), derived, anchor)).toBe("period"); // offset 4
      expect(kindFor(new Date(2026, 5, 6), derived, anchor)).toBe("follicular"); // offset 5
      expect(kindFor(new Date(2026, 5, 11), derived, anchor)).toBe("fertile"); // offset 10
      expect(kindFor(new Date(2026, 5, 14), derived, anchor)).toBe("follicular"); // offset 13
      expect(kindFor(new Date(2026, 5, 15), derived, anchor)).toBe("ovulation"); // offset 14
      expect(kindFor(new Date(2026, 5, 16), derived, anchor)).toBe("fertile"); // offset 15
      expect(kindFor(new Date(2026, 5, 18), derived, anchor)).toBe("luteal"); // offset 17
      expect(kindFor(new Date(2026, 5, 29), derived, anchor)).toBe("predicted"); // offset 28
    });

    it("classifies a 35-day cycle accurately: Days 6-17 & 21 remain follicular before ovulation on Day 22", () => {
      const anchor = new Date(2026, 5, 1);
      const derived = derive(makeProfile(anchor, 35), anchor);

      expect(kindFor(new Date(2026, 5, 5), derived, anchor)).toBe("period"); // Day 5 (offset 4)
      expect(kindFor(new Date(2026, 5, 15), derived, anchor)).toBe("follicular"); // Day 15 (offset 14, previously misclassified as luteal)
      expect(kindFor(new Date(2026, 5, 17), derived, anchor)).toBe("follicular"); // Day 17 (offset 16)
      expect(kindFor(new Date(2026, 5, 18), derived, anchor)).toBe("fertile"); // Day 18 (offset 17 = 21 - 4)
      expect(kindFor(new Date(2026, 5, 21), derived, anchor)).toBe("follicular"); // Day 21 (offset 20)
      expect(kindFor(new Date(2026, 5, 22), derived, anchor)).toBe("ovulation"); // Day 22 (offset 21)
      expect(kindFor(new Date(2026, 5, 23), derived, anchor)).toBe("fertile"); // Day 23 (offset 22)
      expect(kindFor(new Date(2026, 5, 25), derived, anchor)).toBe("luteal"); // Day 25 (offset 24)
      expect(kindFor(new Date(2026, 6, 6), derived, anchor)).toBe("predicted"); // Next cycle Day 1 (Jul 6)
    });

    it("aligns phaseLabel fallback with cycle length estimates", () => {
      expect(phaseLabel("none", null)).toBe("—");
      expect(phaseLabel("none", 16, 35)).toBe("Follicular phase");
      expect(phaseLabel("none", 13, 22)).toBe("Luteal phase");
    });
  });

  describe("2. DST-Safe Calendar-Day Arithmetic & Month/Year Boundaries", () => {
    it("calculates exact calendar days across spring-forward DST (March 2026) and fall-back DST (November 2026)", () => {
      // Spring-forward in US DST is March 8, 2026 (23-hour day)
      const march1 = new Date(2026, 2, 1);
      const march10 = new Date(2026, 2, 10);
      expect(calendarDayDiff(march10, march1)).toBe(9);
      expect(calendarDayDiff(march1, march10)).toBe(-9);

      const springProfile = makeProfile(march1, 28);
      const springDerived = derive(springProfile, march10);
      expect(springDerived.cycleDay).toBe(10);
      expect(cycleDayFor(march10, springDerived, march10)).toBe(10);
      expect(kindFor(new Date(2026, 2, 15), springDerived, march10)).toBe("ovulation"); // Day 15

      // Fall-back in US DST is November 1, 2026 (25-hour day)
      const oct25 = new Date(2026, 9, 25);
      const nov8 = new Date(2026, 10, 8);
      expect(calendarDayDiff(nov8, oct25)).toBe(14);
      expect(calendarDayDiff(oct25, nov8)).toBe(-14);

      const fallDerived = derive(makeProfile(oct25, 28), nov8);
      expect(fallDerived.cycleDay).toBe(15); // Ovulation day even across Oct->Nov & fall-back
      expect(kindFor(nov8, fallDerived, nov8)).toBe("ovulation");
    });

    it("handles year boundaries (Dec -> Jan) and leap years (Feb 29, 2028) cleanly", () => {
      const dec20 = new Date(2026, 11, 20);
      const jan4 = new Date(2027, 0, 4);
      expect(calendarDayDiff(jan4, dec20)).toBe(15);

      const yearDerived = derive(makeProfile(dec20, 28), jan4);
      expect(yearDerived.cycleDay).toBe(16);
      expect(kindFor(jan4, yearDerived, jan4)).toBe("fertile");
      expect(toDateOnly(yearDerived.nextPeriodDate)).toBe("2027-01-17");

      const leapStart = new Date(2028, 1, 20); // Feb 20, 2028 (leap year: Feb has 29 days)
      const mar19 = new Date(2028, 2, 19);
      expect(calendarDayDiff(mar19, leapStart)).toBe(28);
      const leapDerived = derive(makeProfile(leapStart, 28), mar19);
      expect(toDateOnly(leapDerived.nextPeriodDate)).toBe("2028-04-16");
      const fw = fertileWindow(leapDerived, mar19);
      expect(fw).not.toBeNull();
      expect(calendarDayDiff(fw!.end, fw!.start)).toBe(6);
    });
  });

  describe("3. Date-Only Parsing & Browser/Server Companion Consistency", () => {
    it("parses YYYY-MM-DD strictly as local calendar dates without UTC midnight drift", () => {
      const parsed = fromDateOnly("2026-03-01");
      expect(parsed).toBeDefined();
      expect(parsed?.getFullYear()).toBe(2026);
      expect(parsed?.getMonth()).toBe(2);
      expect(parsed?.getDate()).toBe(1);
      expect(toDateOnly(parsed)).toBe("2026-03-01");

      // Rejects nonexistent calendar dates
      expect(fromDateOnly("2026-02-30")).toBeUndefined();
      expect(fromDateOnly(null)).toBeUndefined();
    });

    it("aligns server Companion cycle calculation with user referenceDate when server timezone clock differs", () => {
      // Simulate server clock on Dec 13, 2026 while user's local clientDate is already Dec 14, 2026.
      setSystemTime(new Date(2026, 11, 13, 23, 30, 0));

      const serverProfile: Profile = {
        name: "Linnea",
        goals: ["Track my cycle"],
        lastPeriod: fromDateOnly("2026-12-01"),
        cycleLength: "28",
        periodLength: "4–5 days",
      };
      const userToday = new Date(2026, 11, 14, 12, 0, 0);

      // Browser calculation running on user's Dec 14 calendar day:
      const browserDerived = derive(serverProfile, userToday);
      const browserHero = heroFor(browserDerived, userToday);

      // Server Companion context invoked with todayDate = userToday (while system clock is Dec 13!):
      const companionCtx = buildCompanionContext({
        profile: serverProfile,
        todayDate: userToday,
      });

      const historicalCtx = deriveHistoricalContext([], {
        periodDays: 30,
        today: userToday,
        profile: serverProfile,
      });

      expect(browserDerived.cycleDay).toBe(14);
      expect(companionCtx.cycle.cycleDay).toBe(14);
      expect(companionCtx.cycle.phase).toBe(kindFor(userToday, browserDerived, userToday));
      expect(companionCtx.cycle.hero.title).toBe(browserHero.title);
      expect(companionCtx.cycle.daysToNextPeriod).toBe(browserDerived.daysToNextPeriod);
      expect(historicalCtx.cycle?.cycleDay).toBe(14);
      expect(currentPeriodStart(browserDerived, userToday)?.getDate()).toBe(1);

      const info = cycleInfoAt(new Date(2026, 11, 15, 18, 0, 0).getTime(), browserDerived, userToday);
      expect(info?.day).toBe(15);
      expect(info?.phase).toBe("Ovulation");
    });
  });

  describe("4. Retroactive Prediction Prevention & Estimate Hero Copy", () => {
    it("never paints past dates prior to the latest cycle anchor as predicted periods while keeping future predictions intact", () => {
      const dec26 = new Date(2026, 11, 26);
      const derived = derive(makeProfile(dec26, 25, "4–5 days"), dec26);

      // Past Dec 1-5 must NOT return "predicted" retroactively
      expect(kindFor(new Date(2026, 11, 1), derived, dec26)).toBe("none");
      expect(kindFor(new Date(2026, 11, 3), derived, dec26)).toBe("none");
      expect(kindFor(new Date(2026, 11, 5), derived, dec26)).toBe("none");
      // Current Dec 26-30 cycle window and future Jan 20 cycle still classify accurately
      expect(kindFor(new Date(2026, 11, 26), derived, dec26)).toBe("period");
      expect(kindFor(new Date(2026, 11, 30), derived, dec26)).toBe("period");
      expect(kindFor(new Date(2027, 0, 20), derived, dec26)).toBe("predicted");
    });

    it("communicates estimated framing in fertility and ovulation hero copy", () => {
      const anchor = new Date(2026, 11, 1);
      const ovDate = new Date(2026, 11, 12); // Day 12 of 25-day cycle
      const fertileDate = new Date(2026, 11, 10);

      const ovHero = heroFor(derive(makeProfile(anchor, 25), ovDate), ovDate);
      expect(ovHero.title.toLowerCase()).toContain("estimated");
      expect(ovHero.subtitle.toLowerCase()).toContain("estimated");

      const fertileHero = heroFor(derive(makeProfile(anchor, 25), fertileDate), fertileDate);
      expect(fertileHero.title.toLowerCase()).toContain("estimated");
      expect(fertileHero.subtitle.toLowerCase()).toContain("estimated");
    });
  });
});
