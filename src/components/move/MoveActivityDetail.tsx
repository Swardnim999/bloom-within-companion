import React from "react";
import {
  ChevronLeft,
  Play,
  ShieldAlert,
  CheckCircle2,
  Clock,
  Dumbbell,
  Sparkles,
} from "lucide-react";
import type { Activity } from "@/lib/move";
import { MoveMedia } from "./MoveMedia";

export interface MoveActivityDetailProps {
  activity: Activity;
  onBack: () => void;
  onStartFlow: (activity: Activity) => void;
}

export function MoveActivityDetail({ activity, onBack, onStartFlow }: MoveActivityDetailProps) {
  const durationMinutes = Math.round(activity.durationSeconds / 60);

  // Equipment label formatting
  const optionalSuffix =
    activity.optionalEquipment && activity.optionalEquipment.length > 0
      ? ` (optional ${activity.optionalEquipment.join(", ")} for comfort)`
      : "";

  const equipmentDescription =
    activity.alternativeEquipment && activity.alternativeEquipment.length > 0
      ? activity.alternativeEquipment.includes("none")
        ? "No equipment needed (optional chair can be used for seated variations)"
        : `Either ${activity.alternativeEquipment.join(" or ")} for support${optionalSuffix}`
      : activity.requiredEquipment && activity.requiredEquipment.length > 0
        ? activity.requiredEquipment.includes("none")
          ? `No equipment needed${optionalSuffix}`
          : `${activity.requiredEquipment.join(" and ")}${optionalSuffix}`
        : activity.equipment.includes("none")
          ? `No equipment needed${optionalSuffix}`
          : `${activity.equipment.join(", ")}${optionalSuffix}`;

  const hasChairAndNone =
    (activity.equipment.includes("chair") && activity.equipment.includes("none")) ||
    (activity.alternativeEquipment?.includes("chair") &&
      activity.alternativeEquipment?.includes("none"));

  const quickSpecsEquipment = hasChairAndNone
    ? "None (optional chair)"
    : activity.equipment[0] === "none"
      ? "None"
      : activity.equipment.join(", ");

  return (
    <div className="relative min-h-screen pb-[calc(13.5rem+env(safe-area-inset-bottom,0px))] animate-in fade-in duration-300">
      {/* Top navigation bar */}
      <header className="sticky top-0 z-30 border-b border-border/40 bg-background/80 backdrop-blur-md">
        <div className="mx-auto max-w-md px-5 py-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors p-1 rounded-full"
            aria-label="Back to activities"
          >
            <ChevronLeft className="h-5 w-5" />
            <span>Back</span>
          </button>

          <span className="text-xs font-medium text-muted-foreground capitalize">
            {activity.category.replace("_", " ")}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-md px-5 pt-4">
        {/* Hero Media */}
        <MoveMedia
          activity={activity}
          title={activity.name}
          category={activity.category}
          durationMinutes={durationMinutes}
          aspectRatio="video"
          className="shadow-float"
          showPlayIcon
        />

        {/* Title & Metadata */}
        <div className="mt-5">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary capitalize">
              {activity.intensity} intensity
            </span>
            <span className="rounded-full bg-secondary/30 px-2.5 py-0.5 text-xs font-medium text-secondary-foreground capitalize">
              {activity.difficulty}
            </span>
          </div>

          <h1 className="text-2xl font-semibold text-foreground tracking-tight">{activity.name}</h1>

          <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed">
            {activity.description}
          </p>
        </div>

        {/* Quick Specs Card */}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-border/60 bg-card/60 p-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Clock className="h-4 w-4 text-primary" />
              <span className="text-xs font-medium">Duration</span>
            </div>
            <p className="text-sm font-semibold text-foreground">{durationMinutes} minutes</p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-card/60 p-3.5 shadow-sm">
            <div className="flex items-center gap-2 text-muted-foreground mb-1">
              <Dumbbell className="h-4 w-4 text-primary" />
              <span className="text-xs font-medium">Equipment</span>
            </div>
            <p className="text-sm font-semibold text-foreground capitalize truncate">
              {quickSpecsEquipment}
            </p>
          </div>
        </div>

        {/* Equipment Details Card */}
        <div className="mt-3 rounded-2xl border border-border/50 bg-card/40 p-3.5 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground block mb-0.5">Props & Setup:</span>
          {equipmentDescription}
        </div>

        {/* What You'll Do */}
        <section className="mt-8">
          <h2 className="text-base font-semibold text-foreground tracking-tight mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <span>What you'll do</span>
          </h2>

          <ol className="space-y-3">
            {activity.instructions.map((step, idx) => (
              <li
                key={idx}
                className="flex items-start gap-3 rounded-2xl border border-border/50 bg-card/50 p-3.5 text-sm shadow-sm"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {idx + 1}
                </span>
                <span className="text-foreground/90 leading-relaxed text-xs sm:text-sm pt-0.5">
                  {step}
                </span>
              </li>
            ))}
          </ol>
        </section>

        {/* Safety & Comfort Notes */}
        {activity.safetyNotes && activity.safetyNotes.length > 0 && (
          <section className="mt-7">
            <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2 font-semibold text-foreground mb-2">
                <ShieldAlert className="h-4 w-4 text-primary" />
                <span>Comfort & Safety Guidance</span>
              </div>
              <ul className="space-y-1.5 list-disc pl-4 text-foreground/80 leading-relaxed">
                {activity.safetyNotes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </main>

      {/* Floating Bottom Action Bar positioned cleanly above BottomNav */}
      <footer className="fixed inset-x-0 bottom-[calc(7.25rem+env(safe-area-inset-bottom,0px))] z-20 pointer-events-none">
        <div className="mx-auto max-w-md px-5 pointer-events-auto">
          <button
            type="button"
            onClick={() => onStartFlow(activity)}
            className="w-full flex items-center justify-center gap-2 rounded-full bg-gradient-hero text-primary-foreground py-3.5 px-6 font-medium text-sm shadow-float hover:shadow-glow active:scale-[0.99] transition-all"
            aria-label={`Start flow: ${activity.name}`}
          >
            <Play className="h-4 w-4 fill-primary-foreground" />
            <span>Start Flow</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
