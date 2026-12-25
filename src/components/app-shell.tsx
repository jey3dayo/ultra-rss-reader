import { cva } from "class-variance-authority";
import { cn } from "cn";
import {
  Activity,
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  preloadSettingsModalModuleForDev,
  resetSettingsModalPreloadSession,
} from "@/components/app-shell/settings-modal-preload";
import { shouldStartDesktopTitlebarDrag } from "@/components/app-shell/titlebar-drag";
import {
  UpdaterPendingBoundView,
  UpdaterPendingLiveRegion,
  UpdaterPendingView,
} from "@/components/app-shell/updater-pending-view";
import { useToastFocusRestoration } from "@/components/app-shell/use-toast-focus-restoration";
import { isAddedFeedActionBlocked } from "@/components/reader/hooks/feed-dialogs/added-feed-toast";
import { ReleaseNotesDialog } from "@/components/settings/release-notes-dialog";
import { TOAST_EXIT_DURATION_MS } from "@/constants/ui-runtime";
import {
  APP_TOAST_PLACEMENTS,
  AppToastBottomStack,
  AppToastProtectedGroup,
  AppToastRailLayout,
  AppToastStack,
  AppToastView,
} from "@/design-system";
import { useUpgradeNotice } from "@/hooks/updater/use-upgrade-notice";
import {
  type BrowserRailToastBounds,
  getBrowserRailToastBounds,
  subscribeBrowserRailToastBounds,
} from "@/lib/browser/browser-rail-toast-bounds";
import { registerBrowserWebviewDevCleanup } from "@/lib/browser/browser-webview-dev-cleanup";
import { getDefaultDocument } from "@/lib/dom/document";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import type { ToastData } from "@/lib/ui/toast.types";
import { getToastIdentityId, orderToastRailNodes, resolveToastStackPresentation } from "@/lib/ui/toast-stack";
import {
  APP_STACKING_CLASS_NAMES,
  hasTauriRuntime,
  LAYER_POINTER_EVENT_CLASS_NAMES,
  shouldUseDesktopOverlayTitlebar,
} from "@/lib/window/window-chrome";
import { bindWindowEvents, createPointerEventListener } from "@/lib/window/window-events";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { useReconcileReaderAccountSelection } from "../hooks/use-accounts";
import { useAppIconTheme } from "../hooks/use-app-icon-theme";
import { useBadge } from "../hooks/use-badge";
import { useBreakpoint } from "../hooks/use-breakpoint";
import { useKeyboard } from "../hooks/use-keyboard";
import { useMenuEvents } from "../hooks/use-menu-events";
import { useMouseNavigation } from "../hooks/use-mouse-navigation";
import { useUpdater } from "../hooks/use-updater";
import { useWindowAlwaysOnTop } from "../hooks/use-window-always-on-top";
import {
  attachTauriListeners,
  listenTauriEvent,
  TAURI_EVENT_LISTENER_FAILURE_EVENT,
} from "../lib/runtime/tauri-event-listeners";
import { startWindowDragging } from "../lib/window/tauri-window";
import { usePlatformStore } from "../stores/platform-store";
import { usePreferencesStore } from "../stores/preferences-store";
import { useUiStore } from "../stores/ui-store";
import { AppConfirmDialog } from "./app-confirm-dialog";
import { AppLayout } from "./app-layout";

const TOAST_ANNOUNCEMENT_CLEAR_DELAY_MS = 1_000;
const notificationStack = cva("pointer-events-none fixed right-4 flex flex-col items-end gap-2", {
  variants: {
    aboveAccountActions: { true: "top-20 sm:top-4", false: "bottom-4" },
  },
});

const LazyFocusDebugHud = lazy(async () => {
  const mod = await import("./app-shell/focus-debug-hud");
  return { default: mod.FocusDebugHud };
});

const LazyCommandPalette = lazy(async () => {
  const mod = await import("./reader/command-palette");
  return { default: mod.CommandPalette };
});

const LazyShortcutsHelpModal = lazy(async () => {
  const mod = await import("./reader/shortcuts-help-modal");
  return { default: mod.ShortcutsHelpModal };
});

async function loadSettingsModalModule() {
  await loadI18nResourceNamespace(i18n, "settings");
  return import("./settings/settings-modal");
}

const SETTINGS_MODAL_PRELOAD_FAILURE_TOAST = "設定画面の読み込みに失敗しました。アプリの再読み込みを試してください。";
const LAZY_CHUNK_FAILURE_TOAST = "画面の読み込みに失敗しました。アプリの再読み込みを試してください。";
const MAIN_WINDOW_CLOSE_BLOCKED_EVENT = "main-window-close-blocked";
const MAIN_WINDOW_CLOSE_BLOCKED_TOAST = "未保存または実行中の処理があるため、終了前に確認してください。";

function reportLazyChunkFailure(message: string) {
  useUiStore.getState().showToast({ message, severity: "error" });
}

async function startDesktopTitlebarDrag() {
  await startWindowDragging();
}

function reportSettingsModalPreloadFailure(error: unknown) {
  console.error("Failed to preload settings modal.", error);
  reportLazyChunkFailure(SETTINGS_MODAL_PRELOAD_FAILURE_TOAST);
}

function reportSettingsModalPreloadRetryFailure(error: unknown) {
  console.error("Failed to retry settings modal preload.", error);
}

preloadSettingsModalModuleForDev(loadSettingsModalModule, {
  onInitialFailure: reportSettingsModalPreloadFailure,
  onRetryFailure: reportSettingsModalPreloadRetryFailure,
});
registerBrowserWebviewDevCleanup();

const LazySettingsModal = lazy(async () => {
  const mod = await loadSettingsModalModule();
  return { default: mod.SettingsModal };
});

const TAURI_EVENT_LISTENER_FAILURE_TOAST = "デスクトップ連携の一部を開始できませんでした。";

type AppShellErrorBoundaryProps = {
  children: ReactNode;
  fallback?: ReactNode;
  onTelemetryError?: (error: Error) => void;
  onUserRecoveryRequired?: () => void;
};

type AppShellErrorBoundaryState = {
  hasError: boolean;
};

class AppShellErrorBoundary extends Component<AppShellErrorBoundaryProps, AppShellErrorBoundaryState> {
  state: AppShellErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): AppShellErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    this.props.onTelemetryError?.(error);
    this.props.onUserRecoveryRequired?.();
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null;
    }

    return this.props.children;
  }
}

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

function NotificationToasts({ topAnchored }: { topAnchored: boolean }) {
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
  const updaterPending = <UpdaterPendingView key="updater-pending" />;
  const railChildren =
    topAnchored || fitActions
      ? [...toastNodes, updaterPending]
      : standalonePending
        ? [...toastNodes]
        : [updaterPending, ...toastNodes];
  const toastRail = (
    <AppToastRailLayout key="toast-rail" grouped={fitActions} railBounds={inRail ? railBounds : null}>
      {railChildren}
    </AppToastRailLayout>
  );

  return (
    <AppToastBottomStack bounded={!inRail && !fitActions} topAnchored={topAnchored}>
      {standalonePending ? (
        <>
          <UpdaterPendingBoundView />
          {toastRail}
        </>
      ) : (
        toastRail
      )}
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

function ToastLiveRegion() {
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

function reportSettingsModalBoundaryError(error: Error) {
  console.error("Failed to render settings modal.", error);
}

function reportLazyChunkBoundaryError(error: Error) {
  console.error("Failed to render lazy app shell surface.", error);
  reportLazyChunkFailure(LAZY_CHUNK_FAILURE_TOAST);
}

export function AppShell() {
  const ready = useReconcileReaderAccountSelection();
  return (
    <Activity mode={ready ? "visible" : "hidden"}>
      <AppShellContent />
    </Activity>
  );
}

function AppShellContent() {
  useAppIconTheme();
  useBadge();
  useBreakpoint();
  useKeyboard();
  useMouseNavigation();
  useMenuEvents();
  useUpdater();
  useUpgradeNotice();
  useWindowAlwaysOnTop();
  const loadPlatformInfo = usePlatformStore((state) => state.loadPlatformInfo);
  const platformKind = usePlatformStore((state) => state.platform.kind);
  const commandPaletteOpen = useUiStore((state) => state.commandPaletteOpen);
  const shortcutsHelpOpen = useUiStore((state) => state.shortcutsHelpOpen);
  const closeShortcutsHelp = useUiStore((state) => state.closeShortcutsHelp);
  const settingsOpen = useUiStore((state) => state.settingsOpen);
  const aboveAccountActions = useUiStore((state) => state.settingsOpen && state.settingsCategory === "accounts");
  const confirmDialogOpen = useUiStore((state) => state.confirmDialog.open);
  const closeSettings = useUiStore((state) => state.closeSettings);
  const toastVisible = useUiStore(
    (state) =>
      state.toastMessage !== null ||
      state.operationToast !== null ||
      state.companionToast !== null ||
      state.toastStack.length > 0,
  );
  const prefs = usePreferencesStore((state) => state.prefs);
  const settingsPreloadSessionOpenedRef = useRef(false);
  const appContentRef = useRef<HTMLDivElement>(null);
  const notificationStackRef = useRef<HTMLDivElement>(null);
  const overlayTitlebar = shouldUseDesktopOverlayTitlebar({
    platformKind,
    hasTauriRuntime: hasTauriRuntime(),
  });
  const showFocusDebugHud = resolvePreferenceValue(prefs, "debug_browser_hud") === "true";
  const focusDebugHudTemporarilyHidden = settingsOpen || confirmDialogOpen || shortcutsHelpOpen || commandPaletteOpen;

  useEffect(() => {
    loadPlatformInfo();
  }, [loadPlatformInfo]);

  useEffect(() => resetSettingsModalPreloadSession, []);

  useEffect(() => {
    if (settingsOpen) {
      settingsPreloadSessionOpenedRef.current = true;
      return;
    }

    if (!settingsPreloadSessionOpenedRef.current) {
      return;
    }

    settingsPreloadSessionOpenedRef.current = false;
    resetSettingsModalPreloadSession();
  }, [settingsOpen]);

  useEffect(() => {
    const handleTauriEventListenerFailure = () => {
      useUiStore.getState().showToast({ message: TAURI_EVENT_LISTENER_FAILURE_TOAST, severity: "error" });
    };

    window.addEventListener(TAURI_EVENT_LISTENER_FAILURE_EVENT, handleTauriEventListenerFailure);
    return () => {
      window.removeEventListener(TAURI_EVENT_LISTENER_FAILURE_EVENT, handleTauriEventListenerFailure);
    };
  }, []);

  useEffect(() => {
    return attachTauriListeners(
      [
        listenTauriEvent<void>(MAIN_WINDOW_CLOSE_BLOCKED_EVENT, () => {
          const { showToast } = useUiStore.getState();
          showToast({
            message: MAIN_WINDOW_CLOSE_BLOCKED_TOAST,
            persistent: true,
          });
        }),
      ],
      {
        onUnavailable: () => {
          // browser mode / non-tauri
        },
      },
    );
  }, []);

  useEffect(() => {
    if (!overlayTitlebar) {
      return;
    }

    return bindWindowEvents([
      {
        type: "pointerdown",
        listener: createPointerEventListener((event) => {
          if (!shouldStartDesktopTitlebarDrag(event)) {
            return;
          }

          void startDesktopTitlebarDrag().catch((error: unknown) => {
            console.error("Failed to start desktop titlebar drag.", error);
          });
        }),
        options: { capture: true },
      },
    ]);
  }, [overlayTitlebar]);

  const notifications = (
    <>
      <div
        ref={notificationStackRef}
        className={cn(notificationStack({ aboveAccountActions }), APP_STACKING_CLASS_NAMES.toast)}
      >
        <NotificationToasts topAnchored={aboveAccountActions} />
      </div>
      <ReleaseNotesDialog
        getFallbackFocus={() =>
          notificationStackRef.current?.closest<HTMLElement>('[data-slot="dialog-content"]') ?? appContentRef.current
        }
      />
    </>
  );

  return (
    <div
      className={cn(
        "relative flex h-full flex-col bg-background text-foreground",
        overlayTitlebar && "desktop-overlay-titlebar-shell",
      )}
    >
      {overlayTitlebar ? (
        <div
          data-testid="desktop-titlebar-drag-strip"
          data-tauri-drag-region
          aria-hidden="true"
          className="desktop-titlebar-drag-strip pointer-events-none absolute inset-x-0 top-0 z-[1]"
        />
      ) : null}
      <div
        data-browser-overlay-root=""
        className={cn(
          "absolute inset-0",
          APP_STACKING_CLASS_NAMES.browserOverlayRoot,
          LAYER_POINTER_EVENT_CLASS_NAMES.inert,
          // Keep the overlay root aligned to the shell; traffic-light safe area is handled by browser geometry.
          overlayTitlebar && "desktop-overlay-titlebar",
        )}
      />
      <div ref={appContentRef} className="min-h-0 flex-1" tabIndex={-1}>
        <AppLayout />
      </div>
      {settingsOpen ? (
        <AppShellErrorBoundary onTelemetryError={reportLazyChunkBoundaryError} onUserRecoveryRequired={closeSettings}>
          <AppShellErrorBoundary
            onTelemetryError={reportSettingsModalBoundaryError}
            onUserRecoveryRequired={closeSettings}
          >
            <Suspense fallback={notifications}>
              <LazySettingsModal notifications={notifications} />
            </Suspense>
          </AppShellErrorBoundary>
        </AppShellErrorBoundary>
      ) : null}
      <AppConfirmDialog />
      {shortcutsHelpOpen ? (
        <Suspense fallback={null}>
          <LazyShortcutsHelpModal
            open={shortcutsHelpOpen}
            onOpenChange={(nextOpen) => !nextOpen && closeShortcutsHelp()}
          />
        </Suspense>
      ) : null}
      <ToastLiveRegion />
      {!settingsOpen && notifications}
      {commandPaletteOpen ? (
        <AppShellErrorBoundary onTelemetryError={reportLazyChunkBoundaryError}>
          <Suspense fallback={null}>
            <LazyCommandPalette />
          </Suspense>
        </AppShellErrorBoundary>
      ) : null}
      {showFocusDebugHud ? (
        <Suspense fallback={null}>
          <LazyFocusDebugHud temporarilyHidden={focusDebugHudTemporarilyHidden} avoidBottomRight={toastVisible} />
        </Suspense>
      ) : null}
    </div>
  );
}
