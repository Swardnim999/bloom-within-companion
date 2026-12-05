export type OnboardingStepKey =
  | "name"
  | "dob"
  | "lastPeriod"
  | "cycleLength"
  | "periodLength"
  | "goals";

export type OnboardingAnswers = {
  name: string;
  dob?: Date;
  lastPeriod?: Date;
  cycleLength?: string;
  periodLength?: string;
  goals: string[];
};

export const ONBOARDING_STEPS: readonly {
  key: OnboardingStepKey;
  eyebrow: string;
  title: string;
  subtitle?: string;
}[] = [
  {
    key: "name",
    eyebrow: "Hello",
    title: "What should we call you?",
    subtitle: "However feels most like you.",
  },
  {
    key: "dob",
    eyebrow: "About you",
    title: "When were you born?",
    subtitle: "So Bloom can grow with you.",
  },
  {
    key: "lastPeriod",
    eyebrow: "Your cycle",
    title: "When did your last period start?",
    subtitle: "An approximate date is perfectly okay.",
  },
  {
    key: "cycleLength",
    eyebrow: "Your cycle",
    title: "How long is your cycle usually?",
    subtitle: "From the first day to the next.",
  },
  {
    key: "periodLength",
    eyebrow: "Your cycle",
    title: "How many days does your period usually last?",
  },
  {
    key: "goals",
    eyebrow: "Your intentions",
    title: "What would you like Bloom Within to help you with?",
    subtitle: "Choose anything that resonates.",
  },
];

export function canContinueOnboardingStep(
  step: OnboardingStepKey,
  answers: OnboardingAnswers,
): boolean {
  switch (step) {
    case "name":
      return answers.name.trim().length > 0;
    case "dob":
      return !!answers.dob;
    case "lastPeriod":
      return !!answers.lastPeriod;
    case "cycleLength":
      return !!answers.cycleLength;
    case "periodLength":
      return !!answers.periodLength;
    case "goals":
      return answers.goals.length > 0;
  }
}

export function getNextOnboardingStepIndex(currentIndex: number): number | null {
  if (currentIndex >= ONBOARDING_STEPS.length - 1) return null;
  return Math.max(0, currentIndex + 1);
}

export function getPrevOnboardingStepIndex(currentIndex: number): number | null {
  if (currentIndex <= 0) return null;
  return Math.min(ONBOARDING_STEPS.length - 1, currentIndex - 1);
}
