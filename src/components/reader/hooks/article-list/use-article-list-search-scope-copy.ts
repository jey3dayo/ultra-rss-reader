import type { TFunction } from "i18next";
import type { FeedDto, FeedTagDto, FeedTaggedArticleScope, FolderDto, TagDto } from "@/api/tauri-commands";
import type { ReaderSearchScope } from "@/hooks/use-articles";
import type { UseArticleListSourcesResult } from "./article-list-controller.types";

type SearchScopeCopyOptions = {
  selectedAccountId: string | null;
  t: TFunction<"reader">;
  accountName?: string;
  scope: ReaderSearchScope | null | undefined;
  feeds?: FeedDto[];
  metadata: UseArticleListSourcesResult["searchScopeMetadata"];
};

type SearchScopeMetadata = SearchScopeCopyOptions["metadata"];
type SearchScopeMode = ReaderSearchScope["mode"];

type ArticleScopeLabelOptions = {
  t: TFunction<"reader">;
  folderId: string | null;
  folderName: string | undefined;
  feedId: string | null;
  feedTitle: string | undefined;
  tagId: string | null;
  legacyTagName: string | undefined;
};

type ScopeWithTagsOptions = {
  t: TFunction<"reader">;
  taggedScope: FeedTaggedArticleScope | null;
  articleScope: string;
  knownTags: boolean;
  selectedTags: string[];
};

function resolveTaggedScope(scope: ReaderSearchScope | null | undefined): FeedTaggedArticleScope | null {
  return scope?.kind === "feedTagged" ? scope.scope : null;
}

function resolveFolderId(
  scope: ReaderSearchScope | null | undefined,
  taggedScope: FeedTaggedArticleScope | null,
): string | null {
  if (scope?.kind === "folder") {
    return scope.id;
  }
  return taggedScope?.kind === "folder" ? taggedScope.folderId : null;
}

function findFolderName(folders: FolderDto[] | undefined, folderId: string | null, accountId: string) {
  return folders?.find((item) => item.id === folderId && item.account_id === accountId)?.name;
}

function findFeedTitle(feeds: FeedDto[] | undefined, feedId: string | null, accountId: string) {
  return feeds?.find((item) => item.id === feedId && item.account_id === accountId)?.title;
}

function findLegacyTagName(tags: TagDto[] | undefined, tagId: string | null) {
  return tags?.find((item) => item.id === tagId)?.name;
}

function resolveSelectedTagNames(
  taggedScope: FeedTaggedArticleScope | null,
  feedTags: FeedTagDto[] | undefined,
  accountId: string,
): string[] {
  if (taggedScope === null) {
    return [];
  }
  return taggedScope.tagIds.flatMap((id) => {
    const tag = feedTags?.find((item) => item.id === id && item.account_id === accountId);
    return tag ? [tag.name] : [];
  });
}

function resolveArticleScopeLabel({
  t,
  folderId,
  folderName,
  feedId,
  feedTitle,
  tagId,
  legacyTagName,
}: ArticleScopeLabelOptions): string {
  if (folderId) {
    return folderName ?? t("search_scope_folder");
  }
  if (feedId) {
    return feedTitle ?? t("search_scope_feed");
  }
  if (tagId) {
    return legacyTagName ?? t("search_scope_article_tag");
  }
  return t("all_articles");
}

function resolveScopeWithTags({ t, taggedScope, articleScope, knownTags, selectedTags }: ScopeWithTagsOptions): string {
  if (!taggedScope) {
    return articleScope;
  }
  const tags = knownTags
    ? selectedTags.join(" / ")
    : t("search_scope_feed_tags_unavailable", { count: taggedScope.tagIds.length });
  return t("search_scope_with_tags", { scope: articleScope, tags });
}

function resolveModeLabel(mode: SearchScopeMode, t: TFunction<"reader">): string {
  switch (mode) {
    case "unreadStarred":
      return t("search_scope_unread_starred");
    case "unread":
      return t("filter_unread");
    case "starred":
      return t("filter_starred");
    default:
      return t("filter_all");
  }
}

function resolveTaggedScopeTags(
  taggedScope: FeedTaggedArticleScope | null,
  metadata: SearchScopeMetadata,
  accountId: string,
) {
  const selectedTags = resolveSelectedTagNames(taggedScope, metadata.feedTags, accountId);
  const knownTags = taggedScope !== null && selectedTags.length === taggedScope.tagIds.length;
  const verified = taggedScope === null || (!metadata.feedTagsUnavailable && knownTags);
  return { selectedTags, knownTags, verified };
}

export function buildArticleListSearchScopeCopy({
  selectedAccountId,
  t,
  accountName,
  scope,
  feeds,
  metadata,
}: SearchScopeCopyOptions) {
  if (!selectedAccountId || scope === null) {
    return { description: t("search_scope_unavailable"), verified: false };
  }

  const taggedScope = resolveTaggedScope(scope);
  const folderId = resolveFolderId(scope, taggedScope);
  const feedId = scope?.kind === "feed" ? scope.id : null;
  const tagId = scope?.kind === "tag" ? scope.id : null;
  const { selectedTags, knownTags, verified } = resolveTaggedScopeTags(taggedScope, metadata, selectedAccountId);
  const articleScope = resolveArticleScopeLabel({
    t,
    folderId,
    folderName: findFolderName(metadata.folders, folderId, selectedAccountId),
    feedId,
    feedTitle: findFeedTitle(feeds, feedId, selectedAccountId),
    tagId,
    legacyTagName: findLegacyTagName(metadata.tags, tagId),
  });
  const withTags = resolveScopeWithTags({ t, taggedScope, articleScope, knownTags, selectedTags });

  return {
    verified,
    description: t("search_scope_summary", {
      account: accountName ?? t("search_scope_current_account"),
      scope: withTags,
      mode: resolveModeLabel(scope?.mode, t),
    }),
  };
}
