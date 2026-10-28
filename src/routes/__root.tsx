import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  ScrollRestoration,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { MotionConfig } from "motion/react";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { hydrateProfileFromCloud, syncPendingProfileToCloud } from "@/lib/profile-store";
import { hydrateJournalFromCloud, syncPendingJournalEntriesToCloud } from "@/lib/journal-store";
import { hydrateDailyLogsFromCloud, syncPendingDailyLogsToCloud } from "@/lib/daily-log-store";
import {
  hydrateSettingsFromCloud,
  syncPendingSettingsToCloud,
  useSettings,
} from "@/lib/settings-store";
import {
  hydrateMoveSessionsFromCloud,
  syncPendingMoveSessionsToCloud,
} from "@/lib/move/move-session-store";
import { hydrateNourishFromCloud, syncPendingNourishToCloud } from "@/lib/nourish/nourish-store";
import { handleAuthUserTransition } from "@/lib/auth-session-cleanup";
import { getCachedUserId } from "@/lib/session";
import { emitTelemetry, classifyUiError } from "@/lib/telemetry";
import { isAccountDeletionInProgress } from "@/lib/account-deletion";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  useEffect(() => {
    emitTelemetry({
      event: "ui_error",
      feature: "root",
      action: "caught",
      errorKind: classifyUiError(error),
    });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Bloom — gentle cycle & wellness companion" },
      { name: "description", content: "A soft, intimate period and wellness companion." },
      { name: "author", content: "Bloom" },
      { property: "og:title", content: "Bloom — gentle cycle & wellness companion" },
      { property: "og:description", content: "A soft, intimate period and wellness companion." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:site", content: "@Lovable" },
      { name: "twitter:title", content: "Bloom — gentle cycle & wellness companion" },
      { name: "twitter:description", content: "A soft, intimate period and wellness companion." },
      {
        property: "og:image",
        content:
          "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/8081ce88-46fa-4096-97c0-6d80e23c9359/id-preview-1de55fcb--b8dc440d-18f7-4c6b-ae5f-da3a494b5d9d.lovable.app-1779878155937.png",
      },
      {
        name: "twitter:image",
        content:
          "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/8081ce88-46fa-4096-97c0-6d80e23c9359/id-preview-1de55fcb--b8dc440d-18f7-4c6b-ae5f-da3a494b5d9d.lovable.app-1779878155937.png",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600&family=Inter:wght@300;400;500;600&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const themeInitScript = `(function(){try{var t=localStorage.getItem('bloom-theme');if(!t){t='dark';}var d=document.documentElement;if(t==='dark'){d.classList.add('dark');}else{d.classList.remove('dark');}}catch(e){document.documentElement.classList.add('dark');}})();`;

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { settings } = useSettings();

  useEffect(() => {
    // 1. Establish initial identity / handle any pending user switch before initial cloud sync
    const initialUserId = getCachedUserId();
    if (initialUserId) {
      handleAuthUserTransition(initialUserId);
    }

    // Keep the local profile cache in sync with Supabase across sessions.
    void hydrateProfileFromCloud();
    void hydrateJournalFromCloud();
    void hydrateDailyLogsFromCloud();
    void hydrateSettingsFromCloud();
    void hydrateMoveSessionsFromCloud();
    void hydrateNourishFromCloud();

    const onVisibilityChange = () => {
      document.documentElement.classList.toggle("bloom-hidden", document.hidden);
    };
    onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibilityChange);

    const onOnline = () => {
      // Guard against background reconnection sync triggering during destructive account deletion
      if (isAccountDeletionInProgress()) return;

      // Reconnection triggers: drain durable outboxes first, then hydrate latest cloud state
      void syncPendingProfileToCloud();
      void syncPendingSettingsToCloud();
      void syncPendingJournalEntriesToCloud();
      void syncPendingDailyLogsToCloud();
      void syncPendingMoveSessionsToCloud();
      void syncPendingNourishToCloud();

      void hydrateProfileFromCloud();
      void hydrateJournalFromCloud();
      void hydrateDailyLogsFromCloud();
      void hydrateSettingsFromCloud();
      void hydrateMoveSessionsFromCloud();
      void hydrateNourishFromCloud();
    };
    window.addEventListener("online", onOnline);

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const currentSessionUserId = session?.user?.id ?? null;
      if (event === "SIGNED_IN" || event === "USER_UPDATED" || event === "INITIAL_SESSION") {
        if (currentSessionUserId) {
          handleAuthUserTransition(currentSessionUserId);
          void syncPendingProfileToCloud(currentSessionUserId);
          void syncPendingSettingsToCloud(currentSessionUserId);
          void syncPendingJournalEntriesToCloud(currentSessionUserId);
          void syncPendingDailyLogsToCloud(currentSessionUserId);
          void syncPendingMoveSessionsToCloud(currentSessionUserId);
          void syncPendingNourishToCloud(currentSessionUserId);

          void hydrateProfileFromCloud();
          void hydrateJournalFromCloud();
          void hydrateDailyLogsFromCloud();
          void hydrateSettingsFromCloud();
          void hydrateMoveSessionsFromCloud();
          void hydrateNourishFromCloud();
        }
      } else if (event === "SIGNED_OUT") {
        handleAuthUserTransition(null);
      }
    });
    return () => {
      sub.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion={settings.reducedMotion ? "always" : "never"}>
        <Outlet />
      </MotionConfig>
      <ScrollRestoration />
      <Toaster />
    </QueryClientProvider>
  );
}
