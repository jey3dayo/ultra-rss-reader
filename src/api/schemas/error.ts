import * as v from "valibot";
import { unwrapStrictObjectSchema } from "@/api/schemas/validation";
import * as s from "@/schemas/validation";

export const APP_ERROR_MESSAGE_MAX_CHARS = 2048;

function hasForbiddenControlCharacter(message: string): boolean {
  return [...message].some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f);
  });
}

const appErrorMessageSchema = v.pipe(
  v.string(),
  v.check((message) => message.trim().length > 0, "AppError message must not be empty"),
  v.maxLength(
    APP_ERROR_MESSAGE_MAX_CHARS,
    `AppError message must be ${APP_ERROR_MESSAGE_MAX_CHARS} characters or less`,
  ),
  v.check(
    (message) => !hasForbiddenControlCharacter(message),
    "AppError message must not contain newlines or control characters",
  ),
);

const CREDENTIAL_FAILURE_TARGETS = ["password", "cloudflare_access"] as const;
const CREDENTIAL_FAILURE_CAUSES = [
  "read_failed",
  "write_failed",
  "canceled",
  "not_allowed",
  "unreadable",
  "unwritable",
  "unverified",
] as const;

const CredentialFailureSchema = s.strictObject({
  target: v.picklist(CREDENTIAL_FAILURE_TARGETS),
  cause: v.picklist(CREDENTIAL_FAILURE_CAUSES),
});

const appErrorKindSchema = v.fallback(
  v.optional(
    v.picklist([
      "browser_webview_not_open",
      "browser_webview_close_failed",
      "database_maintenance_busy",
      "invalid_clipboard_text",
      "clipboard_write_failed",
      "invalid_reading_list_url",
      "reading_list_command_failed",
      "rate_limited",
      "invalid_feed_tag_transfer_target",
      "invalid_feed_tag_file_extension",
      "migration_bundle_cleanup_failed",
      "feed_tag_sync_limit",
      "feed_tag_sync_download_pending",
      "feed_tag_sync_unsupported_folder",
      "feed_tag_sync_folder_unavailable",
      "feed_tag_sync_incomplete_history",
      "database_locked",
      "database_permission_denied",
      "database_file_moved",
      "database_disk_full",
      "database_corrupt",
      "database_migration_failed",
      "credential_rollback_failed",
      "fresh_rss_api_probe_auth_rejected",
      "fresh_rss_api_probe_html_response",
      "keychain",
      "auth",
      "validation",
      "persistence",
      "parse",
    ]),
  ),
  undefined,
);

export const AppErrorSchema = v.variant("type", [
  unwrapStrictObjectSchema(
    s.strictObject({
      type: v.literal("UserVisible"),
      message: appErrorMessageSchema,
      kind: appErrorKindSchema,
      credential_failure: v.optional(CredentialFailureSchema),
      credential_rollback_targets: v.optional(v.array(v.picklist(CREDENTIAL_FAILURE_TARGETS))),
    }),
  ),
  unwrapStrictObjectSchema(
    s.strictObject({
      type: v.literal("Retryable"),
      message: appErrorMessageSchema,
      kind: appErrorKindSchema,
      retry_after_seconds: v.optional(v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0)))),
    }),
  ),
  unwrapStrictObjectSchema(
    s.strictObject({ type: v.literal("Diagnostics"), message: appErrorMessageSchema, kind: appErrorKindSchema }),
  ),
]);

export type AppError = v.InferOutput<typeof AppErrorSchema>;
export type CredentialFailure = v.InferOutput<typeof CredentialFailureSchema>;

export function parseAppErrorOrNull(value: unknown): AppError | null {
  const result = v.safeParse(AppErrorSchema, value);
  return result.success ? result.output : null;
}
