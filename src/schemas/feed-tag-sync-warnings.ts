import * as v from "valibot";
import { FEED_TAG_SYNC_WARNINGS_STORAGE_VERSION, MAX_STORED_FEED_TAG_SYNC_WARNING_ACCOUNTS } from "@/constants/storage";
import * as s from "@/schemas/validation";

const accountId = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(256),
  v.check((value) => value === value.trim() && !value.includes("://") && !value.includes("@")),
  v.regex(/^[^\p{Cc}]+$/u),
);

export const FeedTagSyncWarningsSchema = s.strictObject({
  version: v.literal(FEED_TAG_SYNC_WARNINGS_STORAGE_VERSION),
  accountIds: v.pipe(
    v.array(accountId),
    v.maxLength(MAX_STORED_FEED_TAG_SYNC_WARNING_ACCOUNTS),
    v.check((ids) => new Set(ids).size === ids.length),
  ),
});

export function serializeFeedTagSyncWarnings(accountIds: readonly string[]): string | null {
  const result = v.safeParse(FeedTagSyncWarningsSchema, {
    version: FEED_TAG_SYNC_WARNINGS_STORAGE_VERSION,
    accountIds: [...accountIds],
  });
  return result.success ? JSON.stringify(result.output) : null;
}

export const FeedTagSyncGlobalWarningSchema = s.strictObject({
  version: v.literal(FEED_TAG_SYNC_WARNINGS_STORAGE_VERSION),
  unresolved: v.literal(true),
});

export function serializeFeedTagSyncGlobalWarning(): string | null {
  const result = v.safeParse(FeedTagSyncGlobalWarningSchema, {
    version: FEED_TAG_SYNC_WARNINGS_STORAGE_VERSION,
    unresolved: true,
  });
  return result.success ? JSON.stringify(result.output) : null;
}
