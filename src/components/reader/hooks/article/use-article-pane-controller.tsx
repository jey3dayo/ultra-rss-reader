import { Copy } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useArticleAutoMark } from "@/components/reader/hooks/article/use-article-auto-mark";
import { useArticleBrowserOverlay } from "@/components/reader/hooks/article/use-article-browser-overlay";
import { useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
import { useArticlePaneShortcuts } from "@/components/reader/hooks/article/use-article-pane-shortcuts";
import { useArticleViewUiState } from "@/components/reader/hooks/article/use-article-view-ui-state";
import { useRecordArticleView, useSetRead } from "@/hooks/use-articles";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { copyArticleLink } from "../../article-browser-actions";
import type { ArticlePaneProps, ArticlePaneToolbarState } from "../../article-pane-view";
import type { BrowserOverlayToolbarAction } from "../../browser-view.types";

type ArticlePaneBrowserOverlayState = {
  onCloseOverlay: () => void;
  onBrowserWebviewClosed: () => void;
  showBrowserView?: boolean;
};

type ArticlePaneControllerResult = {
  toolbarProps: ArticlePaneToolbarState;
  browserOverlayProps: ArticlePaneBrowserOverlayState;
  browserOverlayToolbarActions?: BrowserOverlayToolbarAction[];
  showWebPreviewUnavailableWarning: boolean;
  webPreviewUnavailableLabel: string;
  showReaderBody: boolean;
  readerBodyProps: {
    onOpenArticleTitleInWebPreview: () => void;
    "aria-hidden": boolean;
    inert?: true;
  };
};

export function useArticlePaneController({ article, feed }: ArticlePaneProps): ArticlePaneControllerResult {
  const { t } = useTranslation("reader");
  const {
    layoutMode,
    contentMode,
    selection,
    clearArticle,
    showToast,
    addRecentlyRead,
    retainArticle,
    articleEngagement,
    viewMode,
    setFocusedPane,
    afterReading,
  } = useArticleViewUiState();
  const {
    isBrowserOpen,
    resolvedDisplay,
    handleOpenBrowserOverlay,
    handleCloseBrowserOverlay,
    handleBrowserWebviewClosed,
    handleToggleBrowserOverlay,
  } = useArticleBrowserOverlay({
    articleId: article.id,
    articleUrl: article.url,
    contentMode,
    feed,
  });
  const commands = useArticleCommands(article);
  useArticlePaneShortcuts({
    commands,
    articleUrl: article.url,
    overlay: { onToggle: handleToggleBrowserOverlay, onClose: handleCloseBrowserOverlay },
  });
  const canCopyLink = Boolean(article.url);
  const setRead = useSetRead();
  const recordArticleView = useRecordArticleView();
  const isRecentSmartView = selection.type === "smart" && selection.kind === "recent";
  const recordedSelectionRef = useRef<string | null>(null);

  useArticleAutoMark({
    articleId: article.id,
    isRead: article.is_read,
    articleEngagement,
    afterReading,
    viewMode,
    retainArticle,
    addRecentlyRead,
    setRead,
    showToast,
  });

  useEffect(() => {
    if (isRecentSmartView || !feed?.account_id) {
      return;
    }

    const selectionKey = `${feed.account_id}:${article.id}`;
    if (recordedSelectionRef.current === selectionKey) {
      return;
    }
    recordedSelectionRef.current = selectionKey;

    recordArticleView.mutate(
      { accountId: feed.account_id, articleId: article.id },
      {
        onError: (error) => {
          recordedSelectionRef.current = null;
          showToast({ message: localizeUserVisibleAppErrorMessage(error.message), severity: "error" });
        },
      },
    );
  }, [article.id, feed?.account_id, isRecentSmartView, recordArticleView, showToast]);

  const handleCloseView = useCallback(() => {
    clearArticle();
    if (layoutMode !== "wide") {
      setFocusedPane("list");
    }
  }, [clearArticle, layoutMode, setFocusedPane]);

  return {
    toolbarProps: {
      article,
      isBrowserOpen,
      onCloseView: handleCloseView,
      onToggleBrowserOverlay: handleToggleBrowserOverlay,
    },
    browserOverlayProps: {
      onCloseOverlay: handleCloseBrowserOverlay,
      onBrowserWebviewClosed: handleBrowserWebviewClosed,
      showBrowserView: isBrowserOpen,
    },
    browserOverlayToolbarActions: canCopyLink
      ? [
          {
            key: "copy-link",
            label: t("copy_link"),
            onClick: async (url) => {
              await copyArticleLink(url, { showToast, successMessage: t("link_copied") });
            },
            disabled: !canCopyLink,
            icon: <Copy aria-hidden="true" className="size-4" />,
          },
        ]
      : undefined,
    showWebPreviewUnavailableWarning: resolvedDisplay.fallbackReason === "missing_web_preview",
    webPreviewUnavailableLabel: t("web_preview_unavailable"),
    showReaderBody: resolvedDisplay.readerMode,
    readerBodyProps: {
      onOpenArticleTitleInWebPreview: handleOpenBrowserOverlay,
      "aria-hidden": isBrowserOpen,
      ...(isBrowserOpen ? { inert: true } : {}),
    },
  };
}
