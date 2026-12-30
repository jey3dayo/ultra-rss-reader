import {
  ArticleDtoListSchema,
  type ArticleListMode,
  createTagAndAssignArticleArgs,
  createTagArgs,
  deleteTagArgs,
  exportFeedTagsArgs,
  exportSettingsProfileToFileArgs,
  getArticleTagsArgs,
  getTagArticleCountsArgs,
  importSettingsProfileArgs,
  listArticlesByTagArgs,
  MigrationBundleSummarySchema,
  NullResponseSchema,
  PreferencesDtoSchema,
  renameTagArgs,
  reorderTagsArgs,
  SettingsProfileImportResultSchema,
  StringResponseSchema,
  setPreferenceArgs,
  TagArticleCountsSchema,
  TagDtoListSchema,
  TagDtoSchema,
  tagArticleArgs,
  untagArticleArgs,
} from "@/api/schemas";
import { safeInvoke } from "./runtime";

export const getPreferences = () => safeInvoke("get_preferences", { response: PreferencesDtoSchema });

export const setPreference = (key: string, value: string) =>
  safeInvoke("set_preference", { response: NullResponseSchema, args: setPreferenceArgs }, { key, value });

export const exportMigrationBundle = (accountId: string) =>
  safeInvoke(
    "export_migration_bundle",
    { response: MigrationBundleSummarySchema, args: exportFeedTagsArgs, redactErrorDetails: true },
    { accountId },
  );

export const exportSettingsProfile = () => safeInvoke("export_settings_profile", { response: StringResponseSchema });

export const exportSettingsProfileToFile = (path: string) =>
  safeInvoke(
    "export_settings_profile_to_file",
    { response: NullResponseSchema, args: exportSettingsProfileToFileArgs },
    { path },
  );

export const importSettingsProfile = (profileJson: string) =>
  safeInvoke(
    "import_settings_profile",
    { response: SettingsProfileImportResultSchema, args: importSettingsProfileArgs },
    { profileJson },
  );

export const previewSettingsProfileImport = (profileJson: string) =>
  safeInvoke(
    "preview_settings_profile_import",
    { response: SettingsProfileImportResultSchema, args: importSettingsProfileArgs },
    { profileJson },
  );

export const listTags = () => safeInvoke("list_tags", { response: TagDtoListSchema });

export const createTag = (name: string, color?: string) =>
  safeInvoke("create_tag", { response: TagDtoSchema, args: createTagArgs }, { name, color });

export const createTagAndAssignArticle = (articleId: string, name: string, color?: string) =>
  safeInvoke(
    "create_tag_and_assign_article",
    { response: TagDtoSchema, args: createTagAndAssignArticleArgs },
    { articleId, name, color },
  );

export const renameTag = (tagId: string, name: string, color?: string | null) =>
  safeInvoke("rename_tag", { response: TagDtoSchema, args: renameTagArgs }, { tagId, name, color });

export const deleteTag = (tagId: string) =>
  safeInvoke("delete_tag", { response: NullResponseSchema, args: deleteTagArgs }, { tagId });

export const reorderTags = (orderedTagIds: readonly string[]) =>
  safeInvoke(
    "reorder_tags",
    { response: TagDtoListSchema, args: reorderTagsArgs },
    { orderedTagIds: [...orderedTagIds] },
  );

export const tagArticle = (articleId: string, tagId: string) =>
  safeInvoke("tag_article", { response: NullResponseSchema, args: tagArticleArgs }, { articleId, tagId });

export const untagArticle = (articleId: string, tagId: string) =>
  safeInvoke("untag_article", { response: NullResponseSchema, args: untagArticleArgs }, { articleId, tagId });

export const getArticleTags = (articleId: string) =>
  safeInvoke("get_article_tags", { response: TagDtoListSchema, args: getArticleTagsArgs }, { articleId });

export const listArticlesByTag = (
  tagId: string,
  offset?: number,
  limit?: number,
  accountId?: string,
  mode?: ArticleListMode,
) =>
  safeInvoke(
    "list_articles_by_tag",
    { response: ArticleDtoListSchema, args: listArticlesByTagArgs },
    { tagId, offset, limit, accountId, mode },
  );

export const getTagArticleCounts = (accountId?: string) =>
  safeInvoke(
    "get_tag_article_counts",
    {
      response: TagArticleCountsSchema,
      args: getTagArticleCountsArgs,
    },
    { accountId },
  );
