import * as v from "valibot";
import * as s from "@/schemas/validation";
import { feedTagIdSchema, feedTagNameSchema } from "../feed-tag";

const ids = v.pipe(v.array(feedTagIdSchema), v.minLength(1));
const accountId = feedTagIdSchema;
const tagId = feedTagIdSchema;
const name = feedTagNameSchema;
const linkFields = { accountId, tagIds: ids, feedIds: ids };

export const listFeedTagsArgs = s.object({ accountId });
export const createFeedTagArgs = s.object({ accountId, name });
export const renameFeedTagArgs = s.object({ accountId, tagId, name });
export const deleteFeedTagArgs = s.object({ accountId, tagId });
export const addFeedTagLinksArgs = s.object(linkFields);
export const removeFeedTagLinksArgs = s.object(linkFields);
