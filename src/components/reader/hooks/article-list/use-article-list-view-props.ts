import { useArticleListBodyProps } from "@/components/reader/hooks/article-list/use-article-list-body-props";
import { canMarkArticleListSelectionRead } from "@/lib/articles/article-list";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import type { UseArticleListViewPropsParams, UseArticleListViewPropsResult } from "./article-list-controller.types";

export function useArticleListViewProps({
  t,
  tc,
  selection,
  layoutMode,
  contentMode,
  showSearch,
  searchQuery,
  searchInputRef,
  searchScopeControls,
  showSidebarButton,
  sidebarButtonLabel,
  sidebarButtonText,
  isSidebarVisible,
  markAllReadDisabled,
  handleMarkAllRead,
  handleSidebarToggle,
  handleToggleSearch,
  handleCloseSearch,
  setSearchQuery,
  listRef,
  viewportRef,
  handleListKeyDownCapture,
  isLoadingArticles,
  isSearchLoading,
  isSearchEmptyState,
  setupEmptyState,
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
  footerModes,
  footerDisabledModes,
  setViewMode,
}: UseArticleListViewPropsParams): UseArticleListViewPropsResult {
  const supportedSelection = canMarkArticleListSelectionRead(selection);
  const markAllReadEnabled = !searchScopeControls?.broadened && supportedSelection && !markAllReadDisabled;
  const footerViewMode = searchScopeControls?.broadened
    ? "all"
    : selection.type === "smart" && selection.kind === "starred"
      ? "starred"
      : effectiveViewMode;
  const bodyProps = useArticleListBodyProps({
    t,
    tc,
    listRef,
    viewportRef,
    handleListKeyDownCapture,
    isLoadingArticles,
    isSearchLoading,
    isSearchEmptyState,
    setupEmptyState,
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
    onBroadenSearch: searchScopeControls?.onBroaden,
    handleMarkAllRead,
  });

  return {
    layoutMode,
    contentMode,
    headerProps: {
      showSearch,
      searchQuery,
      searchInputRef,
      searchScopeDescription: searchScopeControls?.description,
      restoreSearchScopeLabel: searchScopeControls?.onRestore ? t("search_restore_scope") : undefined,
      onRestoreSearchScope: searchScopeControls?.onRestore,
      labels: {
        markAllReadLabel: searchScopeControls?.broadened
          ? t("mark_all_as_read_unavailable_account_search")
          : supportedSelection
            ? t("mark_all_as_read")
            : t(hasFeedTagFilter(selection) ? "feed_tags.bulk_disabled" : "mark_all_as_read_disabled"),
        markAllReadButtonText: t("mark_all_read_short"),
        searchArticlesLabel: t("search_articles"),
        searchArticlesButtonText: t("search_short"),
        closeSearchLabel: t("close_search"),
        searchArticlesPlaceholder: t("search_articles_placeholder"),
        searchArticlesDescription: t("search_articles_description"),
      },
      showSidebarButton,
      sidebarButtonLabel,
      sidebarButtonText,
      isSidebarVisible,
      onMarkAllRead: handleMarkAllRead,
      markAllReadDisabled: !markAllReadEnabled,
      onToggleSidebar: handleSidebarToggle,
      onToggleSearch: handleToggleSearch,
      onCloseSearch: handleCloseSearch,
      onSearchQueryChange: setSearchQuery,
    },
    bodyProps: {
      ...bodyProps,
      markAllReadDisabled: searchScopeControls?.broadened || (hasFeedTagFilter(selection) && !markAllReadEnabled),
    },
    footerProps: {
      viewMode: footerViewMode,
      hidden: contentMode === "browser",
      modes: footerModes,
      disabledModes: searchScopeControls?.broadened ? footerModes : footerDisabledModes,
      onSetViewMode: setViewMode,
    },
  };
}
