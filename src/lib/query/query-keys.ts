// Query key roots, scoped key factories, and query-key inspection helpers.
import type { QueryKey } from "@tanstack/react-query";
import type { ArticleSearchMode, ArticleSearchScope } from "@/api/schemas";
import { createSchemaVersionedQueryKey } from "@/api/schemas/runtime-contracts";
import type { FeedTaggedArticleScope } from "@/api/tauri-commands";
import type { ReaderFilter } from "@/lib/reader/reader-query";

export type QueryInvalidationKey = ReturnType<typeof createSchemaVersionedQueryKey<string>>;
export type ReaderArticleModeOptions<T extends ArticleSearchMode = ReaderFilter> = Readonly<{ mode: T }>;
function readerArticleModeOptions<T extends ArticleSearchMode>(mode: T): ReaderArticleModeOptions<T> {
  return { mode };
}

export function getQueryKeyRootName(queryKey: QueryKey): string | null {
  const rootName = queryKey[1];
  return typeof rootName === "string" ? rootName : null;
}

export function getQueryKeyScopeValue(queryKey: QueryKey, scopeIndex: number): unknown {
  return queryKey[scopeIndex + 2];
}

export function isArticleSearchQueryKeyInScope(
  queryKey: QueryKey,
  kind: ArticleSearchScope["kind"],
  id?: string,
): boolean {
  return queryKey[4] === "scope" && queryKey[5] === kind && (id === undefined || queryKey[6] === id.trim());
}

export const QUERY_KEY_ROOTS = {
  accounts: createSchemaVersionedQueryKey("accounts"),
  feeds: createSchemaVersionedQueryKey("feeds"),
  feedSiteDomainApproval: createSchemaVersionedQueryKey("feedSiteDomainApproval"),
  feedTags: createSchemaVersionedQueryKey("feedTags"),
  localMcpAccess: createSchemaVersionedQueryKey("localMcpAccess"),
  feedTagged: createSchemaVersionedQueryKey("feedTagged"),
  folders: createSchemaVersionedQueryKey("folders"),
  articles: createSchemaVersionedQueryKey("articles"),
  accountArticles: createSchemaVersionedQueryKey("accountArticles"),
  folderArticles: createSchemaVersionedQueryKey("folderArticles"),
  starredArticles: createSchemaVersionedQueryKey("starredArticles"),
  recentArticles: createSchemaVersionedQueryKey("recentArticles"),
  accountUnreadCount: createSchemaVersionedQueryKey("accountUnreadCount"),
  accountStarredCount: createSchemaVersionedQueryKey("accountStarredCount"),
  articlesByTag: createSchemaVersionedQueryKey("articlesByTag"),
  tagArticleCounts: createSchemaVersionedQueryKey("tagArticleCounts"),
  search: createSchemaVersionedQueryKey("search"),
  feedIntegrityReport: createSchemaVersionedQueryKey("feedIntegrityReport"),
  feedArticleSummaries: createSchemaVersionedQueryKey("feedArticleSummaries"),
  localFeedSyncStatuses: createSchemaVersionedQueryKey("localFeedSyncStatuses"),
  remoteFeedSyncStatuses: createSchemaVersionedQueryKey("remoteFeedSyncStatuses"),
  notificationHistory: createSchemaVersionedQueryKey("notificationHistory"),
} as const satisfies Record<string, QueryInvalidationKey>;

export const TAGS_QUERY_KEY = ["tags"] as const;

export const accountSyncStatusQueryKey = (accountId?: string | null) =>
  accountId ? (["account-sync-status", accountId] as const) : (["account-sync-status"] as const);

export const queryKeys = {
  accounts: {
    root: QUERY_KEY_ROOTS.accounts,
  },
  feeds: {
    root: QUERY_KEY_ROOTS.feeds,
    byAccount: (accountId: string | null) => [...QUERY_KEY_ROOTS.feeds, normalizeQueryAccountId(accountId)] as const,
  },
  // Kept outside the feeds root so feed-list cache updaters never map over the approval object.
  feedSiteDomainApproval: {
    root: QUERY_KEY_ROOTS.feedSiteDomainApproval,
    byFeed: (feedId: string) => [...QUERY_KEY_ROOTS.feedSiteDomainApproval, feedId] as const,
  },
  feedTags: {
    root: QUERY_KEY_ROOTS.feedTags,
    byAccount: (accountId: string | null) => [...QUERY_KEY_ROOTS.feedTags, normalizeQueryAccountId(accountId)] as const,
  },
  localMcpAccess: {
    root: QUERY_KEY_ROOTS.localMcpAccess,
    byAccount: (accountId: string) => [...QUERY_KEY_ROOTS.localMcpAccess, accountId] as const,
  },
  feedTagged: {
    root: QUERY_KEY_ROOTS.feedTagged,
    list: (scope: FeedTaggedArticleScope, mode: ReaderFilter) =>
      [...QUERY_KEY_ROOTS.feedTagged, scope.accountId, "list", scope, readerArticleModeOptions(mode)] as const,
    search: (scope: FeedTaggedArticleScope, query: string, mode: ArticleSearchMode, retainedArticleIds?: string[]) =>
      [
        ...QUERY_KEY_ROOTS.feedTagged,
        scope.accountId,
        "search",
        scope,
        query,
        retainedArticleIds ?? [],
        readerArticleModeOptions(mode),
      ] as const,
    unread: (scope: FeedTaggedArticleScope) =>
      [...QUERY_KEY_ROOTS.feedTagged, scope.accountId, "unread", scope] as const,
  },
  folders: {
    root: QUERY_KEY_ROOTS.folders,
  },
  articles: {
    root: QUERY_KEY_ROOTS.articles,
    byId: (articleId: string | null) => [...QUERY_KEY_ROOTS.articles, "byId", articleId] as const,
    byFeed: (feedId: string | null, mode: ReaderFilter) =>
      [...QUERY_KEY_ROOTS.articles, feedId, readerArticleModeOptions(mode)] as const,
  },
  accountArticles: {
    root: QUERY_KEY_ROOTS.accountArticles,
    byAccountPrefix: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.accountArticles, normalizeQueryAccountId(accountId)] as const,
    byAccount: (accountId: string | null, mode: ReaderFilter) =>
      [...QUERY_KEY_ROOTS.accountArticles, normalizeQueryAccountId(accountId), readerArticleModeOptions(mode)] as const,
  },
  folderArticles: {
    root: QUERY_KEY_ROOTS.folderArticles,
    byFolder: (folderId: string | null, mode: ReaderFilter) =>
      [...QUERY_KEY_ROOTS.folderArticles, folderId, readerArticleModeOptions(mode)] as const,
  },
  starredArticles: {
    root: QUERY_KEY_ROOTS.starredArticles,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.starredArticles, normalizeQueryAccountId(accountId)] as const,
  },
  recentArticles: {
    root: QUERY_KEY_ROOTS.recentArticles,
    byAccount: (accountId: string | null, mode: ReaderFilter) =>
      [...QUERY_KEY_ROOTS.recentArticles, normalizeQueryAccountId(accountId), readerArticleModeOptions(mode)] as const,
  },
  accountUnreadCount: {
    root: QUERY_KEY_ROOTS.accountUnreadCount,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.accountUnreadCount, normalizeQueryAccountId(accountId)] as const,
  },
  accountStarredCount: {
    root: QUERY_KEY_ROOTS.accountStarredCount,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.accountStarredCount, normalizeQueryAccountId(accountId)] as const,
    byFeed: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.accountStarredCount, normalizeQueryAccountId(accountId), { groupBy: "feed" }] as const,
  },
  articlesByTag: {
    root: QUERY_KEY_ROOTS.articlesByTag,
    byTagAndAccount: (tagId: string | null, accountId: string | null, mode: ReaderFilter) =>
      [
        ...QUERY_KEY_ROOTS.articlesByTag,
        tagId,
        normalizeQueryAccountId(accountId),
        readerArticleModeOptions(mode),
      ] as const,
  },
  tagArticleCounts: {
    root: QUERY_KEY_ROOTS.tagArticleCounts,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.tagArticleCounts, normalizeQueryAccountId(accountId)] as const,
  },
  search: {
    root: QUERY_KEY_ROOTS.search,
    byAccountAndQuery: (accountId: string | null, query: string, scope?: ArticleSearchScope | null) => {
      const normalizedAccountId = normalizeQueryAccountId(accountId);
      if (scope === undefined) {
        return [...QUERY_KEY_ROOTS.search, normalizedAccountId, query] as const;
      }
      if (scope === null) {
        return [...QUERY_KEY_ROOTS.search, normalizedAccountId, query, "disabled"] as const;
      }

      const scopeId = scope.kind === "account" ? null : scope.id.trim();
      return [
        ...QUERY_KEY_ROOTS.search,
        normalizedAccountId,
        query,
        "scope",
        scope.kind,
        scopeId,
        scope.mode ?? "all",
      ] as const;
    },
  },
  feedIntegrityReport: {
    root: QUERY_KEY_ROOTS.feedIntegrityReport,
  },
  feedArticleSummaries: {
    root: QUERY_KEY_ROOTS.feedArticleSummaries,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.feedArticleSummaries, normalizeQueryAccountId(accountId)] as const,
    subscriptionsIndex: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.feedArticleSummaries, normalizeQueryAccountId(accountId)] as const,
  },
  localFeedSyncStatuses: {
    root: QUERY_KEY_ROOTS.localFeedSyncStatuses,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.localFeedSyncStatuses, normalizeQueryAccountId(accountId)] as const,
  },
  remoteFeedSyncStatuses: {
    root: QUERY_KEY_ROOTS.remoteFeedSyncStatuses,
    byAccount: (accountId: string | null) =>
      [...QUERY_KEY_ROOTS.remoteFeedSyncStatuses, normalizeQueryAccountId(accountId)] as const,
  },
  notificationHistory: {
    root: QUERY_KEY_ROOTS.notificationHistory,
  },
} as const;

const [articleDetailVersion, articleDetailRoot, articleDetailScope] = queryKeys.articles.byId(null);

export function getArticleDetailQueryId(queryKey: QueryKey): string | null | undefined {
  const [version, root, scope, id] = queryKey;
  if (version === articleDetailVersion && root === articleDetailRoot && scope === articleDetailScope) {
    return typeof id === "string" || id === null ? id : undefined;
  }
  return undefined;
}

export function normalizeQueryAccountId(accountId: string | null | undefined): string | null {
  const normalizedAccountId = accountId?.trim();

  return normalizedAccountId ? normalizedAccountId : null;
}

export const ARTICLE_CACHE_QUERY_ROOTS = [
  queryKeys.articles.root,
  queryKeys.accountArticles.root,
  queryKeys.folderArticles.root,
  queryKeys.feedTagged.root,
  queryKeys.articlesByTag.root,
  queryKeys.search.root,
  queryKeys.starredArticles.root,
  queryKeys.recentArticles.root,
] as const satisfies ReadonlyArray<QueryInvalidationKey>;

export function getReaderArticleQueryMode(queryKey: QueryKey): ArticleSearchMode | null {
  for (const item of queryKey) {
    if (item && typeof item === "object" && "mode" in item) {
      const mode = Reflect.get(item, "mode");
      if (mode === "all" || mode === "unread" || mode === "starred" || mode === "unreadStarred") {
        return mode;
      }
    }
  }

  return null;
}
