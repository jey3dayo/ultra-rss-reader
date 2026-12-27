import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useCallback } from "react";
import type { BrowserWebviewState } from "@/api/tauri-commands";
import { mergeBrowserState, shouldIgnoreBrowserWebviewStateChangedPayload } from "@/lib/browser/browser-webview-state";
import { setBrowserStateWithRef } from "../../browser-webview-state";

type UseBrowserWebviewStateChangedParams = {
  browserStateRef: MutableRefObject<BrowserWebviewState | null>;
  fallbackInFlightRef: MutableRefObject<boolean>;
  setBrowserState: Dispatch<SetStateAction<BrowserWebviewState | null>>;
  clearSurfaceIssue: () => void;
  getRequestedUrl: () => string;
  onPageDisplayed?: () => void;
};

export function useBrowserWebviewStateChanged({
  browserStateRef,
  fallbackInFlightRef,
  setBrowserState,
  clearSurfaceIssue,
  getRequestedUrl,
  onPageDisplayed,
}: UseBrowserWebviewStateChangedParams) {
  return useCallback(
    (payload: BrowserWebviewState) => {
      const requestedUrl = getRequestedUrl();
      if (shouldIgnoreBrowserWebviewStateChangedPayload(browserStateRef.current, payload, requestedUrl)) {
        return;
      }

      const nextState = mergeBrowserState(browserStateRef.current, payload, requestedUrl);
      setBrowserStateWithRef(browserStateRef, setBrowserState, nextState);
      // Redirects and normalized URLs still count as a displayed page; only an empty URL means none yet.
      if (!nextState.is_loading && nextState.url.length > 0) {
        onPageDisplayed?.();
      }
      clearSurfaceIssue();
      fallbackInFlightRef.current = false;
    },
    [browserStateRef, clearSurfaceIssue, fallbackInFlightRef, getRequestedUrl, onPageDisplayed, setBrowserState],
  );
}
