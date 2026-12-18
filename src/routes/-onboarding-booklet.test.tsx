import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MotionConfig } from "motion/react";
import { applyRouterMockOverrides, useRouterMock } from "@/test/router-mock";

useRouterMock({
  pathname: "/",
  search: {},
});

const { BookletIntroScreen } = await import("./index");
const { Route: WelcomeRoute } = await import("./welcome");
const { Route: OnboardingRoute, OnboardingFlow } = await import("./_authenticated/onboarding");

describe("Reimagined Onboarding Booklet & Flow SSR", () => {
  it("renders Chapter I booklet intro with authentic Bloom Within overview and non-medical framing", () => {
    applyRouterMockOverrides({ pathname: "/", search: {} });
    const html = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <BookletIntroScreen />
      </MotionConfig>,
    );

    expect(html).toContain("Chapter I");
    expect(html).toContain("Bloom Within");
    expect(html).toContain("Every phase of you deserves care.");
    expect(html).toContain("Skip");
    expect(html).toContain("Discover Bloom Within");
    expect(html).toContain("Sign in");
    expect(html).toContain("not medical advice");
    expect(html).not.toContain("Cycle · Mood · Journal · Move · Nourish · Companion");
  });

  it("renders Welcome screen with booklet replay option and account actions", () => {
    applyRouterMockOverrides({ pathname: "/welcome", search: {} });
    const WelcomeComp = WelcomeRoute.options.component as React.ComponentType;
    const html = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <WelcomeComp />
      </MotionConfig>,
    );

    expect(html).toContain("A softer place to");
    expect(html).toContain("Create account");
    expect(html).toContain("Sign in");
    expect(html).toContain("Read intro booklet");
    expect(html).toContain("not medical care");
  });

  it("preserves OnboardingRoute errorComponent and renders reduced-motion shell cleanly", () => {
    applyRouterMockOverrides({ pathname: "/onboarding", search: {} });
    expect(OnboardingRoute.options.errorComponent).toBeDefined();

    const html = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <OnboardingFlow />
      </MotionConfig>,
    );
    expect(html).toContain("What should we call you?");
    expect(html).toContain("Step 1 of 6");
    expect(html).toContain("Booklet");
  });
});
