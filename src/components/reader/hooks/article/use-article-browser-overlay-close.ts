import { useCallback, useEffect, useRef } from "react";
import { flushPendingBrowserCloseAction } from "@/lib/actions";
import { closeBrowserWebviewBeforeReaderMode } from "@/lib/browser/close-browser-webview-before-reader-mode";
import { emitDebugInputTrace } from "@/lib/debug/debug-input-trace";
import { hasOpenDialogTopLayer } from "@/lib/dom/top-layer";
import { scheduleReaderFocusFrame } from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";

type UseArticleBrowserOverlayCloseParams = {
  closeBrowser: () => void;
  focusSelectedArticleRow: () => void;
  setBrowserCloseInFlight: (inFlight: boolean) => void;
  setBrowserOverlayClosedPreference: () => void;
};

function focusSelectedArticleRowAfterClose(focusSelectedArticleRow: () => void): void {
  try {
    focusSelectedArticleRow();
  } catch (error) {
    console.warn("Failed to restore article row focus after closing browser overlay.", error);
  }
}

export function useArticleBrowserOverlayClose({
  closeBrowser,
  focusSelectedArticleRow,
  setBrowserCloseInFlight,
  setBrowserOverlayClosedPreference,
}: UseArticleBrowserOverlayCloseParams) {
  const closeInFlightByHookRef = useRef(false);
  const closeFinalizedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (closeInFlightByHookRef.current && useUiStore.getState().browserCloseInFlight) {
        setBrowserCloseInFlight(false);
      }
    };
  }, [setBrowserCloseInFlight]);

  const finalizeCloseBrowserOverlay = useCallback(() => {
    if (closeFinalizedRef.current) {
      return;
    }

    closeFinalizedRef.current = true;
    const { browserRequestId, pendingBrowserCloseActionQueue } = useUiStore.getState();
    const pendingActions = [...pendingBrowserCloseActionQueue];
    const returnFocus = () => {
      const current = useUiStore.getState();
      if (current.browserRequestId !== browserRequestId || hasOpenDialogTopLayer()) return;
      current.setFocusedPane("list");
      focusSelectedArticleRowAfterClose(focusSelectedArticleRow);
    };
    setBrowserOverlayClosedPreference();
    closeBrowser();
    returnFocus();
    flushPendingBrowserCloseAction(pendingActions);
    scheduleReaderFocusFrame(returnFocus);
  }, [closeBrowser, focusSelectedArticleRow, setBrowserOverlayClosedPreference]);

  const closeBrowserOverlay = useCallback(() => {
    const store = useUiStore.getState();
    if (store.browserCloseInFlight || store.contentMode !== "browser") {
      emitDebugInputTrace("close-browser ignored (in-flight)");
      return;
    }

    emitDebugInputTrace("close-browser start");
    closeFinalizedRef.current = false;
    closeInFlightByHookRef.current = true;
    setBrowserCloseInFlight(true);
    void closeBrowserWebviewBeforeReaderMode().finally(() => {
      emitDebugInputTrace("close-browser finalize");
    });
    closeInFlightByHookRef.current = false;
    finalizeCloseBrowserOverlay();
  }, [finalizeCloseBrowserOverlay, setBrowserCloseInFlight]);

  const finalizeClosedBrowserOverlay = useCallback(() => {
    if (!useUiStore.getState().browserUrl) return;
    emitDebugInputTrace("close-browser native-closed");
    closeInFlightByHookRef.current = false;
    finalizeCloseBrowserOverlay();
  }, [finalizeCloseBrowserOverlay]);

  return {
    closeBrowserOverlay,
    finalizeClosedBrowserOverlay,
  };
}
