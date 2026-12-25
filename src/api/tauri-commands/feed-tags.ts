import {
  addFeedTagLinksArgs,
  BooleanResponseSchema,
  createFeedTagArgs,
  deleteFeedTagArgs,
  exportFeedTagsArgs,
  FeedTagDtoListSchema,
  FeedTagDtoSchema,
  FeedTagExportSummarySchema,
  FeedTagImportPreviewSchema,
  importFeedTagsArgs,
  listFeedTagsArgs,
  NullResponseSchema,
  previewFeedTagImportArgs,
  removeFeedTagLinksArgs,
  renameFeedTagArgs,
  reorderFeedTagsArgs,
} from "@/api/schemas";
import { safeInvoke } from "./runtime";

export const listFeedTags = (accountId: string) =>
  safeInvoke("list_feed_tags", { response: FeedTagDtoListSchema, args: listFeedTagsArgs }, { accountId });

export const reorderFeedTags = (accountId: string, orderedTagIds: readonly string[]) =>
  safeInvoke(
    "reorder_feed_tags",
    { response: FeedTagDtoListSchema, args: reorderFeedTagsArgs },
    { accountId, orderedTagIds: [...orderedTagIds] },
  );

export const createFeedTag = (accountId: string, name: string) =>
  safeInvoke("create_feed_tag", { response: FeedTagDtoSchema, args: createFeedTagArgs }, { accountId, name });

export const renameFeedTag = (accountId: string, tagId: string, name: string) =>
  safeInvoke("rename_feed_tag", { response: FeedTagDtoSchema, args: renameFeedTagArgs }, { accountId, tagId, name });

export const deleteFeedTag = (accountId: string, tagId: string) =>
  safeInvoke("delete_feed_tag", { response: NullResponseSchema, args: deleteFeedTagArgs }, { accountId, tagId });

export const addFeedTagLinks = (accountId: string, tagIds: readonly string[], feedIds: readonly string[]) =>
  safeInvoke(
    "add_feed_tag_links",
    { response: NullResponseSchema, args: addFeedTagLinksArgs },
    { accountId, tagIds: [...tagIds], feedIds: [...feedIds] },
  );

export const removeFeedTagLinks = (accountId: string, tagIds: readonly string[], feedIds: readonly string[]) =>
  safeInvoke(
    "remove_feed_tag_links",
    { response: NullResponseSchema, args: removeFeedTagLinksArgs },
    { accountId, tagIds: [...tagIds], feedIds: [...feedIds] },
  );

export const exportFeedTags = (accountId: string) =>
  safeInvoke(
    "export_feed_tags",
    { response: FeedTagExportSummarySchema, args: exportFeedTagsArgs, redactErrorDetails: true },
    { accountId },
  );

export const previewFeedTagImport = (accountId: string, tagJson: string) =>
  safeInvoke(
    "preview_feed_tag_import",
    { response: FeedTagImportPreviewSchema, args: previewFeedTagImportArgs, redactErrorDetails: true },
    { accountId, tagJson },
  );

export const importFeedTags = (accountId: string, tagJson: string, revision: string) =>
  safeInvoke(
    "import_feed_tags",
    { response: BooleanResponseSchema, args: importFeedTagsArgs, redactErrorDetails: true },
    { accountId, tagJson, revision },
  );
