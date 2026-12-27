import { cn } from "cn";
import type { ComponentPropsWithoutRef } from "react";

type SidebarSelectionIndicatorTone = "accent" | "neutral";

type SidebarSelectionIndicatorProps = ComponentPropsWithoutRef<"span"> & {
  tone?: SidebarSelectionIndicatorTone;
};

const baseClassName =
  "pointer-events-none absolute inset-y-1.5 left-0 w-0.5 rounded-full transition-[opacity,transform,background-color] duration-200 ease-standard motion-reduce:transition-none";

const toneClassNames: Record<SidebarSelectionIndicatorTone, string> = {
  accent: "bg-primary/85",
  neutral: "bg-border-strong/70 opacity-70",
};

export function SidebarSelectionIndicator({ tone = "accent", className, ...props }: SidebarSelectionIndicatorProps) {
  return (
    <span
      aria-hidden="true"
      data-sidebar-selection-indicator="true"
      {...props}
      className={cn(baseClassName, toneClassNames[tone], className)}
    />
  );
}
