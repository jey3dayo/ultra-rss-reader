import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import {
  createTag,
  createTagAndAssignArticle,
  deleteTag,
  getArticleTags,
  getTagArticleCounts,
  listArticlesByTag,
  listTags,
  renameTag,
  reorderTags,
  type TagDto,
  tagArticle,
  untagArticle,
} from "@/api/tauri-commands";
import { createMutation } from "@/hooks/create-mutation";
import { createQuery, unwrapReadQueryResult } from "@/hooks/create-query";
import { articleQueryOptions, READER_ARTICLE_PAGE_SIZE, useInfiniteArticleQuery } from "@/hooks/use-articles";
import { useTagOrderReorder } from "@/hooks/use-tag-order-reorder";
import {
  invalidateArticleMutationQueries,
  invalidateQueryKeysLogOnly,
  normalizeQueryAccountId,
  queryKeys,
} from "@/lib/query/query-invalidation";
import { isArticleSearchQueryKeyInScope, TAGS_QUERY_KEY } from "@/lib/query/query-keys";
import type { ReaderFilter } from "@/lib/reader/reader-query";
import { requireEnabledQueryValue } from "@/lib/require-enabled-query-value";
import { useUiStore } from "@/stores/ui-store";

export type CreateTagMutationInput = {
  name: string;
  color?: string;
};

export type ArticleTagMutationInput = {
  articleId: string;
  tagId: string;
};

export type CreateTagAndAssignArticleMutationInput = {
  articleId: string;
  name: string;
  color?: string;
};

export type RenameTagMutationInput = {
  tagId: string;
  name: string;
  color?: string | null;
};

export type DeleteTagMutationInput = {
  tagId: string;
};

type TagMutationInvalidationScope = "create" | "articleAssignment" | "metadata";
type TagQueryKey = readonly unknown[];

const TAG_QUERY_KEYS = {
  tags: TAGS_QUERY_KEY,
  articleTags: ["articleTags"],
  articlesByTag: queryKeys.articlesByTag.root,
  tagArticleCounts: queryKeys.tagArticleCounts.root,
} as const satisfies Record<string, TagQueryKey>;

export const tagQueryKeys = {
  tags: {
    root: TAG_QUERY_KEYS.tags,
  },
  articleTags: {
    root: TAG_QUERY_KEYS.articleTags,
    byArticle: (articleId: string | null) => [...TAG_QUERY_KEYS.articleTags, articleId] as const,
  },
  articlesByTag: {
    root: TAG_QUERY_KEYS.articlesByTag,
    byTagAndAccount: (tagId: string | null, accountId: string | null | undefined, mode: ReaderFilter) =>
      queryKeys.articlesByTag.byTagAndAccount(tagId, normalizeQueryAccountId(accountId), mode),
  },
  tagArticleCounts: {
    root: TAG_QUERY_KEYS.tagArticleCounts,
    byAccount: (accountId: string | null | undefined) =>
      queryKeys.tagArticleCounts.byAccount(normalizeQueryAccountId(accountId)),
  },
} as const;

export function resolveTagMutationInvalidationQueryKeys(
  scope: TagMutationInvalidationScope,
): ReadonlyArray<TagQueryKey> {
  switch (scope) {
    case "create":
      return [TAG_QUERY_KEYS.tags];
    case "articleAssignment":
      return [TAG_QUERY_KEYS.articleTags, TAG_QUERY_KEYS.articlesByTag, TAG_QUERY_KEYS.tagArticleCounts];
    case "metadata":
      return [
        TAG_QUERY_KEYS.tags,
        TAG_QUERY_KEYS.articleTags,
        TAG_QUERY_KEYS.articlesByTag,
        TAG_QUERY_KEYS.tagArticleCounts,
      ];
  }
}

function invalidateTagQueryKeys(qc: QueryClient, queryKeys: ReadonlyArray<TagQueryKey>) {
  invalidateQueryKeysLogOnly(qc, queryKeys, { actionOwner: "tag-mutation" });
}

export function useTags() {
  return useQuery({
    queryKey: tagQueryKeys.tags.root,
    queryFn: () => listTags().then(unwrapReadQueryResult),
  });
}

export function useReorderTags() {
  return useTagOrderReorder<TagDto>({
    queryKey: tagQueryKeys.tags.root,
    reorder: async (orderedIds) => Result.unwrap(await reorderTags(orderedIds)),
  });
}

export function useTagArticleCounts(accountId: string | null | undefined) {
  const queryAccountId = normalizeQueryAccountId(accountId);

  return useQuery({
    queryKey: tagQueryKeys.tagArticleCounts.byAccount(queryAccountId),
    queryFn: () => getTagArticleCounts(queryAccountId ?? undefined).then(unwrapReadQueryResult),
  });
}

export const useArticleTags = createQuery(TAG_QUERY_KEYS.articleTags[0], getArticleTags);

function normalizeTagId(tagId: string | null): string | null {
  const trimmedTagId = tagId?.trim();

  return trimmedTagId ? trimmedTagId : null;
}

export function tagArticlesQueryOptions(tagId: string | null, accountId?: string | null, mode: ReaderFilter = "all") {
  const normalizedTagId = normalizeTagId(tagId);
  const normalizedAccountId = normalizeQueryAccountId(accountId);
  return articleQueryOptions(
    tagQueryKeys.articlesByTag.byTagAndAccount(normalizedTagId, normalizedAccountId, mode),
    (pageParam) =>
      listArticlesByTag(
        requireEnabledQueryValue(normalizedTagId, "tagId"),
        pageParam,
        READER_ARTICLE_PAGE_SIZE,
        normalizedAccountId ?? undefined,
        mode,
      ).then(unwrapReadQueryResult),
    READER_ARTICLE_PAGE_SIZE,
    normalizedTagId !== null,
  );
}

export function useArticlesByTag(tagId: string | null, accountId?: string | null, options?: { mode?: ReaderFilter }) {
  return useInfiniteArticleQuery(tagArticlesQueryOptions(tagId, accountId, options?.mode));
}

export const useCreateTag = createMutation(
  ({ name, color }: CreateTagMutationInput) => createTag(name, color),
  (qc) => {
    invalidateTagQueryKeys(qc, resolveTagMutationInvalidationQueryKeys("create"));
  },
);

function invalidateArticleTagQueries(qc: QueryClient) {
  invalidateTagQueryKeys(qc, resolveTagMutationInvalidationQueryKeys("articleAssignment"));
  invalidateArticleMutationQueries(qc, "tag-article-assignment");
}

export const useTagArticle = createMutation(
  ({ articleId, tagId }: ArticleTagMutationInput) => tagArticle(articleId, tagId),
  invalidateArticleTagQueries,
);

export const useCreateTagAndAssignArticle = createMutation(
  ({ articleId, name, color }: CreateTagAndAssignArticleMutationInput) =>
    createTagAndAssignArticle(articleId, name, color),
  (qc) => {
    invalidateTagQueryKeys(qc, resolveTagMutationInvalidationQueryKeys("metadata"));
    invalidateArticleMutationQueries(qc, "tag-article-assignment");
  },
);

export const useUntagArticle = createMutation(
  ({ articleId, tagId }: ArticleTagMutationInput) => untagArticle(articleId, tagId),
  invalidateArticleTagQueries,
);

function invalidateTagQueries(qc: QueryClient) {
  invalidateTagQueryKeys(qc, resolveTagMutationInvalidationQueryKeys("metadata"));
}

function invalidateDeletedTagSearchQueries(qc: QueryClient, tagId: string) {
  const searchQueryKeys = qc
    .getQueryCache()
    .findAll({ queryKey: queryKeys.search.root })
    .map((query) => query.queryKey)
    .filter((queryKey) => isArticleSearchQueryKeyInScope(queryKey, "tag", tagId));
  invalidateQueryKeysLogOnly(qc, searchQueryKeys, { actionOwner: "tag-mutation" });
}

export const useRenameTag = createMutation(
  ({ tagId, name, color }: RenameTagMutationInput) => renameTag(tagId, name, color),
  (qc, args, tag) => {
    qc.setQueryData(tagQueryKeys.tags.root, (current: unknown) => {
      if (!Array.isArray(current)) {
        return current;
      }

      return current.map((candidate) => {
        if (
          typeof candidate !== "object" ||
          candidate === null ||
          !("id" in candidate) ||
          candidate.id !== args.tagId
        ) {
          return candidate;
        }

        return tag;
      });
    });
    invalidateTagQueries(qc);
  },
);

export const useDeleteTag = createMutation(
  ({ tagId }: DeleteTagMutationInput) => deleteTag(tagId),
  (qc, args) => {
    invalidateTagQueries(qc);
    invalidateDeletedTagSearchQueries(qc, args.tagId);
    useUiStore.getState().handleTagDeleted(args.tagId);
  },
);
