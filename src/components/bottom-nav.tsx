import { Link } from "@tanstack/react-router";
import { motion } from "motion/react";
import { Home, CalendarDays, Activity, BookHeart, User } from "lucide-react";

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
  return (
    <motion.nav
      initial={{ y: 60, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ delay: 0.3, duration: 0.5, ease: "easeOut" }}
      className={`fixed inset-x-0 bottom-0 z-20 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pointer-events-none ${className}`}
      aria-label="Main Navigation"
    >
      <div className="mx-auto flex max-w-md items-center justify-around px-5 pointer-events-auto">
        <div className="glass relative flex w-full items-center justify-around rounded-full px-3 py-3 shadow-float">
          {MAIN_NAV_ITEMS.map(({ icon: Icon, label, to, id }) => {
            const active = currentTab === id;
            return (
              <Link
                key={label}
                to={to}
                aria-current={active ? "page" : undefined}
                className={`relative flex flex-col items-center gap-0.5 rounded-full px-2.5 sm:px-3.5 py-1.5 transition-all ${
                  active
                    ? "text-primary-foreground font-medium"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-0 -z-0 rounded-full bg-gradient-hero shadow-soft"
                  />
                )}
                <Icon className="relative z-10 h-4.5 w-4.5" strokeWidth={1.7} />
                <span className="relative z-10 text-[10px]">{label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </motion.nav>
  );
}
