import React, { useState, useEffect, useRef, useCallback } from "react";
import { X, Play, Pause, ChevronLeft, ChevronRight, Check } from "lucide-react";
import type { Activity } from "@/lib/move";
import { MoveMedia } from "./MoveMedia";
import { MoveCompletion } from "./MoveCompletion";

export interface MoveFlowPlayerProps {
  activity: Activity;
  onExit: () => void;
  onDone: () => void;
  onTryAnother: () => void;
  onComplete?: (activity: Activity, sessionData: { durationSeconds: number }) => void;
}

export function MoveFlowPlayer({
  activity,
  onExit,
  onDone,
  onTryAnother,
  onComplete,
}: MoveFlowPlayerProps) {
  const steps =
    activity.instructions && activity.instructions.length > 0
      ? activity.instructions
      : ["Breathe gently and move at your own comfortable pace."];

  const totalSteps = steps.length;
  // Calculate sensible duration per step in seconds
  const stepDurationSeconds = Math.max(
    30,
    Math.round((activity.durationSeconds || 300) / totalSteps),
  );

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(stepDurationSeconds);
  const [isPaused, setIsPaused] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const hasFiredCompletionRef = useRef(false);

  const handleCompleteFlow = useCallback(() => {
    setIsCompleted(true);
    if (!hasFiredCompletionRef.current) {
      hasFiredCompletionRef.current = true;
      onComplete?.(activity, { durationSeconds: activity.durationSeconds });
    }
  }, [activity, onComplete]);

  // Step countdown timer effect
  useEffect(() => {
    if (isPaused || isCompleted) return;

    const timer = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          // If at the last step, automatically complete!
          if (currentStepIndex >= totalSteps - 1) {
            handleCompleteFlow();
            return 0;
          }
          // Otherwise advance to next step
          setCurrentStepIndex((idx) => idx + 1);
          return stepDurationSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [
    isPaused,
    isCompleted,
    currentStepIndex,
    totalSteps,
    stepDurationSeconds,
    handleCompleteFlow,
  ]);

  // Format mm:ss
  const formatTime = (totalSecs: number) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const handleNext = () => {
    if (currentStepIndex >= totalSteps - 1) {
      handleCompleteFlow();
    } else {
      setCurrentStepIndex((prev) => prev + 1);
      setSecondsRemaining(stepDurationSeconds);
    }
  };

  const handlePrevious = () => {
    if (currentStepIndex > 0) {
      setCurrentStepIndex((prev) => prev - 1);
      setSecondsRemaining(stepDurationSeconds);
    }
  };

  const togglePauseResume = () => {
    setIsPaused((prev) => !prev);
  };

  if (isCompleted) {
    return <MoveCompletion activity={activity} onDone={onDone} onTryAnother={onTryAnother} />;
  }

  const currentStepText = steps[currentStepIndex];
  const progressPercent = ((currentStepIndex + 1) / totalSteps) * 100;

  return (
    <div className="relative min-h-screen flex flex-col justify-between px-5 pt-4 pb-[max(2.5rem,calc(1.5rem+env(safe-area-inset-bottom,0px)))] max-w-md mx-auto select-none animate-in fade-in duration-300">
      {/* Top Header / Progress */}
      <header className="relative z-10 w-full">
        <div className="flex items-center justify-between pb-3">
          <button
            type="button"
            onClick={onExit}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-card/80 border border-border/60 text-muted-foreground hover:text-foreground transition-colors shadow-sm"
            aria-label="Exit flow"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="text-center">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {activity.name}
            </h2>
            <p className="text-xs text-foreground/80 font-medium">
              Step {currentStepIndex + 1} of {totalSteps}
            </p>
          </div>
          <div className="w-9" /> {/* balance spacing */}
        </div>

        {/* Continuous Step Progress Bar */}
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-border/40"
          role="progressbar"
          aria-valuenow={currentStepIndex + 1}
          aria-valuemin={1}
          aria-valuemax={totalSteps}
          aria-label={`Step ${currentStepIndex + 1} of ${totalSteps}`}
        >
          <div
            className="h-full rounded-full bg-gradient-hero transition-all duration-300 ease-out"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </header>

      {/* Main Exercise Area */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center my-6 text-center">
        {/* Visual Media Placeholder */}
        <div className="w-full max-w-sm mb-6">
          <MoveMedia
            activity={activity}
            title={activity.name}
            category={activity.category}
            aspectRatio="video"
            className="shadow-float"
          />
        </div>

        {/* Step Countdown Timer */}
        <div className="mb-4">
          <span className="font-mono text-3xl font-light tracking-tight text-foreground">
            {formatTime(secondsRemaining)}
          </span>
          <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-widest mt-0.5">
            {isPaused ? "Paused" : "Pacing"}
          </p>
        </div>

        {/* Step Instruction Card */}
        <div className="w-full rounded-3xl border border-border/60 bg-card/80 p-5 shadow-soft backdrop-blur-sm">
          <p className="text-sm sm:text-base font-medium text-foreground leading-relaxed">
            {currentStepText}
          </p>
        </div>
      </main>

      {/* Control Buttons */}
      <footer className="relative z-10 w-full flex items-center justify-between gap-4 pt-2">
        {/* Previous Button */}
        <button
          type="button"
          onClick={handlePrevious}
          disabled={currentStepIndex === 0}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-border/60 bg-card text-foreground shadow-sm disabled:opacity-30 disabled:pointer-events-none hover:bg-muted transition-all active:scale-95"
          aria-label="Previous step"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>

        {/* Play/Pause Button */}
        <button
          type="button"
          onClick={togglePauseResume}
          className="flex-1 flex items-center justify-center gap-2 h-14 rounded-full bg-gradient-hero text-primary-foreground shadow-soft hover:shadow-float active:scale-[0.98] transition-all font-medium text-sm"
          aria-label={isPaused ? "Resume flow" : "Pause flow"}
        >
          {isPaused ? (
            <>
              <Play className="h-5 w-5 fill-primary-foreground" />
              <span>Resume</span>
            </>
          ) : (
            <>
              <Pause className="h-5 w-5 fill-primary-foreground" />
              <span>Pause</span>
            </>
          )}
        </button>

        {/* Next / Finish Button */}
        <button
          type="button"
          onClick={handleNext}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-border/60 bg-card text-foreground shadow-sm hover:bg-muted transition-all active:scale-95"
          aria-label={currentStepIndex >= totalSteps - 1 ? "Complete flow" : "Next step"}
        >
          {currentStepIndex >= totalSteps - 1 ? (
            <Check className="h-5 w-5 text-primary" />
          ) : (
            <ChevronRight className="h-6 w-6" />
          )}
        </button>
      </footer>
    </div>
  );
}
