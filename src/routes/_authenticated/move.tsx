import { createFileRoute } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { MoveScreen } from "@/components/move";

export const Route = createFileRoute("/_authenticated/move")({
  component: MoveScreen,
  errorComponent: ({ error, reset }) => (
    <FeatureErrorFallback feature="move" error={error} reset={reset} />
  ),
  head: () => ({
    meta: [
      { title: "Move & Flow — Bloom Within" },
      {
        name: "description",
        content: "Gentle movement, yoga, and mobility tailored to your cycle, energy, and comfort.",
      },
    ],
  }),
});
