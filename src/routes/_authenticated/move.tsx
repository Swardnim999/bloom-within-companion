import { createFileRoute } from "@tanstack/react-router";
import { FeatureErrorFallback } from "@/components/feature-error-fallback";
import { MoveScreen } from "@/components/move";

export const Route = createFileRoute("/_authenticated/move")({
  validateSearch: (search: Record<string, unknown>) => ({
    activityId: typeof search.activityId === "string" ? search.activityId : undefined,
  }),
  component: MoveRouteComponent,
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

function MoveRouteComponent() {
  const search = Route.useSearch?.() as { activityId?: string } | undefined;
  return <MoveScreen initialActivityId={search?.activityId} />;
}
