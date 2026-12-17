import { type KeyboardEvent, type RefObject, useMemo, useState } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { ContextMenu } from "@/design-system/context-menu";
import { ArticleContextMenu } from "./article-context-menu";
import type { ArticleGroupsViewGroup } from "./article-groups-view";
import type { ArticleListEmptyStateVariant } from "./article-list-empty-state";
import { ArticleListScreenView } from "./article-list-screen-view";
import { CONTEXT_MENU_ACTION_IDS } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

export type ArticleListBodyProps = {
  listAriaLabel: string;
  listRef: RefObject<HTMLDivElement | null>;
  viewportRef: RefObject<HTMLDivElement | null>;
  onListKeyDownCapture: (event: KeyboardEvent<HTMLDivElement>) => void;
  isLoading: boolean;
  keepContentMountedWhileLoading?: boolean;
  keepContentMotionMountedWhileEmpty?: boolean;
  loadingMessage: string;
  emptyStateVariant?: ArticleListEmptyStateVariant;
  emptyMessage: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  groups: ArticleGroupsViewGroup[];
  isActivePane: boolean;
  feeds?: FeedDto[];
  contentMotionKey?: string;
  dimArchived: string;
  textPreview: string;
  imagePreviews: string;
  selectionStyle: string;
  onSelectArticle: (articleId: string) => void;
  markAllReadLabel: string;
  markAllReadDisabled?: boolean;
  onMarkAllRead: () => void;
  manageSelectedFeedLabel?: string;
  onManageSelectedFeed?: () => void;
};

export function ArticleListBody({
  listAriaLabel,
  listRef,
  viewportRef,
  onListKeyDownCapture,
  isLoading,
  keepContentMountedWhileLoading = false,
  keepContentMotionMountedWhileEmpty = false,
  loadingMessage,
  emptyStateVariant,
  emptyMessage,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  groups,
  isActivePane,
  feeds,
  contentMotionKey,
  dimArchived,
  textPreview,
  imagePreviews,
  selectionStyle,
  onSelectArticle,
  markAllReadLabel,
  markAllReadDisabled,
  onMarkAllRead,
  manageSelectedFeedLabel,
  onManageSelectedFeed,
}: ArticleListBodyProps) {
  const [menuBoundary, setMenuBoundary] = useState<HTMLDivElement | null>(null);
  const hasArticles = groups.some((group) => group.items.length > 0);
  const showBodyContextMenu = !isLoading && hasArticles && !markAllReadDisabled;
  const feedsById = useMemo(() => new Map(feeds?.map((feed) => [feed.id, feed])), [feeds]);

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger ref={setMenuBoundary} render={<div />} className="flex-1 overflow-hidden">
        <ArticleListScreenView
          listAriaLabel={listAriaLabel}
          listRef={listRef}
          viewportRef={viewportRef}
          onListKeyDownCapture={onListKeyDownCapture}
          isLoading={isLoading}
          keepContentMountedWhileLoading={keepContentMountedWhileLoading}
          keepContentMotionMountedWhileEmpty={keepContentMotionMountedWhileEmpty}
          loadingMessage={loadingMessage}
          emptyStateVariant={emptyStateVariant}
          emptyMessage={emptyMessage}
          emptyDescription={emptyDescription}
          emptyActionLabel={emptyActionLabel}
          onEmptyAction={onEmptyAction}
          groups={groups}
          isActivePane={isActivePane}
          contentMotionKey={contentMotionKey}
          dimArchived={dimArchived}
          textPreview={textPreview}
          imagePreviews={imagePreviews}
          selectionStyle={selectionStyle}
          onSelectArticle={onSelectArticle}
          renderRow={({ article, content }) => (
            <ArticleContextMenu
              menuBoundary={menuBoundary ?? undefined}
              article={article}
              sourceFeed={feedsById.get(article.feed_id)}
            >
              {content}
            </ArticleContextMenu>
          )}
        />
      </ContextMenu.Trigger>
      {showBodyContextMenu ? (
        <ContextMenu.Portal>
          <ContextMenu.Positioner
            collisionBoundary={menuBoundary ?? undefined}
            className={contextMenuStyles.positioner}
          >
            <ContextMenu.Popup className={contextMenuStyles.articlePopup}>
              <ContextMenu.Item className={contextMenuStyles.item} onClick={onMarkAllRead}>
                {markAllReadLabel}
              </ContextMenu.Item>
              {onManageSelectedFeed && manageSelectedFeedLabel ? (
                <>
                  <ContextMenu.Separator className={contextMenuStyles.separator} />
                  <ContextMenu.Item
                    data-action-id={CONTEXT_MENU_ACTION_IDS.articleListFeedEdit}
                    className={contextMenuStyles.item}
                    onClick={onManageSelectedFeed}
                  >
                    {manageSelectedFeedLabel}
                  </ContextMenu.Item>
                </>
              ) : null}
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      ) : null}
    </ContextMenu.Root>
  );
}
