import type { QueryClient, QueryFilters, QueryKey } from "@tanstack/react-query";
import { logRuntimeDiagnostic } from "@/lib/runtime/diagnostics";
import type {
  ArticleMutationInvalidationKind,
  InvalidateArticleQueriesOptions,
  InvalidateFeedMutationQueriesOptions,
  InvalidateFeedQueriesOptions,
  InvalidateQueryKeysLogOnlyOptions,
  InvalidateSyncCompletedQueriesOptions,
  InvalidationTarget,
  QueryInvalidationActionOwner,
  QueryInvalidationFailure,
  QueryInvalidationIntent,
} from "./query-invalidation-matrix";
import {
  ARTICLE_INVALIDATION_TARGETS,
  ARTICLE_MUTATION_INVALIDATION_MATRIX,
  FEED_INVALIDATION_TARGETS,
  FEED_MUTATION_INVALIDATION_OWNER_MATRIX,
  QUERY_INVALIDATION_INTENT_MATRIX,
} from "./query-invalidation-matrix";
import type { QueryInvalidationKey } from "./query-keys";
import {
  accountSyncStatusQueryKey,
  getArticleDetailQueryId,
  isArticleSearchQueryKeyInScope,
  QUERY_KEY_ROOTS,
  queryKeys,
} from "./query-keys";

export {
  ARTICLE_CACHE_QUERY_ROOTS,
  getQueryKeyRootName,
  getQueryKeyScopeValue,
  getReaderArticleQueryMode,
  normalizeQueryAccountId,
  QUERY_KEY_ROOTS,
  queryKeys,
} from "./query-keys";

let queryInvalidationFailureReporter: (failures: readonly QueryInvalidationFailure[]) => void =
  reportQueryInvalidationFailures;

function reportQueryInvalidationFailures(failures: readonly QueryInvalidationFailure[]) {
  logRuntimeDiagnostic("mutation-invalidation", "Query invalidation failed:", { failures });
}

export function setQueryInvalidationFailureReporterForDiagnostics(
  reporter: (failures: readonly QueryInvalidationFailure[]) => void,
) {
  queryInvalidationFailureReporter = reporter;
  return () => {
    resetQueryInvalidationFailureReporterForTests();
  };
}

export function resetQueryInvalidationFailureReporterForTests(): void {
  queryInvalidationFailureReporter = reportQueryInvalidationFailures;
}

function resolveInvalidationQueryKeys<TOption extends string>(
  targets: ReadonlyArray<InvalidationTarget<TOption>>,
  options: Partial<Record<TOption, boolean>>,
): QueryInvalidationKey[] {
  const queryKeys: QueryInvalidationKey[] = [];

  for (const target of targets) {
    if (options[target.option] ?? target.defaultEnabled) {
      queryKeys.push(...target.queryKeys);
    }
  }

  return queryKeys;
}

export function resolveFeedInvalidationQueryKeys(
  options: InvalidateFeedQueriesOptions = {},
): ReadonlyArray<QueryInvalidationKey> {
  return resolveInvalidationQueryKeys(FEED_INVALIDATION_TARGETS, options);
}

export function resolveArticleInvalidationQueryKeys(
  options: InvalidateArticleQueriesOptions = {},
): ReadonlyArray<QueryInvalidationKey> {
  return resolveInvalidationQueryKeys(ARTICLE_INVALIDATION_TARGETS, options);
}

export function resolveArticleMutationInvalidationQueryKeys(kind: ArticleMutationInvalidationKind) {
  return ARTICLE_MUTATION_INVALIDATION_MATRIX[kind].queryKeys;
}

function resolveQueryInvalidationIntentQueryKeys(intent: QueryInvalidationIntent): ReadonlyArray<QueryInvalidationKey> {
  return QUERY_INVALIDATION_INTENT_MATRIX[intent].queryKeys;
}

function resolveFeedMutationInvalidationQueryKeys(
  actionOwner: Extract<QueryInvalidationActionOwner, "add-feed" | "delete-feed">,
  options: InvalidateFeedMutationQueriesOptions = {},
): ReadonlyArray<QueryKey> {
  const matrixEntry = FEED_MUTATION_INVALIDATION_OWNER_MATRIX[actionOwner];
  const invalidationQueryKeys: QueryKey[] = [
    ...resolveFeedInvalidationQueryKeys(matrixEntry.feedOptions),
    ...resolveArticleInvalidationQueryKeys(matrixEntry.articleOptions),
  ];

  if (matrixEntry.includeAccountScopedFeedArticleSummaries && options.accountId !== undefined) {
    invalidationQueryKeys.push(queryKeys.feedArticleSummaries.subscriptionsIndex(options.accountId));
  }

  if (actionOwner === "delete-feed") invalidationQueryKeys.push(queryKeys.feedTags.root);
  return invalidationQueryKeys;
}

export function resolveAddFeedInvalidationQueryKeys(options: InvalidateFeedMutationQueriesOptions = {}) {
  return resolveFeedMutationInvalidationQueryKeys("add-feed", options);
}

export function resolveDeleteFeedInvalidationQueryKeys(options: InvalidateFeedMutationQueriesOptions = {}) {
  return resolveFeedMutationInvalidationQueryKeys("delete-feed", options);
}

export function invalidateArticleMutationQueries(queryClient: QueryClient, kind: ArticleMutationInvalidationKind) {
  const matrixEntry = ARTICLE_MUTATION_INVALIDATION_MATRIX[kind];

  invalidateQueryKeysLogOnly(queryClient, matrixEntry.queryKeys, {
    actionOwner: matrixEntry.actionOwner,
  });
}

export function invalidateSingleArticleMutationQueries(
  queryClient: QueryClient,
  kind: Extract<ArticleMutationInvalidationKind, "article-read" | "article-star">,
  articleId: string,
  hasCurrentDetail: boolean,
) {
  const { actionOwner, queryKeys: keys } = ARTICLE_MUTATION_INVALIDATION_MATRIX[kind];
  invalidateQueryKeysLogOnly(queryClient, keys, { actionOwner }, ({ queryKey }) => {
    const detailId = getArticleDetailQueryId(queryKey);
    return detailId === undefined || (detailId === articleId && !hasCurrentDetail);
  });
}

export function invalidateQueryKeysLogOnly(
  queryClient: QueryClient,
  queryKeys: ReadonlyArray<QueryKey>,
  options: InvalidateQueryKeysLogOnlyOptions = {},
  predicate?: QueryFilters["predicate"],
): Promise<boolean> {
  const actionOwner = options.actionOwner ?? "unknown";

  return Promise.all(
    queryKeys.map(async (queryKey): Promise<QueryInvalidationFailure | null> => {
      try {
        if (
          (queryKey === QUERY_KEY_ROOTS.feedTagged || queryKey === QUERY_KEY_ROOTS.feedTags) &&
          queryClient
            .getQueryCache()
            .find({ queryKey, exact: false, predicate: (query) => query.state.fetchStatus !== "idle" })
        ) {
          await queryClient.cancelQueries({ queryKey });
        }
        const filters = predicate ? { queryKey, predicate } : { queryKey };
        if (options.throwOnError) await queryClient.invalidateQueries(filters, { throwOnError: true });
        else await queryClient.invalidateQueries(filters);
        return null;
      } catch (error) {
        return { actionOwner, queryKey, error };
      }
    }),
  ).then((results) => {
    const failures = results.filter((result): result is QueryInvalidationFailure => result !== null);
    if (failures.length > 0) {
      queryInvalidationFailureReporter(failures);
    }
    return failures.length === 0;
  });
}

export function invalidateFeedRetryQueries(queryClient: QueryClient, accountId: string, feedId: string) {
  return invalidateQueryKeysLogOnly(
    queryClient,
    [
      queryKeys.localFeedSyncStatuses.byAccount(accountId),
      queryKeys.feeds.byAccount(accountId),
      queryKeys.feedArticleSummaries.byAccount(accountId),
      queryKeys.accountStarredCount.byFeed(accountId),
      queryKeys.accountArticles.byAccountPrefix(accountId),
      queryKeys.articles.byFeed(feedId, "all"),
      queryKeys.feedTagged.root,
    ],
    { actionOwner: "feed-sync-retry", throwOnError: true },
  );
}

export function invalidateFeedQueries(
  queryClient: QueryClient,
  options: InvalidateFeedQueriesOptions & InvalidateQueryKeysLogOnlyOptions = {},
) {
  invalidateQueryKeysLogOnly(queryClient, resolveFeedInvalidationQueryKeys(options), options);
}

export function invalidateArticleQueries(
  queryClient: QueryClient,
  options: InvalidateArticleQueriesOptions & InvalidateQueryKeysLogOnlyOptions = {},
) {
  invalidateQueryKeysLogOnly(queryClient, resolveArticleInvalidationQueryKeys(options), options);
}

function invalidateQueryIntent(queryClient: QueryClient, intent: QueryInvalidationIntent) {
  const matrixEntry = QUERY_INVALIDATION_INTENT_MATRIX[intent];

  invalidateQueryKeysLogOnly(queryClient, resolveQueryInvalidationIntentQueryKeys(intent), {
    actionOwner: matrixEntry.actionOwner,
  });
}

export function invalidateFeedRootQueries(
  queryClient: QueryClient,
  actionOwner: Extract<QueryInvalidationActionOwner, "feed-display-update" | "feed-folder-move">,
) {
  const matrixEntry = QUERY_INVALIDATION_INTENT_MATRIX["feed-root-updated"];

  invalidateQueryKeysLogOnly(
    queryClient,
    actionOwner === "feed-folder-move" ? [...matrixEntry.queryKeys, queryKeys.feedTagged.root] : matrixEntry.queryKeys,
    { actionOwner },
  );
}

export function invalidateFeedFolderMoveQueries(qc: QueryClient) {
  invalidateFeedRootQueries(qc, "feed-folder-move");
  const scopedSearchKeys = qc
    .getQueryCache()
    .findAll({ queryKey: queryKeys.search.root })
    .map((query) => query.queryKey)
    .filter((queryKey) => isArticleSearchQueryKeyInScope(queryKey, "folder"));
  invalidateQueryKeysLogOnly(qc, scopedSearchKeys, { actionOwner: "feed-folder-move" });
}

export function invalidateFeedEditQueries(queryClient: QueryClient, feedsChanged: boolean) {
  invalidateQueryIntent(queryClient, feedsChanged ? "feed-edit-changed" : "feed-edit-no-change");
}

export function invalidateAccountSetupQueries(queryClient: QueryClient) {
  invalidateQueryIntent(queryClient, "account-setup-articles");
}

export function invalidateAccountSyncNowQueries(queryClient: QueryClient) {
  invalidateQueryIntent(queryClient, "account-sync-now-articles");
}

export function invalidateLocalAccountSyncImportArticleQueries(queryClient: QueryClient) {
  invalidateQueryIntent(queryClient, "local-account-sync-imported");
}

export function invalidateAccountDeletionQueries(queryClient: QueryClient) {
  invalidateQueryIntent(queryClient, "account-deleted-articles");
}

function invalidateFeedMutationQueries(
  queryClient: QueryClient,
  actionOwner: Extract<QueryInvalidationActionOwner, "add-feed" | "delete-feed">,
  options: InvalidateFeedMutationQueriesOptions = {},
) {
  invalidateQueryKeysLogOnly(queryClient, resolveFeedMutationInvalidationQueryKeys(actionOwner, options), {
    actionOwner,
  });
}

export function invalidateAddFeedQueries(queryClient: QueryClient, options: InvalidateFeedMutationQueriesOptions = {}) {
  invalidateFeedMutationQueries(queryClient, "add-feed", options);
}

export function invalidateDeleteFeedQueries(
  queryClient: QueryClient,
  options: InvalidateFeedMutationQueriesOptions = {},
) {
  invalidateFeedMutationQueries(queryClient, "delete-feed", options);
}

export function invalidateOpmlImportQueries(queryClient: QueryClient) {
  invalidateFeedQueries(queryClient, { actionOwner: "opml-import" });
}

export function invalidateSyncCompletedQueries(
  queryClient: QueryClient,
  options: InvalidateSyncCompletedQueriesOptions = {},
) {
  const actionOwner = options.actionOwner ?? "background-sync-completed";

  invalidateFeedQueries(queryClient, {
    actionOwner,
    includeAccountUnreadCount: true,
    includeLocalFeedSyncStatuses: true,
    includeRemoteFeedSyncStatuses: true,
    includeAccounts: true,
    includeFeedTags: true,
  });
  invalidateArticleQueries(queryClient, {
    actionOwner,
    includeAccountUnreadCount: false,
    includeFeeds: false,
    includeFeedIntegrityReport: true,
    includeTagArticleCounts: true,
  });
  invalidateQueryKeysLogOnly(queryClient, [accountSyncStatusQueryKey()], { actionOwner });
}

export type {
  InvalidateArticleQueriesOptions,
  InvalidateFeedQueriesOptions,
  QueryInvalidationActionOwner,
  QueryInvalidationFailure,
};
