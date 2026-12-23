import * as v from "valibot";
import { unwrapStrictObjectSchema } from "@/api/schemas/validation";
import { MAX_RETAINED_ARTICLE_IDS } from "@/constants/article";
import * as s from "@/schemas/validation";
import { feedTagIdSchema } from "../feed-tag";
import { readDiagnosticContextArgs } from "./read-diagnostics";
import {
  articleListModeSchema,
  nonBlankTrimmedIdSchema,
  nonBlankTrimmedStringSchema,
  oldUnreadDaysSchema,
  oldUnreadScopeKindSchema,
  paginationLimitSchema,
  paginationOffsetSchema,
} from "./shared";

export const listArticlesArgs = v.pipe(
  s.object({
    feedId: nonBlankTrimmedIdSchema,
    unreadOnly: v.optional(v.boolean()),
    starredOnly: v.optional(v.boolean()),
    offset: v.optional(paginationOffsetSchema),
    limit: v.optional(paginationLimitSchema),
  }),
  v.forward(
    v.check(
      (args) => !(args.unreadOnly === true && args.starredOnly === true),
      "Article list filters are mutually exclusive",
    ),
    ["starredOnly"],
  ),
);

export const getArticleArgs = s.object({
  articleId: nonBlankTrimmedIdSchema,
});

export const listAccountArticlesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  unreadOnly: v.optional(v.boolean()),
  offset: v.optional(paginationOffsetSchema),
  limit: v.optional(paginationLimitSchema),
});

export const listFeedArticleSummariesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
});

export const listFeedStarredCountsArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
});

export const listFolderArticlesArgs = s.object({
  folderId: nonBlankTrimmedIdSchema,
  mode: v.optional(articleListModeSchema),
  offset: v.optional(paginationOffsetSchema),
  limit: v.optional(paginationLimitSchema),
});

export const listStarredArticlesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  offset: v.optional(paginationOffsetSchema),
  limit: v.optional(paginationLimitSchema),
});

export const listRecentArticlesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  mode: v.optional(articleListModeSchema),
  offset: v.optional(paginationOffsetSchema),
  limit: v.optional(paginationLimitSchema),
});

export const countAccountUnreadArticlesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
});

export const countAccountStarredArticlesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
});

export const markAccountReadArgs = s.object({ accountId: nonBlankTrimmedIdSchema });

export const oldUnreadArticlesArgs = s.object({
  scopeKind: oldUnreadScopeKindSchema,
  targetId: nonBlankTrimmedIdSchema,
  olderThanDays: oldUnreadDaysSchema,
});

export const unstarAccountArticlesArgs = s.object({ accountId: nonBlankTrimmedIdSchema });
export const cleanupFeedIntegrityOrphansArgs = s.object({
  dryRun: v.boolean(),
  orphanedArticleIds: v.optional(v.array(nonBlankTrimmedIdSchema)),
});

const articleSearchModeSchema = v.picklist(["all", "unread", "starred", "unreadStarred"]);
const articleSearchScopeFields = {
  mode: v.optional(articleSearchModeSchema),
  retainedArticleIds: v.optional(v.pipe(v.array(nonBlankTrimmedIdSchema), v.maxLength(MAX_RETAINED_ARTICLE_IDS))),
};

export const articleSearchScopeSchema = v.variant("kind", [
  unwrapStrictObjectSchema(s.strictObject({ kind: v.literal("account"), ...articleSearchScopeFields })),
  unwrapStrictObjectSchema(
    s.strictObject({ kind: v.literal("feed"), id: nonBlankTrimmedIdSchema, ...articleSearchScopeFields }),
  ),
  unwrapStrictObjectSchema(
    s.strictObject({ kind: v.literal("folder"), id: nonBlankTrimmedIdSchema, ...articleSearchScopeFields }),
  ),
  unwrapStrictObjectSchema(
    s.strictObject({ kind: v.literal("tag"), id: nonBlankTrimmedIdSchema, ...articleSearchScopeFields }),
  ),
]);

export type ArticleSearchMode = v.InferOutput<typeof articleSearchModeSchema>;
export type ArticleSearchScope = v.InferOutput<typeof articleSearchScopeSchema>;

const feedTagScopeFields = {
  accountId: feedTagIdSchema,
  tagIds: v.pipe(
    v.array(v.pipe(feedTagIdSchema, v.maxLength(128))),
    v.minLength(1),
    v.maxLength(128),
    v.transform((ids) => [...new Set(ids)].sort()),
    v.maxLength(64),
  ),
};

const feedTaggedArticleScopeSchema = v.variant("kind", [
  unwrapStrictObjectSchema(s.strictObject({ kind: v.literal("account"), ...feedTagScopeFields })),
  unwrapStrictObjectSchema(
    s.strictObject({ kind: v.literal("folder"), folderId: feedTagIdSchema, ...feedTagScopeFields }),
  ),
]);

const feedTaggedPageFields = {
  scope: feedTaggedArticleScopeSchema,
  offset: v.optional(paginationOffsetSchema),
  limit: v.optional(paginationLimitSchema),
};

export const listFeedTaggedArticlesArgs = s.strictObject({ ...feedTaggedPageFields, mode: articleListModeSchema });
export const searchFeedTaggedArticlesArgs = s.strictObject({
  ...feedTaggedPageFields,
  mode: articleSearchModeSchema,
  query: nonBlankTrimmedStringSchema,
  retainedArticleIds: articleSearchScopeFields.retainedArticleIds,
});
export const countFeedTaggedUnreadArticlesArgs = s.strictObject({ scope: feedTaggedArticleScopeSchema });

export const searchArticlesArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  query: nonBlankTrimmedStringSchema,
  offset: v.optional(paginationOffsetSchema),
  limit: v.optional(paginationLimitSchema),
  scope: v.optional(articleSearchScopeSchema),
});

export const markArticleReadArgs = s.object({
  articleId: nonBlankTrimmedIdSchema,
  read: v.optional(v.boolean()),
  context: v.optional(readDiagnosticContextArgs),
});

export const recordArticleViewArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  articleId: nonBlankTrimmedIdSchema,
});

export const clearArticleViewHistoryArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
});

export const markArticlesReadArgs = s.object({
  articleIds: v.pipe(v.array(nonBlankTrimmedIdSchema), v.minLength(1)),
});

export const toggleArticleStarArgs = s.object({
  articleId: nonBlankTrimmedIdSchema,
  starred: v.boolean(),
});

export const markFeedReadArgs = s.object({ feedId: nonBlankTrimmedIdSchema });
export const markFolderReadArgs = s.object({ folderId: nonBlankTrimmedIdSchema });
export const markFeedTagReadArgs = s.object({ accountId: nonBlankTrimmedIdSchema, tagId: nonBlankTrimmedIdSchema });
