import { Link } from "@tanstack/react-router";
import { LayoutGroup, motion } from "motion/react";
import { Home, CalendarDays, Activity, BookHeart, User } from "lucide-react";
import {
  FLUID_NAV_TIMING,
  ORGANIC_EASE,
  useBloomReducedMotion,
} from "@/lib/motion/bloom-motion";

export type NavTab = "home" | "cycle" | "move" | "journal" | "me";

export interface BottomNavProps {
  currentTab?: NavTab;
  className?: string;
}

export const MAIN_NAV_ITEMS = [
  { icon: Home, label: "Home", to: "/dashboard" as const, id: "home" as const },
  { icon: CalendarDays, label: "Cycle", to: "/cycle" as const, id: "cycle" as const },
  { icon: Activity, label: "Move", to: "/move" as const, id: "move" as const },
  { icon: BookHeart, label: "Journal", to: "/journal" as const, id: "journal" as const },
  { icon: User, label: "Me", to: "/me" as const, id: "me" as const },
] as const;

export function BottomNav({ currentTab, className = "" }: BottomNavProps) {
  const prefersReducedMotion = useBloomReducedMotion();

  return (
    <LayoutGroup id="bloom-bottom-nav">
      <motion.nav
        initial={prefersReducedMotion ? false : { y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: FLUID_NAV_TIMING.navMountDuration, ease: ORGANIC_EASE }
        }
        className={`fixed inset-x-0 bottom-0 z-20 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pointer-events-none ${className}`}
        aria-label="Main Navigation"
      >
        {/* Integrated bottom scrim so scrolled content transitions softly behind the floating pill */}
        <div
          aria-hidden="true"
          className="bloom-nav-scrim pointer-events-none absolute inset-x-0 bottom-0 h-[calc(6.75rem+env(safe-area-inset-bottom,0px))]"
        />
        <div className="relative z-10 mx-auto flex max-w-md items-center justify-around px-5 pointer-events-auto">
          <div className="bloom-nav-surface relative flex w-full items-center justify-around rounded-full px-2.5 py-2">
            {MAIN_NAV_ITEMS.map(({ icon: Icon, label, to, id }) => {
              const active = currentTab === id;
              return (
                <Link
                  key={label}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex min-w-[3.25rem] flex-col items-center gap-0.5 rounded-full px-2.5 sm:px-3.5 py-1.5 transition-all ${
                    active
                      ? "text-white font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      transition={
                        prefersReducedMotion ? { duration: 0 } : FLUID_NAV_TIMING.pillSpring
                      }
                      className="bloom-nav-active-pill absolute inset-0 -z-0 rounded-full"
                    />
                  )}
                  <Icon className="relative z-10 h-4.5 w-4.5" strokeWidth={active ? 2.1 : 1.75} />
                  <span className="relative z-10 text-[10px] leading-tight tracking-[0.01em]">
                    {label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </motion.nav>
    </LayoutGroup>
  );
}
