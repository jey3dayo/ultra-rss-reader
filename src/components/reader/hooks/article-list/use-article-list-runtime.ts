import { useMemo } from "react";
import {
  resolveArticleListSearchScope,
  useArticleListSearch,
} from "@/components/reader/hooks/article-list/use-article-list-search";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { useArticleListUiState } from "@/components/reader/hooks/article-list/use-article-list-ui-state";
import { useAccounts } from "@/hooks/use-accounts";
import { useCancelReaderQueriesOnAccountSwitch } from "@/hooks/use-cancel-reader-queries-on-account-switch";
import { resolveReaderAccountScope } from "@/lib/account/account-selection";

export function useArticleListRuntime() {
  const uiState = useArticleListUiState();
  const { isFirstRun, queryAccountId } = resolveReaderAccountScope(useAccounts(), uiState.selectedAccountId);
  useCancelReaderQueriesOnAccountSwitch(queryAccountId);
  const sources = useArticleListSources({
    selection: uiState.selection,
    selectedAccountId: queryAccountId,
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
      sources.sourcePlan.query?.filter,
      sources.sourcePlan.effectiveViewMode,
      uiState.retainedArticleIds,
      uiState.selectedArticleId,
    ],
  );
  const search = useArticleListSearch({ selectedAccountId: queryAccountId, scope: searchScope });

  return {
    ...uiState,
    selectedAccountId: queryAccountId,
    isFirstRun,
    source: sources,
    ...search,
  };
}
