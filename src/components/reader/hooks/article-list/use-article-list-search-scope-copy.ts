import type { TFunction } from "i18next";
import type { FeedDto } from "@/api/tauri-commands";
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

export function buildArticleListSearchScopeCopy({
  selectedAccountId,
  t,
  accountName,
  scope,
  feeds,
  metadata,
}: SearchScopeCopyOptions) {
  const taggedScope = scope?.kind === "feedTagged" ? scope.scope : null;
  const folderId = scope?.kind === "folder" ? scope.id : taggedScope?.kind === "folder" ? taggedScope.folderId : null;
  const { folders, tags, feedTags, feedTagsUnavailable } = metadata;

  if (!selectedAccountId || scope === null) {
    return { description: t("search_scope_unavailable"), verified: false };
  }

  const all = t("all_articles");
  const folder = folders?.find((item) => item.id === folderId && item.account_id === selectedAccountId)?.name;
  const feedId = scope?.kind === "feed" ? scope.id : null;
  const feed = feeds?.find((item) => item.id === feedId && item.account_id === selectedAccountId)?.title;
  const tagId = scope?.kind === "tag" ? scope.id : null;
  const legacyTag = tags?.find((item) => item.id === tagId)?.name;
  const selectedTags =
    taggedScope?.tagIds.flatMap((id) => {
      const tag = feedTags?.find((item) => item.id === id && item.account_id === selectedAccountId);
      return tag ? [tag.name] : [];
    }) ?? [];
  const knownTags = taggedScope !== null && selectedTags.length === taggedScope.tagIds.length;
  const verified = taggedScope === null || (!feedTagsUnavailable && knownTags);
  const articleScope = folderId
    ? (folder ?? t("search_scope_folder"))
    : feedId
      ? (feed ?? t("search_scope_feed"))
      : tagId
        ? (legacyTag ?? t("search_scope_article_tag"))
        : all;
  const withTags = taggedScope
    ? t("search_scope_with_tags", {
        scope: articleScope,
        tags: knownTags
          ? selectedTags.join(" / ")
          : t("search_scope_feed_tags_unavailable", { count: taggedScope.tagIds.length }),
      })
    : articleScope;
  const mode = scope?.mode;
  const modeText =
    mode === "unreadStarred"
      ? t("search_scope_unread_starred")
      : mode === "unread"
        ? t("filter_unread")
        : mode === "starred"
          ? t("filter_starred")
          : t("filter_all");

  return {
    verified,
    description: t("search_scope_summary", {
      account: accountName ?? t("search_scope_current_account"),
      scope: withTags,
      mode: modeText,
    }),
  };
}
