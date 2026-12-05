import {
  buildMoveContext,
  recommendActivities,
  selectRecentCompletedActivityIdsForUser,
  type CompletedMoveSession,
} from "@/lib/move";
import type { DayKind } from "@/lib/cycle";
import type { DerivedProfile } from "@/lib/profile-store";

export type GentleCardRoute = "/nourish" | "/move" | "/journal";

export interface GentleGuidanceCard {
  key: "nourish" | "move" | "selfcare";
  title: string;
  body: string;
  tone: string;
  to?: GentleCardRoute;
  search?: { activityId: string };
}

export function getNourishGuidance(kind: DayKind, hasCycleData: boolean): GentleGuidanceCard {
  if (!hasCycleData || kind === "none") {
    return {
      key: "nourish",
      title: "Nourish with care",
      body: "Choose warm drinks and balanced, unhurried meals that feel supportive today.",
      tone: "from-blush/40 to-peach/30",
      to: "/nourish",
    };
  }
  switch (kind) {
    case "period":
      return {
        key: "nourish",
        title: "Nourish with warmth",
        body: "Warm herbal tea and comforting, iron-rich or soothing meals when you crave extra care.",
        tone: "from-blush/40 to-peach/30",
        to: "/nourish",
      };
    case "follicular":
      return {
        key: "nourish",
        title: "Light, fresh nourishment",
        body: "Crisp greens, bright fruit, and steady meals to pair nicely with unfolding energy.",
        tone: "from-blush/40 to-peach/30",
        to: "/nourish",
      };
    case "ovulation":
    case "fertile":
      return {
        key: "nourish",
        title: "Vibrant, grounding meals",
        body: "Colorful whole foods, hydrating produce, and steady protein to help you feel nourished.",
        tone: "from-blush/40 to-peach/30",
        to: "/nourish",
      };
    case "luteal":
    case "predicted":
      return {
        key: "nourish",
        title: "Steady, cozy nourishment",
        body: "Complex carbs, warm bowls, and gentle magnesium-rich bites to keep energy steady.",
        tone: "from-blush/40 to-peach/30",
        to: "/nourish",
      };
  }
}

export function getSelfCareGuidance(kind: DayKind, hasCycleData: boolean): GentleGuidanceCard {
  if (!hasCycleData || kind === "none") {
    return {
      key: "selfcare",
      title: "Pause for a quiet page",
      body: "Take a breath, notice how today feels, and leave a few honest lines for yourself.",
      tone: "from-peach/40 to-blush/30",
      to: "/journal",
    };
  }
  switch (kind) {
    case "period":
      return {
        key: "selfcare",
        title: "Soften your pace",
        body: "Light a candle, loosen expectations, and write down whatever feels present today.",
        tone: "from-peach/40 to-blush/30",
        to: "/journal",
      };
    case "follicular":
      return {
        key: "selfcare",
        title: "Capture what sparks curiosity",
        body: "Jot down an idea, a small wish, or one gentle thing you're looking forward to.",
        tone: "from-peach/40 to-blush/30",
        to: "/journal",
      };
    case "ovulation":
    case "fertile":
      return {
        key: "selfcare",
        title: "Check in with yourself",
        body: "Whether today feels lively or quiet, leave a few honest words on the page.",
        tone: "from-peach/40 to-blush/30",
        to: "/journal",
      };
    case "luteal":
    case "predicted":
      return {
        key: "selfcare",
        title: "Hold a little extra quiet",
        body: "Give yourself permission to say no softly and name whatever thoughts feel clear or heavy.",
        tone: "from-peach/40 to-blush/30",
        to: "/journal",
      };
  }
}

export function getMovementGuidance(params: {
  profile: DerivedProfile;
  symptoms: readonly string[];
  mood: string | null;
  completedSessions?: readonly CompletedMoveSession[];
  userId?: string | null;
}): GentleGuidanceCard {
  const recentActivityIds =
    params.completedSessions && params.userId
      ? selectRecentCompletedActivityIdsForUser(params.completedSessions, params.userId)
      : [];

  const moveContext = buildMoveContext({
    profile: params.profile,
    symptoms: params.symptoms,
    mood: params.mood,
    recentActivityIds,
  });

  const recommended = recommendActivities(moveContext, undefined, 1);
  if (recommended.length === 0) {
    return {
      key: "move",
      title: "Rest & stillness today",
      body: "Your body may appreciate gentle rest right now — listen to what feels safest.",
      tone: "from-lavender/40 to-secondary/30",
    };
  }

  const activity = recommended[0].activity;
  const minutes = Math.max(1, Math.round(activity.durationSeconds / 60));
  return {
    key: "move",
    title: activity.name,
    body: `${minutes} min · ${activity.description}`,
    tone: "from-lavender/40 to-secondary/30",
    to: "/move",
    search: { activityId: activity.id },
  };
}

export function buildGentleForTodayCards(params: {
  kind: DayKind;
  hasCycleData: boolean;
  profile: DerivedProfile;
  symptoms: readonly string[];
  mood: string | null;
  completedSessions?: readonly CompletedMoveSession[];
  userId?: string | null;
}): readonly [GentleGuidanceCard, GentleGuidanceCard, GentleGuidanceCard] {
  return [
    getNourishGuidance(params.kind, params.hasCycleData),
    getMovementGuidance({
      profile: params.profile,
      symptoms: params.symptoms,
      mood: params.mood,
      completedSessions: params.completedSessions,
      userId: params.userId,
    }),
    getSelfCareGuidance(params.kind, params.hasCycleData),
  ];
}
