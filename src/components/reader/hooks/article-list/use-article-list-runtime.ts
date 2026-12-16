import type { TFunction } from "i18next";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  resolveArticleListSearchScope,
  useArticleListSearch,
} from "@/components/reader/hooks/article-list/use-article-list-search";
import { useArticleListSources } from "@/components/reader/hooks/article-list/use-article-list-sources";
import { useArticleListUiState } from "@/components/reader/hooks/article-list/use-article-list-ui-state";
import { useAccounts } from "@/hooks/use-accounts";
import { useCancelReaderQueriesOnAccountSwitch } from "@/hooks/use-cancel-reader-queries-on-account-switch";
import { resolveReaderAccounts } from "@/lib/account/account-selection";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";
import { useUiStore } from "@/stores/ui-store";
import { buildArticleListBrowseScope } from "./article-list-browse-scope";
import { buildArticleListSearchScopeCopy } from "./use-article-list-search-scope-copy";

type SearchWorkspace = Pick<ReturnType<typeof useUiStore.getState>, "selectedAccountId" | "selection" | "viewMode">;

function resolveSearchWorkspaceKey(
  { selectedAccountId, selection, viewMode }: SearchWorkspace,
  sourceKey = resolveReaderSourcePlan(selection, viewMode, selectedAccountId).sourceKey,
): string {
  return JSON.stringify([selectedAccountId, selection.type, sourceKey, viewMode]);
}

export function useArticleListRuntime(t: TFunction<"reader">) {
  const uiState = useArticleListUiState();
  const accountsQuery = useAccounts();
  const { isFirstRun } = resolveReaderAccounts(accountsQuery);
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
  const selectedAccountId = uiState.selectedAccountId;
  const contextKey = resolveSearchWorkspaceKey(uiState, sources.sourcePlan.sourceKey);
  const [expandedContext, setExpandedContext] = useState<string | null>(null);
  useEffect(() => {
    if (expandedContext === null) return;
    return useUiStore.subscribe((current, previous) => {
      if (
        (current.selectedAccountId !== previous.selectedAccountId ||
          current.viewMode !== previous.viewMode ||
          current.selection !== previous.selection) &&
        resolveSearchWorkspaceKey(current) !== expandedContext
      ) {
        setExpandedContext(null);
      }
    });
  }, [expandedContext]);
  const broadened = searchScope != null && expandedContext === contextKey;
  const actualScope = broadened ? undefined : searchScope;
  const search = useArticleListSearch({ selectedAccountId, scope: actualScope });
  const { handleCloseSearch: closeSearch, setSearchQuery } = search;
  const restoreSearchScope = useCallback(() => setExpandedContext(null), []);
  const handleCloseSearch = useCallback(() => {
    restoreSearchScope();
    closeSearch();
  }, [closeSearch, restoreSearchScope]);
  const changeSearchQuery = useCallback(
    (value: string) => {
      const clearExpandedSearch = broadened && value.trim().length === 0;
      if (clearExpandedSearch) restoreSearchScope();
      setSearchQuery(value, clearExpandedSearch);
    },
    [broadened, restoreSearchScope, setSearchQuery],
  );
  const broadenSearchScope = useCallback(() => {
    if (resolveSearchWorkspaceKey(useUiStore.getState()) === contextKey) {
      setExpandedContext(contextKey);
    }
  }, [contextKey]);

  const account = accountsQuery.data?.find((item) => item.id === selectedAccountId);
  const accountName = account?.display_name ?? account?.name;
  const scopeCopy = search.showSearch
    ? buildArticleListSearchScopeCopy({
        selectedAccountId,
        t,
        metadata: sources.searchScopeMetadata,
        accountName,
        scope: actualScope,
        feeds: sources.feeds,
      })
    : undefined;

  const browseScope = search.showSearch
    ? null
    : buildArticleListBrowseScope({ t, selectedAccountId, accountName, source: sources });
  const taggedFeedIds = sources.taggedFeedIds;
  const searchResults = useMemo(
    () =>
      !broadened && taggedFeedIds
        ? search.searchResults?.filter((article) => taggedFeedIds.has(article.feed_id))
        : search.searchResults,
    [broadened, taggedFeedIds, search.searchResults],
  );
  return {
    ...uiState,
    isFirstRun,
    browseScope,
    source: sources,
    ...search,
    handleCloseSearch,
    setSearchQuery: changeSearchQuery,
    searchResults,
    searchScopeControls: {
      description: scopeCopy?.description ?? "",
      broadened,
      onBroaden:
        !broadened && searchScope != null && scopeCopy?.verified && search.hasSettledEmptySearch
          ? broadenSearchScope
          : undefined,
      onRestore: broadened ? restoreSearchScope : undefined,
    },
  };
}
