import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto } from "@/api/tauri-commands";
import { useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
import { useShortcutHints } from "@/hooks/use-keyboard";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { ArticleShareMenu } from "../../article-share-menu";
import { resolveArticleToolbarActions } from "../../article-toolbar-actions";
import type { ArticleToolbarActionStripProps } from "../../article-toolbar-view";

type UseArticleToolbarControlsParams = {
  article: ArticleDto | null;
  isBrowserOpen: boolean;
  onToggleBrowserOverlay: () => void;
};

export function useArticleToolbarControls({
  article,
  isBrowserOpen,
  onToggleBrowserOverlay,
}: UseArticleToolbarControlsParams): ArticleToolbarActionStripProps {
  const { t } = useTranslation("reader");
  const showToast = useUiStore((s) => s.showToast);
  const commands = useArticleCommands(article);
  const shortcuts = useShortcutHints();
  const actionCopyLink = usePreferencesStore((s) => resolvePreferenceValue(s.prefs, "action_copy_link"));
  const actionOpenExternalBrowser = usePreferencesStore((s) =>
    resolvePreferenceValue(s.prefs, "action_open_external_browser"),
  );
  const supportsReadingList = usePlatformStore((s) => s.platform.capabilities.supports_reading_list);
  const layoutMode = useUiStore((s) => s.layoutMode);
  const actionAvailability = resolveArticleToolbarActions({
    hasArticle: article !== null,
    hasUrl: Boolean(article?.url),
    showExternalBrowserPreference: actionOpenExternalBrowser === "true",
    showCopyLinkPreference: actionCopyLink === "true",
    hideBrowserOverlayActions: false,
    layoutMode,
  });

  const openFromShare =
    layoutMode !== "mobile" && !actionAvailability.showOpenInExternalBrowserButton
      ? commands.openInExternalBrowser
      : undefined;
  const shareMenuControl = useMemo(
    () => (
      <ArticleShareMenu
        article={article}
        supportsReadingList={supportsReadingList}
        showToast={showToast}
        onOpenInExternalBrowser={openFromShare}
        labels={{
          share: t("share"),
          copyLink: t("copy_link"),
          copyTitleAndLink: t("copy_title_and_link"),
          copyMarkdownLink: t("copy_markdown_link"),
          openInExternalBrowser: t("open_in_external_browser"),
          addToReadingList: t("add_to_reading_list"),
          addedToReadingList: t("added_to_reading_list"),
          shareViaEmail: t("share_via_email"),
          linkCopied: t("link_copied"),
        }}
      />
    ),
    [article, openFromShare, showToast, supportsReadingList, t],
  );

  return {
    layoutMode,
    articleState: {
      hasArticle: article !== null,
      isRead: article?.is_read ?? false,
      isStarred: article?.is_starred ?? false,
      isBrowserOpen,
    },
    actionOptions: actionAvailability,
    shareMenuControl,
    labels: {
      closeView: t("close_view"),
      toggleRead: t("toggle_read"),
      toggleReadShortcut: shortcuts.get("toggle_read"),
      toggleReadShort: t("toggle_read_short"),
      toggleStar: t("toggle_star"),
      toggleStarShortcut: shortcuts.get("toggle_star"),
      star: t("star"),
      unstar: t("unstar"),
      previewToggleOff: t("open_in_browser"),
      previewToggleOffShort: t("preview_toggle_off_short"),
      previewToggleOn: t("close_browser_overlay"),
      previewToggleOnShort: t("preview_toggle_on_short"),
      copyLink: t("copy_link"),
      openInExternalBrowser: t("open_in_external_browser"),
      moreActions: t("more_actions"),
    },
    onToggleRead: commands.setRead,
    onToggleStar: commands.setStarred,
    onCopyLink: commands.copyLink,
    onOpenInBrowser: onToggleBrowserOverlay,
    onOpenInExternalBrowser: commands.openInExternalBrowser,
  };
}
