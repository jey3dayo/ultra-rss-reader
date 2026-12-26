import * as v from "valibot";
import * as s from "@/schemas/validation";
import { FeedDisplayModeSchema } from "../feed";
import { feedTitleSchema, folderNameSchema, nonBlankTrimmedIdSchema, nullableBlankStringToNullSchema } from "./shared";
import { userProvidedFeedUrlSchema } from "./url";

export const listFoldersArgs = s.object({ accountId: nonBlankTrimmedIdSchema });
export const listFeedsArgs = s.object({ accountId: nonBlankTrimmedIdSchema });
export const syncFeedArgs = s.object({ feedId: nonBlankTrimmedIdSchema });
export const discoverFeedsArgs = s.object({ url: userProvidedFeedUrlSchema });
export const addLocalFeedArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  url: userProvidedFeedUrlSchema,
});
export const createFolderArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  name: folderNameSchema,
});
export const renameFolderArgs = s.object({
  folderId: nonBlankTrimmedIdSchema,
  name: folderNameSchema,
});
export const deleteFeedArgs = s.object({ feedId: nonBlankTrimmedIdSchema });
export const renameFeedArgs = s.object({
  feedId: nonBlankTrimmedIdSchema,
  title: feedTitleSchema,
});
export const updateFeedUrlArgs = s.object({
  feedId: nonBlankTrimmedIdSchema,
  url: userProvidedFeedUrlSchema,
});
export const updateFeedFolderArgs = s.object({
  feedId: nonBlankTrimmedIdSchema,
  folderId: nullableBlankStringToNullSchema,
});
export const getFeedSiteDomainApprovalArgs = s.object({
  feedId: nonBlankTrimmedIdSchema,
});
export const setFeedSiteDomainApprovalArgs = s.object({
  feedId: nonBlankTrimmedIdSchema,
  approved: v.boolean(),
  candidateDomain: v.nullable(nonBlankTrimmedIdSchema),
});
export const updateFeedDisplaySettingsArgs = s.object({
  feedId: nonBlankTrimmedIdSchema,
  readerMode: FeedDisplayModeSchema,
  webPreviewMode: FeedDisplayModeSchema,
});
export const reorderFoldersArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  orderedFolderIds: v.array(nonBlankTrimmedIdSchema),
});
export const resetFolderOrderArgs = s.object({
  accountId: nonBlankTrimmedIdSchema,
  orderedFolderIds: v.array(nonBlankTrimmedIdSchema),
});
