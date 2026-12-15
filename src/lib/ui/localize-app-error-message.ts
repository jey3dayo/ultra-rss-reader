import type { AppError } from "@/api/schemas/error";
import i18n from "@/lib/i18n";
import {
  ARTICLE_URL_CREDENTIALS_MESSAGE,
  EMBEDDED_CREDENTIALS_URL_MESSAGE,
  INVALID_CLIPBOARD_TEXT_MESSAGE,
  MISSING_HOST_URL_MESSAGE,
  PRIVATE_OR_LOOPBACK_URL_MESSAGE,
  RESPONSE_VALIDATION_MESSAGE,
  UNSUPPORTED_HTTP_URL_MESSAGE,
  type ValidationKind,
  validationKind,
} from "@/lib/ui-errors";

const DATABASE_MAINTENANCE_BUSY_MESSAGE =
  "Database maintenance is unavailable while syncing. Try again after sync completes.";
const API_HTML_AUTH_ERROR_MESSAGE =
  "Auth error: The API returned an HTML page. Check the server URL and any access gateway settings.";

const validationLocalizers = {
  unsupported_http_url: () => i18n.t("errors.unsupported_http_url"),
  private_or_loopback_url: () => i18n.t("errors.private_or_loopback_url"),
  embedded_credentials_url: () => i18n.t("errors.embedded_credentials_url"),
  article_url_credentials: () => i18n.t("errors.article_url_credentials"),
  invalid_clipboard_text: () => i18n.t("errors.invalid_clipboard_text"),
  response_validation: () => i18n.t("errors.response_validation"),
} satisfies Record<ValidationKind, () => string>;

const LOCALIZED_MESSAGE_BY_ENGLISH: ReadonlyMap<string, () => string> = new Map([
  [DATABASE_MAINTENANCE_BUSY_MESSAGE, () => i18n.t("errors.database_maintenance_busy")],
  [API_HTML_AUTH_ERROR_MESSAGE, () => i18n.t("errors.api_html_auth")],
  [UNSUPPORTED_HTTP_URL_MESSAGE, validationLocalizers.unsupported_http_url],
  [PRIVATE_OR_LOOPBACK_URL_MESSAGE, validationLocalizers.private_or_loopback_url],
  [EMBEDDED_CREDENTIALS_URL_MESSAGE, validationLocalizers.embedded_credentials_url],
  [MISSING_HOST_URL_MESSAGE, () => i18n.t("errors.missing_host_url")],
  [ARTICLE_URL_CREDENTIALS_MESSAGE, validationLocalizers.article_url_credentials],
  [INVALID_CLIPBOARD_TEXT_MESSAGE, validationLocalizers.invalid_clipboard_text],
  [RESPONSE_VALIDATION_MESSAGE, validationLocalizers.response_validation],
]);

function resolveLocalizer(message: string): (() => string) | undefined {
  const direct = LOCALIZED_MESSAGE_BY_ENGLISH.get(message);
  if (direct) {
    return direct;
  }
  // Args-schema failures arrive wrapped as "Command validation failed: <path>: <message>".
  for (const [english, localize] of LOCALIZED_MESSAGE_BY_ENGLISH) {
    if (message.endsWith(`: ${english}`)) {
      return localize;
    }
  }
  return undefined;
}

type LocalizableError = Pick<AppError, "kind" | "message"> & { [validationKind]?: string };

const validationByKind: ReadonlyMap<string, () => string> = new Map(Object.entries(validationLocalizers));

export function localizeUserVisibleAppErrorMessage(error: string | LocalizableError): string {
  if (typeof error !== "string" && error.kind !== undefined) {
    switch (error.kind) {
      case "database_maintenance_busy":
        return i18n.t("errors.database_maintenance_busy");
      case "invalid_clipboard_text":
        return i18n.t("errors.invalid_clipboard_text");
      default:
        return error.message;
    }
  }
  const kind = typeof error === "string" ? undefined : error[validationKind];
  const localize = kind && validationByKind.get(kind);
  if (localize) return localize();
  const message = typeof error === "string" ? error : error.message;
  return resolveLocalizer(message)?.() ?? message;
}

export function isLocalizableUserVisibleAppErrorMessage(message: string): boolean {
  return resolveLocalizer(message) !== undefined;
}

export function isDatabaseMaintenanceBusyError({ kind, message }: Pick<AppError, "kind" | "message">): boolean {
  return kind === undefined ? message === DATABASE_MAINTENANCE_BUSY_MESSAGE : kind === "database_maintenance_busy";
}
