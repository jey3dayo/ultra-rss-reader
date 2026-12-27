import { cn } from "cn";
import { ChevronLeft, ChevronRight, ExternalLink, RotateCw, X } from "lucide-react";
import type { ReactNode } from "react";
import { cloneElement, isValidElement, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MOTION_BROWSER_LOADING_BAR_CLASS_NAME } from "@/constants/motion";
import { IconToolbarSurfaceButton, IndeterminateProgress, TooltipProvider } from "@/design-system";
import type {
  BrowserOverlayChromeController,
  BrowserOverlayLoadingFeedback,
  BrowserOverlayToolbarAction,
  BrowserViewSurfacePresentation,
} from "./browser-view.types";
import { useBrowserRailToastBoundsPublisher } from "./hooks/browser/use-browser-rail-toast-bounds-publisher";

const ACCEPTED_ACTION_SPIN_MS = 1_000;
const BROWSER_CHROME_ICON_CLASS_NAME = "size-5";

type BrowserOverlayChromeProps =
  | {
      controller: BrowserOverlayChromeController;
      presentation: Pick<BrowserViewSurfacePresentation, "leadingActionSurface" | "actionButtonSurface">;
      closeWebPreviewLabel: string;
      toolbarActions?: BrowserOverlayToolbarAction[];
      loadingFeedback?: BrowserOverlayLoadingFeedback | null;
    }
  | {
      closeLabel: string;
      onClose: () => void;
    };

function isCloseOnlyProps(
  props: BrowserOverlayChromeProps,
): props is Extract<BrowserOverlayChromeProps, { closeLabel: string }> {
  return "closeLabel" in props;
}

function BrowserOverlayCloseOnlyChrome({
  closeLabel,
  onClose,
}: Extract<BrowserOverlayChromeProps, { closeLabel: string }>) {
  return (
    <IconToolbarSurfaceButton label={closeLabel} onClick={onClose} variant="chrome">
      <X aria-hidden="true" className={BROWSER_CHROME_ICON_CLASS_NAME} />
    </IconToolbarSurfaceButton>
  );
}

function BrowserOverlayIconAction({
  actionKey,
  compact,
  label,
  onClick,
  disabled = false,
  spinning = false,
  tooltipSide,
  children,
}: {
  actionKey: string;
  compact: boolean;
  label: string;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
  spinning?: boolean;
  tooltipSide?: "top" | "right" | "bottom" | "left";
  children: ReactNode;
}) {
  const content = isValidElement<{ className?: string }>(children)
    ? cloneElement(children, {
        className: cn(
          children.props.className,
          BROWSER_CHROME_ICON_CLASS_NAME,
          spinning && "animate-spin motion-reduce:animate-none",
        ),
      })
    : children;

  return (
    <IconToolbarSurfaceButton
      key={actionKey}
      compact={compact}
      variant="chrome"
      label={label}
      onClick={() => {
        void onClick();
      }}
      disabled={disabled}
      tooltipSide={tooltipSide}
    >
      {content}
    </IconToolbarSurfaceButton>
  );
}

export function BrowserOverlayChrome(props: BrowserOverlayChromeProps) {
  const { t } = useTranslation("reader");
  const [activeFeedbackAction, setActiveFeedbackAction] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const leadingActionsRef = useRef<HTMLDivElement>(null);
  const trailingActionsRef = useRef<HTMLDivElement>(null);
  const railFreeSpan = useBrowserRailToastBoundsPublisher(
    leadingActionsRef,
    trailingActionsRef,
    !isCloseOnlyProps(props),
  );

  const clearAcceptedFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current === null) {
      return;
    }

    try {
      window.clearTimeout(feedbackTimerRef.current);
    } catch {
      // Timer cleanup should not make browser chrome controls unusable.
    }
    feedbackTimerRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearAcceptedFeedbackTimer();
    };
  }, [clearAcceptedFeedbackTimer]);

  if (isCloseOnlyProps(props)) {
    return <BrowserOverlayCloseOnlyChrome {...props} />;
  }

  const { controller, presentation, closeWebPreviewLabel, toolbarActions, loadingFeedback } = props;

  const startAcceptedFeedback = (actionKey: string) => {
    setActiveFeedbackAction(actionKey);
    clearAcceptedFeedbackTimer();

    try {
      feedbackTimerRef.current = window.setTimeout(() => {
        setActiveFeedbackAction(null);
        feedbackTimerRef.current = null;
      }, ACCEPTED_ACTION_SPIN_MS);
    } catch {
      setActiveFeedbackAction(null);
      feedbackTimerRef.current = null;
    }
  };

  return (
    <TooltipProvider>
      {loadingFeedback ? (
        <div
          data-testid="browser-webview-loading-status"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-label={loadingFeedback.accessibleLabel}
          style={{
            top: `${controller.geometry.chromeRail.top}px`,
            height: `${controller.geometry.chromeRail.height}px`,
            ...(railFreeSpan
              ? { left: `${railFreeSpan.left}px`, width: `${railFreeSpan.width}px` }
              : { right: `${controller.geometry.chrome.action.right}px` }),
          }}
          className="pointer-events-none absolute z-[60] flex min-w-0 items-center justify-end overflow-hidden"
        >
          <span
            className={cn("min-w-0 truncate text-xs text-foreground-soft", !railFreeSpan && "max-w-[min(18rem,40vw)]")}
          >
            {loadingFeedback.label}
          </span>
        </div>
      ) : null}
      <div
        data-testid="browser-overlay-leading-action"
        style={{
          left: `${controller.geometry.chrome.leading.left}px`,
          top: `${controller.geometry.chrome.leading.top}px`,
          height: `${controller.geometry.chrome.action.size}px`,
        }}
        className="pointer-events-none absolute z-[60] flex items-center"
      >
        <div
          ref={leadingActionsRef}
          data-testid="browser-overlay-chrome"
          className="pointer-events-auto flex items-center gap-0"
        >
          <BrowserOverlayIconAction
            actionKey="close-web-preview"
            compact={presentation.leadingActionSurface.compact}
            label={closeWebPreviewLabel}
            tooltipSide="right"
            onClick={controller.handleCloseOverlay}
          >
            <X aria-hidden="true" className="size-4" />
          </BrowserOverlayIconAction>
          <BrowserOverlayIconAction
            actionKey="browser-back"
            compact={presentation.leadingActionSurface.compact}
            label={t("web_back")}
            tooltipSide="right"
            onClick={() => {
              startAcceptedFeedback("browser-back");
              return controller.handleGoBack();
            }}
            disabled={!controller.browserState?.can_go_back}
            spinning={activeFeedbackAction === "browser-back"}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </BrowserOverlayIconAction>
          <BrowserOverlayIconAction
            actionKey="browser-forward"
            compact={presentation.leadingActionSurface.compact}
            label={t("web_forward")}
            tooltipSide="right"
            onClick={() => {
              startAcceptedFeedback("browser-forward");
              return controller.handleGoForward();
            }}
            disabled={!controller.browserState?.can_go_forward}
            spinning={activeFeedbackAction === "browser-forward"}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </BrowserOverlayIconAction>
          <BrowserOverlayIconAction
            actionKey="reload-web-preview"
            compact={presentation.leadingActionSurface.compact}
            label={t("reload_page")}
            tooltipSide="right"
            onClick={() => {
              startAcceptedFeedback("reload-web-preview");
              return controller.handleReload();
            }}
            disabled={!controller.browserState}
            spinning={activeFeedbackAction === "reload-web-preview"}
          >
            <RotateCw aria-hidden="true" className="size-4" />
          </BrowserOverlayIconAction>
        </div>
      </div>
      <div
        data-testid="browser-overlay-actions"
        style={{
          right: `${controller.geometry.chrome.action.right}px`,
          top: `${controller.geometry.chrome.action.top}px`,
          height: `${controller.geometry.chrome.action.size}px`,
        }}
        className="pointer-events-none absolute z-[60] flex items-center"
      >
        <div
          ref={trailingActionsRef}
          data-testid="browser-overlay-trailing-actions"
          className="pointer-events-auto flex items-center gap-0"
        >
          <BrowserOverlayIconAction
            actionKey="open-external-browser"
            compact={presentation.actionButtonSurface.compact}
            label={t("open_in_external_browser")}
            tooltipSide="left"
            onClick={controller.handleOpenExternal}
            disabled={!controller.browserState}
          >
            <ExternalLink aria-hidden="true" className="size-4" />
          </BrowserOverlayIconAction>
          {controller.geometry.ultraCompact
            ? null
            : toolbarActions?.map((action) => (
                <BrowserOverlayIconAction
                  key={action.key}
                  actionKey={action.key}
                  compact={presentation.actionButtonSurface.compact}
                  label={action.label}
                  tooltipSide="left"
                  onClick={() => controller.handleCurrentPageLink(action.onClick)}
                  disabled={!controller.browserState || action.disabled}
                >
                  {action.icon}
                </BrowserOverlayIconAction>
              ))}
        </div>
      </div>
      {loadingFeedback ? (
        <IndeterminateProgress
          data-testid="browser-webview-loading-bar"
          aria-hidden="true"
          className={cn(MOTION_BROWSER_LOADING_BAR_CLASS_NAME, "pointer-events-none absolute z-[60]")}
          style={{
            left: `${controller.geometry.chromeRail.left}px`,
            right: `${controller.geometry.chromeRail.right}px`,
            top: `${controller.geometry.chromeRail.top + controller.geometry.chromeRail.height - 2}px`,
          }}
        />
      ) : null}
    </TooltipProvider>
  );
}
