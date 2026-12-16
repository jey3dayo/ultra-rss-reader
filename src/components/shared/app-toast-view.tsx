import { cva } from "class-variance-authority";
import { cn } from "cn";
import { X } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MOTION_POPUP_SURFACE_CLASS_NAME } from "@/constants";
import type { BrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import type { ToastAction, ToastData } from "@/lib/ui/toast.types";
import { segmentToastMessage, type ToastMessageSentence } from "@/lib/ui/toast-message";
import { APP_STACKING_CLASS_NAMES } from "@/lib/window/window-chrome";
import { Button } from "../ui/button";
import {
  clampProgressWidth,
  resolveActionDisabled,
  TOAST_CLOSE_TOUCH_HIT_AREA_CLASS_NAME,
  TOAST_LINK_ACTION_CLASS_NAME,
  TOAST_PRIMARY_ACTION_CLASS_NAME,
  TOAST_SEVERITY_ICONS,
  toastSeverityIconVariants,
} from "./app-toast-parts";
import {
  APP_TOAST_BROWSER_RAIL_POSITION_CLASS_NAME,
  APP_TOAST_PLACEMENTS,
  type AppToastPlacement,
} from "./app-toast-placement";
import { AppToastRailContent } from "./app-toast-rail-content";

type AppToastViewProps = {
  toastMessage: ToastData;
  onClose: () => void;
  position?: "fixed" | "static";
  placement?: AppToastPlacement;
  testId?: string;
  ending?: boolean;
  hideClose?: boolean;
  /** Measured free span of the web preview rail; without it the rail placement falls back to viewport-based bounds. */
  railBounds?: BrowserRailToastBounds | null;
};

const UPDATE_TOAST_WIDTH_CLASS_NAME = "w-[min(320px,calc(100vw-2rem))]";

const toastBorderVariants = cva("", {
  variants: {
    severity: {
      info: "border-border",
      success: "border-border",
      warning: "border-state-warning-border",
      error: "border-state-danger-border",
    },
  },
  defaultVariants: { severity: "info" },
});

// The fallback rail bounds clear a full-window rail: leading (inset + 4 buttons) and trailing (inset + 2 buttons).
const toastSurfaceVariants = cva("flex rounded-md border bg-card text-foreground", {
  variants: {
    rail: {
      false: "max-w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 px-3 py-2 text-sm shadow-elevation-2 touch:gap-y-3.5",
      true: "items-center gap-2 py-0.5 pr-0.5 pl-3 text-xs shadow-elevation-1",
    },
  },
});

const TOAST_STACKED_ACTION_CLASS_NAME =
  "relative touch:min-h-8 touch:after:absolute touch:after:-inset-x-px touch:after:-inset-y-[calc(--spacing(1.5)+1px)]";

const toastActionsVariants = cva("flex min-w-0 flex-wrap items-center gap-2 touch:gap-y-3.5", {
  variants: {
    align: { start: "", end: "justify-end" },
    indent: { true: "pl-6" },
  },
});

const toastDecisionActionVariants = cva(cn(TOAST_STACKED_ACTION_CLASS_NAME, "min-w-16 text-xs"), {
  variants: { primary: { true: TOAST_PRIMARY_ACTION_CLASS_NAME } },
});

function renderSegmentsWithBreaks(segments: string[]): ReactNode[] {
  let offset = 0;
  return segments.map((segment, index) => {
    const startOffset = offset;
    offset += segment.length;
    return (
      <Fragment key={startOffset}>
        {segment}
        {index < segments.length - 1 && <wbr />}
      </Fragment>
    );
  });
}

// Each sentence of a multi-sentence message is an inline-block, so a line breaks after 「。」 before it breaks
// inside the next sentence. A single sentence stays unwrapped to keep the text directly in the message element.
function renderToastMessage(message: string, sentences: ToastMessageSentence[] | null): ReactNode {
  if (sentences === null) return message;
  if (sentences.length === 1) {
    const [sentence] = sentences;
    return [...renderSegmentsWithBreaks(sentence.segments), sentence.trailingWhitespace];
  }
  let offset = 0;
  return sentences.map((sentence) => {
    const startOffset = offset;
    offset += sentence.segments.join("").length + sentence.trailingWhitespace.length;
    return (
      <Fragment key={startOffset}>
        <span className="inline-block max-w-full">{renderSegmentsWithBreaks(sentence.segments)}</span>
        {sentence.trailingWhitespace}
      </Fragment>
    );
  });
}

function resolveToastPosition({
  position,
  placement,
  railBounds,
}: Pick<AppToastViewProps, "position" | "placement" | "railBounds">): {
  showInBrowserRail: boolean;
  className: string;
  style?: { right: number; maxWidth: number };
} {
  const showInBrowserRail = placement === APP_TOAST_PLACEMENTS.browserRail;
  if (position === "static") {
    return {
      showInBrowserRail,
      className: showInBrowserRail
        ? "relative min-w-0 max-w-[min(22rem,calc(100vw-2rem))] flex-wrap touch:gap-y-3.5 [&>span]:min-w-12"
        : "relative",
    };
  }
  if (!showInBrowserRail) {
    return { showInBrowserRail, className: cn("fixed right-4 bottom-4", APP_STACKING_CLASS_NAMES.toast) };
  }
  return {
    showInBrowserRail,
    className: cn(
      APP_TOAST_BROWSER_RAIL_POSITION_CLASS_NAME,
      APP_STACKING_CLASS_NAMES.toast,
      "max-w-[max(12rem,min(32rem,calc(100vw-25rem)))]",
    ),
    style: railBounds ? { right: railBounds.rightInsetPx, maxWidth: railBounds.maxWidthPx } : undefined,
  };
}

export function AppToastView({
  toastMessage,
  onClose,
  position = "fixed",
  placement = APP_TOAST_PLACEMENTS.bottomRight,
  testId = "app-toast",
  ending = false,
  hideClose = false,
  railBounds = null,
}: AppToastViewProps) {
  const { t, i18n } = useTranslation("common");
  const { message, completionMessage, progress, actions, linkAction, variant, severity, coalesce } = toastMessage;
  const SeverityIcon = severity ? TOAST_SEVERITY_ICONS[severity] : undefined;
  const toastPosition = resolveToastPosition({ position, placement, railBounds });
  const { showInBrowserRail } = toastPosition;
  // A decision toast (primary + trailing dismiss action) uses the form action-pair pattern:
  // right-aligned, quiet secondary first, primary-filled CTA last, and no duplicate corner ×.
  const isDecision = (actions?.length ?? 0) >= 2 && variant !== "sync-recovery";
  const showClose = !isDecision && !hideClose;
  const orderedActions = isDecision && actions ? [...actions.slice(1), actions[0]] : (actions ?? []);
  const contentProps = {
    message,
    severity,
    SeverityIcon,
    progress,
    actions: orderedActions,
    focusableWhenDisabled: variant === "opml-export",
    linkAction,
    isDecision,
    showClose,
    closeLabel: t("close"),
    onClose,
    testId,
  };

  return (
    <div
      data-open
      data-ending-style={ending ? "" : undefined}
      data-side={showInBrowserRail ? "bottom" : "top"}
      data-testid={testId}
      aria-hidden={ending || undefined}
      inert={ending || undefined}
      style={toastPosition.style}
      className={cn(
        MOTION_POPUP_SURFACE_CLASS_NAME,
        toastPosition.className,
        toastSurfaceVariants({ rail: showInBrowserRail }),
        toastBorderVariants({ severity }),
        "[--toast-accent:color-mix(in_srgb,var(--primary)_68%,var(--foreground))]",
        "[--toast-accent-hover:color-mix(in_srgb,var(--primary)_58%,var(--foreground))]",
        variant === "update" && UPDATE_TOAST_WIDTH_CLASS_NAME,
        variant === "update" && "gap-3 px-4 py-3",
      )}
    >
      {showInBrowserRail ? (
        <AppToastRailContent {...contentProps} message={formatRailMessage(message, completionMessage)} />
      ) : (
        <AppToastStackedContent
          {...contentProps}
          coalesced={coalesce !== undefined}
          completionMessage={completionMessage}
          sentences={segmentToastMessage(message, i18n.language)}
        />
      )}
    </div>
  );
}

function AppToastStackedContent({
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
  coalesced,
  completionMessage,
  sentences,
}: Parameters<typeof AppToastRailContent>[0] & {
  coalesced: boolean;
  completionMessage?: string;
  sentences: ToastMessageSentence[] | null;
}) {
  const quietActions = isDecision ? [] : actions;
  return (
    <>
      <div className={cn("flex items-center", showClose && "min-h-8")}>
        <div className={cn("relative flex min-w-0 flex-1 items-start gap-2 leading-snug", showClose && "pr-8")}>
          {SeverityIcon && (
            <SeverityIcon
              aria-hidden="true"
              data-testid={`${testId}-severity-icon`}
              className={toastSeverityIconVariants({ severity })}
            />
          )}
          <span
            className={cn(
              "min-w-0 flex-1 break-keep whitespace-normal [overflow-wrap:anywhere]",
              // Only a coalesced toast can grow long enough (every kept name is listed) to need a scroll cap.
              coalesced && "max-h-32 overflow-y-auto",
            )}
          >
            {renderToastMessage(message, sentences)}
            <ToastCompletionMessage message={completionMessage} />
          </span>
          {showClose && (
            <Button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              variant="ghost"
              size="icon"
              className={cn(
                "absolute -right-3 top-[calc((1lh-2rem)/2)] shrink-0 leading-[inherit]",
                TOAST_CLOSE_TOUCH_HIT_AREA_CLASS_NAME,
                "touch:after:-right-px touch:after:-left-[calc(--spacing(3)+1px)]",
                "text-[length:inherit] text-foreground-soft hover:text-foreground",
              )}
            >
              <X aria-hidden="true" viewBox="2 2 20 20" strokeWidth={1.5} className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      {progress !== undefined && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-1/72">
          {progress != null ? (
            <div
              className={cn(
                "h-full w-full origin-left bg-primary transition-transform duration-200",
                "motion-reduce:transition-none",
              )}
              style={{
                transform: `scaleX(${clampProgressWidth(progress) / 100})`,
              }}
            />
          ) : (
            <div className="h-full w-1/3 animate-indeterminate rounded-full bg-primary" />
          )}
        </div>
      )}
      {(actions.length > 0 || linkAction) && (
        <div
          className={toastActionsVariants({
            align: isDecision ? "end" : "start",
            indent: !isDecision && !!SeverityIcon,
          })}
        >
          {quietActions.map((action) => (
            <ToastLinkAction key={action.label} action={action} focusableWhenDisabled={focusableWhenDisabled} />
          ))}
          {linkAction && <ToastLinkAction action={linkAction} focusableWhenDisabled={focusableWhenDisabled} />}
          {isDecision && (
            <div className={toastActionsVariants({ align: "end" })} data-testid={`${testId}-action-pair`}>
              {actions.map((action, index) => {
                const isPrimary = index === actions.length - 1;
                return (
                  <Button
                    key={action.label}
                    type="button"
                    onClick={action.onClick}
                    disabled={resolveActionDisabled(action.disabled)}
                    focusableWhenDisabled={focusableWhenDisabled}
                    variant={isPrimary ? "default" : "outline"}
                    size="multiline"
                    data-action-role={isPrimary ? "primary" : "secondary"}
                    className={toastDecisionActionVariants({ primary: isPrimary })}
                  >
                    <span className="min-w-0">{action.label}</span>
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function formatRailMessage(message: string, completionMessage?: string) {
  return completionMessage ? `${message} ${completionMessage}` : message;
}

function ToastCompletionMessage({ message }: { message?: string }) {
  return message ? <span className="mt-1 block text-foreground-soft">{message}</span> : null;
}

type ToastLinkActionProps = {
  action: ToastAction;
  focusableWhenDisabled: boolean;
};

function ToastLinkAction({ action, focusableWhenDisabled }: ToastLinkActionProps) {
  return (
    <Button
      type="button"
      onClick={action.onClick}
      disabled={resolveActionDisabled(action.disabled)}
      focusableWhenDisabled={focusableWhenDisabled}
      variant="ghost"
      size="multiline"
      className={cn(
        TOAST_STACKED_ACTION_CLASS_NAME,
        "justify-start px-0 text-start touch:min-w-11",
        TOAST_LINK_ACTION_CLASS_NAME,
      )}
    >
      <span className="min-w-0">{action.label}</span>
    </Button>
  );
}
