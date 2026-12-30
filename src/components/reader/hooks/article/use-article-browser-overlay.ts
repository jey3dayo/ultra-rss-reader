import { useCallback, useEffect, useRef } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import {
  type BrowserOverlayEffect,
  type BrowserOverlayState,
  INITIAL_BROWSER_OVERLAY_STATE,
  transitionBrowserOverlay,
} from "@/components/reader/hooks/article/article-browser-overlay-state";
import { useArticleBrowserOverlayClose } from "@/components/reader/hooks/article/use-article-browser-overlay-close";
import { useArticleBrowserOverlayDisplay } from "@/components/reader/hooks/article/use-article-browser-overlay-display";
import { useBrowserOverlayFocusReturn } from "@/components/reader/hooks/browser/use-browser-overlay-focus-return";
import type { ResolvedArticleDisplay } from "@/lib/articles/article-display";
import type { ContentMode } from "@/lib/layout/layout-state.types";
import { useUiStore } from "@/stores/ui-store";

type UseArticleBrowserOverlayParams = {
  articleId: string;
  articleUrl: string | null;
  contentMode: ContentMode;
  feed?: FeedDto;
};

type UseArticleBrowserOverlayResult = {
  isBrowserOpen: boolean;
  resolvedDisplay: ResolvedArticleDisplay;
  handleOpenBrowserOverlay: () => void;
  handleCloseBrowserOverlay: () => void;
  handleBrowserWebviewClosed: () => void;
  handleToggleBrowserOverlay: () => void;
};

export function useArticleBrowserOverlay({
  articleId,
  articleUrl,
  contentMode,
  feed,
}: UseArticleBrowserOverlayParams): UseArticleBrowserOverlayResult {
  const openBrowser = useUiStore((s) => s.openBrowser);
  const closeBrowser = useUiStore((s) => s.closeBrowser);
  const browserArticleId = useUiStore((s) => s.browserArticleId);
  const setBrowserCloseInFlight = useUiStore((s) => s.setBrowserCloseInFlight);
  const isBrowserOpen = contentMode === "browser";
  const overlayStateRef = useRef<BrowserOverlayState>(INITIAL_BROWSER_OVERLAY_STATE);
  const {
    resolvedDisplay,
    shouldShowBrowserOverlay,
    setBrowserOverlayOpenPreference,
    setBrowserOverlayClosedPreference,
  } = useArticleBrowserOverlayDisplay({
    articleUrl,
    feed,
  });
  const { focusSelectedArticleRow, rememberOverlayFocusReturnTarget } = useBrowserOverlayFocusReturn({
    articleId,
    isBrowserOpen,
  });

  const applyOverlayEffect = useCallback(
    (effect: BrowserOverlayEffect) => {
      switch (effect.kind) {
        case "none":
          return;
        case "rememberFocus":
          rememberOverlayFocusReturnTarget();
          return;
        case "close":
          closeBrowser();
          return;
        case "open":
          if (effect.rememberFocus) {
            rememberOverlayFocusReturnTarget();
          }
          openBrowser(effect.articleUrl);
          return;
      }
    },
    [closeBrowser, openBrowser, rememberOverlayFocusReturnTarget],
  );

  useEffect(() => {
    const transition = transitionBrowserOverlay(overlayStateRef.current, {
      kind: "sync",
      articleId,
      articleUrl,
      shouldShowOverlay: shouldShowBrowserOverlay,
      isBrowserOpen,
      browserArticleId,
    });
    overlayStateRef.current = transition.state;
    applyOverlayEffect(transition.effect);
  }, [articleId, articleUrl, browserArticleId, isBrowserOpen, shouldShowBrowserOverlay, applyOverlayEffect]);

  const handleOpenBrowserOverlay = useCallback(() => {
    const transition = transitionBrowserOverlay(overlayStateRef.current, {
      kind: "requestOpen",
      articleId,
      articleUrl,
    });
    overlayStateRef.current = transition.state;
    setBrowserOverlayOpenPreference();
    applyOverlayEffect(transition.effect);
  }, [applyOverlayEffect, articleId, articleUrl, setBrowserOverlayOpenPreference]);

  const handleClosedBrowserOverlayPreference = useCallback(() => {
    const transition = transitionBrowserOverlay(overlayStateRef.current, {
      kind: "requestClose",
      articleId,
    });
    overlayStateRef.current = transition.state;
    applyOverlayEffect(transition.effect);
    setBrowserOverlayClosedPreference();
  }, [applyOverlayEffect, articleId, setBrowserOverlayClosedPreference]);

  const { closeBrowserOverlay: handleCloseBrowserOverlay, finalizeClosedBrowserOverlay: handleBrowserWebviewClosed } =
    useArticleBrowserOverlayClose({
      closeBrowser,
      focusSelectedArticleRow,
      setBrowserCloseInFlight,
      setBrowserOverlayClosedPreference: handleClosedBrowserOverlayPreference,
    });

  const handleToggleBrowserOverlay = useCallback(() => {
    if (isBrowserOpen) {
      handleCloseBrowserOverlay();
      return;
    }

    handleOpenBrowserOverlay();
  }, [handleCloseBrowserOverlay, handleOpenBrowserOverlay, isBrowserOpen]);

  return {
    isBrowserOpen,
    resolvedDisplay,
    handleOpenBrowserOverlay,
    handleCloseBrowserOverlay,
    handleBrowserWebviewClosed,
    handleToggleBrowserOverlay,
  };
}
