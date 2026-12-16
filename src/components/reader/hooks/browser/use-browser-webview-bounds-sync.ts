import { type RefObject, useRef } from "react";
import type { AppError } from "@/api/tauri-commands";
import {
  getActiveBrowserPreviewRequest,
  useBrowserUrlLayoutEffect,
} from "@/components/reader/hooks/browser/use-browser-url-effect";
import type { SyncBrowserWebview } from "@/components/reader/hooks/browser/use-browser-webview-sync";
import { isBrowserSurfaceAppError } from "@/lib/runtime/app-error";
import { bindWindowEvents } from "@/lib/window/window-events";
import { useUiStore } from "@/stores/ui-store";

const BROWSER_WEBVIEW_BOUNDS_SYNC_FAILED_MESSAGE =
  "Webプレビューの表示位置を更新できませんでした。再試行してください。";
const BROWSER_WEBVIEW_LISTENER_READY_TIMEOUT_MS = 1_500;
const BROWSER_WEBVIEW_LISTENER_READY_TIMEOUT_MESSAGE =
  "Webプレビューの初期化に時間がかかっています。再試行してください。";

type UseBrowserWebviewBoundsSyncParams = {
  browserUrl: string | null;
  hostRef: RefObject<HTMLDivElement | null>;
  waitForBrowserWebviewListeners: () => Promise<void>;
  syncBrowserWebview: SyncBrowserWebview;
  showSurfaceFailure: (error: AppError) => void;
};

function toBrowserWebviewBoundsSyncError(error: unknown): AppError {
  if (isBrowserSurfaceAppError(error)) {
    return error;
  }

  return {
    type: "UserVisible",
    message: BROWSER_WEBVIEW_BOUNDS_SYNC_FAILED_MESSAGE,
  };
}

function createBrowserWebviewListenerReadyTimeout(): AppError {
  return {
    type: "Retryable",
    message: BROWSER_WEBVIEW_LISTENER_READY_TIMEOUT_MESSAGE,
  };
}

function waitWithBrowserWebviewListenerReadyTimeout(waitForBrowserWebviewListeners: () => Promise<void>) {
  let timeoutId: number | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = window.setTimeout(() => {
      reject(createBrowserWebviewListenerReadyTimeout());
    }, BROWSER_WEBVIEW_LISTENER_READY_TIMEOUT_MS);
  });

  return Promise.race([waitForBrowserWebviewListeners(), timeout]).finally(() => {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  });
}

export function useBrowserWebviewBoundsSync({
  browserUrl,
  hostRef,
  waitForBrowserWebviewListeners,
  syncBrowserWebview,
  showSurfaceFailure,
}: UseBrowserWebviewBoundsSyncParams) {
  const browserRequestId = useUiStore((state) => state.browserRequestId);
  const startedRequestRef = useRef<number | null>(null);

  // Keep this separate from the similar lifecycle hooks: it owns layout reads,
  // ResizeObserver cleanup, and native webview create/resize sync ordering.
  useBrowserUrlLayoutEffect(
    browserUrl,
    ({ browserUrl: activeBrowserUrl }) => {
      if (!hostRef.current) {
        return undefined;
      }

      const getCurrentRequest = () => {
        const request = getActiveBrowserPreviewRequest();
        return request?.url === activeBrowserUrl && request.id === browserRequestId ? request : null;
      };
      let cancelled = false;
      let latestResizeRequestId = 0;

      const syncBounds = (mode: "create" | "resize") => {
        const resizeRequestId = mode === "resize" ? latestResizeRequestId + 1 : null;
        if (resizeRequestId !== null) {
          latestResizeRequestId = resizeRequestId;
        }

        void (async () => {
          await waitWithBrowserWebviewListenerReadyTimeout(waitForBrowserWebviewListeners);
          if (resizeRequestId !== null && latestResizeRequestId !== resizeRequestId) {
            return;
          }
          const request = getCurrentRequest();
          if (cancelled || !request) {
            return;
          }
          if (mode === "create") {
            if (startedRequestRef.current === request.id) {
              return;
            }
            startedRequestRef.current = request.id;
          }

          await syncBrowserWebview(activeBrowserUrl, mode, request);
        })().catch((caughtError: unknown) => {
          if (resizeRequestId !== null && latestResizeRequestId !== resizeRequestId) {
            return;
          }
          if (cancelled || !getCurrentRequest()) {
            return;
          }

          const error = toBrowserWebviewBoundsSyncError(caughtError);
          console.error("Failed to sync embedded browser bounds:", error);
          showSurfaceFailure(error);
        });
      };

      syncBounds("create");

      const observer =
        typeof ResizeObserver === "undefined"
          ? null
          : new ResizeObserver(() => {
              syncBounds("resize");
            });
      observer?.observe(hostRef.current);

      const handleResize = () => {
        syncBounds("resize");
      };
      const removeWindowEvents = bindWindowEvents([{ type: "resize", listener: handleResize }]);

      return () => {
        cancelled = true;
        observer?.disconnect();
        removeWindowEvents();
      };
    },
    [browserRequestId, hostRef, showSurfaceFailure, syncBrowserWebview, waitForBrowserWebviewListeners],
  );
}
