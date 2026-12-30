import { useCallback } from "react";
import { useArticleListEffects } from "@/components/reader/hooks/article-list/use-article-list-effects";
import { useArticleListGroups } from "@/components/reader/hooks/article-list/use-article-list-groups";
import { useArticleListHeaderController } from "@/components/reader/hooks/article-list/use-article-list-header-controller";
import { useArticleListInteractions } from "@/components/reader/hooks/article-list/use-article-list-interactions";
import { useArticleListViewProps } from "@/components/reader/hooks/article-list/use-article-list-view-props";
import { useArticleListViewState } from "@/components/reader/hooks/article-list/use-article-list-view-state";
import type {
  ArticleListSelection,
  UseArticleListPresentationParams,
  UseArticleListViewPropsResult,
} from "./article-list-controller.types";

function getArticleListSelectionMotionKey(selection: ArticleListSelection): string {
  if ((selection.type === "all" || selection.type === "folder") && selection.feedTagIds?.length)
    return JSON.stringify(selection);
  switch (selection.type) {
    case "feed":
      return `feed:${selection.feedId}`;
    case "folder":
      return `folder:${selection.folderId}`;
    case "smart":
      return `smart:${selection.kind}`;
    case "tag":
      return `tag:${selection.tagId}`;
    case "all":
      return "all";
  }
}

export function useArticleListPresentation({
  translators: { t, tc, ts },
  source,
  search: {
    showSearch,
    searchQuery,
    searchInputRef,
    scopeControls,
    trimmedDebouncedQuery,
    isSearching,
    isSearchError,
    searchError,
    openSearch,
    handleToggleSearch,
    handleCloseSearch,
    setSearchQuery,
  },
  selectionState: { selectedArticleId, recentlyReadIds, focusedPane, contentMode, layoutMode, sidebarOpen },
  paneActions: {
    selectArticle,
    clearArticle,
    closeBrowser,
    openSidebar,
    toggleSidebar,
    setWebPreviewSessionMode,
    setViewMode,
    onManageSelectedFeed,
  },
  viewPrefs: {
    keyboardPrefs,
    scrollToTopOnChange,
    isActivePane,
    dimArchived,
    textPreview,
    imagePreviews,
    selectionStyle,
  },
}: UseArticleListPresentationParams): UseArticleListViewPropsResult {
  const {
    selection,
    selectedAccountId,
    isFirstRun,
    feeds,
    feedId,
    groupBy,
    feedNameMap,
    selectedFeed,
    effectiveViewMode,
  } = source;
  const broadenedSearch = scopeControls?.broadened ?? false;
  const {
    content: { filteredArticles, groupedArticles, isLoadingArticles, fetchNextPage, hasNextPage, isFetchingNextPage },
    ...viewState
  } = useArticleListViewState({
    selection,
    selectedAccountId,
    isFirstRun,
    feedCount: feeds?.length,
    showSearch,
    trimmedDebouncedQuery,
    isSearching,
    isBroadenedSearch: broadenedSearch,
    content: source,
    isArticlesError: source.isArticlesError,
    articlesError: source.articlesError,
    isSearchError,
    searchError,
  });

  const articleGroups = useArticleListGroups({
    groupedArticles,
    groupBy,
    feedNameMap,
    selectedArticleId,
    recentlyReadIds,
    t,
  });

  const headerController = useArticleListHeaderController({
    feedTagRead: source.feedTagRead,
    selection,
    feeds,
    feedId,
    selectedFeed,
    layoutMode,
    sidebarOpen,
    showSearch,
    contentMode,
    sidebarSubscriptionsLabel: ts("subscriptions"),
    showSidebarLabel: t("show_sidebar"),
    hideSidebarLabel: t("hide_sidebar"),
    openSidebar,
    toggleSidebar,
    setWebPreviewSessionMode,
  });
  const { handleMarkAllRead: markAllRead, ...headerControls } = headerController;
  const handleMarkAllRead = useCallback(() => {
    if (!broadenedSearch) markAllRead();
  }, [broadenedSearch, markAllRead]);
  const contentMotionKey = [
    getArticleListSelectionMotionKey(selection),
    effectiveViewMode,
    showSearch ? (broadenedSearch ? "account-search" : "search") : "browse",
  ].join("|");

  const { listRef, viewportRef, handleListKeyDownCapture } = useArticleListInteractions({
    filteredArticles,
    selectedArticleId,
    selectArticle,
    clearArticle,
    openSidebar,
    toggleSidebar,
    openSearch,
    handleMarkAllRead,
    keyboardPrefs,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isSearchVisible: showSearch,
  });

  useArticleListEffects({
    selection,
    scrollToTopOnChange,
    listRef,
    viewportRef,
    filteredArticles,
    focusedPane,
    contentMode,
    selectedArticleId,
    isPrimarySourceLoading: isLoadingArticles,
    isSearchLoading: viewState.isSearchLoading,
    clearArticle,
    closeBrowser,
  });

  return useArticleListViewProps({
    t,
    tc,
    selection,
    layoutMode,
    contentMode,
    showSearch,
    searchQuery,
    searchInputRef,
    searchScopeControls: scopeControls,
    handleMarkAllRead,
    handleToggleSearch,
    handleCloseSearch,
    setSearchQuery,
    listRef,
    viewportRef,
    handleListKeyDownCapture,
    displayState: viewState.displayState,
    trimmedDebouncedQuery,
    contentMotionKey,
    articleGroups,
    isActivePane,
    feeds,
    dimArchived,
    textPreview,
    imagePreviews,
    selectionStyle,
    selectArticle,
    onManageSelectedFeed,
    effectiveViewMode,
    setViewMode,
    ...headerControls,
    footerModes: viewState.footerModes,
    footerDisabledModes: viewState.footerDisabledModes,
  });
}
