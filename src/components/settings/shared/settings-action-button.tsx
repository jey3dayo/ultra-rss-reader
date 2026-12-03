import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type { ComponentProps } from "react";
import {
  fieldControlSizeVariants,
  HeadlessButton,
  iconControlSizeVariants,
  stateSurfaceButtonVariants,
} from "@/design-system";
import { SETTINGS_CONTROL_SURFACE_CLASS } from "./settings-surface";

const settingsActionButtonVariants = cva(
  "motion-interactive-surface inline-flex shrink-0 items-center justify-center rounded-md bg-transparent outline-none select-none active:translate-y-0 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      tone: {
        content: cn(
          "border bg-surface-2/82 text-foreground hover:border-border-strong hover:bg-surface-3/88 hover:text-foreground focus-visible:border-border-strong focus-visible:bg-surface-3/88 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-focus-ring",
          SETTINGS_CONTROL_SURFACE_CLASS,
        ),
        header: cn(
          "border bg-surface-1/84 text-foreground hover:border-border-strong hover:bg-surface-2/92 hover:text-foreground focus-visible:border-border-strong focus-visible:bg-surface-2/92 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-focus-ring",
          SETTINGS_CONTROL_SURFACE_CLASS,
        ),
        rail: "text-sidebar-foreground/40 hover:bg-[var(--sidebar-hover-surface)] hover:text-sidebar-foreground focus-visible:bg-[var(--sidebar-hover-surface)] focus-visible:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-focus-ring",
        subtle:
          "text-foreground-soft hover:bg-surface-2/58 hover:text-foreground focus-visible:bg-surface-2/58 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-focus-ring",
        danger:
          "text-state-danger-foreground hover:bg-state-danger-surface hover:text-state-danger-foreground focus-visible:bg-state-danger-surface focus-visible:text-state-danger-foreground focus-visible:ring-2 focus-visible:ring-destructive",
        success: cn(
          stateSurfaceButtonVariants({ tone: "success" }),
          "focus-visible:ring-2 focus-visible:ring-focus-ring",
        ),
      },
      size: {
        icon: cn(iconControlSizeVariants(), "[&_svg]:pointer-events-none [&_svg]:shrink-0"),
        text: cn(fieldControlSizeVariants(), "w-full px-3 text-sm font-medium sm:w-auto"),
        compact: cn(fieldControlSizeVariants({ size: "compact" }), "px-2.5 text-sm font-medium"),
        standalone: cn(fieldControlSizeVariants(), "px-3 text-(length:--font-size-sm) font-medium"),
      },
    },
    defaultVariants: {
      tone: "content",
      size: "text",
    },
  },
);

type SettingsActionButtonProps = ComponentProps<typeof HeadlessButton> &
  VariantProps<typeof settingsActionButtonVariants>;

export function SettingsActionButton({
  className,
  tone = "content",
  size = "text",
  ...props
}: SettingsActionButtonProps) {
  return <HeadlessButton className={cn(settingsActionButtonVariants({ tone, size }), className)} {...props} />;
}
