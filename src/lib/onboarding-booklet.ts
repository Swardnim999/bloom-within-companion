export const BOOKLET_SEEN_KEY = "bloom-onboarded";

export type BookletChapterKey =
  | "cover"
  | "cycle"
  | "emotions"
  | "care"
  | "companion"
  | "begin";

export interface BookletChapter {
  key: BookletChapterKey;
  eyebrow: string;
  title: string;
  copy: string;
  ctaLabel: string;
  note?: string;
}

export const BOOKLET_CHAPTERS: readonly BookletChapter[] = [
  {
    key: "cover",
    eyebrow: "Chapter I · Welcome",
    title: "Every phase of you deserves care.",
    copy: "More than a period tracker. A little space to understand your body, care for your mind, and feel more connected to yourself.",
    ctaLabel: "Discover Bloom Within",
    note: "A supportive wellness space · not medical advice",
  },
  {
    key: "cycle",
    eyebrow: "Chapter II · Cycle & Body",
    title: "Understand your cycle, at your own pace.",
    copy: "Track your periods, notice symptoms, explore estimated cycle phases, and understand your body's unique patterns over time.",
    ctaLabel: "Continue",
    note: "Cycle phases are personal estimates, not medical predictions.",
  },
  {
    key: "emotions",
    eyebrow: "Chapter III · Emotions & Journal",
    title: "Every feeling has a place here.",
    copy: "Check in with your emotions, write whatever is on your mind, and discover patterns in how you feel. Some days, simply showing up for yourself is enough.",
    ctaLabel: "Continue",
  },
  {
    key: "care",
    eyebrow: "Chapter IV · Everyday Wellness",
    title: "Small acts of care, every day.",
    copy: "Find gentle movement, nourishing meal ideas, and little moments of self-care that fit into your day.",
    ctaLabel: "Continue",
  },
  {
    key: "companion",
    eyebrow: "Chapter V · Bloom Companion",
    title: "A little space to be heard.",
    copy: "Talk things through, reflect on your day, explore gentle wellness ideas, and log how you're feeling with your AI companion.",
    ctaLabel: "Continue",
    note: "Account-isolated · processed via external AI · export anytime · not medical care",
  },
  {
    key: "begin",
    eyebrow: "Chapter VI · Begin",
    title: "Let's make this space yours.",
    copy: "Tell us a little about yourself so Bloom Within can support your unique rhythm. There's no perfect way to begin.",
    ctaLabel: "Begin my journey",
  },
] as const;

export type BookletDestination =
  | "stay_on_booklet"
  | "redirect_welcome"
  | "redirect_dashboard"
  | "redirect_onboarding";

/**
 * Resolves where a visitor landing on `/` should go without trapping returning users
 * or forcing already-onboarded PWA users back through the intro booklet.
 */
export function resolveBookletEntryDestination(params: {
  tourParam?: string;
  sessionStatus: "authenticated" | "unauthenticated" | "offline";
  localOnboardingComplete: boolean;
  cloudOnboardingComplete?: boolean;
  hasSeenBooklet: boolean;
}): BookletDestination {
  if (params.tourParam === "1") {
    return "stay_on_booklet";
  }

  if (params.sessionStatus === "authenticated") {
    if (params.localOnboardingComplete || params.cloudOnboardingComplete === true) {
      return "redirect_dashboard";
    }
    if (params.cloudOnboardingComplete === false) {
      return "redirect_onboarding";
    }
    return "stay_on_booklet";
  }

  if (params.sessionStatus === "unauthenticated" && params.hasSeenBooklet) {
    return "redirect_welcome";
  }

  return "stay_on_booklet";
}

export function markBookletSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BOOKLET_SEEN_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function hasBookletBeenSeen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(BOOKLET_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}
