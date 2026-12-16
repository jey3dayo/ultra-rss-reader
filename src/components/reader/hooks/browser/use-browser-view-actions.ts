import { Result } from "@praha/byethrow";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useLayoutEffect, useRef } from "react";
import {
  type BrowserWebviewState,
  focusBrowserWebview,
  goBackBrowserWebview,
  goForwardBrowserWebview,
  reloadBrowserWebview,
} from "@/api/tauri-commands";
import { isMissingEmbeddedBrowserWebviewError } from "@/lib/browser/browser-webview-state";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { openUrlInExternalBrowser } from "../../article-browser-actions";
import type { BrowserViewController } from "../../browser-view.types";
import { setBrowserStateWithRef } from "../../browser-webview-state";

type BrowserWebviewCommand = typeof goBackBrowserWebview;

type UseBrowserViewActionsParams = {
  browserUrl: string | null;
  browserStateRef: MutableRefObject<BrowserWebviewState | null>;
  setBrowserState: Dispatch<SetStateAction<BrowserWebviewState | null>>;
  resetBrowserWebviewSyncState: () => void;
  clearSurfaceIssue: () => void;
  showToast: (message: string | ToastData) => void;
  syncBrowserWebview: (requestedUrl: string, mode: "create" | "resize") => Promise<void>;
  initialBrowserState: (url: string) => BrowserWebviewState;
  fallbackInFlightRef: MutableRefObject<boolean>;
};

type UseBrowserViewActionsResult = Pick<
  BrowserViewController,
  "handleGoBack" | "handleGoForward" | "handleRetry" | "handleReload" | "handleOpenExternal" | "handleOpenOriginal"
>;

function isCurrentBrowserRequest(browserUrl: string, browserRequestId: number) {
  const state = useUiStore.getState();
  return (
    state.browserUrl === browserUrl &&
    state.browserRequestId === browserRequestId &&
    state.browserArticleId === state.selectedArticleId &&
    !state.browserCloseInFlight
  );
}

export function useBrowserViewActions({
  browserUrl,
  browserStateRef,
  setBrowserState,
  resetBrowserWebviewSyncState,
  clearSurfaceIssue,
  showToast,
  syncBrowserWebview,
  initialBrowserState,
  fallbackInFlightRef,
}: UseBrowserViewActionsParams): UseBrowserViewActionsResult {
  const browserWebviewCommandGenerationRef = useRef(0);
  const browserRequestId = useUiStore((state) => state.browserRequestId);
  const keepWebPreviewFocus = usePreferencesStore(
    (state) => resolvePreferenceValue(state.prefs, "web_preview_keep_focus") === "true",
  );

  useLayoutEffect(
    () => () => {
      browserWebviewCommandGenerationRef.current += 1;
    },
    [],
  );

  const applyBrowserState = useCallback(
    (nextState: BrowserWebviewState) => {
      setBrowserStateWithRef(browserStateRef, setBrowserState, nextState);
      clearSurfaceIssue();
      fallbackInFlightRef.current = false;
    },
    [browserStateRef, clearSurfaceIssue, fallbackInFlightRef, setBrowserState],
  );

  const recoverMissingEmbeddedBrowserWebview = useCallback(async () => {
    const requestedUrl = browserStateRef.current?.url ?? browserUrl;
    if (!requestedUrl) {
      return false;
    }

    fallbackInFlightRef.current = false;
    resetBrowserWebviewSyncState();
    clearSurfaceIssue();
    const nextState = initialBrowserState(requestedUrl);
    setBrowserStateWithRef(browserStateRef, setBrowserState, nextState);
    await syncBrowserWebview(requestedUrl, "create");
    return true;
  }, [
    browserStateRef,
    browserUrl,
    clearSurfaceIssue,
    fallbackInFlightRef,
    initialBrowserState,
    resetBrowserWebviewSyncState,
    setBrowserState,
    syncBrowserWebview,
  ]);

  const runBrowserWebviewCommand = useCallback(
    async (command: BrowserWebviewCommand, errorLabel: string) => {
      if (!browserUrl || !isCurrentBrowserRequest(browserUrl, browserRequestId)) {
        return;
      }

      const commandGeneration = browserWebviewCommandGenerationRef.current + 1;
      browserWebviewCommandGenerationRef.current = commandGeneration;
      const isCurrent = () =>
        browserWebviewCommandGenerationRef.current === commandGeneration &&
        isCurrentBrowserRequest(browserUrl, browserRequestId);

      const result = await command();
      if (!isCurrent()) {
        return;
      }

      if (Result.isSuccess(result)) {
        applyBrowserState(Result.unwrap(result));
        if (keepWebPreviewFocus) {
          const focusResult = await focusBrowserWebview();
          if (!isCurrent()) {
            return;
          }
          if (Result.isFailure(focusResult)) {
            console.error("Failed to restore embedded browser focus:", Result.unwrapError(focusResult));
          }
        }
        return;
      }

      const error = Result.unwrapError(result);
      if (isMissingEmbeddedBrowserWebviewError(error)) {
        await recoverMissingEmbeddedBrowserWebview();
        return;
      }

      console.error(errorLabel, error);
      showToast({ message: localizeUserVisibleAppErrorMessage(error), severity: "error" });
    },
    [
      applyBrowserState,
      browserRequestId,
      browserUrl,
      keepWebPreviewFocus,
      recoverMissingEmbeddedBrowserWebview,
      showToast,
    ],
  );

  const handleGoBack = useCallback(async () => {
    if (browserStateRef.current?.can_go_back) {
      await runBrowserWebviewCommand(goBackBrowserWebview, "Failed to go back in browser webview:");
    }
  }, [browserStateRef, runBrowserWebviewCommand]);

  const handleGoForward = useCallback(async () => {
    if (browserStateRef.current?.can_go_forward) {
      await runBrowserWebviewCommand(goForwardBrowserWebview, "Failed to go forward in browser webview:");
    }
  }, [browserStateRef, runBrowserWebviewCommand]);

  const handleRetry = useCallback(() => {
    if (!browserUrl || !isCurrentBrowserRequest(browserUrl, browserRequestId)) {
      return;
    }

    browserWebviewCommandGenerationRef.current += 1;
    const retryGeneration = browserWebviewCommandGenerationRef.current;
    const requestedUrl = browserUrl;
    fallbackInFlightRef.current = false;
    resetBrowserWebviewSyncState();
    clearSurfaceIssue();
    const nextState = initialBrowserState(requestedUrl);
    setBrowserStateWithRef(browserStateRef, setBrowserState, nextState);
    void syncBrowserWebview(requestedUrl, "create").catch((error: unknown) => {
      if (
        browserWebviewCommandGenerationRef.current !== retryGeneration ||
        !isCurrentBrowserRequest(requestedUrl, browserRequestId)
      ) {
        return;
      }

      console.error("Failed to retry embedded browser webview:", error);
      showToast({
        message: error instanceof Error ? error.message : "Failed to retry embedded browser webview.",
        severity: "error",
      });
    });
  }, [
    browserRequestId,
    browserStateRef,
    browserUrl,
    clearSurfaceIssue,
    fallbackInFlightRef,
    initialBrowserState,
    resetBrowserWebviewSyncState,
    setBrowserState,
    showToast,
    syncBrowserWebview,
  ]);

  const handleReload = useCallback(async () => {
    if (!browserUrl) {
      return;
    }

    await runBrowserWebviewCommand(reloadBrowserWebview, "Failed to reload browser webview:");
  }, [browserUrl, runBrowserWebviewCommand]);

  const handleOpenExternal = useCallback(async () => {
    if (!browserUrl) {
      return;
    }

    const currentUrl = browserStateRef.current?.url ?? browserUrl;
    await openUrlInExternalBrowser(currentUrl, {
      background: false,
      showToast,
      errorLabel: "Failed to open preview in external browser",
    });
  }, [browserStateRef, browserUrl, showToast]);

  const handleOpenOriginal = useCallback(async () => {
    if (!browserUrl || !isCurrentBrowserRequest(browserUrl, browserRequestId)) {
      return;
    }

    await openUrlInExternalBrowser(browserUrl, {
      background: false,
      showToast,
      errorLabel: "Failed to open preview in external browser",
    });
  }, [browserRequestId, browserUrl, showToast]);

  return {
    handleGoBack,
    handleGoForward,
    handleRetry,
    handleReload,
    handleOpenExternal,
    handleOpenOriginal,
  };
}
