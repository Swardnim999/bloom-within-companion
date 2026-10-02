import React from "react";
import {
  Play,
  Sparkles,
  ChevronRight,
  Flower2,
  Heart,
  Moon,
  Wind,
  Sun,
  Dumbbell,
} from "lucide-react";
import { type Activity, type MoveRecommendationContext, recommendActivities } from "@/lib/move";
import { CompanionEntryButton } from "@/components/companion-entry-button";
import { MoveMedia } from "./MoveMedia";

export type FeelingOptionKey = "cramps" | "low_energy" | "bloating" | "feeling_good";

export interface FeelingOption {
  key: FeelingOptionKey;
  label: string;
  emoji: string;
}

export const FEELING_OPTIONS: readonly FeelingOption[] = [
  { key: "cramps", emoji: "😣", label: "Cramps" },
  { key: "low_energy", emoji: "😴", label: "Low energy" },
  { key: "bloating", emoji: "🌿", label: "Bloating" },
  { key: "feeling_good", emoji: "✨", label: "Feeling good" },
] as const;

export interface CategoryCardDef {
  key: string;
  title: string;
  description: string;
  icon: string;
  filterFn: (activity: Activity) => boolean;
}

export interface CategoryGroupDef {
  groupTitle: string;
  icon: string;
  items: readonly CategoryCardDef[];
}

export const MOVE_CATEGORY_GROUPS: readonly CategoryGroupDef[] = [
  {
    groupTitle: "For Your Cycle",
    icon: "🌸",
    items: [
      {
        key: "period_relief",
        title: "Period Relief",
        description: "Soft shapes and soothing poses to ease cramps and pelvic tension.",
        icon: "🌸",
        filterFn: (a) =>
          a.category === "period_supportive" ||
          a.goals.includes("ease_discomfort") ||
          a.cycleContexts.includes("menstrual"),
      },
      {
        key: "cycle_movement",
        title: "Cycle Movement",
        description: "Gentle rhythmic movement tuned to your body's natural pace.",
        icon: "🌊",
        filterFn: (a) =>
          a.category === "gentle_movement" || a.type === "flow" || a.cycleContexts.includes("any"),
      },
      {
        key: "cycle_gentle_yoga",
        title: "Gentle Yoga",
        description: "Unrushed grounding postures for peaceful breath and release.",
        icon: "🧘‍♀️",
        filterFn: (a) =>
          a.category === "yoga" && (a.intensity === "gentle" || a.difficulty === "beginner"),
      },
      {
        key: "cycle_stretch",
        title: "Stretch",
        description: "Spacious stretches to open the hips, chest, and ribcage.",
        icon: "✨",
        filterFn: (a) => a.category === "stretching" || a.type === "stretch",
      },
    ],
  },
  {
    groupTitle: "Explore Workouts",
    icon: "🏋️",
    items: [
      {
        key: "workout_full_body",
        title: "Full Body",
        description: "Full-body flows and joint-awakening mobility routines.",
        icon: "🌟",
        filterFn: (a) =>
          a.id === "move-morning-mobility-flow" ||
          a.id === "move-classical-sun-flow-slow" ||
          a.id === "move-supported-bird-dog" ||
          a.category === "gentle_movement",
      },
      {
        key: "workout_strength",
        title: "Strength",
        description: "Low-impact bodyweight foundations to build functional stability.",
        icon: "💪",
        filterFn: (a) => a.category === "strength",
      },
      {
        key: "workout_core",
        title: "Core",
        description: "Gentle trunk balance and pelvic clock engagements.",
        icon: "🎯",
        filterFn: (a) =>
          a.id === "move-supported-bird-dog" ||
          a.id === "move-pelvic-clock-tilts" ||
          a.id === "move-supine-glute-bridges",
      },
      {
        key: "workout_arms",
        title: "Arms",
        description: "Supportive wall pushes and shoulder unwinding stretches.",
        icon: "🕊️",
        filterFn: (a) =>
          a.id === "move-wall-pushups" ||
          a.id === "move-neck-shoulder-unwind" ||
          a.id === "move-chair-gentle-reset",
      },
      {
        key: "workout_legs",
        title: "Legs",
        description: "Accessible chair squats, bridges, and ankle calf mobility.",
        icon: "👣",
        filterFn: (a) =>
          a.id === "move-chair-sit-to-stand" ||
          a.id === "move-supine-glute-bridges" ||
          a.id === "move-low-lunge-hip-opener" ||
          a.id === "move-ankle-calf-mobility",
      },
    ],
  },
  {
    groupTitle: "Yoga & Mobility",
    icon: "🧘",
    items: [
      {
        key: "yoga_gentle",
        title: "Gentle Yoga",
        description: "Mindful postures linking breath with slow, nurturing shapes.",
        icon: "🧘",
        filterFn: (a) => a.category === "yoga",
      },
      {
        key: "yoga_mobility",
        title: "Mobility",
        description: "Spinal waves, ankle rotations, and gentle joint resets.",
        icon: "🌿",
        filterFn: (a) => a.category === "mobility" || a.goals.includes("build_mobility"),
      },
      {
        key: "yoga_relaxation",
        title: "Relaxation",
        description: "Quiet restorative shapes to soothe the nervous system.",
        icon: "🌙",
        filterFn: (a) => a.goals.includes("calm_mind") || a.goals.includes("restful_recovery"),
      },
    ],
  },
] as const;

export interface MoveHomeProps {
  context: MoveRecommendationContext;
  selectedFeeling: FeelingOptionKey | null;
  onToggleFeeling: (key: FeelingOptionKey) => void;
  onSelectActivity: (activity: Activity) => void;
  onStartFlow: (activity: Activity) => void;
  onSelectCategory: (category: CategoryCardDef) => void;
}

export function MoveHome({
  context,
  selectedFeeling,
  onToggleFeeling,
  onSelectActivity,
  onStartFlow,
  onSelectCategory,
}: MoveHomeProps) {
  // Obtain top recommendations using pure Move & Flow engine
  const recommendations = recommendActivities(context, undefined, 3);
  const topRecommended = recommendations.length > 0 ? recommendations[0] : null;

  return (
    <div className="relative min-h-screen pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))]">
      {/* Decorative ambient glows */}
      <div className="pointer-events-none absolute -top-24 -left-20 h-72 w-72 rounded-full bg-blush/40 blur-3xl" />
      <div className="pointer-events-none absolute top-48 -right-20 h-64 w-64 rounded-full bg-lavender/40 blur-3xl" />
      <div className="pointer-events-none absolute bottom-48 left-1/2 -translate-x-1/2 h-72 w-72 rounded-full bg-peach/30 blur-3xl" />

      <main className="relative mx-auto max-w-md px-5 pt-8">
        {/* Header */}
        <header className="mb-7">
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xl" role="img" aria-label="flower">
                🌸
              </span>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
                Move & Flow
              </h1>
            </div>
            <CompanionEntryButton />
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            &ldquo;Move with your body, not against it.&rdquo;
          </p>
        </header>

        {/* Feeling Check-in */}
        <section className="mb-8" aria-labelledby="feeling-check-in-title">
          <h2
            id="feeling-check-in-title"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3"
          >
            How are you feeling today?
          </h2>

          <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
            {FEELING_OPTIONS.map(({ key, emoji, label }) => {
              const isSelected = selectedFeeling === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggleFeeling(key)}
                  aria-pressed={isSelected}
                  className={`flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-all shadow-sm ${
                    isSelected
                      ? "border-primary bg-primary/10 text-primary shadow-soft"
                      : "border-border/60 bg-card/70 text-foreground hover:bg-card hover:border-border"
                  }`}
                >
                  <span className="text-base" role="img" aria-hidden="true">
                    {emoji}
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Recommended for You */}
        <section className="mb-9" aria-labelledby="recommended-section-title">
          <div className="flex items-center justify-between mb-3">
            <h2
              id="recommended-section-title"
              className="text-base font-semibold text-foreground tracking-tight flex items-center gap-1.5"
            >
              <span>✨</span>
              <span>Recommended for you</span>
            </h2>

            {topRecommended && (
              <span className="text-xs text-muted-foreground">
                {Math.round(topRecommended.activity.durationSeconds / 60)} min
              </span>
            )}
          </div>

          {topRecommended ? (
            <div className="overflow-hidden rounded-3xl border border-border/70 bg-card p-4 shadow-soft transition-all duration-300 hover:shadow-float">
              {/* Media placeholder */}
              <div
                className="cursor-pointer"
                onClick={() => onSelectActivity(topRecommended.activity)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectActivity(topRecommended.activity);
                  }
                }}
                aria-label={`View ${topRecommended.activity.name}`}
              >
                <MoveMedia
                  title={topRecommended.activity.name}
                  category={topRecommended.activity.category}
                  durationMinutes={Math.round(topRecommended.activity.durationSeconds / 60)}
                  aspectRatio="video"
                  showPlayIcon
                />
              </div>

              {/* Title & Metadata */}
              <div className="pt-3.5">
                <div className="flex items-start justify-between gap-2">
                  <h3
                    onClick={() => onSelectActivity(topRecommended.activity)}
                    className="font-semibold text-foreground hover:text-primary transition-colors cursor-pointer text-base sm:text-lg"
                  >
                    {topRecommended.activity.name}
                  </h3>
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary capitalize shrink-0 mt-0.5">
                    {topRecommended.activity.difficulty}
                  </span>
                </div>

                <p className="mt-1 text-xs sm:text-sm text-muted-foreground line-clamp-2 leading-relaxed">
                  {topRecommended.activity.description}
                </p>

                {/* Match reasons badges */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {topRecommended.matchReasons.map((reason, idx) => (
                    <span
                      key={idx}
                      className="rounded-full bg-secondary/30 px-2.5 py-0.5 text-[10px] font-medium text-secondary-foreground"
                    >
                      {reason}
                    </span>
                  ))}
                </div>

                {/* CTA actions */}
                <div className="mt-4 pt-3 border-t border-border/40 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectActivity(topRecommended.activity)}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground transition-colors p-1"
                  >
                    View details
                  </button>

                  <button
                    type="button"
                    onClick={() => onStartFlow(topRecommended.activity)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-hero text-primary-foreground px-4 py-2 text-xs font-medium shadow-soft hover:shadow-float active:scale-95 transition-all"
                    aria-label={`Start flow: ${topRecommended.activity.name}`}
                  >
                    <Play className="h-3 w-3 fill-primary-foreground" />
                    <span>Start Flow</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-border p-6 text-center bg-card/40">
              <p className="text-sm font-medium text-foreground">Take time to rest today 🌸</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Your body may benefit from stillness and restorative rest right now.
              </p>
            </div>
          )}
        </section>

        {/* Browse Categories */}
        <section aria-labelledby="browse-categories-title">
          <h2
            id="browse-categories-title"
            className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-4"
          >
            Explore Movement
          </h2>

          <div className="space-y-6">
            {MOVE_CATEGORY_GROUPS.map((group) => (
              <div key={group.groupTitle} className="space-y-2.5">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <span role="img" aria-hidden="true">
                    {group.icon}
                  </span>
                  <span>{group.groupTitle}</span>
                </h3>

                <div className="grid grid-cols-2 gap-2.5">
                  {group.items.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => onSelectCategory(cat)}
                      className="group flex flex-col justify-between rounded-2xl border border-border/60 bg-card p-3.5 text-left shadow-soft hover:border-primary/40 hover:shadow-float active:scale-[0.99] transition-all min-h-[92px]"
                      aria-label={`Explore category ${cat.title}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xl" role="img" aria-hidden="true">
                          {cat.icon}
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 group-hover:translate-x-0.5 group-hover:text-primary transition-all" />
                      </div>

                      <div className="mt-2">
                        <span className="block text-xs sm:text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                          {cat.title}
                        </span>
                        <span className="block text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                          {cat.description}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
