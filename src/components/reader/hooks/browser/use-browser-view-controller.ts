import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useBrowserDebugGeometryEvents } from "@/components/reader/hooks/browser/use-browser-debug-geometry-events";
import { useBrowserLayoutDiagnostics } from "@/components/reader/hooks/browser/use-browser-layout-diagnostics";
import { useBrowserLoadingFeedback } from "@/components/reader/hooks/browser/use-browser-loading-feedback";
import { useBrowserOverlayShortcuts } from "@/components/reader/hooks/browser/use-browser-overlay-shortcuts";
import { useBrowserViewActions } from "@/components/reader/hooks/browser/use-browser-view-actions";
import { useBrowserViewEventBridge } from "@/components/reader/hooks/browser/use-browser-view-event-bridge";
import { useBrowserViewRuntime } from "@/components/reader/hooks/browser/use-browser-view-runtime";
import { useBrowserWebviewBoundsSync } from "@/components/reader/hooks/browser/use-browser-webview-bounds-sync";
import { useBrowserWebviewCleanup } from "@/components/reader/hooks/browser/use-browser-webview-cleanup";
import { useBrowserWebviewLoadTimeout } from "@/components/reader/hooks/browser/use-browser-webview-load-timeout";
import { useBrowserWebviewRequestState } from "@/components/reader/hooks/browser/use-browser-webview-request-state";
import { useBrowserWebviewSync } from "@/components/reader/hooks/browser/use-browser-webview-sync";
import { initialBrowserState } from "@/lib/browser/browser-webview-state";
import { hasTauriRuntime, shouldUseDesktopOverlayTitlebar } from "@/lib/window/window-chrome";
import type { BrowserViewController, BrowserViewScope } from "../../browser-view.types";
import { resolveBrowserViewPresentation } from "../../browser-view-presentation";
import { updateBrowserStateWithRef } from "../../browser-webview-state";

export type UseBrowserViewControllerParams = {
  scope: BrowserViewScope;
  onCloseOverlay: () => void;
  onBrowserWebviewClosed?: () => void;
  loadingTitle?: string;
};

export function useBrowserViewController({
  scope,
  onCloseOverlay,
  onBrowserWebviewClosed,
  loadingTitle,
}: UseBrowserViewControllerParams): BrowserViewController {
  const { t } = useTranslation("reader");
  const {
    showDiagnostics,
    browserUrl,
    browserRequestId,
    browserState,
    showToast,
    platformKind,
    setBrowserState,
    browserStateRef,
    hostRef,
    overlayRef,
    stageRef,
    fallbackInFlightRef,
    nativeDiagnostics,
    handleNativeDiagnostics,
    viewportWidth,
    isLoading,
    hasDisplayedPage,
    markPageDisplayed,
    handleCloseOverlay,
    handleBrowserWebviewClosed,
  } = useBrowserViewRuntime({ onCloseOverlay, onBrowserWebviewClosed });
  const overlayTitlebar = shouldUseDesktopOverlayTitlebar({
    platformKind,
    hasTauriRuntime: hasTauriRuntime(),
  });

  const { layoutDiagnostics, captureLayoutDiagnostics } = useBrowserLayoutDiagnostics({
    browserUrl,
    showDiagnostics,
    overlayRef,
    stageRef,
    hostRef,
  });
  const {
    clearSurfaceIssue,
    handleLostEmbeddedBrowserWebview,
    showSurfaceFailure,
    activeSurfaceIssue,
    waitForBrowserWebviewListeners,
  } = useBrowserViewEventBridge({
    showDiagnostics,
    isLoading,
    browserStateRef,
    fallbackInFlightRef,
    setBrowserState,
    onCloseOverlay: handleCloseOverlay,
    onBrowserWebviewClosed: handleBrowserWebviewClosed,
    onDiagnostics: handleNativeDiagnostics,
    onPageDisplayed: markPageDisplayed,
  });

  useBrowserDebugGeometryEvents({
    showDiagnostics,
    layoutDiagnostics,
    nativeDiagnostics,
  });

  const { resetBrowserWebviewSyncState, syncBrowserWebview, isWebviewReady } = useBrowserWebviewSync({
    hostRef,
    platformKind,
    browserStateRef,
    captureLayoutDiagnostics,
    setBrowserState,
    onMissingEmbeddedBrowserWebview: handleLostEmbeddedBrowserWebview,
    showSurfaceFailure,
    onPageDisplayed: markPageDisplayed,
  });

  useBrowserWebviewRequestState({
    browserUrl,
    browserStateRef,
    fallbackInFlightRef,
    resetBrowserWebviewSyncState,
    setBrowserState,
    clearSurfaceIssue,
  });

  useBrowserWebviewBoundsSync({
    browserUrl,
    hostRef,
    waitForBrowserWebviewListeners,
    syncBrowserWebview,
    showSurfaceFailure,
  });

  useBrowserWebviewCleanup();

  const handleBrowserWebviewLoadTimeout = useCallback(() => {
    updateBrowserStateWithRef(browserStateRef, setBrowserState, (currentState) => {
      if (!currentState) {
        return currentState;
      }
      return { ...currentState, is_loading: false };
    });
  }, [browserStateRef, setBrowserState]);

  useBrowserWebviewLoadTimeout({
    browserUrl,
    isLoading,
    isStillLoading: () => Boolean(browserStateRef.current?.is_loading),
    onLoadTimeout: handleBrowserWebviewLoadTimeout,
  });

  useBrowserOverlayShortcuts({ browserUrl, handleCloseOverlay });

  const {
    handleGoBack,
    handleGoForward,
    handleRetry,
    handleReload,
    handleOpenExternal,
    handleOpenOriginal,
    handleCurrentPageLink,
  } = useBrowserViewActions({
    browserUrl,
    browserStateRef,
    setBrowserState,
    resetBrowserWebviewSyncState,
    clearSurfaceIssue,
    showToast,
    syncBrowserWebview,
    isWebviewReady,
    initialBrowserState,
    fallbackInFlightRef,
  });

  const presentation = useMemo(
    () =>
      resolveBrowserViewPresentation({
        scope,
        viewportWidth,
        diagnosticsVisible: showDiagnostics,
        overlayTitlebar,
      }),
    [overlayTitlebar, scope, showDiagnostics, viewportWidth],
  );

  const trimmedLoadingTitle = loadingTitle?.trim();
  const loadingLabel = trimmedLoadingTitle
    ? t("browser_loading_article", { title: trimmedLoadingTitle })
    : t("browser_loading");
  const loadingAccessibleLabel = t("browser_loading_accessible_label");
  const showLoadingState = isLoading && !hasDisplayedPage;
  const showLoadingProgress = useBrowserLoadingFeedback({
    browserUrl,
    browserRequestId,
    isLoading,
    hasDisplayedPage,
  });

  return {
    browserUrl,
    browserState,
    showDiagnostics,
    geometry: presentation.geometry,
    presentation,
    layoutDiagnostics,
    nativeDiagnostics,
    activeSurfaceIssue,
    isLoading,
    showLoadingState,
    showLoadingProgress,
    loadingLabel,
    loadingAccessibleLabel,
    handleCloseOverlay,
    handleGoBack,
    handleGoForward,
    handleRetry,
    handleReload,
    handleOpenExternal,
    handleOpenOriginal,
    handleCurrentPageLink,
    hostRef,
    overlayRef,
    stageRef,
  };
}
