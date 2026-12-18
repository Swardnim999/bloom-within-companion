import {
  canContinueOnboardingStep,
  ONBOARDING_STEPS,
  type OnboardingAnswers,
} from "@/lib/onboarding-steps";
import {
  fromDateOnly,
  toDateOnly,
  type HydrateProfileResult,
} from "@/lib/profile-store";

export const ONBOARDING_DRAFT_PREFIX = "bloom.onboarding.draft.";
export const ONBOARDING_DRAFT_ANON_KEY = `${ONBOARDING_DRAFT_PREFIX}anon.v1`;

export type OnboardingDraft = {
  stepIndex: number;
  answers: OnboardingAnswers;
};

type SerializedOnboardingDraft = {
  stepIndex: number;
  updatedAt: number;
  answers: {
    name?: unknown;
    dob?: unknown;
    lastPeriod?: unknown;
    cycleLength?: unknown;
    periodLength?: unknown;
    goals?: unknown;
  };
};

/**
 * Builds the localStorage key for an in-progress onboarding draft, scoped by userId when known.
 */
export function getOnboardingDraftKey(userId?: string | null): string {
  const clean = typeof userId === "string" ? userId.trim() : "";
  if (!clean || clean === "null" || clean === "undefined") {
    return ONBOARDING_DRAFT_ANON_KEY;
  }
  return `${ONBOARDING_DRAFT_PREFIX}${clean}.v1`;
}

function parseOptionalDateOnly(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  return fromDateOnly(value);
}

/**
 * Clamps the restored step index so a reloaded user resumes cleanly at their
 * latest reachable step without skipping incomplete required steps.
 */
export function clampReachableOnboardingStep(
  requestedIndex: number,
  answers: OnboardingAnswers,
): number {
  const maxIdx = ONBOARDING_STEPS.length - 1;
  const target = Math.max(0, Math.min(maxIdx, Math.trunc(requestedIndex)));
  let reachable = 0;
  while (reachable < target) {
    const step = ONBOARDING_STEPS[reachable];
    if (!step || !canContinueOnboardingStep(step.key, answers)) {
      break;
    }
    reachable += 1;
  }
  return reachable;
}

/**
 * Persists the current in-progress onboarding step and answers to localStorage.
 */
export function saveOnboardingDraft(
  userId: string | null | undefined,
  draft: OnboardingDraft,
): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  try {
    const payload: SerializedOnboardingDraft = {
      stepIndex: Math.max(0, Math.min(ONBOARDING_STEPS.length - 1, Math.trunc(draft.stepIndex))),
      updatedAt: Date.now(),
      answers: {
        name: draft.answers.name,
        dob: draft.answers.dob ? (toDateOnly(draft.answers.dob) ?? undefined) : undefined,
        lastPeriod: draft.answers.lastPeriod ? (toDateOnly(draft.answers.lastPeriod) ?? undefined) : undefined,
        cycleLength: draft.answers.cycleLength,
        periodLength: draft.answers.periodLength,
        goals: Array.isArray(draft.answers.goals) ? draft.answers.goals : [],
      },
    };
    window.localStorage.setItem(getOnboardingDraftKey(userId), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Restores a previously saved onboarding draft, falling back to anon draft only if userId key is absent
 * and migrating nothing cross-account.
 */
export function loadOnboardingDraft(userId?: string | null): OnboardingDraft | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const key = getOnboardingDraftKey(userId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SerializedOnboardingDraft> | null;
    if (!parsed || typeof parsed !== "object" || !parsed.answers || typeof parsed.answers !== "object") {
      return null;
    }
    const a = parsed.answers;
    const answers: OnboardingAnswers = {
      name: typeof a.name === "string" ? a.name : "",
      dob: parseOptionalDateOnly(a.dob),
      lastPeriod: parseOptionalDateOnly(a.lastPeriod),
      cycleLength: typeof a.cycleLength === "string" ? a.cycleLength : undefined,
      periodLength: typeof a.periodLength === "string" ? a.periodLength : undefined,
      goals: Array.isArray(a.goals) ? a.goals.filter((g): g is string => typeof g === "string") : [],
    };
    const rawIndex = typeof parsed.stepIndex === "number" && Number.isFinite(parsed.stepIndex) ? parsed.stepIndex : 0;
    return {
      stepIndex: clampReachableOnboardingStep(rawIndex, answers),
      answers,
    };
  } catch {
    return null;
  }
}

/**
 * Clears the onboarding draft for the given user (or anon fallback).
 */
export function clearOnboardingDraft(userId?: string | null): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getOnboardingDraftKey(userId));
    if (userId) {
      window.localStorage.removeItem(ONBOARDING_DRAFT_ANON_KEY);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Clears all onboarding drafts from localStorage (used during auth sign-out/user transitions).
 */
export function clearAllOnboardingDrafts(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(ONBOARDING_DRAFT_PREFIX)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

/**
 * Determines whether an authenticated visitor on /onboarding should proceed with
 * personalization or be redirected cleanly to /dashboard because they already finished onboarding.
 */
export function resolveAuthenticatedOnboardingEntry(params: {
  localOnboardingComplete: boolean;
  hydrationStatus?: HydrateProfileResult["status"] | "pending" | null;
  cloudOnboardingComplete?: boolean;
}): "redirect_dashboard" | "render_onboarding" {
  if (params.localOnboardingComplete) {
    return "redirect_dashboard";
  }
  if (params.hydrationStatus === "hydrated" && params.cloudOnboardingComplete === true) {
    return "redirect_dashboard";
  }
  return "render_onboarding";
}
