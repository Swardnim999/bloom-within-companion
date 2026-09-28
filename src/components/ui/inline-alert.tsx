import * as React from "react";
import { AlertCircle, AlertTriangle, Info, CheckCircle2, X } from "lucide-react";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export type InlineAlertVariant = "error" | "warning" | "info" | "success";

export interface InlineAlertProps {
  variant?: InlineAlertVariant;
  title?: string;
  description: string;
  action?: {
    label: string;
    onClick: () => void;
  };
  onDismiss?: () => void;
  className?: string;
}

const VARIANT_CONFIG: Record<
  InlineAlertVariant,
  {
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
    containerClass: string;
    iconClass: string;
    actionClass: string;
    role: "alert" | "status";
    ariaLive: "assertive" | "polite";
  }
> = {
  error: {
    icon: AlertCircle,
    containerClass:
      "border-destructive/30 bg-destructive/10 text-destructive dark:border-destructive/40 dark:bg-destructive/15",
    iconClass: "text-destructive",
    actionClass: "bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm",
    role: "alert",
    ariaLive: "assertive",
  },
  warning: {
    icon: AlertTriangle,
    containerClass:
      "border-amber-500/30 bg-amber-500/10 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200",
    iconClass: "text-amber-600 dark:text-amber-400",
    actionClass:
      "bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-amber-950 shadow-sm",
    role: "status",
    ariaLive: "polite",
  },
  info: {
    icon: Info,
    containerClass:
      "border-primary/25 bg-primary/10 text-foreground dark:border-primary/30 dark:bg-primary/15",
    iconClass: "text-primary",
    actionClass: "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm",
    role: "status",
    ariaLive: "polite",
  },
  success: {
    icon: CheckCircle2,
    containerClass:
      "border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200",
    iconClass: "text-emerald-600 dark:text-emerald-400",
    actionClass:
      "bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-emerald-950 shadow-sm",
    role: "status",
    ariaLive: "polite",
  },
};

/**
 * Standard inline alert component for expected operational feedback.
 *
 * Built on top of the Radix/shadcn Alert primitive, styled with Bloom Within's
 * soft rounded aesthetic and strict accessibility (role="alert" for errors, role="status" for others).
 */
export function InlineAlert({
  variant = "info",
  title,
  description,
  action,
  onDismiss,
  className,
}: InlineAlertProps) {
  const config = VARIANT_CONFIG[variant];
  const IconComponent = config.icon;

  return (
    <Alert
      role={config.role}
      aria-live={config.ariaLive}
      className={cn(
        "relative flex w-full flex-col rounded-2xl border p-4 shadow-soft backdrop-blur-md transition-all [&>svg]:relative [&>svg]:left-0 [&>svg]:top-0 [&>svg~*]:pl-0",
        config.containerClass,
        className,
      )}
    >
      <div className="flex w-full items-start gap-3">
        <div className="mt-0.5 shrink-0">
          <IconComponent className={cn("h-4 w-4", config.iconClass)} aria-hidden={true} />
        </div>
        <div className="min-w-0 flex-1">
          {title && (
            <AlertTitle className="mb-1 font-display text-sm font-semibold tracking-tight text-current">
              {title}
            </AlertTitle>
          )}
          <AlertDescription className="text-[13px] leading-relaxed opacity-90 text-current">
            {description}
          </AlertDescription>
          {action && (
            <div className="mt-3">
              <button
                type="button"
                onClick={action.onClick}
                className={cn(
                  "inline-flex items-center justify-center rounded-full px-3.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  config.actionClass,
                )}
              >
                {action.label}
              </button>
            </div>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss alert"
            className="shrink-0 rounded-full p-1 opacity-70 transition hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" aria-hidden={true} />
          </button>
        )}
      </div>
    </Alert>
  );
}
