import { Result } from "@praha/byethrow";
import type { QueryKey } from "@tanstack/react-query";
import { infiniteQueryOptions, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import type { ArticleSearchMode, ArticleSearchScope } from "@/api/schemas";
import { MAX_IPC_PAGINATION_OFFSET } from "@/api/schemas/commands/shared";
import type { ArticleDto, FeedTaggedArticleScope } from "@/api/tauri-commands";
import {
  countAccountStarredArticles,
  getArticle,
  listAccountArticles,
  listArticles,
  listFeedStarredArticles,
  listFeedTaggedArticles,
  listFolderArticles,
  listRecentArticles,
  listStarredArticles,
  searchArticles,
  searchFeedTaggedArticles,
} from "@/api/tauri-commands";
import {
  createInfiniteArticleQueryData,
  flattenArticleQueryData,
  shareInfiniteArticleQueryData,
} from "@/hooks/article-cache-projection";
import { normalizeQueryAccountId, queryKeys } from "@/lib/query/query-invalidation";
import type { ReaderFilter } from "@/lib/reader/reader-query";
import { requireEnabledQueryValue } from "@/lib/require-enabled-query-value";

import { normalizeManualArticleQueryId } from "./article-mutation-requests";

export type { SetReadMutationInput } from "./article-mutation-requests";
export {
  useClearArticleViewHistory,
  useMarkAccountRead,
  useMarkAccountStarredRead,
  useMarkFeedRead,
  useMarkFeedTagRead,
  useMarkFolderRead,
  useMarkOldUnreadRead,
  useRecordArticleView,
  useSetRead,
  useToggleStar,
  useUnstarAccountArticles,
} from "./use-article-mutations";

export type ReaderSearchScope =
  | ArticleSearchScope
  | {
      kind: "feedTagged";
      scope: FeedTaggedArticleScope;
      mode: ArticleSearchMode;
      retainedArticleIds?: string[];
    };

function searchKey(accountId: string | null, query: string, scope?: ReaderSearchScope | null) {
  return scope?.kind === "feedTagged"
    ? queryKeys.feedTagged.search(scope.scope, query, scope.mode, scope.retainedArticleIds)
    : queryKeys.search.byAccountAndQuery(accountId, query, scope);
}

type ArticleQueryOptions = {
  mode?: ReaderFilter;
  unreadOnly?: boolean;
};

// Keep these values aligned with DEFAULT_ARTICLE_LIST_LIMIT and
// DEFAULT_RECENT_ARTICLE_LIST_LIMIT in src-tauri/src/commands/article_commands/queries.rs.
export const READER_ARTICLE_PAGE_SIZE = 50;
export const READER_RECENT_PAGE_SIZE = 20;

export type ArticleSearchQueryOwner = {
  accountId: string;
  query: string;
  key: string;
};

export { flattenArticleQueryData };

const ARTICLE_SEARCH_QUERY_MAX_LENGTH = 128;
const ARTICLE_SEARCH_QUERY_WHITESPACE_PATTERN = /\s+/gu;

function resolveArticleQueryMode(options?: ArticleQueryOptions): ReaderFilter {
  if (options?.mode) {
    return options.mode;
  }

  return options?.unreadOnly ? "unread" : "all";
}

export function getNextArticlePageParam(
  lastPage: ArticleDto[] | undefined,
  allPages: Array<ArticleDto[] | undefined>,
  pageSize: number,
): number | undefined {
  if (!Array.isArray(lastPage) || lastPage.length < pageSize) {
    return undefined;
  }

  const nextOffset = allPages.reduce((articleCount, page) => articleCount + (Array.isArray(page) ? page.length : 0), 0);
  if (nextOffset > MAX_IPC_PAGINATION_OFFSET) {
    return undefined;
  }

  return nextOffset;
}

export function normalizeArticleSearchQuery(query: string): string {
  return Array.from(query.normalize("NFKC").replace(ARTICLE_SEARCH_QUERY_WHITESPACE_PATTERN, " ").trim())
    .slice(0, ARTICLE_SEARCH_QUERY_MAX_LENGTH)
    .join("");
}

export function resolveArticleSearchQueryOwner(
  accountId: string | null,
  query: string,
  scope?: ReaderSearchScope | null,
): ArticleSearchQueryOwner | null {
  const normalizedAccountId = normalizeQueryAccountId(accountId);
  const normalizedQuery = normalizeArticleSearchQuery(query);

  if (
    normalizedAccountId === null ||
    normalizedQuery.length === 0 ||
    scope === null ||
    (scope?.kind === "feedTagged" && scope.scope.accountId !== normalizedAccountId)
  ) {
    return null;
  }

  return {
    accountId: normalizedAccountId,
    query: normalizedQuery,
    key: JSON.stringify(searchKey(normalizedAccountId, normalizedQuery, scope)),
  };
}

export function articleQueryOptions(
  queryKey: QueryKey,
  queryFn: (pageParam: number) => Promise<ArticleDto[]>,
  pageSize: number,
  enabled: boolean,
) {
  const options = infiniteQueryOptions({
    queryKey,
    queryFn: ({ pageParam }) => queryFn(pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => getNextArticlePageParam(lastPage, allPages, pageSize),
    structuralSharing: shareInfiniteArticleQueryData,
    enabled,
  });
  return { ...options, readPage: queryFn, pageSize };
}

export function useInfiniteArticleQuery(options: ReturnType<typeof articleQueryOptions>) {
  const { queryKey } = options;
  const queryClient = useQueryClient();
  const cachedData = queryClient.getQueryData(queryKey);
  if (Array.isArray(cachedData)) {
    queryClient.setQueryData(queryKey, createInfiniteArticleQueryData(cachedData));
  }

  const queryResult = useInfiniteQuery(options);

  const data = useMemo(
    () => (queryResult.data ? flattenArticleQueryData(queryResult.data) : undefined),
    [queryResult.data],
  );
  return { ...queryResult, data };
}

export function feedArticlesQueryOptions(feedId: string | null, mode: ReaderFilter) {
  const normalizedFeedId = normalizeManualArticleQueryId(feedId);

  return articleQueryOptions(
    queryKeys.articles.byFeed(normalizedFeedId, mode),
    (pageParam) => {
      const resolvedFeedId = requireEnabledQueryValue(normalizedFeedId, "feedId");
      return (
        mode === "starred"
          ? listFeedStarredArticles(resolvedFeedId, pageParam, READER_ARTICLE_PAGE_SIZE)
          : listArticles(resolvedFeedId, mode === "unread", pageParam, READER_ARTICLE_PAGE_SIZE)
      ).then(Result.unwrap());
    },
    READER_ARTICLE_PAGE_SIZE,
    !!normalizedFeedId,
  );
}

export function useArticles(feedId: string | null, options?: ArticleQueryOptions) {
  return useInfiniteArticleQuery(feedArticlesQueryOptions(feedId, resolveArticleQueryMode(options)));
}

export function useArticle(articleId: string | null) {
  const normalizedArticleId = normalizeManualArticleQueryId(articleId);

  return useQuery({
    queryKey: queryKeys.articles.byId(normalizedArticleId),
    queryFn: () => getArticle(requireEnabledQueryValue(normalizedArticleId, "articleId")).then(Result.unwrap()),
    enabled: !!normalizedArticleId,
  });
}

function fetchTaggedPage(scope: FeedTaggedArticleScope, mode: ReaderFilter, offset: number) {
  return listFeedTaggedArticles({ scope, mode, offset, limit: READER_ARTICLE_PAGE_SIZE }).then(Result.unwrap());
}

export function accountArticlesQueryOptions(
  accountId: string | null,
  options?: ArticleQueryOptions & { feedTagScope?: FeedTaggedArticleScope },
) {
  const scope = options?.feedTagScope;
  const mode = resolveArticleQueryMode(options);
  const normalizedAccountId = normalizeManualArticleQueryId(accountId);

  return articleQueryOptions(
    scope ? queryKeys.feedTagged.list(scope, mode) : queryKeys.accountArticles.byAccount(normalizedAccountId, mode),
    (pageParam) => {
      const resolvedAccountId = requireEnabledQueryValue(normalizedAccountId, "accountId");
      if (scope) return fetchTaggedPage(scope, mode, pageParam);
      return (
        mode === "starred"
          ? listStarredArticles(resolvedAccountId, pageParam, READER_ARTICLE_PAGE_SIZE)
          : listAccountArticles(resolvedAccountId, mode === "unread", pageParam, READER_ARTICLE_PAGE_SIZE)
      ).then(Result.unwrap());
    },
    READER_ARTICLE_PAGE_SIZE,
    !!normalizedAccountId && (!scope || (scope.kind === "account" && scope.accountId === normalizedAccountId)),
  );
}

export function useAccountArticles(
  accountId: string | null,
  options?: ArticleQueryOptions & { feedTagScope?: FeedTaggedArticleScope },
) {
  return useInfiniteArticleQuery(accountArticlesQueryOptions(accountId, options));
}

export function folderArticlesQueryOptions(
  folderId: string | null,
  options?: { mode?: ReaderFilter; feedTagScope?: FeedTaggedArticleScope },
) {
  const scope = options?.feedTagScope;
  const mode = options?.mode ?? "all";
  const normalizedFolderId = normalizeManualArticleQueryId(folderId);

  return articleQueryOptions(
    scope ? queryKeys.feedTagged.list(scope, mode) : queryKeys.folderArticles.byFolder(normalizedFolderId, mode),
    (pageParam) =>
      scope
        ? fetchTaggedPage(scope, mode, pageParam)
        : listFolderArticles(
            requireEnabledQueryValue(normalizedFolderId, "folderId"),
            mode,
            pageParam,
            READER_ARTICLE_PAGE_SIZE,
          ).then(Result.unwrap()),
    READER_ARTICLE_PAGE_SIZE,
    !!normalizedFolderId && (!scope || (scope.kind === "folder" && scope.folderId === normalizedFolderId)),
  );
}

export function useFolderArticles(
  folderId: string | null,
  options?: { mode?: ReaderFilter; feedTagScope?: FeedTaggedArticleScope },
) {
  return useInfiniteArticleQuery(folderArticlesQueryOptions(folderId, options));
}

export function recentArticlesQueryOptions(accountId: string | null, options?: { mode?: ReaderFilter }) {
  const mode = options?.mode ?? "all";
  const normalizedAccountId = normalizeManualArticleQueryId(accountId);

  return articleQueryOptions(
    queryKeys.recentArticles.byAccount(normalizedAccountId, mode),
    (pageParam) =>
      listRecentArticles(
        requireEnabledQueryValue(normalizedAccountId, "accountId"),
        pageParam,
        READER_RECENT_PAGE_SIZE,
        mode,
      ).then(Result.unwrap()),
    READER_RECENT_PAGE_SIZE,
    !!normalizedAccountId,
  );
}

export function useRecentArticles(accountId: string | null, options?: { mode?: ReaderFilter }) {
  return useInfiniteArticleQuery(recentArticlesQueryOptions(accountId, options));
}

export function useAccountStarredCount(accountId: string | null) {
  const normalizedAccountId = normalizeManualArticleQueryId(accountId);

  return useQuery({
    queryKey: queryKeys.accountStarredCount.byAccount(normalizedAccountId),
    queryFn: () =>
      countAccountStarredArticles(requireEnabledQueryValue(normalizedAccountId, "accountId")).then(Result.unwrap()),
    enabled: !!normalizedAccountId,
  });
}

export function useSearchArticles(accountId: string | null, query: string, scope?: ReaderSearchScope | null) {
  const normalizedAccountId = normalizeQueryAccountId(accountId);
  const normalizedQuery = normalizeArticleSearchQuery(query);
  const searchOwner = resolveArticleSearchQueryOwner(accountId, query, scope);
  const queryClient = useQueryClient();
  const retainedArticleIds = scope?.retainedArticleIds;
  const retainedArticleIdsKey = useMemo(() => retainedArticleIds?.join("\0") ?? "", [retainedArticleIds]);
  const previousRetainedArticleIdsKey = useRef(retainedArticleIdsKey);
  const queryKey = useMemo(
    () => searchKey(normalizedAccountId, normalizedQuery, scope),
    [normalizedAccountId, normalizedQuery, scope],
  );
  const queryResult = useQuery({
    queryKey,
    queryFn: () => {
      const resolvedAccountId = requireEnabledQueryValue(searchOwner?.accountId ?? null, "accountId");
      const resolvedQuery = requireEnabledQueryValue(searchOwner?.query ?? null, "query");
      if (scope?.kind === "feedTagged") {
        return searchFeedTaggedArticles({
          scope: scope.scope,
          mode: scope.mode,
          query: resolvedQuery,
          retainedArticleIds: scope.retainedArticleIds,
        }).then(Result.unwrap());
      }
      return (
        scope === undefined
          ? searchArticles(resolvedAccountId, resolvedQuery)
          : searchArticles(resolvedAccountId, resolvedQuery, undefined, undefined, scope ?? undefined)
      ).then(Result.unwrap());
    },
    enabled: searchOwner !== null,
    placeholderData: undefined,
  });

  useEffect(() => {
    if (previousRetainedArticleIdsKey.current === retainedArticleIdsKey) {
      return;
    }
    previousRetainedArticleIdsKey.current = retainedArticleIdsKey;
    if (scope?.kind === "feedTagged" || searchOwner?.key === undefined) {
      return;
    }

    void queryClient
      .cancelQueries({ queryKey, exact: true })
      .then(() => queryClient.refetchQueries({ queryKey, exact: true, type: "active" }));
  }, [queryClient, queryKey, retainedArticleIdsKey, searchOwner?.key, scope?.kind]);

  return {
    ...queryResult,
    data:
      queryResult.isPlaceholderData || (scope?.kind === "feedTagged" && queryResult.isError)
        ? undefined
        : queryResult.data,
    searchOwner,
  };
}
