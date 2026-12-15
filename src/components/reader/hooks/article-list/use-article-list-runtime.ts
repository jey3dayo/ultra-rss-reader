import { useMemo } from "react";
import {
  resolveArticleListSearchScope,
  useArticleListSearch,
} from "@/components/reader/hooks/article-list/use-article-list-search";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { useArticleListUiState } from "@/components/reader/hooks/article-list/use-article-list-ui-state";
import { useAccounts } from "@/hooks/use-accounts";
import { useCancelReaderQueriesOnAccountSwitch } from "@/hooks/use-cancel-reader-queries-on-account-switch";
import { resolveReaderAccounts } from "@/lib/account/account-selection";

export function useArticleListRuntime() {
  const uiState = useArticleListUiState();
  const { isFirstRun } = resolveReaderAccounts(useAccounts());
  useCancelReaderQueriesOnAccountSwitch(uiState.selectedAccountId);
  const sources = useArticleListSources({
    selection: uiState.selection,
    selectedAccountId: uiState.selectedAccountId,
    retainedArticleIds: uiState.retainedArticleIds,
    viewMode: uiState.viewMode,
  });
  const searchScope = useMemo(
    () =>
      resolveArticleListSearchScope({
        sourceKind: sources.sourcePlan.sourceKind,
        feedId: sources.sourcePlan.feedId,
        folderId: sources.sourcePlan.folderId,
        tagId: sources.sourcePlan.tagId,
        feedTagScope: sources.sourcePlan.feedTagScope,
        sourceFilter: sources.sourcePlan.query?.filter ?? null,
        effectiveViewMode: sources.sourcePlan.effectiveViewMode,
        retainedArticleIds: uiState.retainedArticleIds,
        selectedArticleId: uiState.selectedArticleId,
      }),
    [
      sources.sourcePlan.sourceKind,
      sources.sourcePlan.feedId,
      sources.sourcePlan.folderId,
      sources.sourcePlan.tagId,
      sources.sourcePlan.feedTagScope,
      sources.sourcePlan.query?.filter,
      sources.sourcePlan.effectiveViewMode,
      uiState.retainedArticleIds,
      uiState.selectedArticleId,
    ],
  );
  const search = useArticleListSearch({ selectedAccountId: uiState.selectedAccountId, scope: searchScope });

  const taggedFeedIds = sources.taggedFeedIds;
  const searchResults = useMemo(
    () =>
      taggedFeedIds
        ? search.searchResults?.filter((article) => taggedFeedIds.has(article.feed_id))
        : search.searchResults,
    [taggedFeedIds, search.searchResults],
  );
  return {
    ...uiState,
    isFirstRun,
    source: sources,
    ...search,
    searchResults,
  };
}
