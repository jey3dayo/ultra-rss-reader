import * as v from "valibot";
import * as s from "@/schemas/validation";
import { IsoDateTimeStringSchema, isHttpUrl, NonnegativeIntegerSchema } from "./common";

export const FeedDisplayModeSchema = v.picklist(["inherit", "on", "off"]);

const nonBlankStringSchema = v.pipe(
  v.string(),
  v.check((value) => value.trim().length > 0, "Value must not be blank"),
);

const feedUrlSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.check((url) => url.trim() === url, "Feed URL must not include leading or trailing whitespace"),
  v.check((url) => !url.includes("\n") && !url.includes("\r"), "Feed URL must not contain newlines"),
  v.check(isHttpUrl, "Only valid http:// and https:// feed URLs are supported"),
);
const optionalFeedSiteUrlSchema = v.union([v.literal(""), feedUrlSchema]);

export const FeedDtoSchema = s.strictObject({
  id: nonBlankStringSchema,
  account_id: nonBlankStringSchema,
  folder_id: v.nullable(v.string()),
  remote_id: v.nullable(v.string()),
  title: nonBlankStringSchema,
  url: feedUrlSchema,
  site_url: optionalFeedSiteUrlSchema,
  icon_url: v.nullable(feedUrlSchema),
  unread_count: NonnegativeIntegerSchema,
  reader_mode: FeedDisplayModeSchema,
  web_preview_mode: FeedDisplayModeSchema,
  // Approximate subscription time; null only when the backend has no stamp. See src-tauri/src/domain/feed.rs.
  created_at: v.nullable(IsoDateTimeStringSchema),
});

export const FeedDtoListSchema = v.array(FeedDtoSchema);

export const FeedSiteDomainSourceKindSchema = v.picklist(["publisher", "transform", "unknown"]);

export const FeedSiteDomainApprovalDtoSchema = s.strictObject({
  feed_id: nonBlankStringSchema,
  candidate_domain: v.nullable(nonBlankStringSchema),
  published: v.boolean(),
  public_site_domain: v.nullable(nonBlankStringSchema),
  source_kind: FeedSiteDomainSourceKindSchema,
});

export type FeedSiteDomainApprovalDto = v.InferOutput<typeof FeedSiteDomainApprovalDtoSchema>;

export const OpmlImportResultSchema = s.strictObject({
  feeds: FeedDtoListSchema,
  duplicate_count: NonnegativeIntegerSchema,
});

export type FeedDto = v.InferOutput<typeof FeedDtoSchema>;
