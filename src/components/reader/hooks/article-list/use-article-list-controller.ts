import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "@/components/reader/context-menu-action-policy";
import { useArticleListData } from "@/components/reader/hooks/article-list/use-article-list-data";
import { useArticleListPresentation } from "@/components/reader/hooks/article-list/use-article-list-presentation";
import { useArticleListRuntime } from "@/components/reader/hooks/article-list/use-article-list-runtime";
import { useFeedTaggedUnreadCount } from "@/hooks/use-feed-tags";
import { openReaderDialog } from "@/lib/reader/open-reader-dialog";
import { standaloneFeedTagId } from "@/lib/reader/reader-query";
import { useUiStore } from "@/stores/ui-store";
import type { UseArticleListHeaderActionsParams, UseArticleListViewPropsResult } from "./article-list-controller.types";

type FeedTagUnreadState = {
  data: number | undefined;
  isError: boolean;
};

function resolveFeedTagRead(
  selectedTag: FeedTagDto | undefined,
  tagUnread: FeedTagUnreadState,
): UseArticleListHeaderActionsParams["feedTagRead"] {
  if (!selectedTag) return undefined;
  if (selectedTag.feed_ids.length === 0) {
    return { accountId: selectedTag.account_id, tagId: selectedTag.id, count: 0 };
  }
  if (tagUnread.isError || typeof tagUnread.data !== "number") return undefined;
  return { accountId: selectedTag.account_id, tagId: selectedTag.id, count: tagUnread.data };
}

export function useArticleListController(): UseArticleListViewPropsResult {
  const { t } = useTranslation("reader");
  const { t: tc } = useTranslation("common");
  const { t: ts } = useTranslation("sidebar");
  const showToast = useUiStore((state) => state.showToast);
  const [feedEditState, setFeedEditState] = useState<{ feedSnapshot: FeedDto; open: boolean } | null>(null);
  const {
    selection,
    isFirstRun,
    browseScope,
    selectedAccountId,
    focusedPane,
    selectedArticleId,
    contentMode,
    selectArticle,
    clearArticle,
    closeBrowser,
    openSidebar,
    toggleSidebar,
    setWebPreviewSessionMode,
    sidebarOpen,
    setViewMode,
    layoutMode,
    recentlyReadIds,
    retainedArticleIds,
    keyboardPrefs,
    sortUnread,
    groupBy,
    dimArchived,
    textPreview,
    imagePreviews,
    selectionStyle,
    scrollToTopOnChange,
    source,
    showSearch,
    searchQuery,
    searchInputRef,
    trimmedDebouncedQuery,
    searchResults,
    searchScopeControls,
    isSearching,
    isSearchError,
    searchError,
    openSearch,
    handleToggleSearch,
    handleCloseSearch,
    setSearchQuery,
  } = useArticleListRuntime(t);
  useEffect(
    () =>
      useUiStore.subscribe((state, previous) => {
        if (state.readingResume && state.readingResume !== previous.readingResume) handleCloseSearch();
      }),
    [handleCloseSearch],
  );
  const isActivePane = focusedPane === "list";

  const {
    feedId: resolvedFeedId,
    effectiveViewMode,
    feedNameMap,
    filteredArticles,
    groupedArticles,
    selectedFeed,
  } = useArticleListData({
    source,
    selectedArticleId,
    retainedArticleIds,
    searchResults,
    searchAllAccount: searchScopeControls.broadened,
    showSearch,
    trimmedDebouncedQuery,
    sortUnread,
    groupBy,
  });
  const { feeds, isLoadingArticles, isArticlesError, articlesError, fetchNextPage, hasNextPage, isFetchingNextPage } =
    source;
  const tagId = standaloneFeedTagId(selection);
  const { feedTags, feedTagsUnavailable } = source.searchScopeMetadata;
  const tagScope = source.sourcePlan.feedTagScope;
  const selectedTag =
    tagId && !feedTagsUnavailable && tagScope?.kind === "account"
      ? feedTags?.find((tag) => tag.account_id === selectedAccountId && tag.id === tagId)
      : undefined;
  const tagUnread = useFeedTaggedUnreadCount(selectedTag?.feed_ids.length ? tagScope : undefined);
  const onManageSelectedFeed =
    selectedAccountId !== null && selectedFeed
      ? createMenuActionHandler(
          CONTEXT_MENU_ACTION_IDS.articleListFeedEdit,
          () => openReaderDialog(() => setFeedEditState({ feedSnapshot: selectedFeed, open: true })),
          { showToast },
        )
      : null;

  const viewProps = useArticleListPresentation({
    translators: { t, tc, ts },
    source: {
      selection,
      selectedAccountId,
      isFirstRun,
      feeds,
      isLoadingArticles,
      isArticlesError,
      articlesError,
      feedId: resolvedFeedId,
      filteredArticles,
      groupedArticles,
      groupBy,
      feedNameMap,
      selectedFeed,
      feedTagRead: resolveFeedTagRead(selectedTag, tagUnread),
      effectiveViewMode,
      fetchNextPage: searchScopeControls.broadened ? undefined : fetchNextPage,
      hasNextPage: !searchScopeControls.broadened && hasNextPage,
      isFetchingNextPage: !searchScopeControls.broadened && isFetchingNextPage,
    },
    search: {
      showSearch,
      searchQuery,
      searchInputRef,
      scopeControls: searchScopeControls,
      trimmedDebouncedQuery,
      isSearching,
      isSearchError,
      searchError,
      openSearch,
      handleToggleSearch,
      handleCloseSearch,
      setSearchQuery,
    },
    selectionState: {
      selectedArticleId,
      recentlyReadIds,
      focusedPane,
      contentMode,
      layoutMode,
      sidebarOpen,
    },
    paneActions: {
      selectArticle,
      clearArticle,
      closeBrowser,
      openSidebar,
      toggleSidebar,
      setWebPreviewSessionMode,
      setViewMode,
      onManageSelectedFeed: searchScopeControls.broadened ? null : onManageSelectedFeed,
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
  });

  return {
    ...viewProps,
    headerProps: { ...viewProps.headerProps, browseScope },
    feedEditDialogProps: feedEditState
      ? {
          feed: feedEditState.feedSnapshot,
          open: feedEditState.open,
          onOpenChange: (open) => setFeedEditState((previous) => (previous ? { ...previous, open } : null)),
        }
      : undefined,
  };
}
