import {
  ArticleIdListResponseSchema,
  addLocalFeedArgs,
  cleanupFeedIntegrityOrphansArgs,
  createFolderArgs,
  DiscoveredFeedDtoListSchema,
  deleteFeedArgs,
  discoverFeedsArgs,
  FeedArticleSummaryDtoListSchema,
  FeedDtoListSchema,
  FeedDtoSchema,
  FeedIntegrityCleanupDtoSchema,
  FeedIntegrityReportDtoSchema,
  FeedSiteDomainApprovalDtoSchema,
  FeedStarredCountDtoListSchema,
  FolderDtoListSchema,
  FolderDtoSchema,
  getFeedSiteDomainApprovalArgs,
  listFeedArticleSummariesArgs,
  listFeedStarredCountsArgs,
  listFeedsArgs,
  listFoldersArgs,
  markFeedReadArgs,
  markFeedTagReadArgs,
  markFolderReadArgs,
  NullResponseSchema,
  renameFeedArgs,
  renameFolderArgs,
  reorderFoldersArgs,
  resetFolderOrderArgs,
  setFeedSiteDomainApprovalArgs,
  updateFeedDisplaySettingsArgs,
  updateFeedFolderArgs,
  updateFeedUrlArgs,
} from "@/api/schemas";
import { safeInvoke } from "./runtime";

export const listFolders = (accountId: string) =>
  safeInvoke("list_folders", { response: FolderDtoListSchema, args: listFoldersArgs }, { accountId });

export const listFeeds = (accountId: string) =>
  safeInvoke("list_feeds", { response: FeedDtoListSchema, args: listFeedsArgs }, { accountId });

export const listFeedArticleSummaries = (accountId: string) =>
  safeInvoke(
    "list_feed_article_summaries",
    {
      response: FeedArticleSummaryDtoListSchema,
      args: listFeedArticleSummariesArgs,
    },
    { accountId },
  );

export const listFeedStarredCounts = (accountId: string) =>
  safeInvoke(
    "list_feed_starred_counts",
    { response: FeedStarredCountDtoListSchema, args: listFeedStarredCountsArgs },
    { accountId },
  );

export const getFeedIntegrityReport = () =>
  safeInvoke("get_feed_integrity_report", {
    response: FeedIntegrityReportDtoSchema,
  });

export const cleanupFeedIntegrityOrphans = (dryRun: boolean, orphanedArticleIds?: readonly string[]) =>
  safeInvoke(
    "cleanup_feed_integrity_orphans",
    {
      response: FeedIntegrityCleanupDtoSchema,
      args: cleanupFeedIntegrityOrphansArgs,
    },
    {
      dryRun,
      orphanedArticleIds: orphanedArticleIds ? [...orphanedArticleIds] : undefined,
    },
  );

export const markFeedRead = (feedId: string) =>
  safeInvoke("mark_feed_read", { response: ArticleIdListResponseSchema, args: markFeedReadArgs }, { feedId });

export const markFolderRead = (folderId: string) =>
  safeInvoke("mark_folder_read", { response: ArticleIdListResponseSchema, args: markFolderReadArgs }, { folderId });

export const markFeedTagRead = (accountId: string, tagId: string) =>
  safeInvoke(
    "mark_feed_tag_read",
    { response: ArticleIdListResponseSchema, args: markFeedTagReadArgs },
    { accountId, tagId },
  );

export const discoverFeeds = (url: string) =>
  safeInvoke("discover_feeds", { response: DiscoveredFeedDtoListSchema, args: discoverFeedsArgs }, { url });

export const addLocalFeed = (accountId: string, url: string) =>
  safeInvoke("add_local_feed", { response: FeedDtoSchema, args: addLocalFeedArgs }, { accountId, url });

export const createFolder = (accountId: string, name: string) =>
  safeInvoke("create_folder", { response: FolderDtoSchema, args: createFolderArgs }, { accountId, name });

export const renameFolder = (folderId: string, name: string) =>
  safeInvoke("rename_folder", { response: NullResponseSchema, args: renameFolderArgs }, { folderId, name });

export const reorderFolders = (accountId: string, orderedFolderIds: readonly string[]) =>
  safeInvoke(
    "reorder_folders",
    { response: FolderDtoListSchema, args: reorderFoldersArgs },
    { accountId, orderedFolderIds: [...orderedFolderIds] },
  );

export const resetFolderOrder = (accountId: string, orderedFolderIds: readonly string[]) =>
  safeInvoke(
    "reset_folder_order",
    { response: FolderDtoListSchema, args: resetFolderOrderArgs },
    { accountId, orderedFolderIds: [...orderedFolderIds] },
  );

export const deleteFeed = (feedId: string) =>
  safeInvoke("delete_feed", { response: NullResponseSchema, args: deleteFeedArgs }, { feedId });

export const renameFeed = (feedId: string, title: string) =>
  safeInvoke("rename_feed", { response: NullResponseSchema, args: renameFeedArgs }, { feedId, title });

export const updateFeedUrl = (feedId: string, url: string) =>
  safeInvoke("update_feed_url", { response: NullResponseSchema, args: updateFeedUrlArgs }, { feedId, url });

export const updateFeedFolder = (feedId: string, folderId: string | null) =>
  safeInvoke("update_feed_folder", { response: NullResponseSchema, args: updateFeedFolderArgs }, { feedId, folderId });

export const updateFeedDisplaySettings = (feedId: string, readerMode: string, webPreviewMode: string) =>
  safeInvoke(
    "update_feed_display_settings",
    { response: NullResponseSchema, args: updateFeedDisplaySettingsArgs },
    { feedId, readerMode, webPreviewMode },
  );

export const getFeedSiteDomainApproval = (feedId: string) =>
  safeInvoke(
    "get_feed_site_domain_approval",
    { response: FeedSiteDomainApprovalDtoSchema, args: getFeedSiteDomainApprovalArgs },
    { feedId },
  );

export const setFeedSiteDomainApproval = (feedId: string, approved: boolean, candidateDomain: string | null) =>
  safeInvoke(
    "set_feed_site_domain_approval",
    { response: FeedSiteDomainApprovalDtoSchema, args: setFeedSiteDomainApprovalArgs },
    { feedId, approved, candidateDomain },
  );
