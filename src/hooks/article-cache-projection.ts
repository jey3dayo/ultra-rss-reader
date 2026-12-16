/**
 * Cache projection lifecycle owned by the article hook layer.
 *
 * Keep this co-located with use-articles while it has one production consumer
 * and mutates QueryClient state directly. Promote it to src/lib/articles only
 * after a second production owner needs the same cache contract and the
 * lifecycle boundary can remain unambiguous.
 */

import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { ArticleDto } from "@/api/schemas/article";
import { shouldKeepArticleInListQuery } from "@/lib/articles/article-read-projection";
import { ARTICLE_CACHE_QUERY_ROOTS, getReaderArticleQueryMode, queryKeys } from "@/lib/query/query-invalidation";
import { getArticleDetailQueryId } from "@/lib/query/query-keys";

type CachedArticleInsertOptions = {
  insertIfMissing: boolean;
};

type CachedArticleArrayUpdateOptions = {
  insertIfMissing?: boolean;
  queryKey?: QueryKey;
};

const READER_FILTERS = ["all", "unread", "starred"] as const;

type ArticleProjection = (article: ArticleDto) => ArticleDto;
type ProjectionListener = (articleId: string, project: ArticleProjection) => void;
const retainedArticleListeners = new WeakMap<QueryClient, Set<ProjectionListener>>();

export function subscribeToArticleProjection(qc: QueryClient, listener: ProjectionListener) {
  const listeners = retainedArticleListeners.get(qc) ?? new Set<ProjectionListener>();
  retainedArticleListeners.set(qc, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function patchCachedArticleState(qc: QueryClient, articleId: string, resolveNextArticle: ArticleProjection) {
  const detailKey = queryKeys.articles.byId(articleId);
  const detail = qc.getQueryState<unknown>(detailKey);
  const currentDetail = detail?.data;
  const hasDetail = isArticleDto(currentDetail) && currentDetail.id === articleId;
  const hasCurrentDetail =
    hasDetail && detail?.status === "success" && detail.fetchStatus === "idle" && !detail.isInvalidated;
  if (hasDetail) {
    qc.setQueryData(detailKey, resolveNextArticle(currentDetail));
  } else if (detail && detail.fetchStatus !== "idle") {
    void qc.cancelQueries({ queryKey: detailKey, exact: true });
  }

  for (const listener of retainedArticleListeners.get(qc) ?? []) {
    listener(articleId, resolveNextArticle);
  }

  const cachedArticle = findCachedArticle(qc, articleId);
  if (cachedArticle === null) {
    return hasCurrentDetail;
  }

  const nextArticle = resolveNextArticle(cachedArticle);
  const accountIds = resolveAccountIdsForArticle(qc, cachedArticle);

  patchArticleListQueries(qc, nextArticle, resolveNextArticle);

  if (accountIds.length > 0) {
    for (const accountId of accountIds) {
      patchKnownAccountArticleCaches(qc, accountId, nextArticle);
    }
  } else {
    patchUnknownAccountArticleCaches(qc, nextArticle);
  }

  return hasCurrentDetail;
}

export function patchCachedArticleReadState(qc: QueryClient, articleId: string, read: boolean) {
  return patchCachedArticleState(qc, articleId, (cachedArticle) => ({ ...cachedArticle, is_read: read }));
}

function isArticleDto(candidate: unknown): candidate is ArticleDto {
  return (
    !!candidate &&
    typeof candidate === "object" &&
    "id" in candidate &&
    "is_read" in candidate &&
    "is_starred" in candidate
  );
}

function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null;
}

function isInfiniteArticleQueryData(candidate: unknown): candidate is { pages: unknown[]; pageParams?: unknown } {
  return isRecord(candidate) && Array.isArray(candidate.pages);
}

export function createInfiniteArticleQueryData<T>(articles: readonly T[] = []): {
  pages: T[][];
  pageParams: number[];
} {
  return {
    pages: [Array.from(articles)],
    pageParams: [0],
  };
}

export function shareInfiniteArticleQueryData(_oldData: unknown, newData: unknown): unknown {
  if (newData == null || isInfiniteArticleQueryData(newData)) {
    return newData;
  }

  if (Array.isArray(newData)) {
    return createInfiniteArticleQueryData(newData);
  }

  return newData;
}

export function flattenArticleQueryData(data: unknown): ArticleDto[] {
  if (Array.isArray(data)) {
    return data.filter(isArticleDto);
  }

  if (!isInfiniteArticleQueryData(data)) {
    return [];
  }

  return data.pages.flatMap((page) => (Array.isArray(page) ? page.filter(isArticleDto) : []));
}

export function clearArticleQueryData(data: unknown): unknown {
  if (isInfiniteArticleQueryData(data)) {
    return {
      ...data,
      pages: data.pages.map((page) => (Array.isArray(page) ? [] : page)),
    };
  }

  return Array.isArray(data) ? [] : data;
}

function indexArticleDtosById(data: unknown): Map<string, ArticleDto> {
  const articlesById = new Map<string, ArticleDto>();

  for (const article of flattenArticleQueryData(data)) {
    if (!articlesById.has(article.id)) {
      articlesById.set(article.id, article);
    }
  }

  return articlesById;
}

function findCachedArticle(qc: QueryClient, articleId: string): ArticleDto | null {
  for (const queryKey of ARTICLE_CACHE_QUERY_ROOTS) {
    const matches = qc.getQueriesData<unknown>({ queryKey });
    for (const [, data] of matches) {
      const article = indexArticleDtosById(data).get(articleId);
      if (article) {
        return article;
      }
    }
  }

  return null;
}

function indexFeedAccountIdsByFeedId(data: unknown): Map<string, string> {
  const accountIdsByFeedId = new Map<string, string>();
  if (!Array.isArray(data)) {
    return accountIdsByFeedId;
  }

  for (const candidate of data) {
    if (
      candidate &&
      typeof candidate === "object" &&
      "id" in candidate &&
      typeof candidate.id === "string" &&
      "account_id" in candidate &&
      typeof candidate.account_id === "string" &&
      !accountIdsByFeedId.has(candidate.id)
    ) {
      accountIdsByFeedId.set(candidate.id, candidate.account_id);
    }
  }

  return accountIdsByFeedId;
}

function resolveArticleAccountIdFromScopedQuery(queryKey: QueryKey, data: unknown, articleId: string): string | null {
  const accountId = queryKey[2];
  if (typeof accountId !== "string" || !indexArticleDtosById(data).has(articleId)) {
    return null;
  }

  return accountId;
}

function resolveAccountIdsForArticle(qc: QueryClient, article: ArticleDto): string[] {
  const accountIds = new Set<string>();

  for (const [, data] of qc.getQueriesData<unknown>({
    queryKey: queryKeys.feeds.root,
  })) {
    const accountId = indexFeedAccountIdsByFeedId(data).get(article.feed_id);
    if (accountId) {
      accountIds.add(accountId);
    }
  }

  for (const [queryKey, data] of qc.getQueriesData<unknown>({
    queryKey: queryKeys.accountArticles.root,
  })) {
    const accountId = resolveArticleAccountIdFromScopedQuery(queryKey, data, article.id);
    if (accountId) {
      accountIds.add(accountId);
    }
  }

  for (const [queryKey, data] of qc.getQueriesData<unknown>({
    queryKey: queryKeys.starredArticles.root,
  })) {
    const accountId = resolveArticleAccountIdFromScopedQuery(queryKey, data, article.id);
    if (accountId) {
      accountIds.add(accountId);
    }
  }

  return Array.from(accountIds);
}

export function isAccountKnownDeleted(qc: QueryClient, accountId: string): boolean {
  const accounts = qc.getQueryData<unknown>(queryKeys.accounts.root);
  if (!Array.isArray(accounts)) {
    return false;
  }

  return !accounts.some(
    (account): account is { id: string } =>
      typeof account === "object" &&
      account !== null &&
      "id" in account &&
      typeof account.id === "string" &&
      account.id === accountId,
  );
}

export function shouldInvalidateAfterRecordArticleView(qc: QueryClient, accountId: string): boolean {
  return !isAccountKnownDeleted(qc, accountId);
}

export function getRecentArticleQueryKeysForAccount(accountId: string) {
  return READER_FILTERS.map((mode) => queryKeys.recentArticles.byAccount(accountId, mode));
}

function shouldKeepArticleInQuery(queryKey: QueryKey, nextArticle: ArticleDto): boolean {
  return shouldKeepArticleInListQuery(getReaderArticleQueryMode(queryKey), nextArticle);
}

function updateCachedArticlePages(current: unknown, updatePage: (page: unknown[]) => unknown[]): unknown {
  if (Array.isArray(current)) {
    return updatePage(current);
  }

  if (!isInfiniteArticleQueryData(current)) {
    return current;
  }

  return {
    ...current,
    pages: current.pages.map((page) => (Array.isArray(page) ? updatePage(page) : page)),
  };
}

function prependArticleToFirstCachedPage(current: { pages: unknown[] }, article: ArticleDto) {
  let inserted = false;
  const pages = current.pages.map((page) => {
    if (inserted || !Array.isArray(page)) {
      return page;
    }

    inserted = true;
    return [article, ...page];
  });

  return inserted ? { ...current, pages } : { ...current, pages: [[article], ...current.pages] };
}

function updateCachedArticleArrayPage(
  current: unknown[],
  nextArticle: ArticleDto,
  options?: CachedArticleArrayUpdateOptions,
): unknown[] {
  const shouldKeepArticle = options?.queryKey ? shouldKeepArticleInQuery(options.queryKey, nextArticle) : true;

  let found = false;
  const nextArray = current.flatMap((candidate) => {
    if (isArticleDto(candidate) && candidate.id === nextArticle.id) {
      found = true;
      return shouldKeepArticle ? [nextArticle] : [];
    }

    return [candidate];
  });

  if (!found && options?.insertIfMissing && shouldKeepArticle) {
    return [nextArticle, ...nextArray];
  }

  return nextArray;
}

function updateCachedArticleArray(
  current: unknown,
  nextArticle: ArticleDto,
  options?: CachedArticleArrayUpdateOptions,
): unknown {
  if (isInfiniteArticleQueryData(current)) {
    const shouldKeepArticle = options?.queryKey ? shouldKeepArticleInQuery(options.queryKey, nextArticle) : true;
    const nextData = updateCachedArticlePages(current, (page) =>
      updateCachedArticleArrayPage(page, nextArticle, { ...options, insertIfMissing: false }),
    );
    if (
      options?.insertIfMissing &&
      shouldKeepArticle &&
      !flattenArticleQueryData(nextData).some((article) => article.id === nextArticle.id)
    ) {
      return prependArticleToFirstCachedPage(current, nextArticle);
    }

    return nextData;
  }

  if (!Array.isArray(current)) {
    const shouldKeepArticle = options?.queryKey ? shouldKeepArticleInQuery(options.queryKey, nextArticle) : true;
    return options?.insertIfMissing && shouldKeepArticle ? createInfiniteArticleQueryData([nextArticle]) : current;
  }

  return updateCachedArticleArrayPage(current, nextArticle, options);
}

function updateCachedStarredArticleArrayPage(
  current: unknown[],
  nextArticle: ArticleDto,
  options: CachedArticleInsertOptions,
): unknown[] {
  const starredArticles = current.filter(isArticleDto);
  const hasArticle = starredArticles.some((article) => article.id === nextArticle.id);

  if (!nextArticle.is_starred) {
    return starredArticles.filter((article) => article.id !== nextArticle.id);
  }

  if (hasArticle) {
    return starredArticles.map((article) => (article.id === nextArticle.id ? nextArticle : article));
  }

  return options.insertIfMissing ? [nextArticle, ...starredArticles] : starredArticles;
}

function updateCachedStarredArticleArray(
  current: unknown,
  nextArticle: ArticleDto,
  options: CachedArticleInsertOptions,
): unknown {
  if (isInfiniteArticleQueryData(current)) {
    const nextData = updateCachedArticlePages(current, (page) =>
      updateCachedStarredArticleArrayPage(page, nextArticle, { ...options, insertIfMissing: false }),
    );
    if (
      nextArticle.is_starred &&
      options.insertIfMissing &&
      !flattenArticleQueryData(nextData).some((article) => article.id === nextArticle.id)
    ) {
      return prependArticleToFirstCachedPage(current, nextArticle);
    }

    return nextData;
  }

  if (!Array.isArray(current)) {
    if (nextArticle.is_starred) {
      return options.insertIfMissing ? createInfiniteArticleQueryData([nextArticle]) : current;
    }

    return options.insertIfMissing ? createInfiniteArticleQueryData() : current;
  }

  return updateCachedStarredArticleArrayPage(current, nextArticle, options);
}

function patchKnownAccountArticleCaches(qc: QueryClient, accountId: string, nextArticle: ArticleDto) {
  const accountArticleQueries = qc.getQueriesData<unknown>({
    queryKey: queryKeys.accountArticles.byAccountPrefix(accountId),
  });

  if (accountArticleQueries.length === 0) {
    qc.setQueryData(
      queryKeys.accountArticles.byAccount(accountId, "all"),
      createInfiniteArticleQueryData([nextArticle]),
    );
  } else {
    for (const [queryKey] of accountArticleQueries) {
      qc.setQueryData(queryKey, (current: unknown) =>
        updateCachedArticleArray(current, nextArticle, {
          insertIfMissing: shouldKeepArticleInQuery(queryKey, nextArticle),
          queryKey,
        }),
      );
    }
  }

  qc.setQueryData(queryKeys.starredArticles.byAccount(accountId), (current: unknown) =>
    updateCachedStarredArticleArray(current, nextArticle, { insertIfMissing: true }),
  );
}

function patchUnknownAccountArticleCaches(qc: QueryClient, nextArticle: ArticleDto) {
  for (const [queryKey] of qc.getQueriesData<unknown>({ queryKey: queryKeys.accountArticles.root })) {
    qc.setQueryData(queryKey, (current: unknown) =>
      updateCachedArticleArray(current, nextArticle, { insertIfMissing: false, queryKey }),
    );
  }
  qc.setQueriesData({ queryKey: queryKeys.starredArticles.root }, (current: unknown) =>
    updateCachedStarredArticleArray(current, nextArticle, { insertIfMissing: false }),
  );
}

function patchArticleListQueries(qc: QueryClient, nextArticle: ArticleDto, project: ArticleProjection) {
  for (const queryRoot of [
    queryKeys.articles.root,
    queryKeys.folderArticles.root,
    queryKeys.feedTagged.root,
    queryKeys.articlesByTag.root,
    queryKeys.search.root,
    queryKeys.recentArticles.root,
  ] as const) {
    for (const [queryKey, data] of qc.getQueriesData<unknown>({
      queryKey: queryRoot,
      predicate: ({ queryKey }) => getArticleDetailQueryId(queryKey) === undefined,
    })) {
      const tagged = queryRoot === queryKeys.feedTagged.root;
      const existing = tagged ? flattenArticleQueryData(data).find((row) => row.id === nextArticle.id) : nextArticle;
      if (!existing) continue;
      qc.setQueryData(queryKey, updateCachedArticleArray(data, tagged ? project(existing) : nextArticle, { queryKey }));
    }
  }
}

export function patchCachedArticleStarState(qc: QueryClient, articleId: string, starred: boolean) {
  return patchCachedArticleState(qc, articleId, (cachedArticle) => ({ ...cachedArticle, is_starred: starred }));
}

// Single-pass bulk variant of patchCachedArticleReadState: bulk mark-read never
// needs insertIfMissing, so one sweep over the cached list queries stays O(queries
// × articles) instead of O(ids × queries × articles) for large folders.
export function patchCachedArticlesMarkedRead(qc: QueryClient, markedArticleIds: ReadonlySet<string>) {
  for (const queryRoot of ARTICLE_CACHE_QUERY_ROOTS) {
    for (const [queryKey, data] of qc.getQueriesData<unknown>({ queryKey: queryRoot })) {
      let changed = false;
      const nextData = updateCachedArticlePages(data, (page) =>
        page.flatMap((candidate) => {
          if (!isArticleDto(candidate) || !markedArticleIds.has(candidate.id) || candidate.is_read) {
            return [candidate];
          }

          changed = true;
          const nextArticle = { ...candidate, is_read: true };
          return shouldKeepArticleInQuery(queryKey, nextArticle) ? [nextArticle] : [];
        }),
      );

      if (changed) {
        qc.setQueryData(queryKey, nextData);
      }
    }
  }

  for (const articleId of markedArticleIds) {
    qc.setQueryData(queryKeys.articles.byId(articleId), (current: ArticleDto | undefined) =>
      current === undefined ? undefined : { ...current, is_read: true },
    );
  }
}
