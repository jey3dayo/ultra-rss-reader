import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { stateSurfaceButtonVariants } from "@/components/shared/state-surface-button";
import { Button } from "@/components/ui/button";

type WorkspaceManagementActionButtonProps = Omit<ComponentProps<typeof Button>, "children" | "variant" | "size"> & {
  intent: "edit" | "delete";
  label: string;
  children: ReactNode;
};

const workspaceManagementActionIntentClassName: Record<WorkspaceManagementActionButtonProps["intent"], string> = {
  edit: "border border-border bg-surface-2/85 text-foreground-soft hover:bg-surface-2 hover:text-foreground",
  delete: stateSurfaceButtonVariants({ tone: "danger" }),
};

export function WorkspaceManagementActionButton({
  intent,
  label,
  className,
  type = "button",
  ...props
}: WorkspaceManagementActionButtonProps) {
  return (
    <Button
      {...props}
      type={type}
      variant="ghost"
      aria-label={label}
      className={cn(workspaceManagementActionIntentClassName[intent], className)}
    />
  );
}
