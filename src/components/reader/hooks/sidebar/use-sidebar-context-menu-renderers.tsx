import { type RefObject, useCallback, useState } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { useSameSiteFeedIndex } from "@/hooks/use-same-site-feed-index";
import type { FolderOrderMode } from "@/lib/sidebar/folder-order";
import { useUiStore } from "@/stores/ui-store";
import { FeedContextMenuContent } from "../../feed-context-menu";
import type { FeedTreeFeedViewModel, FeedTreeFolderViewModel } from "../../feed-tree.types";
import { FolderContextMenuContent } from "../../folder-context-menu";
import type { SidebarContextMenuRenderersResult } from "../../sidebar.types";
import { type FeedTagShortcutTarget, SidebarFeedTagShortcut } from "../../sidebar-feed-tag-shortcut";
import { SubscriptionsSectionContextMenu } from "../../subscriptions-section-context-menu";
import { TagContextMenuContent } from "../../tag-context-menu";
import { TagSectionContextMenu } from "../../tag-section-context-menu";
import type { SidebarTagItem } from "./use-sidebar-tag-items";

type UseSidebarContextMenuRenderersParams = {
  feeds: FeedDto[] | undefined;
  folders: Array<{ id: string }> | undefined;
  selectedAccountId: string | null;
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
  selectedAccountId,
  setExpandedFolders,
  onManageTags,
  folderOrderMode = "name",
  onResetFolderOrder,
}: UseSidebarContextMenuRenderersParams): SidebarContextMenuRenderersResult {
  const [tagTarget, setTagTarget] = useState<FeedTagShortcutTarget | null>(null);
  const closeTagShortcut = useCallback(() => setTagTarget(null), []);
  const openTagShortcut = useCallback((feed: FeedDto, trigger: HTMLElement | null) => {
    const { selectedAccountId, subscriptionsWorkspace } = useUiStore.getState();
    if (!trigger?.isConnected || selectedAccountId !== feed.account_id || subscriptionsWorkspace) return;
    const sidebar = trigger.closest<HTMLElement>('[data-sidebar-pane="true"]');
    setTagTarget((current) => current ?? { feed, trigger, sidebar });
  }, []);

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
    (feed: FeedTreeFeedViewModel, trigger: RefObject<HTMLElement | null>) => {
      const target = toFeedContextMenuFeed(feed);
      return (
        <FeedContextMenuContent
          feed={target}
          onEditTags={() => openTagShortcut(target, trigger.current)}
          allFeeds={feeds}
          sameSiteFeedIndex={sameSiteFeedIndex}
        />
      );
    },
    [feeds, openTagShortcut, sameSiteFeedIndex],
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
        onOpenSubscriptionsIndex={() =>
          useUiStore.getState().openSubscriptionsIndex(undefined, undefined, selectedAccountId)
        }
        onExpandAllFolders={(folderIds) => setExpandedFolders(folderIds)}
        onCollapseAllFolders={() => setExpandedFolders([])}
      />
    ),
    [folders, selectedAccountId, setExpandedFolders],
  );

  return {
    renderFolderContextMenu,
    renderFeedContextMenu,
    feedTagShortcut: tagTarget ? <SidebarFeedTagShortcut target={tagTarget} close={closeTagShortcut} /> : null,
    renderTagContextMenu,
    renderTagSectionContextMenu,
    renderSubscriptionsSectionContextMenu,
  };
}
