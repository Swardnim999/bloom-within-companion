import { createFileRoute, Outlet, redirect, CatchBoundary, useRouterState } from "@tanstack/react-router";
import { getSessionState } from "@/lib/session";
import { AmbientBloomContainer } from "@/components/ambient-bloom";
import { BottomNav } from "@/components/bottom-nav";
import { PersistentAmbientBackdrop } from "@/components/motion/AmbientBackdrop";
import {
  AuthenticatedNavProvider,
  useAuthenticatedNav,
} from "@/components/navigation/AuthenticatedNavContext";
import { emitTelemetry, classifyUiError } from "@/lib/telemetry";

function PersistentBottomNav() {
  const { visible, currentTab } = useAuthenticatedNav();
  if (!visible) return null;
  return <BottomNav currentTab={currentTab} />;
}

export function AuthenticatedLayoutCore({
  pathname,
  children,
}: {
  pathname: string;
  children?: React.ReactNode;
}) {
  return (
    <AuthenticatedNavProvider pathname={pathname}>
      <PersistentAmbientBackdrop />
      {children ?? <Outlet />}
      <CatchBoundary
        getResetKey={() => "ambient-bloom"}
        onCatch={(error) => {
          emitTelemetry({
            event: "ui_error",
            feature: "ambient_bloom",
            action: "caught",
            errorKind: classifyUiError(error),
          });
        }}
        errorComponent={() => null}
      >
        <AmbientBloomContainer />
      </CatchBoundary>
      <PersistentBottomNav />
    </AuthenticatedNavProvider>
  );
}

export function AuthenticatedLayoutShell() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });

  return <AuthenticatedLayoutCore pathname={pathname} />;
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const state = await getSessionState();
    // A network failure is not a sign-out: keep the user where they are.
    if (state.status === "unauthenticated") {
      throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    }
    return { userId: state.status === "authenticated" ? state.userId : null };
  },
  component: AuthenticatedLayoutShell,
});
