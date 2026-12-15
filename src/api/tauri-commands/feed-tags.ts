import {
  addFeedTagLinksArgs,
  createFeedTagArgs,
  deleteFeedTagArgs,
  FeedTagDtoListSchema,
  FeedTagDtoSchema,
  listFeedTagsArgs,
  NullResponseSchema,
  removeFeedTagLinksArgs,
  renameFeedTagArgs,
} from "@/api/schemas";
import { safeInvoke } from "./runtime";

export const listFeedTags = (accountId: string) =>
  safeInvoke("list_feed_tags", { response: FeedTagDtoListSchema, args: listFeedTagsArgs }, { accountId });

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
