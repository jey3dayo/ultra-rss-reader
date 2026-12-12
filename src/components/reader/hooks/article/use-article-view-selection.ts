import { Result } from "@praha/byethrow";
import type { PreferencesDto } from "@/api/schemas/preferences";
import type { ArticleDto, FeedDto, FolderDto, TagDto } from "@/api/tauri-commands";
import { useArticleListData } from "@/components/reader/hooks/article-list/use-article-list-data";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { useAccounts } from "@/hooks/use-accounts";
import { useArticle, useArticles, useFolderArticles, useRecentArticles } from "@/hooks/use-articles";
import { useFolders } from "@/hooks/use-folders";
import { useArticlesByTag, useTags } from "@/hooks/use-tags";
import { resolveReaderAccountScope } from "@/lib/account/account-selection";
import type { WebPreviewSessionMode } from "@/lib/articles/article-display";
import { type ArticleViewSummaryState, buildArticleViewSummaryResult } from "@/lib/articles/article-view";
import { resolveFeedLandingDisplay } from "@/lib/feed/feed-landing";
import type { ContentMode } from "@/lib/layout/layout-state.types";
import type { ReaderQuerySelection } from "@/lib/reader/reader-query";
import { resolveReaderSelectionSourceKind, resolveReaderSourceArticles } from "@/lib/reader/reader-source-articles";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

type ArticleViewEmptyState = {
  kind: "empty";
  emptyReason: "default" | "no-accounts" | "no-feeds";
  summary?: ArticleViewSummaryState;
  landingCandidate?: ArticleViewLandingCandidate;
};

export type ArticleViewSelectionState =
  | { kind: "subscriptions-index" }
  | { kind: "browser-only"; browserUrl: string }
  | ArticleViewEmptyState
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "article"; article: ArticleDto; feed?: FeedDto; hasNextArticle: boolean };

type ArticleViewLandingCandidate = {
  article: ArticleDto;
  feed?: FeedDto;
  browserUrl: string | null;
};

function resolveEmptyArticleViewState(params: {
  selectedAccountId: string | null;
  feeds: FeedDto[] | undefined;
  summary: ArticleViewSummaryState | undefined;
  landingCandidate: ArticleViewLandingCandidate | undefined;
}): ArticleViewEmptyState {
  const { selectedAccountId, feeds, summary, landingCandidate } = params;

  if (selectedAccountId !== null && feeds !== undefined && feeds.length === 0) {
    return { kind: "empty", emptyReason: "no-feeds" };
  }

  return {
    kind: "empty",
    emptyReason: "default",
    summary,
    landingCandidate,
  };
}

type ArticleViewEmptyStateParams = {
  selection: ReaderQuerySelection;
  selectedFeedId: string | null;
  selectedAccountId: string | null;
  feeds: FeedDto[] | undefined;
  folders: FolderDto[] | undefined;
  tags: TagDto[] | undefined;
  filteredArticles: ArticleDto[];
  allFeedArticles: ArticleDto[] | undefined;
  allFolderArticles: ArticleDto[] | undefined;
  allTagArticles: ArticleDto[] | undefined;
  allRecentArticles: ArticleDto[] | undefined;
  prefs: PreferencesDto;
  webPreviewSessionMode: WebPreviewSessionMode | undefined;
};

function resolveLandingCandidate(params: {
  selection: ReaderQuerySelection;
  feeds: FeedDto[] | undefined;
  filteredArticles: ArticleDto[];
  prefs: PreferencesDto;
  webPreviewSessionMode: WebPreviewSessionMode | undefined;
}): ArticleViewLandingCandidate | undefined {
  const { selection, feeds, filteredArticles, prefs, webPreviewSessionMode } = params;
  const landingArticle = selection.type === "all" ? undefined : filteredArticles[0];

  if (!landingArticle) {
    return undefined;
  }

  const landingFeed = feeds?.find((candidate) => candidate.id === landingArticle.feed_id);
  const landingDisplay = resolveFeedLandingDisplay({
    feed: landingFeed,
    prefs,
    articleUrl: landingArticle.url,
    webPreviewSessionMode,
  });

  return {
    article: landingArticle,
    feed: landingFeed,
    browserUrl: landingDisplay.webPreviewMode && landingArticle.url ? landingArticle.url : null,
  };
}

function resolveArticleViewEmptyState(params: ArticleViewEmptyStateParams): ArticleViewEmptyState {
  const {
    selection,
    selectedFeedId,
    selectedAccountId,
    feeds,
    folders,
    tags,
    filteredArticles,
    allFeedArticles,
    allFolderArticles,
    allTagArticles,
    allRecentArticles,
    prefs,
    webPreviewSessionMode,
  } = params;

  const summaryResult = buildArticleViewSummaryResult({
    selection,
    selectedFeedId,
    feeds,
    folders,
    tags,
    filteredArticles,
    summaryArticles: resolveReaderSourceArticles({
      sourceKind: resolveReaderSelectionSourceKind(selection),
      feedArticles: allFeedArticles,
      folderArticles: allFolderArticles,
      tagArticles: allTagArticles,
      recentArticles: allRecentArticles,
    }),
    allFeedArticles,
  });
  const summary = Result.isSuccess(summaryResult) ? Result.unwrap(summaryResult) : undefined;

  return resolveEmptyArticleViewState({
    selectedAccountId,
    feeds,
    summary,
    landingCandidate: resolveLandingCandidate({
      selection,
      feeds,
      filteredArticles,
      prefs,
      webPreviewSessionMode,
    }),
  });
}

// The by-id fetch is the single source of truth for the opened article, so it works
// regardless of which source (feed, folder, tag, smart view, search, ...) the row came
// from. The current list is only a source-agnostic cache used for an instant render
// while that fetch is still loading; it must never gate whether the article can open.
function resolveSelectedArticleState(params: {
  contentMode: ContentMode;
  browserUrl: string | null;
  selectedArticleId: string;
  filteredArticles: ArticleDto[];
  fullSelectedArticle: ArticleDto | undefined;
  isSelectedArticlePending: boolean;
  feeds: FeedDto[] | undefined;
  hasNextArticle: boolean;
}): ArticleViewSelectionState {
  const {
    contentMode,
    browserUrl,
    selectedArticleId,
    filteredArticles,
    fullSelectedArticle,
    isSelectedArticlePending,
    feeds,
    hasNextArticle,
  } = params;

  const listArticle = filteredArticles.find((candidate) => candidate.id === selectedArticleId);
  const article = fullSelectedArticle ?? listArticle;

  if (!article) {
    if (contentMode === "browser" && browserUrl) {
      return { kind: "browser-only", browserUrl };
    }
    return isSelectedArticlePending ? { kind: "loading" } : { kind: "not-found" };
  }

  const feed = feeds?.find((candidate) => candidate.id === article.feed_id);
  return { kind: "article", article, feed, hasNextArticle };
}

export function useArticleViewSelection(): ArticleViewSelectionState {
  const contentMode = useUiStore((s) => s.contentMode);
  const browserUrl = useUiStore((s) => s.browserUrl);
  const subscriptionsWorkspace = useUiStore((s) => s.subscriptionsWorkspace);
  const storedAccountId = useUiStore((s) => s.selectedAccountId);
  const {
    isFirstRun,
    hasEmptyAccountList,
    queryAccountId: selectedAccountId,
  } = resolveReaderAccountScope(useAccounts(), storedAccountId);
  const storedArticleId = useUiStore((s) => s.selectedArticleId);
  const selectedArticleId = hasEmptyAccountList ? null : storedArticleId;
  const selection = useUiStore((s) => s.selection);
  const retainedArticleIds = useUiStore((s) => s.retainedArticleIds);
  // Owned by the article list pane, which decides where "next article" actually goes.
  const hasNextArticle = useUiStore((s) => s.hasNextArticle);
  const viewMode = useUiStore((s) => s.viewMode);
  const webPreviewSessionMode = useUiStore((s) => s.webPreviewSessionMode);
  const selectedFeedId = !hasEmptyAccountList && selection.type === "feed" ? selection.feedId : null;
  const selectedFolderId = !hasEmptyAccountList && selection.type === "folder" ? selection.folderId : null;
  const selectedTagId = !hasEmptyAccountList && selection.type === "tag" ? selection.tagId : null;
  const isRecentSmartView = selection.type === "smart" && selection.kind === "recent";
  const { data: folders } = useFolders(selectedAccountId);
  const { data: tags } = useTags();
  const { data: allFeedArticles } = useArticles(selectedFeedId, {
    mode: "all",
  });
  const { data: allFolderArticles } = useFolderArticles(selectedFolderId, {
    mode: "all",
  });
  const { data: allTagArticles } = useArticlesByTag(selectedTagId, selectedAccountId, { mode: "all" });
  const { data: allRecentArticles } = useRecentArticles(isRecentSmartView ? selectedAccountId : null, {
    mode: "all",
  });
  const { data: fullSelectedArticle, isPending: isSelectedArticlePending } = useArticle(selectedArticleId);
  const prefs = usePreferencesStore((s) => s.prefs);
  const sortUnread = usePreferencesStore((s) => resolvePreferenceValue(s.prefs, "reading_sort"));
  const groupBy = usePreferencesStore((s) => resolvePreferenceValue(s.prefs, "group_by"));
  const sources = useArticleListSources({
    selection,
    selectedAccountId,
    retainedArticleIds,
    viewMode,
  });
  const data = useArticleListData({
    source: sources,
    selectedArticleId,
    retainedArticleIds,
    searchResults: undefined,
    showSearch: false,
    trimmedDebouncedQuery: "",
    sortUnread,
    groupBy,
  });

  if (subscriptionsWorkspace?.kind === "index") {
    return { kind: "subscriptions-index" };
  }

  if (contentMode === "browser" && browserUrl && !storedArticleId) {
    return { kind: "browser-only", browserUrl };
  }

  if (isFirstRun) {
    return { kind: "empty", emptyReason: "no-accounts" };
  }

  if (contentMode === "empty" || !selectedArticleId) {
    return resolveArticleViewEmptyState({
      selection,
      selectedFeedId,
      selectedAccountId,
      feeds: sources.feeds,
      folders,
      tags,
      filteredArticles: data.filteredArticles,
      allFeedArticles,
      allFolderArticles,
      allTagArticles,
      allRecentArticles,
      prefs,
      webPreviewSessionMode,
    });
  }

  return resolveSelectedArticleState({
    contentMode,
    browserUrl,
    selectedArticleId,
    filteredArticles: data.filteredArticles,
    fullSelectedArticle,
    isSelectedArticlePending,
    feeds: sources.feeds,
    hasNextArticle,
  });
}
