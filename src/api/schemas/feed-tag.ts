import * as v from "valibot";
import * as s from "@/schemas/validation";
import { tagNameSchema } from "./commands/shared";
import { NonnegativeIntegerSchema } from "./common";

const withoutControls = (value: string) => !/\p{Cc}/u.test(value);

export const feedTagIdSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.check((value) => value.trim() === value && withoutControls(value)),
);
export const feedTagNameSchema = v.pipe(tagNameSchema, v.check(withoutControls));

export const FeedTagDtoSchema = s.strictObject({
  id: feedTagIdSchema,
  account_id: feedTagIdSchema,
  name: feedTagNameSchema,
  feed_ids: v.pipe(
    v.array(feedTagIdSchema),
    v.check((ids) => new Set(ids).size === ids.length),
  ),
});

export const FeedTagDtoListSchema = v.array(FeedTagDtoSchema);

export type FeedTagDto = v.InferOutput<typeof FeedTagDtoSchema>;

export const feedTagRevisionSchema = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u));
const count = NonnegativeIntegerSchema;
const feedTagPreviewRow = s.strictObject({
  name: feedTagNameSchema,
  status: v.picklist(["add", "existing", "conflict"]),
  links: s.strictObject({ add: count, existing: count, unmatched: count, conflict: count }),
});

export const FeedTagImportPreviewSchema = s.strictObject({
  revision: feedTagRevisionSchema,
  rows: v.array(feedTagPreviewRow),
});
export type FeedTagImportPreview = v.InferOutput<typeof FeedTagImportPreviewSchema>;
export const FeedTagExportSummarySchema = v.nullable(s.strictObject({ tags: count, links: count, omitted: count }));
