import { cn } from "cn";
import type { ComponentProps } from "react";
import { stateSurfaceButtonVariants } from "@/components/shared/state-surface-button";
import { Button } from "@/components/ui/button";

type DecisionButtonProps = ComponentProps<typeof Button> & {
  intent: "keep" | "neutral" | "delete";
};

const decisionIntentClassName: Record<DecisionButtonProps["intent"], string> = {
  keep: stateSurfaceButtonVariants({ tone: "success" }),
  neutral: "",
  delete: stateSurfaceButtonVariants({ tone: "danger" }),
};

export const denseDecisionButtonClassName = "min-w-30 sm:min-w-34";

export function DecisionButton({
  intent,
  className,
  type = "button",
  variant = "outline",
  ...props
}: DecisionButtonProps) {
  return <Button type={type} variant={variant} className={cn(decisionIntentClassName[intent], className)} {...props} />;
}
