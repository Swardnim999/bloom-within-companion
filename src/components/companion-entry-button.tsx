import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";

export interface CompanionEntryButtonProps {
  className?: string;
  /**
   * "responsive": icon-only on mobile, icon + "Ask Bloom" on screens >= 640px.
   * "icon": always icon-only.
   * "pill": always icon + label.
   */
  variant?: "responsive" | "icon" | "pill";
  label?: string;
}

export function CompanionEntryButton({
  className = "",
  variant = "responsive",
  label = "Ask Bloom",
}: CompanionEntryButtonProps) {
  return (
    <Link
      to="/companion"
      className={`glass group relative inline-flex items-center justify-center rounded-full text-foreground shadow-soft transition-all hover:shadow-glow hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 active:scale-95 ${
        variant === "icon"
          ? "h-10 w-10 p-0"
          : variant === "pill"
            ? "h-10 px-3.5 gap-1.5"
            : "h-10 w-10 sm:w-auto sm:px-3.5 sm:gap-1.5"
      } ${className}`}
      aria-label="Open Bloom Companion"
      title="Open Bloom Companion"
    >
      <Sparkles
        className="h-4 w-4 text-petal transition-transform duration-300 group-hover:scale-110 group-hover:rotate-12"
        strokeWidth={1.8}
        aria-hidden="true"
      />
      {variant !== "icon" && (
        <span
          className={`text-xs font-medium tracking-tight text-foreground/90 group-hover:text-primary transition-colors ${
            variant === "responsive" ? "hidden sm:inline" : "inline"
          }`}
        >
          {label}
        </span>
      )}
    </Link>
  );
}
