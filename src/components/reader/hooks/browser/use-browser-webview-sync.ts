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
import { enqueueBrowserWebviewOperation } from "@/lib/browser/browser-webview-operation-queue";
import { isMissingEmbeddedBrowserWebviewError } from "@/lib/browser/browser-webview-state";
import { resolveBrowserWebviewBounds, shouldApplySyncedBrowserState } from "@/lib/browser/browser-webview-sync";
import { isBrowserSurfaceAppError } from "@/lib/runtime/app-error";
import { setBrowserStateWithRef } from "../../browser-webview-state";
import {
  type BrowserPreviewRequest,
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
  onPageDisplayed?: () => void;
};

export type SyncBrowserWebview = (
  requestedUrl: string,
  mode: "create" | "create-if-not-started" | "resize",
  request: BrowserPreviewRequest,
) => Promise<void>;

type UseBrowserWebviewSyncResult = {
  resetBrowserWebviewSyncState: () => void;
  syncBrowserWebview: SyncBrowserWebview;
  isWebviewReady: (request: BrowserPreviewRequest) => boolean;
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

type BrowserWebviewSyncContext = {
  hostRef: RefObject<HTMLDivElement | null>;
  platformKind: PlatformInfo["kind"];
  browserStateRef: MutableRefObject<BrowserWebviewState | null>;
  captureLayoutDiagnostics: () => void;
  setBrowserState: Dispatch<SetStateAction<BrowserWebviewState | null>>;
  showSurfaceFailure: (error: AppError) => void;
  onPageDisplayed?: () => void;
  startedRequestRef: MutableRefObject<number | null>;
  webviewCreatedRef: MutableRefObject<boolean>;
  pendingBoundsRef: MutableRefObject<BrowserWebviewBounds | null>;
  createLifecycle: ReturnType<typeof useAsyncCommandLifecycle>;
  syncBrowserBounds: (bounds: BrowserWebviewBounds, isCurrent: () => boolean) => Promise<void>;
  flushPendingBounds: (isCurrent: () => boolean) => Promise<void>;
};

async function syncResizeOrQueue(
  ctx: BrowserWebviewSyncContext,
  bounds: BrowserWebviewBounds,
  isActive: () => boolean,
): Promise<void> {
  if (ctx.createLifecycle.isInFlight() || !ctx.webviewCreatedRef.current) {
    ctx.pendingBoundsRef.current = bounds;
    return;
  }

  await ctx.syncBrowserBounds(bounds, isActive);
}

function applyCreatedBrowserState(
  ctx: BrowserWebviewSyncContext,
  requestedUrl: string,
  state: BrowserWebviewState,
): void {
  const previousState = ctx.browserStateRef.current;
  if (shouldApplySyncedBrowserState(previousState, requestedUrl, state)) {
    setBrowserStateWithRef(ctx.browserStateRef, ctx.setBrowserState, state);
    if (!state.is_loading && state.url === requestedUrl) {
      ctx.onPageDisplayed?.();
    }
  }
}

async function focusCreatedBrowserWebview(ctx: BrowserWebviewSyncContext, isCurrent: () => boolean): Promise<boolean> {
  const focusResult = await focusBrowserWebview().catch(toBrowserWebviewOperationFailure);
  if (!isCurrent()) return false;
  if (isBrowserWebviewOperationFailure(focusResult)) {
    console.error("Failed to focus embedded browser after create:", focusResult.error);
    ctx.showSurfaceFailure(focusResult.error);
    return false;
  }
  if (Result.isFailure(focusResult)) {
    const error = Result.unwrapError(focusResult);
    console.error("Failed to focus embedded browser after create:", error);
    ctx.showSurfaceFailure(error);
  }
  return true;
}

async function runBrowserWebviewCreate(
  ctx: BrowserWebviewSyncContext,
  requestedUrl: string,
  bounds: BrowserWebviewBounds,
  requestId: number,
  isActive: () => boolean,
): Promise<void> {
  const createRun = ctx.createLifecycle.start();
  const isCurrent = () => createRun.isLatest() && isActive();
  ctx.webviewCreatedRef.current = false;
  ctx.startedRequestRef.current = requestId;
  const result = await enqueueBrowserWebviewOperation(() =>
    isCurrent() ? createOrUpdateBrowserWebview(requestedUrl, bounds) : Promise.resolve(null),
  ).catch(toBrowserWebviewOperationFailure);
  createRun.finish();
  if (!isCurrent() || result === null) return;

  if (isBrowserWebviewOperationFailure(result)) {
    ctx.pendingBoundsRef.current = null;
    console.error("Failed to create embedded browser webview:", result.error);
    ctx.showSurfaceFailure(result.error);
    return;
  }
  if (Result.isFailure(result)) {
    ctx.pendingBoundsRef.current = null;
    ctx.showSurfaceFailure(Result.unwrapError(result));
    return;
  }

  ctx.webviewCreatedRef.current = true;
  applyCreatedBrowserState(ctx, requestedUrl, Result.unwrap(result));
  if (!isCurrent()) return;
  if (!(await focusCreatedBrowserWebview(ctx, isCurrent))) return;

  await ctx.flushPendingBounds(isCurrent);
}

export function useBrowserWebviewSync({
  hostRef,
  platformKind,
  browserStateRef,
  captureLayoutDiagnostics,
  setBrowserState,
  onMissingEmbeddedBrowserWebview,
  showSurfaceFailure,
  onPageDisplayed,
}: UseBrowserWebviewSyncParams): UseBrowserWebviewSyncResult {
  const startedRequestRef = useRef<number | null>(null);
  const webviewCreatedRef = useRef(false);
  const createLifecycle = useAsyncCommandLifecycle();
  const resizeInFlightRef = useRef<symbol | null>(null);
  const pendingBoundsRef = useRef<BrowserWebviewBounds | null>(null);

  const resetBrowserWebviewSyncState = useCallback(() => {
    webviewCreatedRef.current = false;
    createLifecycle.reset();
    resizeInFlightRef.current = null;
    pendingBoundsRef.current = null;
  }, [createLifecycle]);

  const syncBrowserBounds = useCallback(
    async (bounds: BrowserWebviewBounds, isCurrent: () => boolean) => {
      if (!isCurrent()) return;

      if (resizeInFlightRef.current) {
        pendingBoundsRef.current = bounds;
        return;
      }

      const boundsRequest = Symbol();
      resizeInFlightRef.current = boundsRequest;
      let nextBounds: BrowserWebviewBounds | null = bounds;
      while (nextBounds) {
        const result = await setBrowserWebviewBounds(nextBounds).catch(toBrowserWebviewOperationFailure);
        if (resizeInFlightRef.current !== boundsRequest || !isCurrent()) return;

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
    async (isCurrent: () => boolean) => {
      if (!isCurrent() || createLifecycle.isInFlight() || !webviewCreatedRef.current) {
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

  const syncBrowserWebview = useCallback<SyncBrowserWebview>(
    async (requestedUrl, mode, request) => {
      const isActive = () => isActiveBrowserPreviewRequest(request);
      if (!isActive()) return;

      const alreadyStarted = startedRequestRef.current === request.id;
      if (mode === "create-if-not-started" && alreadyStarted) return;

      const bounds = resolveBrowserWebviewBounds(hostRef, platformKind);
      if (!bounds) {
        return;
      }

      captureLayoutDiagnostics();

      const ctx: BrowserWebviewSyncContext = {
        hostRef,
        platformKind,
        browserStateRef,
        captureLayoutDiagnostics,
        setBrowserState,
        showSurfaceFailure,
        onPageDisplayed,
        startedRequestRef,
        webviewCreatedRef,
        pendingBoundsRef,
        createLifecycle,
        syncBrowserBounds,
        flushPendingBounds,
      };

      if (mode === "resize" && alreadyStarted) {
        await syncResizeOrQueue(ctx, bounds, isActive);
        return;
      }

      if (createLifecycle.isInFlight()) {
        pendingBoundsRef.current = bounds;
        return;
      }

      await runBrowserWebviewCreate(ctx, requestedUrl, bounds, request.id, isActive);
    },
    [
      browserStateRef,
      captureLayoutDiagnostics,
      createLifecycle,
      flushPendingBounds,
      hostRef,
      platformKind,
      setBrowserState,
      showSurfaceFailure,
      onPageDisplayed,
      syncBrowserBounds,
    ],
  );

  const isWebviewReady = useCallback(
    (request: BrowserPreviewRequest) => startedRequestRef.current === request.id && webviewCreatedRef.current,
    [],
  );

  return { resetBrowserWebviewSyncState, syncBrowserWebview, isWebviewReady };
}
