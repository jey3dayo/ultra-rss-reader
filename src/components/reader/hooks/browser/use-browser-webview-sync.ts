import { Result } from "@praha/byethrow";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import { useCallback, useRef } from "react";
import type { PlatformInfo } from "@/api/schemas";
import {
  type AppError,
  type BrowserWebviewState,
  createOrUpdateBrowserWebview,
  focusBrowserWebview,
  setBrowserWebviewBounds,
} from "@/api/tauri-commands";
import type { BrowserWebviewBounds } from "@/lib/browser/browser-webview";
import { isMissingEmbeddedBrowserWebviewError } from "@/lib/browser/browser-webview-state";
import { resolveBrowserWebviewBounds, shouldApplySyncedBrowserState } from "@/lib/browser/browser-webview-sync";
import { isBrowserSurfaceAppError } from "@/lib/runtime/app-error";
import { useUiStore } from "@/stores/ui-store";
import { setBrowserStateWithRef } from "../../browser-webview-state";
import { useAsyncCommandLifecycle, useCaptureBrowserSession } from "./use-browser-url-effect";

const BROWSER_WEBVIEW_OPERATION_FAILED_MESSAGE = "Webプレビューの操作に失敗しました。再試行してください。";

type UseBrowserWebviewSyncParams = {
  hostRef: RefObject<HTMLDivElement | null>;
  platformKind: PlatformInfo["kind"];
  browserStateRef: MutableRefObject<BrowserWebviewState | null>;
  captureLayoutDiagnostics: () => void;
  setBrowserState: Dispatch<SetStateAction<BrowserWebviewState | null>>;
  onMissingEmbeddedBrowserWebview: (error: AppError) => void;
  showSurfaceFailure: (error: AppError) => void;
};

export type SyncBrowserWebview = (
  requestedUrl: string,
  mode: "create" | "resize",
  sessionOriginUrl?: string,
) => Promise<void>;

type UseBrowserWebviewSyncResult = {
  resetBrowserWebviewSyncState: () => void;
  syncBrowserWebview: SyncBrowserWebview;
};

type BrowserWebviewOperationFailure = {
  kind: "browser-webview-operation-failure";
  error: AppError;
};

function toBrowserWebviewOperationFailure(error: unknown): BrowserWebviewOperationFailure {
  return {
    kind: "browser-webview-operation-failure",
    error: isBrowserSurfaceAppError(error)
      ? error
      : {
          type: "UserVisible",
          message: BROWSER_WEBVIEW_OPERATION_FAILED_MESSAGE,
        },
  };
}

function isBrowserWebviewOperationFailure(result: unknown): result is BrowserWebviewOperationFailure {
  return (
    typeof result === "object" &&
    result !== null &&
    "kind" in result &&
    result.kind === "browser-webview-operation-failure" &&
    "error" in result &&
    isBrowserSurfaceAppError(result.error)
  );
}

export function useBrowserWebviewSync({
  hostRef,
  platformKind,
  browserStateRef,
  captureLayoutDiagnostics,
  setBrowserState,
  onMissingEmbeddedBrowserWebview,
  showSurfaceFailure,
}: UseBrowserWebviewSyncParams): UseBrowserWebviewSyncResult {
  const webviewCreatedRef = useRef(false);
  const captureBrowserSession = useCaptureBrowserSession();
  const createLifecycle = useAsyncCommandLifecycle();
  const resizeLifecycle = useAsyncCommandLifecycle();
  const pendingBoundsRef = useRef<BrowserWebviewBounds | null>(null);

  const resetBrowserWebviewSyncState = useCallback(() => {
    webviewCreatedRef.current = false;
    createLifecycle.reset();
    resizeLifecycle.reset();
    pendingBoundsRef.current = null;
  }, [createLifecycle, resizeLifecycle]);

  const syncBrowserBounds = useCallback(
    async (bounds: BrowserWebviewBounds) => {
      if (resizeLifecycle.isInFlight()) {
        pendingBoundsRef.current = bounds;
        return;
      }

      const isSessionCurrent = captureBrowserSession();
      const resizeRun = resizeLifecycle.start();
      try {
        let nextBounds: BrowserWebviewBounds | null = bounds;
        while (nextBounds) {
          const result = await setBrowserWebviewBounds(nextBounds).catch(toBrowserWebviewOperationFailure);
          if (!resizeRun.isLatest() || !isSessionCurrent()) {
            return;
          }

          if (isBrowserWebviewOperationFailure(result)) {
            console.error("Failed to sync embedded browser bounds:", result.error);
            showSurfaceFailure(result.error);
            return;
          }
          if (Result.isFailure(result)) {
            const error = Result.unwrapError(result);
            console.error("Failed to sync embedded browser bounds:", error);
            if (isMissingEmbeddedBrowserWebviewError(error)) {
              resetBrowserWebviewSyncState();
              onMissingEmbeddedBrowserWebview(error);
              return;
            }
            showSurfaceFailure(error);
            return;
          }

          nextBounds = pendingBoundsRef.current;
          pendingBoundsRef.current = null;
        }
      } finally {
        if (resizeRun.isLatest() && !isSessionCurrent()) {
          pendingBoundsRef.current = null;
        }
        resizeRun.finish();
      }
    },
    [
      captureBrowserSession,
      onMissingEmbeddedBrowserWebview,
      resetBrowserWebviewSyncState,
      resizeLifecycle,
      showSurfaceFailure,
    ],
  );

  const flushPendingBounds = useCallback(
    async (isSessionCurrent: () => boolean) => {
      if (createLifecycle.isInFlight() || !webviewCreatedRef.current || !isSessionCurrent()) {
        return;
      }

      const pendingBounds = pendingBoundsRef.current;
      if (!pendingBounds) {
        return;
      }

      pendingBoundsRef.current = null;
      await syncBrowserBounds(pendingBounds);
    },
    [createLifecycle, syncBrowserBounds],
  );

  const syncBrowserWebview = useCallback(
    async (requestedUrl: string, mode: "create" | "resize", sessionOriginUrl = requestedUrl) => {
      if (useUiStore.getState().browserUrl !== sessionOriginUrl) {
        return;
      }

      const bounds = resolveBrowserWebviewBounds(hostRef, platformKind);
      if (!bounds) {
        return;
      }

      captureLayoutDiagnostics();

      if (mode === "resize") {
        if (createLifecycle.isInFlight() || !webviewCreatedRef.current) {
          pendingBoundsRef.current = bounds;
          return;
        }

        await syncBrowserBounds(bounds);
        return;
      }

      if (createLifecycle.isInFlight()) {
        pendingBoundsRef.current = bounds;
        return;
      }

      const isSessionCurrent = captureBrowserSession();
      const createRun = createLifecycle.start();
      const result = await createOrUpdateBrowserWebview(requestedUrl, bounds).catch(toBrowserWebviewOperationFailure);
      createRun.finish();

      if (!createRun.isLatest() || !isSessionCurrent()) {
        return;
      }

      if (isBrowserWebviewOperationFailure(result)) {
        pendingBoundsRef.current = null;
        console.error("Failed to create embedded browser webview:", result.error);
        showSurfaceFailure(result.error);
        return;
      }

      if (Result.isFailure(result)) {
        pendingBoundsRef.current = null;
        showSurfaceFailure(Result.unwrapError(result));
        return;
      }

      webviewCreatedRef.current = true;
      const state = Result.unwrap(result);
      const previousState = browserStateRef.current;
      if (shouldApplySyncedBrowserState(previousState, requestedUrl, state)) {
        setBrowserStateWithRef(browserStateRef, setBrowserState, state);
      }

      const focusResult = await focusBrowserWebview().catch(toBrowserWebviewOperationFailure);
      if (!createRun.isLatest() || !isSessionCurrent()) {
        return;
      }

      if (isBrowserWebviewOperationFailure(focusResult)) {
        console.error("Failed to focus embedded browser after create:", focusResult.error);
        showSurfaceFailure(focusResult.error);
        return;
      }
      if (Result.isFailure(focusResult)) {
        const error = Result.unwrapError(focusResult);
        console.error("Failed to focus embedded browser after create:", error);
        showSurfaceFailure(error);
      }

      await flushPendingBounds(isSessionCurrent);
    },
    [
      browserStateRef,
      captureBrowserSession,
      captureLayoutDiagnostics,
      createLifecycle,
      flushPendingBounds,
      hostRef,
      platformKind,
      setBrowserState,
      showSurfaceFailure,
      syncBrowserBounds,
    ],
  );

  return {
    resetBrowserWebviewSyncState,
    syncBrowserWebview,
  };
}
