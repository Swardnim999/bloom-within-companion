import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { NavTab } from "@/components/bottom-nav";

export interface AuthenticatedNavResolution {
  visible: boolean;
  currentTab: NavTab | undefined;
}

export interface AuthenticatedBackdropResolution {
  hasAmbientBackdrop: boolean;
  normalizedPath: string;
}

const PRIMARY_TAB_BY_PATH: Readonly<Record<string, NavTab>> = {
  "/dashboard": "home",
  "/cycle": "cycle",
  "/move": "move",
  "/journal": "journal",
  "/me": "me",
};

const COMPLEMENTARY_VISIBLE_NAV_PATHS = new Set<string>(["/companion"]);

const AMBIENT_BACKDROP_PATHS = new Set<string>([
  "/dashboard",
  "/cycle",
  "/move",
  "/journal",
  "/me",
  "/companion",
]);

export function normalizeAuthenticatedPathname(pathname: string): string {
  if (!pathname) return "/";
  const clean = pathname.split("?")[0]?.split("#")[0]?.replace(/\/+$/, "") || "/";
  return clean.startsWith("/") ? clean : `/${clean}`;
}

/**
 * Resolves explicit persistent AmbientBackdrop ownership for an authenticated path.
 * Independent of BottomNav `visible` so Move player/completion hides the nav bar without
 * re-spawning duplicate screen-local glows or losing backdrop ownership.
 */
export function resolveAuthenticatedBackdropState(
  pathname: string,
): AuthenticatedBackdropResolution {
  const normalizedPath = normalizeAuthenticatedPathname(pathname);
  return {
    hasAmbientBackdrop: AMBIENT_BACKDROP_PATHS.has(normalizedPath),
    normalizedPath,
  };
}

/**
 * Resolves persistent BottomNav visibility and active pill tab for an authenticated path.
 *
 * Matrix:
 * - Primary 5 tabs (/dashboard, /cycle, /move, /journal, /me): visible + matching active pill
 * - /move while flow player/completion is active: hidden cleanly
 * - /companion: visible without active pill (currentTab = undefined)
 * - All secondary subroutes (/onboarding, /profile, /settings, /symptoms, /moments-kept, /nourish*): hidden
 */
export function resolveAuthenticatedNavState(
  pathname: string,
  isPlayerActive = false,
): AuthenticatedNavResolution {
  const clean = normalizeAuthenticatedPathname(pathname);

  if (clean === "/move") {
    return isPlayerActive
      ? { visible: false, currentTab: undefined }
      : { visible: true, currentTab: "move" };
  }

  const primaryTab = PRIMARY_TAB_BY_PATH[clean];
  if (primaryTab) {
    return { visible: true, currentTab: primaryTab };
  }

  if (COMPLEMENTARY_VISIBLE_NAV_PATHS.has(clean)) {
    return { visible: true, currentTab: undefined };
  }

  return { visible: false, currentTab: undefined };
}

export interface AuthenticatedNavContextValue {
  hasPersistentNav: boolean;
  hasAmbientBackdrop: boolean;
  isPlayerActive: boolean;
  pathname: string;
  visible: boolean;
  currentTab: NavTab | undefined;
  setPlayerNavHidden: (hidden: boolean) => void;
}

const DEFAULT_NAV_CONTEXT: AuthenticatedNavContextValue = {
  hasPersistentNav: false,
  hasAmbientBackdrop: false,
  isPlayerActive: false,
  pathname: "/",
  visible: false,
  currentTab: undefined,
  setPlayerNavHidden: () => {},
};

const AuthenticatedNavContext = createContext<AuthenticatedNavContextValue>(DEFAULT_NAV_CONTEXT);

export function AuthenticatedNavProvider({
  pathname,
  children,
}: {
  pathname: string;
  children?: React.ReactNode;
}) {
  const [playerNavHidden, setPlayerNavHiddenState] = useState(false);

  const setPlayerNavHidden = useCallback((hidden: boolean) => {
    setPlayerNavHiddenState(hidden);
  }, []);

  const resolution = useMemo(
    () => resolveAuthenticatedNavState(pathname, playerNavHidden),
    [pathname, playerNavHidden],
  );

  const backdropResolution = useMemo(
    () => resolveAuthenticatedBackdropState(pathname),
    [pathname],
  );

  const value = useMemo<AuthenticatedNavContextValue>(
    () => ({
      hasPersistentNav: true,
      hasAmbientBackdrop: backdropResolution.hasAmbientBackdrop,
      isPlayerActive: playerNavHidden,
      pathname: backdropResolution.normalizedPath,
      visible: resolution.visible,
      currentTab: resolution.currentTab,
      setPlayerNavHidden,
    }),
    [
      backdropResolution.hasAmbientBackdrop,
      backdropResolution.normalizedPath,
      playerNavHidden,
      resolution.visible,
      resolution.currentTab,
      setPlayerNavHidden,
    ],
  );

  return (
    <AuthenticatedNavContext.Provider value={value}>
      {children}
    </AuthenticatedNavContext.Provider>
  );
}

export function useAuthenticatedNav(): AuthenticatedNavContextValue {
  return useContext(AuthenticatedNavContext);
}
