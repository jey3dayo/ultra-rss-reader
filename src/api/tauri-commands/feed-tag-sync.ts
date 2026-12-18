import {
  BooleanResponseSchema,
  configureFeedTagSyncArgs,
  FeedTagSyncOutcomesSchema,
  type FeedTagSyncSetting,
  FeedTagSyncStatusSchema,
  getFeedTagSyncArgs,
  LocalMcpAccessInfoSchema,
  LocalMcpAccessSchema,
  setLocalMcpAccessArgs,
} from "@/api/schemas";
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

export const getLocalMcpAccess = (accountId: string) =>
  safeInvoke(
    "get_local_mcp_access",
    { args: getFeedTagSyncArgs, response: LocalMcpAccessInfoSchema, redactErrorDetails: true },
    { accountId },
  );

export const setLocalMcpAccess = (accountId: string, enabled: boolean, writeAccess?: boolean) =>
  safeInvoke(
    "set_local_mcp_access",
    { args: setLocalMcpAccessArgs, response: LocalMcpAccessSchema, redactErrorDetails: true },
    writeAccess === undefined ? { accountId, enabled } : { accountId, enabled, writeAccess },
  );
