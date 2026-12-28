import { BookmarkPlus, Cloud, Copy, ExternalLink, FileText, Link, Mail, Share } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ArticleDto } from "@/api/tauri-commands";
import { IconToolbarMenuTrigger } from "@/design-system";
import { Menu } from "@/design-system/menu";
import { toArticleActionError } from "@/lib/articles/article-actions";
import { openArticleEmailShare, saveArticleToRaindrop } from "@/lib/articles/article-share";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import { hasTauriRuntime } from "@/lib/window/window-chrome";
import { useUiStore } from "@/stores/ui-store";
import { addArticleToReadingList, copyArticleLink } from "./article-browser-actions";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

const articleShareMenuUnavailableClassName =
  "disabled:opacity-35 disabled:saturate-0 disabled:hover:bg-transparent disabled:focus-visible:bg-transparent";

type ArticleShareMenuLabels = {
  share: string;
  copyLink: string;
  copyTitleAndLink: string;
  copyMarkdownLink: string;
  openInExternalBrowser: string;
  addToReadingList: string;
  addedToReadingList: string;
  shareViaEmail: string;
  linkCopied: string;
};

type ArticleShareMenuProps = {
  article: ArticleDto | null;
  supportsReadingList: boolean;
  onOpenInExternalBrowser?: () => void;
  showToast: (message: string | ToastData) => void;
  labels: ArticleShareMenuLabels;
};

function runArticleShareMenuAction(
  actionId: Parameters<typeof createMenuActionHandler>[0],
  action: () => Promise<unknown>,
  showToast: ArticleShareMenuProps["showToast"],
  errorLabel: string,
) {
  return createMenuActionHandler(
    actionId,
    async () => {
      await action();
    },
    {
      showToast,
      getToastMessage: (error: unknown) => {
        const actionError = toArticleActionError(error);
        console.error(errorLabel, actionError);
        return localizeUserVisibleAppErrorMessage(actionError);
      },
    },
  );
}

const copyActions = [
  { id: CONTEXT_MENU_ACTION_IDS.articleCopyLink, format: "url", label: "copyLink", icon: Copy },
  { id: CONTEXT_MENU_ACTION_IDS.articleCopyTitleAndLink, format: "title", label: "copyTitleAndLink", icon: FileText },
  { id: CONTEXT_MENU_ACTION_IDS.articleCopyMarkdownLink, format: "markdown", label: "copyMarkdownLink", icon: Link },
] as const;

export function ArticleShareMenu({
  article,
  supportsReadingList,
  onOpenInExternalBrowser,
  showToast,
  labels,
}: ArticleShareMenuProps) {
  const { t } = useTranslation("reader");
  const saveLink = async () => {
    if (!article?.url) return;
    const outcome = await saveArticleToRaindrop(article.url);
    if (!outcome) return;
    if (outcome === "saved") {
      showToast(t("raindrop.saved"));
      return;
    }
    showToast({
      message: t(`raindrop.${outcome}`),
      severity: "error",
      persistent: true,
      actions:
        outcome === "missing" || outcome === "auth"
          ? [{ label: t("raindrop.settings"), onClick: () => useUiStore.getState().openSettings("actions") }]
          : undefined,
    });
  };
  return (
    <Menu.Root>
      <IconToolbarMenuTrigger
        label={labels.share}
        disabled={!article?.url}
        className={articleShareMenuUnavailableClassName}
      >
        <Share className="size-4" />
      </IconToolbarMenuTrigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4}>
          <Menu.Popup className={contextMenuStyles.popup}>
            {copyActions.map(({ id, format, label, icon: Icon }) => (
              <Menu.Item
                key={id}
                data-action-id={id}
                className={contextMenuStyles.item}
                onClick={runArticleShareMenuAction(
                  id,
                  async () => {
                    if (!article?.url) return;
                    await copyArticleLink(article.url, {
                      format,
                      title: article.title,
                      showToast,
                      successMessage: labels.linkCopied,
                    });
                  },
                  showToast,
                  "Copy failed",
                )}
              >
                <Icon className="mr-2 size-4" />
                {labels[label]}
              </Menu.Item>
            ))}
            {onOpenInExternalBrowser ? (
              <Menu.Item
                data-action-id={CONTEXT_MENU_ACTION_IDS.articleOpenBrowser}
                className={contextMenuStyles.item}
                onClick={createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.articleOpenBrowser, onOpenInExternalBrowser, {
                  showToast,
                })}
              >
                <ExternalLink className="mr-2 size-4" />
                {labels.openInExternalBrowser}
              </Menu.Item>
            ) : null}
            {supportsReadingList ? (
              <Menu.Item
                data-action-id={CONTEXT_MENU_ACTION_IDS.articleAddToReadingList}
                className={contextMenuStyles.item}
                onClick={runArticleShareMenuAction(
                  CONTEXT_MENU_ACTION_IDS.articleAddToReadingList,
                  async () => {
                    if (!article?.url) return;
                    await addArticleToReadingList(article.url, {
                      showToast,
                      successMessage: labels.addedToReadingList,
                    });
                  },
                  showToast,
                  "Add to reading list failed",
                )}
              >
                <BookmarkPlus className="mr-2 size-4" />
                {labels.addToReadingList}
              </Menu.Item>
            ) : null}
            {hasTauriRuntime() && (
              <Menu.Item
                data-action-id={CONTEXT_MENU_ACTION_IDS.articleSaveToRaindrop}
                className={contextMenuStyles.item}
                onClick={createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.articleSaveToRaindrop, saveLink, {
                  showToast,
                  getToastMessage: () => t("raindrop.failed"),
                })}
              >
                <Cloud className="mr-2 size-4" />
                {t("raindrop.save")}
              </Menu.Item>
            )}
            <Menu.Separator className={contextMenuStyles.separator} />
            <Menu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.articleShareEmail}
              className={contextMenuStyles.item}
              onClick={runArticleShareMenuAction(
                CONTEXT_MENU_ACTION_IDS.articleShareEmail,
                async () => {
                  if (!article) return;
                  await openArticleEmailShare(article);
                },
                showToast,
                "Failed to open email client:",
              )}
            >
              <Mail className="mr-2 size-4" />
              {labels.shareViaEmail}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
