import { Result } from "@praha/byethrow";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback, useLayoutEffect, useRef } from "react";
import {
  type BrowserWebviewState,
  focusBrowserWebview,
  getBrowserWebviewCurrentUrl,
  goBackBrowserWebview,
  goForwardBrowserWebview,
  reloadBrowserWebview,
} from "@/api/tauri-commands";
import { enqueueBrowserWebviewOperation } from "@/lib/browser/browser-webview-operation-queue";
import { isMissingEmbeddedBrowserWebviewError } from "@/lib/browser/browser-webview-state";
import i18n from "@/lib/i18n";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { openUrlInExternalBrowser } from "../../article-browser-actions";
import type { BrowserViewController } from "../../browser-view.types";
import { setBrowserStateWithRef } from "../../browser-webview-state";
import {
  type BrowserPreviewRequest,
  getMatchingBrowserPreviewRequest,
  isActiveBrowserPreviewRequest,
} from "./use-browser-url-effect";
import type { SyncBrowserWebview } from "./use-browser-webview-sync";

type BrowserWebviewCommand = typeof goBackBrowserWebview;

type UseBrowserViewActionsParams = {
  browserUrl: string | null;
  browserStateRef: MutableRefObject<BrowserWebviewState | null>;
  setBrowserState: Dispatch<SetStateAction<BrowserWebviewState | null>>;
  resetBrowserWebviewSyncState: () => void;
  clearSurfaceIssue: () => void;
  showToast: (message: string | ToastData) => void;
  syncBrowserWebview: SyncBrowserWebview;
  isWebviewReady: (request: BrowserPreviewRequest) => boolean;
  initialBrowserState: (url: string) => BrowserWebviewState;
  fallbackInFlightRef: MutableRefObject<boolean>;
};

type UseBrowserViewActionsResult = Pick<
  BrowserViewController,
  | "handleGoBack"
  | "handleGoForward"
  | "handleRetry"
  | "handleReload"
  | "handleOpenExternal"
  | "handleOpenOriginal"
  | "handleCurrentPageLink"
>;

export function useBrowserViewActions({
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
}: UseBrowserViewActionsParams): UseBrowserViewActionsResult {
  const browserWebviewCommandGenerationRef = useRef(0);
  const browserWebviewLifecycleGenerationRef = useRef(0);
  const browserRequestId = useUiStore((state) => state.browserRequestId);
  const keepWebPreviewFocus = usePreferencesStore(
    (state) => resolvePreferenceValue(state.prefs, "web_preview_keep_focus") === "true",
  );

  useLayoutEffect(
    () => () => {
      browserWebviewCommandGenerationRef.current += 1;
      browserWebviewLifecycleGenerationRef.current += 1;
    },
    [],
  );

  const getCurrentActionRequest = useCallback(
    () => getMatchingBrowserPreviewRequest(browserUrl, browserRequestId),
    [browserRequestId, browserUrl],
  );

  const applyBrowserState = useCallback(
    (nextState: BrowserWebviewState) => {
      const currentState = browserStateRef.current;
      // Commands like reload return the pre-navigation snapshot; a newer native loading event
      // may already have arrived, so never regress that state with an older generation.
      const isStaleSnapshot =
        currentState?.is_loading === true && nextState.load_generation < currentState.load_generation;
      if (!isStaleSnapshot) {
        setBrowserStateWithRef(browserStateRef, setBrowserState, nextState);
      }
      clearSurfaceIssue();
      fallbackInFlightRef.current = false;
    },
    [browserStateRef, clearSurfaceIssue, fallbackInFlightRef, setBrowserState],
  );

  const recreateBrowserWebview = useCallback(
    (request: BrowserPreviewRequest, requestedUrl: string) => {
      browserWebviewLifecycleGenerationRef.current += 1;
      fallbackInFlightRef.current = false;
      resetBrowserWebviewSyncState();
      clearSurfaceIssue();
      const nextState = initialBrowserState(requestedUrl);
      setBrowserStateWithRef(browserStateRef, setBrowserState, nextState);
      return syncBrowserWebview(requestedUrl, "create", request);
    },
    [
      browserStateRef,
      clearSurfaceIssue,
      fallbackInFlightRef,
      initialBrowserState,
      resetBrowserWebviewSyncState,
      setBrowserState,
      syncBrowserWebview,
    ],
  );

  const recoverMissingEmbeddedBrowserWebview = useCallback(
    async (request: BrowserPreviewRequest) => {
      await recreateBrowserWebview(request, browserStateRef.current?.url ?? request.url);
    },
    [browserStateRef, recreateBrowserWebview],
  );

  const runBrowserWebviewCommand = useCallback(
    async (command: BrowserWebviewCommand, errorLabel: string) => {
      const request = getCurrentActionRequest();
      if (!request) {
        return;
      }

      const commandGeneration = browserWebviewCommandGenerationRef.current + 1;
      browserWebviewCommandGenerationRef.current = commandGeneration;
      const isCurrent = () =>
        browserWebviewCommandGenerationRef.current === commandGeneration && isActiveBrowserPreviewRequest(request);

      const lifecycleGeneration = browserWebviewLifecycleGenerationRef.current;
      const result = await enqueueBrowserWebviewOperation(() =>
        browserWebviewLifecycleGenerationRef.current === lifecycleGeneration && isActiveBrowserPreviewRequest(request)
          ? command()
          : Promise.resolve(null),
      );
      if (result === null || !isCurrent()) {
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
        await recoverMissingEmbeddedBrowserWebview(request);
        return;
      }

      console.error(errorLabel, error);
      showToast({ message: localizeUserVisibleAppErrorMessage(error), severity: "error" });
    },
    [applyBrowserState, getCurrentActionRequest, keepWebPreviewFocus, recoverMissingEmbeddedBrowserWebview, showToast],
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
    const request = getCurrentActionRequest();
    if (!request) {
      return;
    }

    browserWebviewCommandGenerationRef.current += 1;
    const retryGeneration = browserWebviewCommandGenerationRef.current;
    void recreateBrowserWebview(request, request.url).catch((error: unknown) => {
      if (browserWebviewCommandGenerationRef.current !== retryGeneration || !isActiveBrowserPreviewRequest(request)) {
        return;
      }

      console.error("Failed to retry embedded browser webview:", error);
      showToast({
        message: error instanceof Error ? error.message : "Failed to retry embedded browser webview.",
        severity: "error",
      });
    });
  }, [getCurrentActionRequest, recreateBrowserWebview, showToast]);

  const handleReload = useCallback(async () => {
    if (!browserUrl) {
      return;
    }

    await runBrowserWebviewCommand(reloadBrowserWebview, "Failed to reload browser webview:");
  }, [browserUrl, runBrowserWebviewCommand]);

  const handleCurrentPageLink = useCallback<BrowserViewController["handleCurrentPageLink"]>(
    async (action) => {
      const request = getCurrentActionRequest();
      if (!request) return;
      const lifecycleGeneration = browserWebviewLifecycleGenerationRef.current;
      const isCurrent = () =>
        browserWebviewLifecycleGenerationRef.current === lifecycleGeneration && isActiveBrowserPreviewRequest(request);
      const result = await enqueueBrowserWebviewOperation(() =>
        isCurrent() && isWebviewReady(request) ? getBrowserWebviewCurrentUrl() : Promise.resolve(null),
      ).catch(() => null);
      if (!isCurrent()) return;
      if (result === null || Result.isFailure(result)) {
        showToast({ message: i18n.t("reader:webview_url_unavailable"), severity: "error" });
        return;
      }
      await action(Result.unwrap(result));
    },
    [getCurrentActionRequest, isWebviewReady, showToast],
  );

  const handleOpenExternal = useCallback(
    () =>
      handleCurrentPageLink(async (url) => {
        await openUrlInExternalBrowser(url, {
          background: false,
          showToast,
          errorLabel: "Failed to open preview in external browser",
        });
      }),
    [handleCurrentPageLink, showToast],
  );

  const handleOpenOriginal = useCallback(async () => {
    const request = getCurrentActionRequest();
    if (!request) {
      return;
    }

    await openUrlInExternalBrowser(request.url, {
      background: false,
      showToast,
      errorLabel: "Failed to open preview in external browser",
    });
  }, [getCurrentActionRequest, showToast]);

  return {
    handleGoBack,
    handleGoForward,
    handleRetry,
    handleReload,
    handleOpenExternal,
    handleOpenOriginal,
    handleCurrentPageLink,
  };
}
