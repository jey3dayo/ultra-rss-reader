import * as v from "valibot";
import * as s from "@/schemas/validation";

const accountId = v.pipe(v.string(), v.minLength(1), v.maxLength(256), v.regex(/^[^\p{Cc}]+$/u));

export const FolderOrderConfirmationsSchema = s.strictObject({
  version: v.literal(1),
  accountIds: v.pipe(v.array(accountId), v.maxLength(128)),
});
