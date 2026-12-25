import * as v from "valibot";
import * as s from "@/schemas/validation";
import { feedTagIdSchema, feedTagNameSchema, feedTagRevisionSchema } from "../feed-tag";
import { textEncoder } from "./shared";

const ids = v.pipe(v.array(feedTagIdSchema), v.minLength(1));
const accountId = feedTagIdSchema;
const tagId = feedTagIdSchema;
const name = feedTagNameSchema;
const linkFields = { accountId, tagIds: ids, feedIds: ids };

export const listFeedTagsArgs = s.object({ accountId });
export const reorderFeedTagsArgs = s.object({ accountId, orderedTagIds: v.array(feedTagIdSchema) });
export const createFeedTagArgs = s.object({ accountId, name });
export const renameFeedTagArgs = s.object({ accountId, tagId, name });
export const deleteFeedTagArgs = s.object({ accountId, tagId });
export const addFeedTagLinksArgs = s.object(linkFields);
export const removeFeedTagLinksArgs = s.object(linkFields);

export const MAX_FEED_TAG_FILE_BYTES = 8 * 1024 * 1024;
const tagJson = v.pipe(
  v.string(),
  v.minLength(1),
  v.check((text) => textEncoder.encode(text).byteLength <= MAX_FEED_TAG_FILE_BYTES),
);
export const exportFeedTagsArgs = s.strictObject({ accountId });
export const previewFeedTagImportArgs = s.strictObject({ accountId, tagJson });
export const importFeedTagsArgs = s.strictObject({ accountId, tagJson, revision: feedTagRevisionSchema });
