import * as v from "valibot";
import * as s from "@/schemas/validation";
import { IsoDateTimeStringSchema } from "./common";
import { feedTagIdSchema, feedTagNameSchema } from "./feed-tag";

const accountId = feedTagIdSchema;
const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const changeId = v.pipe(v.string(), v.regex(/^[1-9][0-9]*$/u));
const conflict = {
  first: feedTagIdSchema,
  second: feedTagIdSchema,
  name: feedTagNameSchema,
};
const setting = v.union([
  s.strictObject({ action: v.literal("choose") }),
  s.strictObject({ action: v.literal("change_folder") }),
  s.strictObject({ action: v.literal("disconnect") }),
  s.strictObject({ action: v.literal("pause") }),
  s.strictObject({ action: v.literal("enable_inbox") }),
  s.strictObject({ action: v.literal("disable_inbox") }),
  s.strictObject({ action: v.literal("resume"), reviewed: v.array(changeId), selected: v.array(changeId) }),
  s.strictObject({ action: v.literal("merge"), ...conflict }),
]);

export const getFeedTagSyncArgs = s.strictObject({ accountId });
export const configureFeedTagSyncArgs = s.strictObject({ accountId, setting });
export const setLocalMcpAccessArgs = s.strictObject({ accountId, enabled: v.boolean() });
const LocalMcpAccessSchema = v.picklist(["unsupported", "blocked", "disabled", "enabled", "unavailable"]);
export const LocalMcpAccessInfoSchema = s.strictObject({
  status: LocalMcpAccessSchema,
  write_status: LocalMcpAccessSchema,
  read_granted: v.boolean(),
  organization_status: LocalMcpAccessSchema,
  organization_granted: v.boolean(),
  command: v.nullable(v.pipe(v.string(), v.nonEmpty())),
  client_args: v.optional(v.tuple([v.literal("--dev-pairing-dir"), v.pipe(v.string(), v.nonEmpty())])),
});
export type FeedTagSyncSetting = v.InferOutput<typeof setting>;

export const FeedTagSyncStatusSchema = s.strictObject({
  configured: v.boolean(),
  reconnect_required: v.optional(v.boolean()),
  enabled: v.boolean(),
  sync_folder_name: v.optional(v.nullable(v.pipe(v.string(), v.minLength(1)))),
  last_sync_at: v.optional(v.nullable(IsoDateTimeStringSchema)),
  outbox_count: v.optional(v.nullable(count)),
  inbox_folder: v.optional(v.nullable(v.string())),
  inbox_held: v.optional(v.boolean()),
  other_group_history_only: v.optional(v.boolean()),
  changes: v.array(
    s.strictObject({
      id: changeId,
      name: feedTagNameSchema,
      feed: v.nullable(v.string()),
      action: v.picklist(["name", "delete", "add", "remove"]),
      requires: v.nullable(changeId),
    }),
  ),
  report: s.strictObject({
    conflicts: v.array(s.strictObject(conflict)),
    local_conflicts: v.array(feedTagNameSchema),
    unmatched: count,
  }),
});
export type FeedTagSyncStatus = v.InferOutput<typeof FeedTagSyncStatusSchema>;

export const FeedTagSyncOutcomesSchema = v.array(
  s.strictObject({
    account_id: accountId,
    failed: v.boolean(),
    inbox_failed: v.optional(v.boolean()),
    reason: v.optional(v.picklist(["limit", "unsupported_folder", "download_pending", "unavailable"])),
    rejected: count,
    changed: v.boolean(),
  }),
);
