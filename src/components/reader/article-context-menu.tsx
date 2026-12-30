import { cn } from "cn";
import type { ReactNode, RefObject } from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto, FeedDto } from "@/api/tauri-commands";
import { useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
import { ContextMenu } from "@/design-system/context-menu";
import { openReaderDialog } from "@/lib/reader/open-reader-dialog";
import { useUiStore } from "@/stores/ui-store";
import { openArticleInExternalBrowser, resolveExternalBrowserUrl } from "./article-browser-actions";
import { ArticleContextMenuView } from "./article-context-menu-view";
import { ArticleTagCreateDialog } from "./article-tag-create-dialog";
import { ArticleTagMenu } from "./article-tag-menu";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { useContextMenuTargetSnapshot } from "./context-menu-target";
import { FeedEditDialog } from "./feed-edit-dialog";
import { FeedLabelMenu } from "./feed-label-menu";

type ArticleContextMenuProps = {
  menuBoundaryRef?: RefObject<HTMLElement | null>;
  article: ArticleDto;
  sourceFeed?: FeedDto;
  children: ReactNode;
  triggerClassName?: string;
};

export function ArticleContextMenu({
  article,
  sourceFeed,
  children,
  triggerClassName,
  menuBoundaryRef,
}: ArticleContextMenuProps) {
  const { t } = useTranslation("reader");
  const contextMenuSource = useMemo(() => ({ article, sourceFeed }), [article, sourceFeed]);
  const { contextMenuTarget, captureTarget, captureKeyboardTarget, clearTarget } =
    useContextMenuTargetSnapshot(contextMenuSource);
  const targetArticle = contextMenuTarget.article;
  const targetSourceFeed = contextMenuTarget.sourceFeed;
  const feedSiteUrl = targetSourceFeed ? resolveExternalBrowserUrl(targetSourceFeed.site_url) : null;
  const [feedEditTarget, setFeedEditTarget] = useState<FeedDto | null>(null);
  const [tagCreateTarget, setTagCreateTarget] = useState<ArticleDto | null>(null);
  const showToast = useUiStore((s) => s.showToast);
  const selectFeedFromCurrentContext = useUiStore((s) => s.selectFeedFromCurrentContext);
  const commands = useArticleCommands(targetArticle);

  return (
    <ContextMenu.Root onOpenChange={(open) => !open && clearTarget()}>
      <ContextMenu.Trigger
        render={
          // biome-ignore lint/a11y/noStaticElementInteractions: Base UI render prop needs the context menu capture handlers on the inert trigger element wrapping child controls.
          <div
            className={cn(triggerClassName)}
            onContextMenu={(event) => {
              captureTarget();
              event.stopPropagation();
            }}
            onKeyDownCapture={captureKeyboardTarget}
          />
        }
      >
        {children}
      </ContextMenu.Trigger>
      <ArticleContextMenuView
        menuBoundaryRef={menuBoundaryRef}
        toggleReadLabel={targetArticle.is_read ? t("mark_as_unread") : t("mark_as_read")}
        toggleStarLabel={targetArticle.is_starred ? t("unstar") : t("star")}
        openInBrowserLabel={targetArticle.url ? t("open_article_in_browser") : undefined}
        copyArticleLinkLabel={targetArticle.url ? t("copy_article_link") : undefined}
        openFeedSiteLabel={feedSiteUrl ? t("open_feed_site") : undefined}
        onToggleRead={commands.toggleRead}
        onToggleStar={commands.toggleStar}
        onOpenInBrowser={targetArticle.url ? commands.openInExternalBrowser : undefined}
        onCopyArticleLink={
          targetArticle.url
            ? createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.articleCopyLink, commands.copyLink, { showToast })
            : undefined
        }
        onOpenFeedSite={
          feedSiteUrl
            ? createMenuActionHandler(
                CONTEXT_MENU_ACTION_IDS.articleOpenFeedSite,
                () => {
                  void openArticleInExternalBrowser(feedSiteUrl, showToast);
                },
                { showToast },
              )
            : undefined
        }
        tagsMenu={
          <ArticleTagMenu
            article={targetArticle}
            onCreateNew={() => openReaderDialog(() => setTagCreateTarget(targetArticle))}
          />
        }
        feedTagsMenu={
          targetSourceFeed ? (
            <FeedLabelMenu
              feed={targetSourceFeed}
              onManage={() => openReaderDialog(() => setFeedEditTarget(targetSourceFeed))}
            />
          ) : undefined
        }
        openSourceFeedLabel={targetSourceFeed ? t("open_source_feed_articles") : undefined}
        onOpenSourceFeed={
          targetSourceFeed
            ? createMenuActionHandler(
                CONTEXT_MENU_ACTION_IDS.articleOpenSourceFeed,
                () => selectFeedFromCurrentContext(targetSourceFeed.id),
                { showToast },
              )
            : undefined
        }
        editSourceFeedLabel={targetSourceFeed ? t("edit_source_feed_ellipsis") : undefined}
        onEditSourceFeed={
          targetSourceFeed
            ? createMenuActionHandler(
                CONTEXT_MENU_ACTION_IDS.articleSourceFeedEdit,
                () => openReaderDialog(() => setFeedEditTarget(targetSourceFeed)),
                { showToast },
              )
            : undefined
        }
      />
      {feedEditTarget ? (
        <FeedEditDialog
          feed={feedEditTarget}
          open={true}
          onOpenChange={(open) => {
            if (!open) {
              setFeedEditTarget(null);
            }
          }}
        />
      ) : null}
      {tagCreateTarget ? (
        <ArticleTagCreateDialog article={tagCreateTarget} close={() => setTagCreateTarget(null)} />
      ) : null}
    </ContextMenu.Root>
  );
}
