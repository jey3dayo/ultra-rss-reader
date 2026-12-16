import { type RefObject, useCallback } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { useSameSiteFeedIndex } from "@/hooks/use-same-site-feed-index";
import type { FolderOrderMode } from "@/lib/sidebar/folder-order";
import { FeedContextMenuContent } from "../../feed-context-menu";
import type { FeedTreeFeedViewModel, FeedTreeFolderViewModel } from "../../feed-tree.types";
import { FolderContextMenuContent } from "../../folder-context-menu";
import type { SidebarContextMenuRenderersResult } from "../../sidebar.types";
import { SubscriptionsSectionContextMenu } from "../../subscriptions-section-context-menu";
import { TagContextMenuContent } from "../../tag-context-menu";
import { TagSectionContextMenu } from "../../tag-section-context-menu";
import type { SidebarTagItem } from "./use-sidebar-tag-items";

type UseSidebarContextMenuRenderersParams = {
  feeds: FeedDto[] | undefined;
  folders: Array<{ id: string }> | undefined;
  setExpandedFolders: (folderIds: Iterable<string>) => void;
  onManageTags: () => void;
  folderOrderMode?: FolderOrderMode;
  onResetFolderOrder?: () => void;
};

function toFolderContextMenuFolder(folder: FeedTreeFolderViewModel) {
  return {
    id: folder.id,
    account_id: folder.accountId,
    name: folder.name,
    sort_order: folder.sortOrder,
  };
}

function toFeedContextMenuFeed(feed: FeedTreeFeedViewModel) {
  return {
    id: feed.id,
    account_id: feed.accountId,
    folder_id: feed.folderId,
    remote_id: null,
    title: feed.title,
    url: feed.url,
    site_url: feed.siteUrl,
    icon_url: null,
    unread_count: feed.unreadCount,
    reader_mode: feed.readerMode,
    web_preview_mode: feed.webPreviewMode,
    created_at: null,
  };
}

function toTagContextMenuTag(tag: SidebarTagItem) {
  return {
    id: tag.id,
    name: tag.name,
    color: tag.color,
  };
}

export function useSidebarContextMenuRenderers({
  feeds,
  folders,
  setExpandedFolders,
  onManageTags,
  folderOrderMode = "name",
  onResetFolderOrder,
}: UseSidebarContextMenuRenderersParams): SidebarContextMenuRenderersResult {
  const renderFolderContextMenu = useCallback(
    (folder: FeedTreeFolderViewModel) => {
      return (
        <FolderContextMenuContent
          folder={toFolderContextMenuFolder(folder)}
          folderUnread={folder.unreadCount}
          feeds={folder.feeds.map(toFeedContextMenuFeed)}
          folderOrderMode={folderOrderMode}
          onResetFolderOrder={() => onResetFolderOrder?.()}
        />
      );
    },
    [folderOrderMode, onResetFolderOrder],
  );

  const sameSiteFeedIndex = useSameSiteFeedIndex(feeds);
  const renderFeedContextMenu = useCallback(
    (feed: FeedTreeFeedViewModel, trigger: RefObject<HTMLElement | null>) => (
      <FeedContextMenuContent
        feed={toFeedContextMenuFeed(feed)}
        tagShortcutTrigger={trigger}
        allFeeds={feeds}
        sameSiteFeedIndex={sameSiteFeedIndex}
      />
    ),
    [feeds, sameSiteFeedIndex],
  );

  const renderTagContextMenu = useCallback(
    (tag: SidebarTagItem) => <TagContextMenuContent tag={toTagContextMenuTag(tag)} />,
    [],
  );

  const renderTagSectionContextMenu = useCallback(
    () => <TagSectionContextMenu onManageTags={onManageTags} />,
    [onManageTags],
  );

  const renderSubscriptionsSectionContextMenu = useCallback(
    () => (
      <SubscriptionsSectionContextMenu
        folderIds={(folders ?? []).map((folder) => folder.id)}
        onExpandAllFolders={(folderIds) => setExpandedFolders(folderIds)}
        onCollapseAllFolders={() => setExpandedFolders([])}
      />
    ),
    [folders, setExpandedFolders],
  );

  return {
    renderFolderContextMenu,
    renderFeedContextMenu,
    renderTagContextMenu,
    renderTagSectionContextMenu,
    renderSubscriptionsSectionContextMenu,
  };
}
