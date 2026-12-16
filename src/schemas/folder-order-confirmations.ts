import * as v from "valibot";
import * as s from "@/schemas/validation";

const accountId = v.pipe(v.string(), v.minLength(1), v.maxLength(256), v.regex(/^[^\p{Cc}]+$/u));

export const FolderOrderConfirmationsSchema = s.strictObject({
  version: v.literal(1),
  accountIds: v.pipe(v.array(accountId), v.maxLength(128)),
});

export function serializeFolderOrderConfirmations(accountIds: string[]): string | null {
  const result = v.safeParse(FolderOrderConfirmationsSchema, { version: 1, accountIds });
  return result.success ? JSON.stringify(result.output) : null;
}
