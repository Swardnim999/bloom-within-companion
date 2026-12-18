import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRouterMock } from "@/test/router-mock";
import { useQueryClientMock } from "@/test/query-mock";

useRouterMock();
useQueryClientMock();

const { Route: DashboardRoute } = await import("./dashboard");
const { Route: CycleRoute } = await import("./cycle");
const { MeScreen } = await import("./me");
const { Route: JournalRoute } = await import("./journal");
const { SettingsScreen } = await import("./settings");
import {
  ONBOARDING_STEPS,
  canContinueOnboardingStep,
  getNextOnboardingStepIndex,
  getPrevOnboardingStepIndex,
} from "@/lib/onboarding-steps";
const { Route: OnboardingRoute } = await import("./onboarding");

type RouteLike = {
  component?: React.ComponentType;
  options?: { component?: React.ComponentType };
};
const resolveRouteComponent = (route: unknown): React.ComponentType => {
  const r = route as RouteLike | undefined;
  const Comp = r?.component ?? r?.options?.component;
  if (!Comp) throw new Error("Unable to resolve route component");
  return Comp;
};

const HomeDashboard = resolveRouteComponent(DashboardRoute);
const CycleScreen = resolveRouteComponent(CycleRoute);
const JournalScreen = resolveRouteComponent(JournalRoute);
const OnboardingFlow = resolveRouteComponent(OnboardingRoute);

describe("Functional Polish & Placeholder Cleanup — SSR & Route Audits", () => {
  let origWindow: typeof globalThis.window;

  beforeEach(() => {
    origWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
        clear: () => {},
        key: () => null,
        length: 0,
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as typeof window;
  });

  afterEach(() => {
    globalThis.window = origWindow;
  });

  it("renders a functional Another affirmation refresh button on Home, Cycle, Me, and Journal", () => {
    for (const Comp of [HomeDashboard, CycleScreen, MeScreen, JournalScreen]) {
      const html = renderToStaticMarkup(React.createElement(Comp));
      expect(html).toContain('aria-label="Another affirmation"');
    }
  });

  it("links Cycle Gentle for Today cards to /nourish, /move, and /journal without hormonal claims", () => {
    const html = renderToStaticMarkup(React.createElement(CycleScreen));
    expect(html).toContain("Gentle for today");
    expect(html).toContain('href="/nourish"');
    expect(html).toContain('href="/move?activityId=');
    expect(html).toContain('href="/journal"');
    expect(html.toLowerCase()).not.toContain("hormonal peak");
    expect(html).not.toContain("candlelit stretch");
  });

  it("updates Journal Gentle insight copy to responsible editorial wording", () => {
    const html = renderToStaticMarkup(React.createElement(JournalScreen));
    expect(html).not.toContain("30%");
    expect(html).not.toContain("ovulation is a peak");
    expect(html).toContain("Putting feelings into words");
  });

  it("shows single functional Gentle reminders toggle while hiding removed notification sub-options", () => {
    const html = renderToStaticMarkup(React.createElement(SettingsScreen));
    // Single Gentle reminders preference is now implemented and present
    expect(html).toContain("Gentle reminders");
    // Unimplemented sub-options & placeholders remain absent
    expect(html).not.toContain("Calming notifications");
    expect(html).not.toContain("Quiet hours");
    expect(html).not.toContain("When to whisper");
    expect(html).not.toContain("Affirmation frequency");
    expect(html).not.toContain("Biometric unlock");
    expect(html.toLowerCase()).not.toContain("coming soon");

    // Functional settings remain present
    expect(html).toContain("Toggle theme");
    expect(html).toContain("Comfort mode");
    expect(html).toContain("Reduced motion");
    expect(html).toContain("Private mode");
    expect(html).toContain("Download my archive");
    expect(html).toContain("Delete Account");
  });

  it("removes the inactive reminders step from Onboarding while preserving step navigation and validation", () => {
    const keys = ONBOARDING_STEPS.map((s) => s.key);
    expect(keys).toEqual(["name", "dob", "lastPeriod", "cycleLength", "periodLength", "goals"]);
    expect(keys).not.toContain("reminders");

    // Step progression & back navigation across all 6 steps
    expect(getPrevOnboardingStepIndex(0)).toBeNull();
    expect(getNextOnboardingStepIndex(0)).toBe(1);
    expect(getPrevOnboardingStepIndex(5)).toBe(4);
    expect(getNextOnboardingStepIndex(5)).toBeNull();

    // Validation for each step
    expect(canContinueOnboardingStep("name", { name: "  ", goals: [] })).toBe(false);
    expect(canContinueOnboardingStep("name", { name: "Rose", goals: [] })).toBe(true);
    expect(canContinueOnboardingStep("goals", { name: "Rose", goals: [] })).toBe(false);
    expect(canContinueOnboardingStep("goals", { name: "Rose", goals: ["Track my cycle"] })).toBe(
      true,
    );

    const html = renderToStaticMarkup(React.createElement(OnboardingFlow));
    expect(html).toContain("What should we call you?");
    expect(html).not.toContain("Would you like gentle reminders?");
  });

  it("removes hardcoded placeholder habit values from Me initial render", () => {
    const html = renderToStaticMarkup(React.createElement(MeScreen));
    expect(html).not.toContain("9 check-ins");
    expect(html).not.toContain("current streak 4 days");
  });
});
