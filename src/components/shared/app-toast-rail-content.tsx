import { cva } from "class-variance-authority";
import { cn } from "cn";
import { type LucideIcon, X } from "lucide-react";
import type { ToastAction, ToastSeverity } from "@/lib/ui/toast.types";
import { Button } from "../ui/button";
import {
  clampProgressWidth,
  resolveActionDisabled,
  TOAST_CLOSE_TOUCH_HIT_AREA_CLASS_NAME,
  TOAST_LINK_ACTION_CLASS_NAME,
  TOAST_PRIMARY_ACTION_CLASS_NAME,
  toastSeverityIconVariants,
} from "./app-toast-parts";

type RailActionRole = "link" | "secondary" | "primary";

const RAIL_ACTION_BUTTON_VARIANTS = {
  link: "ghost",
  secondary: "outline",
  primary: "default",
} as const satisfies Record<RailActionRole, string>;

const railActionVariants = cva(
  "relative touch:min-h-8 touch:after:absolute touch:after:inset-x-0 touch:after:-inset-y-1.5",
  {
    variants: {
      role: {
        link: ["px-1.5", TOAST_LINK_ACTION_CLASS_NAME],
        secondary: "rounded-md px-2.5 text-xs font-medium",
        primary: ["rounded-md px-2.5 text-xs font-medium", TOAST_PRIMARY_ACTION_CLASS_NAME],
      },
    },
  },
);

function resolveRailActionRole(isDecision: boolean, isLast: boolean): RailActionRole {
  if (!isDecision) return "link";
  return isLast ? "primary" : "secondary";
}

type AppToastRailContentProps = {
  message: string;
  severity?: ToastSeverity;
  SeverityIcon?: LucideIcon;
  progress?: number | null;
  actions: ToastAction[];
  focusableWhenDisabled: boolean;
  linkAction?: ToastAction;
  isDecision: boolean;
  showClose: boolean;
  closeLabel: string;
  onClose: () => void;
  testId: string;
};

export function AppToastRailContent({
  message,
  severity,
  SeverityIcon,
  progress,
  actions,
  focusableWhenDisabled,
  linkAction,
  isDecision,
  showClose,
  closeLabel,
  onClose,
  testId,
}: AppToastRailContentProps) {
  return (
    <>
      {SeverityIcon && (
        <SeverityIcon
          aria-hidden="true"
          data-testid={`${testId}-severity-icon`}
          className={toastSeverityIconVariants({ severity, layout: "rail" })}
        />
      )}
      <span className="min-w-0 flex-1 truncate leading-snug" title={message}>
        {message}
      </span>
      {linkAction && <RailActionButton action={linkAction} role="link" focusableWhenDisabled={focusableWhenDisabled} />}
      {actions.length > 0 && (
        <div
          className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5 touch:gap-y-3.5"
          data-testid={isDecision ? `${testId}-action-pair` : undefined}
        >
          {actions.map((action, index) => (
            <RailActionButton
              key={action.label}
              action={action}
              focusableWhenDisabled={focusableWhenDisabled}
              role={resolveRailActionRole(isDecision, index === actions.length - 1)}
            />
          ))}
        </div>
      )}
      {showClose && (
        <Button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          variant="ghost"
          size="icon"
          className={cn(
            "relative shrink-0 text-foreground-soft hover:text-foreground",
            TOAST_CLOSE_TOUCH_HIT_AREA_CLASS_NAME,
          )}
        >
          <X aria-hidden="true" viewBox="2 2 20 20" strokeWidth={1.5} className="size-3.5" />
        </Button>
      )}
      {progress !== undefined && (
        <div className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-b-md bg-surface-1/72">
          {progress != null ? (
            <div
              className="h-full w-full origin-left bg-primary transition-transform duration-200 motion-reduce:transition-none"
              style={{ transform: `scaleX(${clampProgressWidth(progress) / 100})` }}
            />
          ) : (
            <div className="h-full w-1/3 animate-indeterminate bg-primary" />
          )}
        </div>
      )}
    </>
  );
}

type RailActionButtonProps = {
  action: ToastAction;
  role: RailActionRole;
  focusableWhenDisabled: boolean;
};

function RailActionButton({ action, role, focusableWhenDisabled }: RailActionButtonProps) {
  return (
    <Button
      type="button"
      onClick={action.onClick}
      disabled={resolveActionDisabled(action.disabled)}
      focusableWhenDisabled={focusableWhenDisabled}
      variant={RAIL_ACTION_BUTTON_VARIANTS[role]}
      size="multiline"
      data-action-role={role === "link" ? undefined : role}
      className={railActionVariants({ role })}
    >
      {action.label}
    </Button>
  );
}
