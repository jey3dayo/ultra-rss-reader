import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { cn } from "cn";
import { Check } from "lucide-react";
import type { ComponentProps } from "react";

type CheckboxTone = "success" | "neutral";

type CheckboxProps = ComponentProps<typeof CheckboxPrimitive.Root> & {
  tone?: CheckboxTone;
};

export function Checkbox({ className, children, tone = "success", ...props }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      data-tone={tone}
      className={cn(
        "inline-flex size-5 items-center justify-center rounded-md border border-border bg-surface-1 text-foreground shadow-none transition-[color,background-color,border-color,box-shadow] duration-150 ease-standard motion-reduce:transition-none",
        "hover:border-border-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
        "data-[checked]:border-state-success-border data-[checked]:bg-state-success-surface data-[checked]:text-state-success-foreground",
        "data-[tone=neutral]:data-[checked]:border-border-strong data-[tone=neutral]:data-[checked]:bg-surface-4 data-[tone=neutral]:data-[checked]:text-foreground",
        "data-[tone=neutral]:data-[indeterminate]:border-border-strong data-[tone=neutral]:data-[indeterminate]:bg-surface-4 data-[tone=neutral]:data-[indeterminate]:text-foreground",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        {children ?? <Check className="size-3.5" strokeWidth={2.4} />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
