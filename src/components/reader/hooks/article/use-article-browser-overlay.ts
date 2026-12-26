import { useCallback, useEffect, useRef } from "react";
import type { FeedDto } from "@/api/tauri-commands";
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

type OverlaySyncSnapshot = { articleId: string; articleUrl: string | null; show: boolean };

type OverlaySyncContext = {
  articleId: string;
  articleUrl: string | null;
  browserArticleId: string | null;
  isBrowserOpen: boolean;
  shouldShowBrowserOverlay: boolean;
  suppressBrowserReopen: boolean;
};

type OverlaySyncDecision = {
  clearSuppress: boolean;
  close: boolean;
  open: boolean;
  rememberFocus: boolean;
};

const NO_OVERLAY_SYNC: OverlaySyncDecision = {
  clearSuppress: false,
  close: false,
  open: false,
  rememberFocus: false,
};

function detectArticleChanged(previous: OverlaySyncSnapshot | null, context: OverlaySyncContext): boolean {
  if (previous === null) {
    return context.isBrowserOpen && context.browserArticleId !== context.articleId;
  }
  return previous.articleId !== context.articleId || previous.articleUrl !== context.articleUrl;
}

function decideOverlaySync(previous: OverlaySyncSnapshot | null, context: OverlaySyncContext): OverlaySyncDecision {
  const articleChanged = detectArticleChanged(previous, context);
  const displayChanged = previous !== null && previous.show !== context.shouldShowBrowserOverlay;

  if (previous !== null && !articleChanged && !displayChanged) {
    return NO_OVERLAY_SYNC;
  }

  if (!context.shouldShowBrowserOverlay) {
    return {
      ...NO_OVERLAY_SYNC,
      clearSuppress: true,
      close: context.isBrowserOpen && (articleChanged || displayChanged),
    };
  }

  return decideOverlayOpen(articleChanged, context);
}

function decideOverlayOpen(articleChanged: boolean, context: OverlaySyncContext): OverlaySyncDecision {
  if (!context.articleUrl || (context.suppressBrowserReopen && !context.isBrowserOpen)) {
    return NO_OVERLAY_SYNC;
  }

  if (!articleChanged && context.isBrowserOpen) {
    return NO_OVERLAY_SYNC;
  }

  return { ...NO_OVERLAY_SYNC, open: true, rememberFocus: !context.isBrowserOpen };
}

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
  const suppressBrowserReopenRef = useRef(false);
  const previousSyncRef = useRef<OverlaySyncSnapshot | null>(null);
  const {
    resolvedDisplay,
    shouldShowBrowserOverlay,
    setBrowserOverlayOpenPreference,
    setBrowserOverlayClosedPreference,
  } = useArticleBrowserOverlayDisplay({
    articleId,
    articleUrl,
    feed,
  });
  const { focusSelectedArticleRow, rememberOverlayFocusReturnTarget } = useBrowserOverlayFocusReturn({
    articleId,
    isBrowserOpen,
  });

  useEffect(() => {
    const decision = decideOverlaySync(previousSyncRef.current, {
      articleId,
      articleUrl,
      browserArticleId,
      isBrowserOpen,
      shouldShowBrowserOverlay,
      suppressBrowserReopen: suppressBrowserReopenRef.current,
    });
    previousSyncRef.current = { articleId, articleUrl, show: shouldShowBrowserOverlay };

    if (decision.clearSuppress) {
      suppressBrowserReopenRef.current = false;
    }
    if (decision.close) {
      closeBrowser();
    }
    if (decision.open && articleUrl) {
      if (decision.rememberFocus) {
        rememberOverlayFocusReturnTarget();
      }
      openBrowser(articleUrl);
    }
  }, [
    articleId,
    articleUrl,
    browserArticleId,
    closeBrowser,
    isBrowserOpen,
    openBrowser,
    rememberOverlayFocusReturnTarget,
    shouldShowBrowserOverlay,
  ]);

  const handleOpenBrowserOverlay = useCallback(() => {
    suppressBrowserReopenRef.current = false;
    rememberOverlayFocusReturnTarget();
    setBrowserOverlayOpenPreference();
    if (articleUrl) {
      openBrowser(articleUrl);
    }
  }, [articleUrl, openBrowser, rememberOverlayFocusReturnTarget, setBrowserOverlayOpenPreference]);

  const handleClosedBrowserOverlayPreference = useCallback(() => {
    suppressBrowserReopenRef.current = true;
    setBrowserOverlayClosedPreference();
  }, [setBrowserOverlayClosedPreference]);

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
