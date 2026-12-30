import type { TFunction } from "i18next";
import type { KeyboardEvent, RefObject } from "react";
import type { FolderDto, TagDto } from "@/api/schemas";
import type { AppError } from "@/api/schemas/error";
import type { ArticleDto, FeedDto, FeedTagDto } from "@/api/tauri-commands";
import type { ReaderSearchScope } from "@/hooks/use-articles";
import type { WebPreviewSessionMode } from "@/lib/articles/article-display";
import type { KeyboardShortcutPrefs } from "@/lib/keyboard/keyboard-shortcuts";
import type { ContentMode, FocusedPane, LayoutMode } from "@/lib/layout/layout-state.types";
import type { ReaderQuerySelection, ReaderSourcePlan } from "@/lib/reader/reader-query";
import type { ViewMode } from "@/lib/reader/view-mode.types";

import type { ArticleGroupsViewGroup } from "../../article-groups-view";
import type { ArticleListBodyProps } from "../../article-list-body";
import type { ArticleListFooterProps } from "../../article-list-footer";
import type { ArticleListHeaderProps } from "../../article-list-header";
import type { FeedEditDialogProps } from "../../feed-edit-dialog.types";
import type { ArticleListDisplayState, ArticleListSetupState } from "./article-list-display-state";

export type ArticleListSelection = ReaderQuerySelection;

export type UseArticleListViewPropsResult = {
  layoutMode: LayoutMode;
  contentMode: ContentMode;
  headerProps: ArticleListHeaderProps;
  bodyProps: ArticleListBodyProps;
  footerProps: ArticleListFooterProps;
  feedEditDialogProps?: FeedEditDialogProps;
};

export type UseArticleListInteractionsParams = {
  filteredArticles: ArticleDto[];
  selectedArticleId: string | null;
  selectArticle: (articleId: string) => void;
  clearArticle: () => void;
  openSidebar: () => void;
  toggleSidebar: () => void;
  openSearch: () => void;
  handleMarkAllRead: () => void;
  keyboardPrefs: KeyboardShortcutPrefs;
  fetchNextPage?: () => Promise<unknown>;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  isSearchVisible?: boolean;
};

export type UseArticleListInteractionsResult = {
  listRef: RefObject<HTMLDivElement | null>;
  viewportRef: RefObject<HTMLDivElement | null>;
  handleListKeyDownCapture: (event: KeyboardEvent<HTMLDivElement>) => void;
};

type ArticleListContent = Pick<
  ArticleListPresentationSource,
  "filteredArticles" | "groupedArticles" | "isLoadingArticles" | "fetchNextPage" | "hasNextPage" | "isFetchingNextPage"
>;

export type UseArticleListViewStateParams = {
  selection: ArticleListSelection;
  selectedAccountId: string | null;
  isFirstRun: boolean;
  feedCount?: number;
  showSearch: boolean;
  trimmedDebouncedQuery: string;
  isSearching: boolean;
  isBroadenedSearch?: boolean;
  content: ArticleListContent;
  isArticlesError: boolean;
  articlesError: AppError | null;
  isSearchError: boolean;
  searchError: AppError | null;
};

export type UseArticleListViewStateResult = {
  content: ArticleListContent;
  footerModes: ReadonlyArray<ViewMode>;
  footerDisabledModes: ReadonlyArray<ViewMode>;
  displayState: ArticleListDisplayState;
  isSearchLoading: boolean;
  isSearchEmptyState: boolean;
  setupEmptyState: ArticleListSetupState;
};

export type UseArticleListViewPropsParams = {
  t: TFunction<"reader">;
  tc: TFunction<"common">;
  selection: ArticleListSelection;
  layoutMode: LayoutMode;
  contentMode: ContentMode;
  showSearch: boolean;
  searchQuery: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchScopeControls?: ArticleListSearchScopeControls;
  markAllReadDisabled?: boolean;
  handleMarkAllRead: () => void;
  handleToggleSearch: () => void;
  handleCloseSearch: () => void;
  setSearchQuery: (value: string) => void;
  listRef: RefObject<HTMLDivElement | null>;
  viewportRef: RefObject<HTMLDivElement | null>;
  handleListKeyDownCapture: (event: KeyboardEvent<HTMLDivElement>) => void;
  displayState: ArticleListDisplayState;
  trimmedDebouncedQuery: string;
  contentMotionKey: ArticleListBodyProps["contentMotionKey"];
  articleGroups: ArticleGroupsViewGroup[];
  isActivePane: ArticleListBodyProps["isActivePane"];
  feeds?: FeedDto[];
  dimArchived: string;
  textPreview: string;
  imagePreviews: string;
  selectionStyle: string;
  selectArticle: (articleId: string) => void;
  onManageSelectedFeed?: (() => void) | null;
  effectiveViewMode: ViewMode;
  setViewMode: (viewMode: ViewMode) => void;
} & Pick<
  UseArticleListHeaderControlsResult,
  "showSidebarButton" | "sidebarButtonLabel" | "sidebarButtonText" | "isSidebarVisible" | "handleSidebarToggle"
> &
  Pick<UseArticleListViewStateResult, "footerModes" | "footerDisabledModes" | "displayState">;

type ArticleListPresentationTranslators = {
  t: TFunction<"reader">;
  tc: TFunction<"common">;
  ts: TFunction<"sidebar">;
};

type ArticleListPresentationSource = {
  selection: ArticleListSelection;
  selectedAccountId: string | null;
  isFirstRun: boolean;
  feeds: FeedDto[] | undefined;
  isLoadingArticles: boolean;
  isArticlesError: boolean;
  articlesError: AppError | null;
  feedId: string | null;
  filteredArticles: ArticleDto[];
  groupedArticles: Record<string, ArticleDto[]>;
  groupBy: string;
  feedNameMap: Map<string, string>;
  feedTagRead?: UseArticleListHeaderActionsParams["feedTagRead"];
  selectedFeed: UseArticleListHeaderControllerParams["selectedFeed"];
  effectiveViewMode: ViewMode;
  fetchNextPage?: () => Promise<unknown>;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
};

type ArticleListSearchScopeControls = {
  description: string;
  broadened: boolean;
  onBroaden?: () => void;
  onRestore?: () => void;
};

type ArticleListPresentationSearch = Omit<UseArticleListSearchResult, "searchResults" | "hasSettledEmptySearch"> & {
  scopeControls?: ArticleListSearchScopeControls;
};

type ArticleListPresentationSelectionState = {
  selectedArticleId: string | null;
  recentlyReadIds: Set<string>;
  focusedPane: FocusedPane;
  contentMode: ContentMode;
  layoutMode: UseArticleListHeaderControllerParams["layoutMode"];
  sidebarOpen: boolean;
};

type ArticleListPresentationPaneActions = {
  selectArticle: (articleId: string) => void;
  clearArticle: () => void;
  closeBrowser: () => void;
  openSidebar: () => void;
  toggleSidebar: () => void;
  setWebPreviewSessionMode: (mode: WebPreviewSessionMode) => void;
  setViewMode: (viewMode: ViewMode) => void;
  onManageSelectedFeed?: (() => void) | null;
};

type ArticleListPresentationViewPrefs = {
  keyboardPrefs: KeyboardShortcutPrefs;
  scrollToTopOnChange: string;
  isActivePane: boolean;
  dimArchived: string;
  textPreview: string;
  imagePreviews: string;
  selectionStyle: string;
};

export type UseArticleListPresentationParams = {
  translators: ArticleListPresentationTranslators;
  source: ArticleListPresentationSource;
  search: ArticleListPresentationSearch;
  selectionState: ArticleListPresentationSelectionState;
  paneActions: ArticleListPresentationPaneActions;
  viewPrefs: ArticleListPresentationViewPrefs;
};

export type UseArticleListHeaderActionsParams = {
  feedTagRead?: { accountId: string; tagId: string; count: number };
  selection: ArticleListSelection;
  feeds: FeedDto[] | undefined;
  feedId: string | null;
  selectedFeed: FeedDto | undefined;
};

export type UseArticleListHeaderActionsResult = {
  handleMarkAllRead: () => void;
  markAllReadDisabled: boolean;
};

export type UseArticleListHeaderControllerParams = {
  feedTagRead?: UseArticleListHeaderActionsParams["feedTagRead"];
  selection: ArticleListSelection;
  feeds: FeedDto[] | undefined;
  feedId: string | null;
  selectedFeed: FeedDto | undefined;
  layoutMode: LayoutMode;
  sidebarOpen: boolean;
  showSearch: boolean;
  contentMode: ContentMode;
  sidebarSubscriptionsLabel: string;
  showSidebarLabel: string;
  hideSidebarLabel: string;
  openSidebar: () => void;
  toggleSidebar: () => void;
  setWebPreviewSessionMode: (mode: WebPreviewSessionMode) => void;
};

export type UseArticleListHeaderControllerResult = UseArticleListHeaderControlsResult & {
  handleMarkAllRead: () => void;
  markAllReadDisabled: boolean;
};

export type UseArticleListHeaderControlsParams = {
  layoutMode: LayoutMode;
  sidebarOpen: boolean;
  showSearch: boolean;
  contentMode: ContentMode;
  sidebarSubscriptionsLabel: string;
  showSidebarLabel: string;
  hideSidebarLabel: string;
  openSidebar: () => void;
  toggleSidebar: () => void;
  setWebPreviewSessionMode: (mode: WebPreviewSessionMode) => void;
};

export type UseArticleListHeaderControlsResult = {
  showSidebarButton: boolean;
  sidebarButtonLabel: string;
  sidebarButtonText?: string;
  isSidebarVisible?: boolean;
  handleSidebarToggle: () => void;
};

export type UseArticleListSearchParams = {
  selectedAccountId: string | null;
  scope?: ReaderSearchScope | null;
};

export type UseArticleListSearchResult = {
  showSearch: boolean;
  searchQuery: string;
  searchInputRef: RefObject<HTMLInputElement | null>;
  trimmedDebouncedQuery: string;
  searchResults: ArticleDto[] | undefined;
  hasSettledEmptySearch: boolean;
  isSearching: boolean;
  isSearchError: boolean;
  searchError: AppError | null;
  openSearch: () => void;
  handleToggleSearch: () => void;
  handleCloseSearch: () => void;
  setSearchQuery: (query: string, clearDebouncedQuery?: boolean) => void;
};

export type UseArticleListSourcesParams = {
  selection: ArticleListSelection;
  selectedAccountId: string | null;
  retainedArticleIds: Set<string>;
  viewMode: ViewMode;
};

export type UseArticleListSourcesResult = {
  sourcePlan: ReaderSourcePlan;
  taggedFeedIds?: ReadonlySet<string>;
  searchScopeMetadata: {
    folders: FolderDto[] | undefined;
    tags: TagDto[] | undefined;
    articleTagsUnavailable: boolean;
    feedTags: FeedTagDto[] | undefined;
    feedTagsUnavailable: boolean;
    selectedTagMetadataPending: boolean;
  };
  feeds: FeedDto[] | undefined;
  articles: ArticleDto[] | undefined;
  isLoadingArticles: boolean;
  isArticlesError: boolean;
  articlesError: AppError | null;
  fetchNextPage?: () => Promise<unknown>;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
};

export type UseArticleListDataParams = {
  source: Pick<UseArticleListSourcesResult, "sourcePlan" | "feeds" | "articles">;
  selectedArticleId: string | null;
  retainedArticleIds: Set<string>;
  searchResults: ArticleDto[] | undefined;
  searchAllAccount?: boolean;
  showSearch: boolean;
  trimmedDebouncedQuery: string;
  sortUnread: string;
  groupBy: string;
};

export type UseArticleListDataResult = {
  feedId: string | null;
  effectiveViewMode: ViewMode;
  feedNameMap: Map<string, string>;
  filteredArticles: ArticleDto[];
  groupedArticles: Record<string, ArticleDto[]>;
  selectedFeed: FeedDto | undefined;
};
