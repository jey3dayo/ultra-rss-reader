import * as v from "valibot";
import * as s from "@/schemas/validation";
import { tagNameSchema } from "./commands/shared";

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
