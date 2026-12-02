import { cn } from "cn";
import type { ComponentProps } from "react";
import { stateSurfaceButtonVariants } from "@/components/shared/state-surface-button";
import { Button } from "@/components/ui/button";
import { fieldControlSizeVariants } from "@/components/ui/control-size-variants";

type DecisionButtonProps = ComponentProps<typeof Button> & {
  intent: "keep" | "neutral" | "delete";
};

const decisionIntentClassName: Record<DecisionButtonProps["intent"], string> = {
  keep: stateSurfaceButtonVariants({ tone: "success" }),
  neutral: "",
  delete: stateSurfaceButtonVariants({ tone: "danger" }),
};

export const workspaceCompactActionButtonClassName =
  "justify-center rounded-md px-3 text-sm font-medium sm:px-3.5 [&_svg]:size-3.5";

export const denseDecisionButtonClassName = "min-w-[7.5rem] sm:min-w-[8.5rem]";

export function DecisionButton({
  intent,
  className,
  type = "button",
  size = "sm",
  variant = "outline",
  ...props
}: DecisionButtonProps) {
  return (
    <Button
      type={type}
      size={size}
      variant={variant}
      className={cn(
        fieldControlSizeVariants(),
        workspaceCompactActionButtonClassName,
        decisionIntentClassName[intent],
        className,
      )}
      {...props}
    />
  );
}
