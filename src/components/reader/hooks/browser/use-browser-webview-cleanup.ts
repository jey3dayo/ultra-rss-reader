import { Result } from "@praha/byethrow";
import { useEffect } from "react";
import { classifyBrowserWebviewCloseFailure } from "@/lib/browser/browser-webview-state";
import { closeBrowserWebviewForReaderRequest } from "@/lib/browser/close-browser-webview-before-reader-mode";
import { useUiStore } from "@/stores/ui-store";

function logBrowserWebviewCloseFailure(error: unknown) {
  const category = classifyBrowserWebviewCloseFailure(error);

  if (category === "already-closed") {
    console.info("Embedded browser webview was already closed during cleanup:", error);
    return;
  }

  console.error(`Failed to close embedded browser webview (${category}):`, error);
}

function closeBrowserWebviewForCleanup(requestId = useUiStore.getState().browserRequestId) {
  void closeBrowserWebviewForReaderRequest(requestId)
    .then((result) => {
      Result.pipe(
        result,
        Result.inspectError((error) => {
          logBrowserWebviewCloseFailure(error);
        }),
      );
    })
    .catch((error: unknown) => {
      logBrowserWebviewCloseFailure(error);
    });
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    closeBrowserWebviewForCleanup();
  });
}

export function useBrowserWebviewCleanup() {
  useEffect(() => {
    const mounted = useUiStore.getState();
    return () => {
      const current = useUiStore.getState();
      if (
        current.browserUrl &&
        (current.browserRequestId !== mounted.browserRequestId || current.browserUrl !== mounted.browserUrl)
      )
        return;
      closeBrowserWebviewForCleanup(current.browserRequestId);
    };
  }, []);
}
