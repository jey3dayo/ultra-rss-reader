import type { TFunction } from "i18next";
import { isPaneVisible, resolveVisiblePane } from "@/hooks/use-layout";
import { type UiStoreState, useUiStore } from "@/stores/ui-store";
import type { ArticleListBodyProps } from "../../article-list-body";

type ArticleListFailureState = "permission" | "auth" | "network" | "schema" | "unknown";
export type ArticleListSetupState = "none" | "no-accounts" | "no-feeds" | ArticleListFailureState;

type ArticleListBodyEmptyStateProps = Pick<
  ArticleListBodyProps,
  "emptyStateVariant" | "emptyMessage" | "emptyDescription" | "emptyActionLabel" | "onEmptyAction"
>;

type UseArticleListBodyPropsParams = {
  t: TFunction<"reader">;
  tc: TFunction<"common">;
  listRef: ArticleListBodyProps["listRef"];
  viewportRef: ArticleListBodyProps["viewportRef"];
  handleListKeyDownCapture: ArticleListBodyProps["onListKeyDownCapture"];
  isLoadingArticles: boolean;
  isSearchLoading: boolean;
  isSearchEmptyState: boolean;
  setupEmptyState: ArticleListSetupState;
  trimmedDebouncedQuery: string;
  contentMotionKey: ArticleListBodyProps["contentMotionKey"];
  articleGroups: ArticleListBodyProps["groups"];
  isActivePane: ArticleListBodyProps["isActivePane"];
  feeds: ArticleListBodyProps["feeds"];
  dimArchived: ArticleListBodyProps["dimArchived"];
  textPreview: ArticleListBodyProps["textPreview"];
  imagePreviews: ArticleListBodyProps["imagePreviews"];
  selectionStyle: ArticleListBodyProps["selectionStyle"];
  selectArticle: ArticleListBodyProps["onSelectArticle"];
  onManageSelectedFeed?: (() => void) | null;
  onBroadenSearch?: () => void;
  handleMarkAllRead: () => void;
};

type BuildArticleListBodyEmptyStateParams = Pick<
  UseArticleListBodyPropsParams,
  "t" | "isSearchEmptyState" | "setupEmptyState" | "trimmedDebouncedQuery" | "onBroadenSearch" | "onManageSelectedFeed"
> & {
  onAddFeed?: () => void;
  showStartChoices?: boolean;
};

export function buildArticleListBodyEmptyState({
  t,
  isSearchEmptyState,
  setupEmptyState,
  trimmedDebouncedQuery,
  onBroadenSearch,
  onManageSelectedFeed = null,
  onAddFeed,
  showStartChoices = false,
}: BuildArticleListBodyEmptyStateParams): ArticleListBodyEmptyStateProps {
  const kind = isSearchEmptyState && setupEmptyState !== "no-accounts" ? "search" : setupEmptyState;

  switch (kind) {
    case "search":
      return {
        emptyStateVariant: "default",
        emptyMessage: t("search_no_results_title", { query: trimmedDebouncedQuery }),
        emptyDescription: t("search_no_results_description"),
        emptyActionLabel: onBroadenSearch ? t("search_broaden_account") : undefined,
        onEmptyAction: onBroadenSearch,
      };
    case "no-accounts":
      return {
        emptyStateVariant: showStartChoices ? "first-run" : "setup",
        emptyMessage: t("article_list_setup_no_accounts_title"),
      };
    case "no-feeds":
      return {
        emptyStateVariant: "setup",
        emptyMessage: t("article_list_setup_no_feeds_title"),
        emptyDescription: t("article_list_setup_no_feeds_description"),
        emptyActionLabel: t("add_feed"),
        onEmptyAction: onAddFeed,
      };
    case "none":
      return {
        emptyStateVariant: "default",
        emptyMessage: t("no_articles"),
        emptyDescription: t("no_articles_description"),
        emptyActionLabel: onManageSelectedFeed ? t("edit_feed_ellipsis") : undefined,
        onEmptyAction: onManageSelectedFeed ?? undefined,
      };
    case "permission":
    case "auth":
    case "network":
    case "schema":
    case "unknown":
      return {
        emptyStateVariant: "setup",
        emptyMessage: t(`article_list_setup_${kind}_title`),
        emptyDescription: t(`article_list_setup_${kind}_description`),
        emptyActionLabel: undefined,
        onEmptyAction: undefined,
      };
  }
}

export function selectShowListStartChoices({
  layoutMode,
  focusedPane,
  selectedAccountId,
}: Pick<UiStoreState, "layoutMode" | "focusedPane" | "selectedAccountId">) {
  if (layoutMode === "wide") return false;
  const activePane = resolveVisiblePane(layoutMode, focusedPane, selectedAccountId);
  return isPaneVisible(layoutMode, activePane, "list") && !isPaneVisible(layoutMode, activePane, "content");
}

export function useArticleListBodyProps({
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
  onManageSelectedFeed = null,
  onBroadenSearch,
  handleMarkAllRead,
}: UseArticleListBodyPropsParams): ArticleListBodyProps {
  const showStartChoices = useUiStore(selectShowListStartChoices);
  const openAddFeedDialog = useUiStore((state) => state.openAddFeedDialog);
  const emptyStateProps = buildArticleListBodyEmptyState({
    t,
    isSearchEmptyState,
    setupEmptyState,
    trimmedDebouncedQuery,
    onBroadenSearch,
    onManageSelectedFeed,
    onAddFeed: openAddFeedDialog,
    showStartChoices,
  });

  return {
    listAriaLabel: t("article_list"),
    listRef,
    viewportRef,
    onListKeyDownCapture: handleListKeyDownCapture,
    isLoading: isLoadingArticles || isSearchLoading,
    keepContentMountedWhileLoading: isSearchLoading,
    keepContentMotionMountedWhileEmpty: isSearchEmptyState,
    loadingMessage: tc("loading"),
    ...emptyStateProps,
    groups: articleGroups,
    isActivePane,
    feeds,
    contentMotionKey,
    dimArchived,
    textPreview,
    imagePreviews,
    selectionStyle,
    onSelectArticle: selectArticle,
    markAllReadLabel: t("mark_all_as_read"),
    onMarkAllRead: handleMarkAllRead,
    manageSelectedFeedLabel: onManageSelectedFeed ? t("edit_feed_ellipsis") : undefined,
    onManageSelectedFeed: onManageSelectedFeed ?? undefined,
  };
}
