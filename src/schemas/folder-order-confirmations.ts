import * as v from "valibot";
import { MAX_STORED_FOLDER_ORDER_CONFIRMATION_ACCOUNTS } from "@/constants/storage";
import * as s from "@/schemas/validation";

const accountId = v.pipe(v.string(), v.minLength(1), v.maxLength(256), v.regex(/^[^\p{Cc}]+$/u));

export const FolderOrderConfirmationsSchema = s.strictObject({
  version: v.literal(1),
  accountIds: v.pipe(v.array(accountId), v.maxLength(MAX_STORED_FOLDER_ORDER_CONFIRMATION_ACCOUNTS)),
});

export function serializeFolderOrderConfirmations(accountIds: string[]): string | null {
  const result = v.safeParse(FolderOrderConfirmationsSchema, { version: 1, accountIds });
  return result.success ? JSON.stringify(result.output) : null;
}
