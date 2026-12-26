import { cva } from "class-variance-authority";
import { cn } from "cn";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { UpdaterPendingLiveRegion, UpdaterPendingSlot } from "@/components/app-shell/updater-pending-view";
import { useToastFocusRestoration } from "@/components/app-shell/use-toast-focus-restoration";
import { isAddedFeedActionBlocked } from "@/components/reader/hooks/feed-dialogs/added-feed-toast";
import { TOAST_EXIT_DURATION_MS } from "@/constants/ui-runtime";
import {
  APP_TOAST_PLACEMENTS,
  AppToastBottomStack,
  AppToastProtectedGroup,
  AppToastRailLayout,
  AppToastStack,
  AppToastView,
} from "@/design-system";
import {
  type BrowserRailToastBounds,
  getBrowserRailToastBounds,
  subscribeBrowserRailToastBounds,
} from "@/lib/browser/browser-rail-toast-bounds";
import { getDefaultDocument } from "@/lib/dom/document";
import type { ToastData } from "@/lib/ui/toast.types";
import { getToastIdentityId, orderToastRailNodes, resolveToastStackPresentation } from "@/lib/ui/toast-stack";
import { useUiStore } from "@/stores/ui-store";

const TOAST_ANNOUNCEMENT_CLEAR_DELAY_MS = 1_000;
export const notificationStack = cva("pointer-events-none fixed right-4 flex flex-col items-end gap-2", {
  variants: {
    aboveAccountActions: { true: "top-20 sm:top-4", false: "bottom-4" },
  },
});

function useExitingToast(toast: ToastData | null) {
  const [lastToast, setLastToast] = useState(toast);
  useEffect(() => {
    if (toast) {
      setLastToast(toast);
      return;
    }
    if (!lastToast) return;
    const timer = window.setTimeout(() => setLastToast(null), TOAST_EXIT_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [lastToast, toast]);
  return toast ?? lastToast;
}

export function NotificationToasts({ topAnchored }: { topAnchored: boolean }) {
  const toastMessage = useUiStore((state) => state.toastMessage);
  const toastStack = useUiStore((state) => state.toastStack);
  const toastStackExpanded = useUiStore((state) => state.toastStackExpanded);
  const setToastStackExpanded = useUiStore((state) => state.setToastStackExpanded);
  const clearToast = useUiStore((state) => state.clearToast);
  const currentOperation = useUiStore((state) => state.operationToast);
  const currentCompanion = useUiStore((state) => state.companionToast);
  const clearOperationToast = useUiStore((state) => state.clearOperationToast);
  const browserUrl = useUiStore((state) => (state.settingsOpen ? null : state.browserUrl));
  const railBounds = useSyncExternalStore(subscribeBrowserRailToastBounds, getBrowserRailToastBounds, () => null);
  useToastFocusRestoration();
  const renderedToast = useExitingToast(toastMessage);
  const operationToast = useExitingToast(currentOperation);
  const companion = useExitingToast(currentCompanion);
  const { visibleOrdinaryStack, protectedStack, usesPrimaryStack, usesSecondaryStack, inRail, fitActions } =
    resolveToastStackPresentation({
      toastMessage,
      renderedToast,
      toastStack,
      operationToast,
      companionToast: companion,
      browserUrl,
      railBounds,
    });
  const toastPlacement = inRail ? APP_TOAST_PLACEMENTS.browserRail : APP_TOAST_PLACEMENTS.bottomRight;
  const stackClassName = fitActions ? "min-w-0 max-w-full" : undefined;
  const stackProps = {
    onClose: (toast: ToastData) => clearToast(toast),
    expanded: toastStackExpanded,
    onExpandedChange: setToastStackExpanded,
    placement: toastPlacement,
    railBounds: inRail ? railBounds : null,
    expandOnHover: !inRail && !fitActions,
    className: stackClassName,
  };
  const primary = usesPrimaryStack ? (
    <AppToastStack key="primary" toasts={visibleOrdinaryStack} testId="app-toast" {...stackProps} />
  ) : (
    <NotificationToastSlot
      key="primary"
      toastMessage={renderedToast}
      onClose={() => clearToast()}
      browserRail={inRail}
      grouped={fitActions}
      railBounds={railBounds}
      ending={!toastMessage}
    />
  );
  const protectedCards = (
    <NotificationProtectedToasts
      key="protected"
      toasts={protectedStack}
      browserRail={inRail}
      grouped={fitActions || !inRail}
      railBounds={railBounds}
      onClose={(toast) => clearToast(toast)}
    />
  );
  const secondaryStack = usesSecondaryStack ? (
    <AppToastStack key="secondary-stack" toasts={visibleOrdinaryStack} {...stackProps} />
  ) : null;
  const operations = [
    { slot: "operationToast", toast: operationToast, current: currentOperation },
    { slot: "companionToast", toast: companion, current: currentCompanion },
  ] as const;
  const followups = operations.map(({ slot, toast, current }) => (
    <NotificationToastSlot
      key={slot}
      toastMessage={toast}
      onClose={() => clearOperationToast(slot)}
      browserRail={inRail}
      grouped={fitActions}
      railBounds={railBounds}
      ending={!current}
      testId={toast?.variant === "opml-export" ? "opml-export-toast" : "feed-added-toast"}
    />
  ));

  const toastNodes = orderToastRailNodes(
    inRail || fitActions,
    {
      primary,
      protectedCards,
      secondaryStack,
      followups,
    },
    topAnchored,
  );
  return (
    <NotificationRailStack
      topAnchored={topAnchored}
      fitActions={fitActions}
      inRail={inRail}
      railBounds={railBounds}
      toastNodes={toastNodes}
    />
  );
}

function NotificationRailStack({
  topAnchored,
  fitActions,
  inRail,
  railBounds,
  toastNodes,
}: {
  topAnchored: boolean;
  fitActions: boolean;
  inRail: boolean;
  railBounds: BrowserRailToastBounds | null;
  toastNodes: readonly ReactNode[];
}) {
  const standalonePending = !fitActions && inRail;
  const pendingAfterToasts = topAnchored || fitActions || standalonePending;
  const pendingSlot = (
    <UpdaterPendingSlot key="updater-pending" standalone={standalonePending} afterToasts={pendingAfterToasts} />
  );
  const railChildren = pendingAfterToasts ? [...toastNodes, pendingSlot] : [pendingSlot, ...toastNodes];

  return (
    <AppToastBottomStack bounded={!inRail && !fitActions} topAnchored={topAnchored}>
      <AppToastRailLayout key="toast-rail" grouped={fitActions} railBounds={inRail ? railBounds : null}>
        {railChildren}
      </AppToastRailLayout>
    </AppToastBottomStack>
  );
}

function NotificationProtectedToasts({
  toasts,
  browserRail,
  grouped,
  railBounds,
  onClose,
}: {
  toasts: readonly ToastData[];
  browserRail: boolean;
  grouped: boolean;
  railBounds: BrowserRailToastBounds | null;
  onClose: (toast: ToastData) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <AppToastProtectedGroup bounded={false}>
      {toasts.map((toast, index) => (
        <NotificationToastSlot
          key={`protected-${getToastIdentityId(toast)}`}
          toastMessage={toast}
          onClose={() => onClose(toast)}
          browserRail={browserRail}
          grouped={grouped}
          railBounds={railBounds}
          testId={`app-toast-protected-${index}`}
        />
      ))}
    </AppToastProtectedGroup>
  );
}

type NotificationToastSlotProps = {
  toastMessage: ToastData | null;
  onClose: () => void;
  browserRail: boolean;
  grouped: boolean;
  railBounds: BrowserRailToastBounds | null;
  ending?: boolean;
  testId?: string;
};

function NotificationToastSlot({
  toastMessage,
  onClose,
  browserRail,
  grouped,
  railBounds,
  ending,
  testId,
}: NotificationToastSlotProps) {
  const blocked = useUiStore((state) => toastMessage?.variant === "feed-added" && isAddedFeedActionBlocked(state));
  if (!toastMessage) return null;
  const visibleToast = blocked
    ? { ...toastMessage, actions: toastMessage.actions?.map((action) => ({ ...action, disabled: true })) }
    : toastMessage;

  return (
    <div className={cn("pointer-events-auto shrink-0", grouped && "min-w-0 max-w-full")}>
      <AppToastView
        railBounds={railBounds}
        toastMessage={visibleToast}
        onClose={onClose}
        position={browserRail && !grouped ? "fixed" : "static"}
        placement={browserRail ? APP_TOAST_PLACEMENTS.browserRail : APP_TOAST_PLACEMENTS.bottomRight}
        ending={ending}
        testId={testId}
      />
    </div>
  );
}

export function ToastLiveRegion() {
  const toastAnnouncements = useUiStore((state) => state.toastAnnouncements);
  const clearToastAnnouncement = useUiStore((state) => state.clearToastAnnouncement);

  useEffect(() => {
    if (toastAnnouncements.length === 0) {
      return;
    }

    const announcementIds = toastAnnouncements.map((announcement) => announcement.id);
    const timer = window.setTimeout(() => {
      for (const id of announcementIds) {
        clearToastAnnouncement(id);
      }
    }, TOAST_ANNOUNCEMENT_CLEAR_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [clearToastAnnouncement, toastAnnouncements]);

  const portalTarget = getDefaultDocument()?.body;
  if (!portalTarget) {
    return null;
  }

  // Rendered under body, not the app root: modal dialogs hide the root from assistive tech.
  return createPortal(
    <>
      <UpdaterPendingLiveRegion />
      <output
        aria-live="polite"
        aria-atomic="false"
        className="sr-only"
        data-testid="toast-live-region"
        data-dialog-inert-exempt=""
      >
        {toastAnnouncements.map((announcement) => (
          <div key={announcement.id}>{announcement.message}</div>
        ))}
      </output>
    </>,
    portalTarget,
  );
}
