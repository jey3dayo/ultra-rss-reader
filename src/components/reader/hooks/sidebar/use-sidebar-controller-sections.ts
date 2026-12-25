import { useCallback } from "react";
import { useSidebarAccountSectionProps } from "@/components/reader/hooks/sidebar/use-sidebar-account-section-props";
import { useSidebarContentSectionsProps } from "@/components/reader/hooks/sidebar/use-sidebar-content-sections-props";
import { useSidebarContextMenuRenderers } from "@/components/reader/hooks/sidebar/use-sidebar-context-menu-renderers";
import { useSidebarFeedSectionController } from "@/components/reader/hooks/sidebar/use-sidebar-feed-section-controller";
import { useSidebarFetchErrorEntry } from "@/components/reader/hooks/sidebar/use-sidebar-fetch-error-entry";
import { useSidebarHeaderProps } from "@/components/reader/hooks/sidebar/use-sidebar-header-props";
import { useSidebarSmartViews } from "@/components/reader/hooks/sidebar/use-sidebar-smart-views";
import { useSidebarSmartViewsProps } from "@/components/reader/hooks/sidebar/use-sidebar-smart-views-props";
import type { SidebarControllerSectionsParams, SidebarSectionPropsResult } from "../../sidebar.types";

export function useSidebarControllerSections({
  t,
  selectedAccountId,
  feeds,
  folders,
  starredCountByFeedId,
  isFeedTreeLoading,
  showFeedTreeSkeleton,
  selection,
  viewMode,
  expandedFolderIds,
  sortSubscriptions,
  grayscaleFavicons,
  isFeedsSectionOpen,
  startupFolderExpansion,
  sidebarDensity,
  showSidebarUnread,
  showSidebarStarred,
  showSidebarRecentArticles,
  showSidebarTags,
  setExpandedFolders,
  selectFeedFromCurrentContext,
  selectFolderFromCurrentContext,
  selectAll,
  selectSmartView,
  selectTagFromCurrentContext,
  setViewMode,
  toggleFolder,
  displayFavicons,
  accounts,
  accountStatusLabels,
  selectedAccount,
  isAccountListOpen,
  accountMenuId,
  accountDropdownRef,
  accountTriggerRef,
  accountItemRefs,
  handleSelectAccount,
  closeAccountList,
  focusAccountList,
  syncProgress,
  handleSync,
  syncTooltipLabel,
  isSyncCoolingDown,
  handleAddFeed,
  toggleFeedsSection,
  lastSyncedLabel,
  totalUnread,
  starredCount,
  showUnreadCount,
  showStarredCount,
  feedViewportRef,
  openSubscriptionsIndex,
  handleOpenSettings,
  handleOpenTagSettings,
  isAddFeedDialogOpen,
  handleAddFeedDialogOpenChange,
  isTagsSectionOpen,
  toggleTagsSection,
  handleOpenAccountSettings,
  tags,
  tagArticleCounts,
  isTagArticleCountsError,
  isTagArticleCountsFetching,
  moveFeedToFolder,
  moveFeedToUnfoldered,
}: SidebarControllerSectionsParams): SidebarSectionPropsResult {
  const visibleSmartViews = useSidebarSmartViews({
    selection,
    totalUnread,
    starredCount,
    showUnreadCount,
    showStarredCount,
    showSidebarUnread,
    showSidebarStarred,
    showSidebarRecentArticles,
    t,
  });
  const {
    renderFeedContextMenu,
    feedTagShortcut,
    renderTagContextMenu,
    renderTagSectionContextMenu,
    renderSubscriptionsSectionContextMenu,
  } = useSidebarContextMenuRenderers({
    feeds,
    folders,
    setExpandedFolders,
    onManageTags: handleOpenTagSettings,
  });
  const handleSelectTag = useCallback(
    (tagId: string) => {
      selectTagFromCurrentContext(tagId);
    },
    [selectTagFromCurrentContext],
  );
  const handleSelectSmartView = useCallback(
    (kind: Parameters<typeof selectSmartView>[0]) => {
      if (kind === "unread" && feeds !== undefined && folders !== undefined) {
        const validFolderIds = new Set(folders.map((folder) => folder.id));
        const unreadFolderIds = new Set<string>();

        for (const feed of feeds) {
          if (feed.folder_id !== null && feed.unread_count > 0 && validFolderIds.has(feed.folder_id)) {
            unreadFolderIds.add(feed.folder_id);
          }
        }

        setExpandedFolders(unreadFolderIds);
      }

      selectSmartView(kind);
    },
    [feeds, folders, selectSmartView, setExpandedFolders],
  );
  const { feedTreeProps, folderReorderKeyboard } = useSidebarFeedSectionController({
    selectedAccountId,
    folderOrderMode: selectedAccount?.folder_order_mode,
    feeds,
    folders,
    starredCountByFeedId,
    selection,
    viewMode,
    expandedFolderIds,
    sortSubscriptions,
    grayscaleFavicons,
    isFeedsSectionOpen,
    startupFolderExpansion,
    sidebarDensity,
    showSidebarUnread,
    showSidebarStarred,
    showSidebarRecentArticles,
    showSidebarTags,
    tags,
    setExpandedFolders,
    selectFeed: selectFeedFromCurrentContext,
    selectFolder: selectFolderFromCurrentContext,
    selectAll,
    selectSmartView: handleSelectSmartView,
    setViewMode,
    toggleFolder,
    displayFavicons,
    moveFeedToFolder,
    moveFeedToUnfoldered,
    renderFeedContextMenu,
    feedTreeScrollContainerRef: feedViewportRef,
  });

  const headerProps = useSidebarHeaderProps({
    t,
    selectedAccountId,
    syncProgress,
    handleSync,
    syncTooltipLabel,
    isSyncCoolingDown,
    handleAddFeed,
  });
  const accountSectionProps = useSidebarAccountSectionProps({
    t,
    selectedAccountName: selectedAccount?.name,
    lastSyncedLabel,
    accounts: accounts ?? [],
    accountStatusLabels,
    selectedAccountId,
    isAccountListOpen,
    accountMenuId,
    accountDropdownRef,
    accountTriggerRef,
    accountItemRefs,
    toggleAccountList: focusAccountList,
    handleSelectAccount,
    closeAccountList,
    handleOpenAccountSettings,
  });
  const subscriptionsEntry = useSidebarFetchErrorEntry({
    selectedAccountId,
    accounts,
    feeds,
    openSubscriptionsIndex,
  });
  const contentSectionsProps = useSidebarContentSectionsProps({
    t,
    isFeedsSectionOpen,
    toggleFeedsSection,
    renderSubscriptionsSectionContextMenu,
    feedViewportRef,
    openSubscriptionsIndex: subscriptionsEntry.openSubscriptionsIndex,
    hasFetchErrors: subscriptionsEntry.hasFetchErrors,
    handleOpenSettings,
    selectedAccountId,
    isAddFeedDialogOpen,
    handleAddFeedDialogOpenChange,
    showSidebarTags,
    isTagsSectionOpen,
    toggleTagsSection,
    feedTreeProps,
    tags,
    tagArticleCounts,
    isTagArticleCountsError,
    isTagArticleCountsFetching,
    selection,
    selectTag: handleSelectTag,
    renderTagSectionContextMenu,
    renderTagContextMenu,
    sidebarDensity,
    isFeedTreeLoading,
    showFeedTreeSkeleton,
    onFocusAccountList: focusAccountList,
  });
  const smartViewsProps = useSidebarSmartViewsProps({
    t,
    selectedAccountId,
    visibleSmartViews,
    selectSmartView: handleSelectSmartView,
    sidebarDensity,
  });

  return {
    headerProps,
    accountSectionProps,
    smartViewsProps,
    contentSectionsProps,
    feedTagShortcut,
    folderReorderKeyboard,
  };
}
