import { cn } from "cn";
import type { TFunction } from "i18next";
import type { ReactNode, RefObject } from "react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ArticleDto, FeedDto } from "@/api/tauri-commands";
import { type ArticleCommands, useArticleCommands } from "@/components/reader/hooks/article/use-article-commands";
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

type ShowToast = ReturnType<typeof useUiStore.getState>["showToast"];

type ArticleContextMenuProps = {
  menuBoundaryRef?: RefObject<HTMLElement | null>;
  article: ArticleDto;
  sourceFeed?: FeedDto;
  children: ReactNode;
  triggerClassName?: string;
};

function resolveFeedSiteUrl(sourceFeed?: FeedDto): string | null {
  return sourceFeed ? resolveExternalBrowserUrl(sourceFeed.site_url) : null;
}

function buildArticleLinkMenuProps({
  article,
  t,
  commands,
  showToast,
}: {
  article: ArticleDto;
  t: TFunction<"reader">;
  commands: ArticleCommands;
  showToast: ShowToast;
}) {
  if (!article.url) {
    return {};
  }

  return {
    openInBrowserLabel: t("open_article_in_browser"),
    copyArticleLinkLabel: t("copy_article_link"),
    onOpenInBrowser: commands.openInExternalBrowser,
    onCopyArticleLink: createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.articleCopyLink, commands.copyLink, {
      showToast,
    }),
  };
}

function buildFeedSiteMenuProps({
  feedSiteUrl,
  t,
  showToast,
}: {
  feedSiteUrl: string | null;
  t: TFunction<"reader">;
  showToast: ShowToast;
}) {
  if (!feedSiteUrl) {
    return {};
  }

  return {
    openFeedSiteLabel: t("open_feed_site"),
    onOpenFeedSite: createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.articleOpenFeedSite,
      () => {
        void openArticleInExternalBrowser(feedSiteUrl, showToast);
      },
      { showToast },
    ),
  };
}

function buildSourceFeedMenuProps({
  sourceFeed,
  t,
  selectFeedFromCurrentContext,
  showToast,
  onOpenFeedEdit,
}: {
  sourceFeed?: FeedDto;
  t: TFunction<"reader">;
  selectFeedFromCurrentContext: (feedId: string) => void;
  showToast: ShowToast;
  onOpenFeedEdit: (feed: FeedDto) => void;
}) {
  if (!sourceFeed) {
    return {};
  }

  return {
    feedTagsMenu: <FeedLabelMenu feed={sourceFeed} onManage={() => onOpenFeedEdit(sourceFeed)} />,
    openSourceFeedLabel: t("open_source_feed_articles"),
    onOpenSourceFeed: createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.articleOpenSourceFeed,
      () => selectFeedFromCurrentContext(sourceFeed.id),
      { showToast },
    ),
    editSourceFeedLabel: t("edit_source_feed_ellipsis"),
    onEditSourceFeed: createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.articleSourceFeedEdit,
      () => onOpenFeedEdit(sourceFeed),
      { showToast },
    ),
  };
}

type ArticleContextMenuContentProps = {
  menuBoundaryRef?: RefObject<HTMLElement | null>;
  targetArticle: ArticleDto;
  targetSourceFeed?: FeedDto;
  onOpenTagCreate: () => void;
  onOpenFeedEdit: (feed: FeedDto) => void;
};

function ArticleContextMenuContent({
  menuBoundaryRef,
  targetArticle,
  targetSourceFeed,
  onOpenTagCreate,
  onOpenFeedEdit,
}: ArticleContextMenuContentProps) {
  const { t } = useTranslation("reader");
  const showToast = useUiStore((s) => s.showToast);
  const selectFeedFromCurrentContext = useUiStore((s) => s.selectFeedFromCurrentContext);
  const commands = useArticleCommands(targetArticle);
  const feedSiteUrl = resolveFeedSiteUrl(targetSourceFeed);

  return (
    <ArticleContextMenuView
      menuBoundaryRef={menuBoundaryRef}
      toggleReadLabel={targetArticle.is_read ? t("mark_as_unread") : t("mark_as_read")}
      toggleStarLabel={targetArticle.is_starred ? t("unstar") : t("star")}
      onToggleRead={commands.toggleRead}
      onToggleStar={commands.toggleStar}
      tagsMenu={<ArticleTagMenu article={targetArticle} onCreateNew={onOpenTagCreate} />}
      {...buildArticleLinkMenuProps({ article: targetArticle, t, commands, showToast })}
      {...buildFeedSiteMenuProps({ feedSiteUrl, t, showToast })}
      {...buildSourceFeedMenuProps({
        sourceFeed: targetSourceFeed,
        t,
        selectFeedFromCurrentContext,
        showToast,
        onOpenFeedEdit,
      })}
    />
  );
}

export function ArticleContextMenu({
  article,
  sourceFeed,
  children,
  triggerClassName,
  menuBoundaryRef,
}: ArticleContextMenuProps) {
  const contextMenuSource = useMemo(() => ({ article, sourceFeed }), [article, sourceFeed]);
  const { contextMenuTarget, captureTarget, captureKeyboardTarget, clearTarget } =
    useContextMenuTargetSnapshot(contextMenuSource);
  const targetArticle = contextMenuTarget.article;
  const targetSourceFeed = contextMenuTarget.sourceFeed;
  const [feedEditTarget, setFeedEditTarget] = useState<FeedDto | null>(null);
  const [tagCreateTarget, setTagCreateTarget] = useState<ArticleDto | null>(null);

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
      <ArticleContextMenuContent
        menuBoundaryRef={menuBoundaryRef}
        targetArticle={targetArticle}
        targetSourceFeed={targetSourceFeed}
        onOpenTagCreate={() => openReaderDialog(() => setTagCreateTarget(targetArticle))}
        onOpenFeedEdit={(feed) => openReaderDialog(() => setFeedEditTarget(feed))}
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
