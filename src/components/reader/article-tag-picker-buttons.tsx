import { cn } from "cn";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { controlChipVariants } from "@/design-system";

type TagPickerTriggerButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  compact?: boolean;
  expanded?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

type TagOptionRowButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color"> & {
  swatchColor?: string | null;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

export function TagPickerTriggerButton({
  children,
  className,
  compact = false,
  expanded = false,
  ref,
  type = "button",
  ...props
}: TagPickerTriggerButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        controlChipVariants({ size: compact ? "pickerCompact" : "picker", interaction: "action" }),
        "justify-center rounded-md border text-foreground-soft select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        "motion-interactive-surface",
        expanded
          ? "border-border/60 bg-surface-2/88 text-foreground shadow-active-inset-highlight"
          : "border-border/45 bg-background/12 hover:border-border/60 hover:bg-surface-1/72 hover:text-foreground focus-visible:border-border/60 focus-visible:bg-surface-1/72 focus-visible:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

TagPickerTriggerButton.displayName = "TagPickerTriggerButton";

export function TagOptionRowButton({
  children,
  className,
  ref,
  swatchColor,
  type = "button",
  ...props
}: TagOptionRowButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "motion-static-hover-surface flex min-h-8 w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm text-foreground hover:bg-surface-1/72 touch:min-h-11",
        className,
      )}
      {...props}
    >
      {swatchColor ? (
        <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: swatchColor }} />
      ) : null}
      {children}
    </button>
  );
}

TagOptionRowButton.displayName = "TagOptionRowButton";
