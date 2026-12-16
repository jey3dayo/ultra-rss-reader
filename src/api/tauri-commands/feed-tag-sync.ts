import { BooleanResponseSchema } from "@/api/schemas";
import {
  configureFeedTagSyncArgs,
  FeedTagSyncOutcomesSchema,
  type FeedTagSyncSetting,
  FeedTagSyncStatusSchema,
  getFeedTagSyncArgs,
} from "@/api/schemas/feed-tag-sync";
import { safeInvoke } from "./runtime";

export const getFeedTagSync = (accountId: string) =>
  safeInvoke(
    "get_feed_tag_sync",
    { args: getFeedTagSyncArgs, response: FeedTagSyncStatusSchema, redactErrorDetails: true },
    { accountId },
  );

export const configureFeedTagSync = (accountId: string, setting: FeedTagSyncSetting) =>
  safeInvoke(
    "configure_feed_tag_sync",
    { args: configureFeedTagSyncArgs, response: BooleanResponseSchema, redactErrorDetails: true },
    { accountId, setting },
  );

export const runFeedTagSync = () =>
  safeInvoke("run_feed_tag_sync", { response: FeedTagSyncOutcomesSchema, redactErrorDetails: true });
