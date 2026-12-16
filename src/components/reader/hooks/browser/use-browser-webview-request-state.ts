import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useLayoutEffect, useRef } from "react";
import type { BrowserWebviewState } from "@/api/tauri-commands";
import { initialBrowserState, resolveBrowserStateForRequestedUrl } from "@/lib/browser/browser-webview-state";
import { useUiStore } from "@/stores/ui-store";
import { updateBrowserStateWithRef } from "../../browser-webview-state";

type UseBrowserWebviewRequestStateParams = {
  browserUrl: string | null;
  browserStateRef: MutableRefObject<BrowserWebviewState | null>;
  fallbackInFlightRef: MutableRefObject<boolean>;
  resetBrowserWebviewSyncState: () => void;
  setBrowserState: Dispatch<SetStateAction<BrowserWebviewState | null>>;
  clearSurfaceIssue: () => void;
};

export function useBrowserWebviewRequestState({
  browserUrl,
  browserStateRef,
  fallbackInFlightRef,
  resetBrowserWebviewSyncState,
  setBrowserState,
  clearSurfaceIssue,
}: UseBrowserWebviewRequestStateParams) {
  const browserRequestId = useUiStore((state) => state.browserRequestId);
  const previousRequestRef = useRef({ browserUrl, browserRequestId });

  // Keep this separate from the similar lifecycle hooks: it resets request
  // state synchronously and intentionally has no async cleanup.
  useLayoutEffect(() => {
    const previousRequest = previousRequestRef.current;
    previousRequestRef.current = { browserUrl, browserRequestId };
    fallbackInFlightRef.current = false;
    resetBrowserWebviewSyncState();

    if (!browserUrl) {
      return;
    }

    updateBrowserStateWithRef(browserStateRef, setBrowserState, (state) => {
      if (state?.url === browserUrl) {
        if (previousRequest.browserUrl === null) {
          return initialBrowserState(browserUrl, state.load_generation + 1);
        }
        if (previousRequest.browserRequestId !== browserRequestId) {
          return initialBrowserState(browserUrl, state.load_generation);
        }
      }

      return resolveBrowserStateForRequestedUrl(state, browserUrl);
    });
    clearSurfaceIssue();
  }, [
    browserRequestId,
    browserStateRef,
    browserUrl,
    clearSurfaceIssue,
    fallbackInFlightRef,
    resetBrowserWebviewSyncState,
    setBrowserState,
  ]);
}
