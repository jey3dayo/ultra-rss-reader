import { Result } from "@praha/byethrow";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import { useCallback, useLayoutEffect, useRef } from "react";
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
import {
  type BrowserPreviewRequest,
  getActiveBrowserPreviewRequest,
  isActiveBrowserPreviewRequest,
  useAsyncCommandLifecycle,
} from "./use-browser-url-effect";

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
  recoveryRequest?: BrowserPreviewRequest,
) => Promise<void>;

type UseBrowserWebviewSyncResult = {
  resetBrowserWebviewSyncState: () => void;
  syncBrowserWebview: SyncBrowserWebview;
};

type BrowserBoundsRequest = { isCurrent: (() => boolean) | undefined };

type BrowserWebviewRecovery = {
  request: BrowserPreviewRequest;
  successor: BrowserPreviewRequest | null;
  continuousUrl: boolean;
  resumeAfterSelection: (() => void) | null;
};

function releaseRecoverySelection(recovery: BrowserWebviewRecovery | null) {
  if (recovery?.resumeAfterSelection) {
    const resume = recovery.resumeAfterSelection;
    recovery.resumeAfterSelection = null;
    resume();
  }
}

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
  const createLifecycle = useAsyncCommandLifecycle();
  const resizeInFlightRef = useRef<BrowserBoundsRequest | null>(null);
  const pendingBoundsRef = useRef<BrowserWebviewBounds | null>(null);
  const recoveryRef = useRef<BrowserWebviewRecovery | null>(null);

  useLayoutEffect(() => {
    const unsubscribe = useUiStore.subscribe((state) => {
      const recovery = recoveryRef.current;
      if (!recovery) return;

      if (state.browserUrl !== recovery.request.url || state.browserCloseInFlight) {
        recovery.continuousUrl = false;
        recovery.successor = null;
        releaseRecoverySelection(recovery);
        return;
      }

      const request = getActiveBrowserPreviewRequest(state);
      recovery.successor = request && request.id !== recovery.request.id ? request : null;
      if (request) releaseRecoverySelection(recovery);
    });

    return () => {
      unsubscribe();
      releaseRecoverySelection(recoveryRef.current);
      recoveryRef.current = null;
    };
  }, []);

  const resetBrowserWebviewSyncState = useCallback(() => {
    webviewCreatedRef.current = false;
    createLifecycle.reset();
    releaseRecoverySelection(recoveryRef.current);
    recoveryRef.current = null;
    resizeInFlightRef.current = null;
    pendingBoundsRef.current = null;
  }, [createLifecycle]);

  const syncBrowserBounds = useCallback(
    async (bounds: BrowserWebviewBounds, isCurrent?: () => boolean) => {
      if (isCurrent?.() === false) return;

      const inFlight = resizeInFlightRef.current;
      if (inFlight && inFlight.isCurrent?.() !== false) {
        pendingBoundsRef.current = bounds;
        return;
      }
      if (inFlight) {
        pendingBoundsRef.current = null;
      }

      const boundsRequest: BrowserBoundsRequest = { isCurrent };
      resizeInFlightRef.current = boundsRequest;
      let nextBounds: BrowserWebviewBounds | null = bounds;
      while (nextBounds) {
        const result = await setBrowserWebviewBounds(nextBounds).catch(toBrowserWebviewOperationFailure);
        if (isCurrent && (resizeInFlightRef.current !== boundsRequest || !isCurrent())) return;

        if (isBrowserWebviewOperationFailure(result)) {
          resizeInFlightRef.current = null;
          console.error("Failed to sync embedded browser bounds:", result.error);
          showSurfaceFailure(result.error);
          return;
        }
        if (Result.isFailure(result)) {
          resizeInFlightRef.current = null;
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

      resizeInFlightRef.current = null;
    },
    [onMissingEmbeddedBrowserWebview, resetBrowserWebviewSyncState, showSurfaceFailure],
  );

  const flushPendingBounds = useCallback(
    async (requestedUrl: string, isCurrent?: () => boolean) => {
      if (
        isCurrent?.() === false ||
        createLifecycle.isInFlight() ||
        !webviewCreatedRef.current ||
        useUiStore.getState().browserUrl !== requestedUrl
      ) {
        return;
      }

      const pendingBounds = pendingBoundsRef.current;
      if (!pendingBounds) {
        return;
      }

      pendingBoundsRef.current = null;
      await syncBrowserBounds(pendingBounds, isCurrent);
    },
    [createLifecycle, syncBrowserBounds],
  );

  const syncCreatedWebview = useCallback(
    async function createWebview(
      requestedUrl: string,
      bounds: BrowserWebviewBounds,
      recoveryRequest?: BrowserPreviewRequest,
    ): Promise<void> {
      const createRun = createLifecycle.start();
      const recovery: BrowserWebviewRecovery | null = recoveryRequest
        ? { request: recoveryRequest, successor: null, continuousUrl: true, resumeAfterSelection: null }
        : null;
      releaseRecoverySelection(recoveryRef.current);
      recoveryRef.current = recovery;
      const ownsRecovery = () => recoveryRef.current === recovery && createRun.isLatest();
      const isCurrent = () => !recovery || (ownsRecovery() && isActiveBrowserPreviewRequest(recovery.request));
      const waitForArticleSelection = () => {
        const state = useUiStore.getState();
        if (
          !recovery ||
          !ownsRecovery() ||
          state.browserUrl !== recovery.request.url ||
          state.browserArticleId === state.selectedArticleId ||
          state.browserCloseInFlight
        )
          return null;

        return new Promise<void>((resolve) => {
          recovery.resumeAfterSelection = resolve;
        });
      };

      try {
        const result = await createOrUpdateBrowserWebview(requestedUrl, bounds).catch(toBrowserWebviewOperationFailure);
        createRun.finish();

        const finishHandoff = async () => {
          const successor = recovery?.successor;
          if (!successor || !ownsRecovery() || !isActiveBrowserPreviewRequest(successor)) return;

          if (
            recovery.continuousUrl &&
            requestedUrl === successor.url &&
            !isBrowserWebviewOperationFailure(result) &&
            Result.isSuccess(result) &&
            Result.unwrap(result).url === successor.url
          ) {
            webviewCreatedRef.current = true;
            if (pendingBoundsRef.current) {
              const latestBounds = resolveBrowserWebviewBounds(hostRef, platformKind);
              if (latestBounds) {
                pendingBoundsRef.current = latestBounds;
                await flushPendingBounds(
                  successor.url,
                  () => ownsRecovery() && isActiveBrowserPreviewRequest(successor),
                );
              }
            }
            return;
          }

          const latestBounds = resolveBrowserWebviewBounds(hostRef, platformKind);
          if (latestBounds) {
            pendingBoundsRef.current = null;
            await createWebview(successor.url, latestBounds, successor);
          }
        };

        const beforeCreateResult = waitForArticleSelection();
        if (beforeCreateResult) await beforeCreateResult;
        if (!isCurrent()) {
          await finishHandoff();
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

        if (!createRun.isLatest() || useUiStore.getState().browserUrl !== requestedUrl) {
          pendingBoundsRef.current = null;
          return;
        }

        webviewCreatedRef.current = true;
        const state = Result.unwrap(result);
        const previousState = browserStateRef.current;
        if (shouldApplySyncedBrowserState(previousState, requestedUrl, state)) {
          setBrowserStateWithRef(browserStateRef, setBrowserState, state);
        }

        if (!isCurrent()) {
          await finishHandoff();
          return;
        }
        const focusResult = await focusBrowserWebview().catch(toBrowserWebviewOperationFailure);
        const beforeFocusResult = waitForArticleSelection();
        if (beforeFocusResult) await beforeFocusResult;
        if (!isCurrent()) {
          await finishHandoff();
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

        await flushPendingBounds(requestedUrl, recovery ? isCurrent : undefined);
      } finally {
        if (recoveryRef.current === recovery) {
          recoveryRef.current = null;
        }
      }
    },
    [browserStateRef, createLifecycle, flushPendingBounds, hostRef, platformKind, setBrowserState, showSurfaceFailure],
  );

  const syncBrowserWebview = useCallback<SyncBrowserWebview>(
    async (requestedUrl, mode, recoveryRequest) => {
      if (recoveryRequest && !isActiveBrowserPreviewRequest(recoveryRequest)) {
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

      await syncCreatedWebview(requestedUrl, bounds, recoveryRequest);
    },
    [captureLayoutDiagnostics, createLifecycle, hostRef, platformKind, syncBrowserBounds, syncCreatedWebview],
  );

  return {
    resetBrowserWebviewSyncState,
    syncBrowserWebview,
  };
}
