import * as v from "valibot";
import * as s from "@/schemas/validation";

export const NotificationHistorySeveritySchema = v.picklist(["warning", "error"]);

export type NotificationHistorySeverity = v.InferOutput<typeof NotificationHistorySeveritySchema>;

export const NotificationHistoryEntryDtoSchema = s.strictObject({
  recorded_at: v.pipe(v.string(), v.minLength(1)),
  severity: NotificationHistorySeveritySchema,
  message: v.pipe(v.string(), v.minLength(1)),
  account_name: v.nullable(v.string()),
  feed_title: v.nullable(v.string()),
});

export type NotificationHistoryEntryDto = v.InferOutput<typeof NotificationHistoryEntryDtoSchema>;

export const NotificationHistoryListSchema = v.pipe(v.array(NotificationHistoryEntryDtoSchema), v.maxLength(100));

export const recordNotificationHistoryEntryArgs = s.strictObject({
  severity: NotificationHistorySeveritySchema,
  message: v.pipe(v.string(), v.minLength(1), v.maxLength(2000)),
  accountName: v.optional(v.pipe(v.string(), v.maxLength(200))),
  feedTitle: v.optional(v.pipe(v.string(), v.maxLength(200))),
});

export type RecordNotificationHistoryEntryArgs = v.InferInput<typeof recordNotificationHistoryEntryArgs>;
