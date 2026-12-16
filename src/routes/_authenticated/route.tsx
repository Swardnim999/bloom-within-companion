import {
  createFileRoute,
  Outlet,
  CatchBoundary,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { getSessionState } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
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

export interface AuthenticatedRouteContext {
  userId?: string | null;
  unauthenticated?: boolean;
  redirectTo?: string;
}

export function resolveAuthenticatedShellAccess(context?: AuthenticatedRouteContext) {
  // Fail closed: require explicit unauthenticated === false from beforeLoad before rendering protected UI.
  const isVerifiedAllowed = context?.unauthenticated === false;
  return {
    allowRender: isVerifiedAllowed,
    redirectToSignIn: !isVerifiedAllowed,
  };
}

/**
 * Resolves a single safe post-hydration redirect instruction when the authenticated layout
 * is unauthenticated. Prevents redirecting when the router is already transitioning to /sign-in,
 * eliminating self-referential ?redirect=/sign-in loops.
 */
export function resolveSignInRedirectTarget({
  pathname,
  href,
  routeRedirectTo,
}: {
  pathname: string;
  href?: string;
  routeRedirectTo?: string;
}): { shouldRedirect: boolean; redirectParam?: string } {
  if (pathname === "/sign-in" || pathname.startsWith("/sign-in/")) {
    return { shouldRedirect: false };
  }

  const candidate = routeRedirectTo ?? href ?? pathname ?? "";
  if (
    candidate === "/sign-in" ||
    candidate.startsWith("/sign-in?") ||
    candidate.startsWith("/sign-in/")
  ) {
    return { shouldRedirect: false };
  }

  const isSafeRelative = Boolean(candidate && candidate.startsWith("/") && !candidate.startsWith("//"));
  return {
    shouldRedirect: true,
    redirectParam: isSafeRelative ? candidate : undefined,
  };
}

export function AuthenticatedLayoutShell() {
  const navigate = useNavigate();
  // Select primitive strings independently so router store notifications never allocate
  // fresh wrapper objects and trigger useSyncExternalStore update loops.
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const href = useRouterState({
    select: (state) => state.location.href ?? state.location.pathname,
  });
  const routeContext = Route.useRouteContext() as AuthenticatedRouteContext | undefined;
  const access = resolveAuthenticatedShellAccess(routeContext);
  const redirectedTargetRef = useRef<string | null>(null);

  useEffect(() => {
    if (!access.redirectToSignIn) {
      redirectedTargetRef.current = null;
      return;
    }

    const plan = resolveSignInRedirectTarget({
      pathname,
      href,
      routeRedirectTo: routeContext?.redirectTo,
    });
    if (!plan.shouldRedirect) {
      return;
    }

    const dedupKey = plan.redirectParam ?? "/sign-in";
    if (redirectedTargetRef.current === dedupKey) {
      return;
    }

    redirectedTargetRef.current = dedupKey;
    void navigate({
      to: "/sign-in",
      search: { redirect: plan.redirectParam },
      replace: true,
    });
  }, [access.redirectToSignIn, href, navigate, pathname, routeContext?.redirectTo]);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        redirectedTargetRef.current = "/sign-in";
        void navigate({
          to: "/sign-in",
          search: { redirect: undefined },
          replace: true,
        });
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  if (!access.allowRender) {
    return null;
  }

  return <AuthenticatedLayoutCore pathname={pathname} />;
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({
    location,
  }): Promise<{ userId: string | null; unauthenticated: boolean; redirectTo?: string }> => {
    const state = await getSessionState();
    // Keep _authenticated matched during SSR client hydration (`ssr: false`) to prevent
    // server <Suspense> vs client redirect hydration mismatches; AuthenticatedLayoutShell
    // blocks rendering protected content and redirects post-hydration when unauthenticated.
    if (state.status === "unauthenticated") {
      return {
        userId: null,
        unauthenticated: true,
        redirectTo: location.href,
      };
    }
    return {
      userId: state.status === "authenticated" ? state.userId : null,
      unauthenticated: false,
    };
  },
  component: AuthenticatedLayoutShell,
});
