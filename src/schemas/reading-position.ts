import * as v from "valibot";
import { READING_POSITION_VERSION } from "@/constants/storage";
import * as s from "@/schemas/validation";

const id = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(512),
  v.check((value) => value === value.trim() && !value.includes("://") && !value.includes("@")),
);
const feedTagIds = v.optional(
  v.pipe(
    v.array(id),
    v.minLength(1),
    v.maxLength(100),
    v.check((tags) => new Set(tags).size === tags.length),
  ),
);

export const ReadingPositionSchema = s.strictObject({
  version: v.literal(READING_POSITION_VERSION),
  accountId: id,
  articleId: id,
  selection: v.union([
    s.strictObject({ type: v.literal("all"), feedTagIds }),
    s.strictObject({ type: v.literal("feed"), feedId: id }),
    s.strictObject({ type: v.literal("folder"), folderId: id, feedTagIds }),
    s.strictObject({ type: v.literal("smart"), kind: v.picklist(["unread", "starred", "recent"]) }),
    s.strictObject({ type: v.literal("tag"), tagId: id }),
  ]),
  viewMode: v.picklist(["all", "unread", "starred"]),
  retained: v.boolean(),
  anchor: s.strictObject({
    block: v.pipe(v.number(), v.safeInteger(), v.minValue(-1)),
    fingerprint: v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(0xffffffff)),
    fraction: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1)),
    gap: v.pipe(v.number(), v.finite(), v.minValue(0)),
  }),
});

export type ReadingPosition = v.InferOutput<typeof ReadingPositionSchema>;
