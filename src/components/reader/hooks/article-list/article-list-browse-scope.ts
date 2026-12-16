import type { TFunction } from "i18next";
import type { UseArticleListSourcesResult } from "./article-list-controller.types";

export type ArticleListBrowseScope = {
  path: string;
  mode: string;
  separator: string;
};

type BrowseScopeInput = {
  t: TFunction<"reader">;
  selectedAccountId: string | null;
  accountName: string | undefined;
  source: Pick<UseArticleListSourcesResult, "sourcePlan" | "searchScopeMetadata" | "feeds">;
};

function resolveScopeName(accountId: string, { t, source }: BrowseScopeInput): string {
  const { sourcePlan, searchScopeMetadata: metadata, feeds } = source;
  switch (sourcePlan.sourceKind) {
    case "folder":
      return (
        metadata.folders?.find((folder) => folder.id === sourcePlan.folderId && folder.account_id === accountId)
          ?.name ?? t("search_scope_folder")
      );
    case "feed":
      return (
        feeds?.find((feed) => feed.id === sourcePlan.feedId && feed.account_id === accountId)?.title ??
        t("search_scope_feed")
      );
    case "tag":
      return (
        (!metadata.articleTagsUnavailable && metadata.tags?.find((tag) => tag.id === sourcePlan.tagId)?.name) ||
        t("browse_scope_article_tag_unverified")
      );
    case "recent":
      return t("recent_articles");
    default:
      return t("all_articles");
  }
}

function resolveBrowseTags(accountId: string, { t, source }: BrowseScopeInput): string | undefined {
  const tagIds = source.sourcePlan.feedTagScope?.tagIds;
  if (!tagIds?.length) return undefined;

  const { feedTags, feedTagsUnavailable } = source.searchScopeMetadata;
  if (feedTagsUnavailable) return t("browse_scope_feed_tags_unverified");

  const names = tagIds.map((id) => feedTags?.find((tag) => tag.id === id && tag.account_id === accountId)?.name);
  return names.every(Boolean) ? names.join(" / ") : t("browse_scope_feed_tags_unverified");
}

export function buildArticleListBrowseScope(input: BrowseScopeInput): ArticleListBrowseScope | null {
  const { t, selectedAccountId, accountName, source } = input;
  const { query, effectiveViewMode } = source.sourcePlan;
  if (
    !selectedAccountId ||
    !accountName?.trim() ||
    query === null ||
    source.searchScopeMetadata.selectedTagMetadataPending
  )
    return null;

  const scope = resolveScopeName(selectedAccountId, input);
  const tags = resolveBrowseTags(selectedAccountId, input);
  const mode =
    query.filter === "starred" && effectiveViewMode === "unread"
      ? t("search_scope_unread_starred")
      : t(`filter_${query.filter}`);

  return {
    path: t("browse_scope_path", {
      account: accountName,
      scope: tags ? t("search_scope_with_tags", { scope, tags }) : scope,
    }),
    separator: t("browse_scope_mode_separator"),
    mode,
  };
}
