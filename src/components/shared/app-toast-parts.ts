import { cva } from "class-variance-authority";
import { CircleAlert, type LucideIcon, TriangleAlert } from "lucide-react";
import type { ToastSeverity } from "@/lib/ui/toast.types";

export const toastSeverityIconVariants = cva("size-4 shrink-0", {
  variants: {
    severity: {
      info: "",
      success: "",
      warning: "text-state-warning-foreground",
      error: "text-state-danger-foreground",
    },
    layout: {
      stacked: "mt-[calc((1lh-1rem)/2)]",
      rail: "",
    },
  },
  defaultVariants: { layout: "stacked" },
});

export const TOAST_SEVERITY_ICONS: Partial<Record<ToastSeverity, LucideIcon>> = {
  warning: TriangleAlert,
  error: CircleAlert,
};

// Toast layout is built around the visible close box, so touch widens only the hit area around it.
export const TOAST_CLOSE_TOUCH_HIT_AREA_CLASS_NAME =
  "touch:size-8 touch:after:absolute touch:after:-inset-[calc((--spacing(11)-100%)/2)]";

export const TOAST_LINK_ACTION_CLASS_NAME =
  "text-xs font-medium text-[color:var(--toast-accent)] hover:text-[color:var(--toast-accent-hover)]";

export const TOAST_PRIMARY_ACTION_CLASS_NAME =
  "border-transparent bg-[var(--toast-accent)] text-primary-foreground hover:bg-[var(--toast-accent-hover)] hover:text-primary-foreground";

export function clampProgressWidth(progress: number) {
  return Math.min(Math.max(progress, 0), 100);
}

export function resolveActionDisabled(disabled: boolean | (() => boolean) | undefined): boolean {
  return typeof disabled === "function" ? disabled() : disabled === true;
}
