import { useEffect, useRef } from "react";
import { Sparkles, RefreshCw, Home } from "lucide-react";
import { emitTelemetry, classifyUiError, type UiErrorFeature } from "@/lib/telemetry";

export interface FeatureErrorFallbackProps {
  feature: UiErrorFeature;
  error?: unknown;
  reset?: () => void;
  onNavigateHome?: () => void;
}

function handleFallbackReset(reset?: () => void): void {
  if (typeof reset === "function") {
    reset();
  }
}

function emitFallbackTelemetry(feature: UiErrorFeature, error?: unknown): void {
  emitTelemetry({
    event: "ui_error",
    feature,
    action: "caught",
    errorKind: classifyUiError(error),
  });
}

/**
 * Reusable, lightweight, purely presentational error fallback for bounded feature routes.
 *
 * Guarantees:
 * - Purely presentational: uses zero stores, zero health/journal data, zero Companion/Ambient Bloom logic.
 * - Extremely safe: relies only on minimal hooks and cannot throw under normal conditions.
 * - Privacy-safe: emits bounded `ui_error` telemetry with only bounded feature and errorKind.
 */
export function FeatureErrorFallback({
  feature,
  error,
  reset,
  onNavigateHome,
}: FeatureErrorFallbackProps) {
  const hasEmittedRef = useRef(false);

  useEffect(() => {
    if (hasEmittedRef.current) return;
    hasEmittedRef.current = true;
    emitFallbackTelemetry(feature, error);
  }, [feature, error]);

  const handleReset = () => {
    handleFallbackReset(reset);
  };

  return (
    <div
      role="alert"
      className="flex min-h-[60vh] flex-col items-center justify-center px-4 py-12 text-center"
      data-testid="feature-error-fallback"
    >
      <div className="w-full max-w-sm rounded-3xl border border-border/50 bg-card/60 p-6 sm:p-8 backdrop-blur-md shadow-soft">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-petal/20 text-rose">
          <Sparkles className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground font-display">
          Taking a quiet moment
        </h2>
        <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
          This section couldn't open just now. You can try again or return home.
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          {reset && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Try again
            </button>
          )}
          {onNavigateHome ? (
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-input bg-background/80 px-5 py-2.5 text-sm font-medium text-foreground transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Return to Home
            </button>
          ) : (
            <a
              href="/dashboard"
              className="inline-flex items-center justify-center gap-2 rounded-full border border-input bg-background/80 px-5 py-2.5 text-sm font-medium text-foreground transition hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              Return to Home
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
