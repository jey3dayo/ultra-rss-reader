import type { AppError } from "@/api/schemas/error";

export type SchemaParseErrorSurface = "user-facing" | "diagnostics";

export const RESPONSE_VALIDATION_MESSAGE = "Response validation failed. See diagnostics for details.";
export const UNSUPPORTED_HTTP_URL_MESSAGE = "Only http:// and https:// URLs are supported";
export const PRIVATE_OR_LOOPBACK_URL_MESSAGE = "Requests to private/loopback addresses are not allowed";
export const EMBEDDED_CREDENTIALS_URL_MESSAGE = "URLs with embedded credentials are not allowed";
export const MISSING_HOST_URL_MESSAGE = "URLs must include a host";
export const ARTICLE_URL_CREDENTIALS_MESSAGE = "Article URLs must not include credentials";
export const INVALID_CLIPBOARD_TEXT_MESSAGE = "Invalid clipboard text";

export const validationKind = Symbol("validationKind");
export type UrlValidationKind = "unsupported_http_url" | "private_or_loopback_url" | "embedded_credentials_url";
export type ValidationKind =
  UrlValidationKind | "article_url_credentials" | "invalid_clipboard_text" | "response_validation";

type SchemaParseAppError = Extract<AppError, { type: "UserVisible" | "Diagnostics" }> & {
  [validationKind]?: ValidationKind;
};

export function classifySchemaParseErrorSurface(boundary: "args" | "response"): SchemaParseErrorSurface {
  return boundary === "args" ? "user-facing" : "diagnostics";
}

export function createSchemaParseAppError(
  boundary: "args" | "response",
  detail: string,
  urlKind?: UrlValidationKind,
): SchemaParseAppError {
  const surface = classifySchemaParseErrorSurface(boundary);

  if (surface === "diagnostics") {
    return {
      type: "Diagnostics",
      message: RESPONSE_VALIDATION_MESSAGE,
      [validationKind]: "response_validation",
    };
  }

  return {
    type: "UserVisible",
    message: `Command validation failed: ${detail}`,
    ...(urlKind && { [validationKind]: urlKind }),
  };
}

export class AppErrorClassificationError extends Error {
  readonly type: AppError["type"];

  constructor(error: AppError) {
    super(error.message);
    this.name = "AppErrorClassificationError";
    this.type = error.type;
  }
}

export type QueryTransientFailureUx = "manual-retry" | "diagnostics" | "none";
export type AppRecoveryCategory = "auth" | "network" | "permission" | "schema" | "storage" | "unknown";
export type AppErrorRecoveryAction =
  "contact-support" | "open-log-dir" | "open-settings" | "reset-local-state" | "restore-backup" | "retry";
export type RuntimeActionErrorCategory =
  "runtime_unavailable" | "permission_denied" | "invalid_text" | "invalid_url" | "unknown";

type RuntimeActionErrorClassifierOptions = {
  validationCategory?: Extract<RuntimeActionErrorCategory, "invalid_text" | "invalid_url">;
};

const TRANSIENT_USER_VISIBLE_PATTERNS = [
  /\bdatabase (?:is )?busy\b/i,
  /\bdatabase (?:is )?locked\b/i,
  /\bruntime unavailable\b/i,
  /\btemporar(?:y|ily)\b/i,
];

const COARSE_ERROR_KINDS = new Set<NonNullable<AppError["kind"]>>([
  "keychain",
  "auth",
  "validation",
  "persistence",
  "parse",
]);

const APP_ERROR_RECOVERY_ACTIONS = {
  auth: ["open-settings"],
  network: ["retry", "open-settings"],
  permission: ["open-settings", "open-log-dir"],
  schema: ["open-log-dir", "contact-support"],
  storage: ["open-log-dir", "restore-backup"],
  unknown: ["retry", "open-log-dir", "contact-support"],
} as const satisfies Record<AppRecoveryCategory, readonly AppErrorRecoveryAction[]>;

export function classifyQueryTransientFailureUx(error: AppError): QueryTransientFailureUx {
  if (error.type === "Retryable") {
    return "manual-retry";
  }
  if (error.type === "Diagnostics") {
    return "diagnostics";
  }
  if (error.kind !== undefined && !COARSE_ERROR_KINDS.has(error.kind)) {
    return error.kind === "database_locked" ? "manual-retry" : "none";
  }
  if (TRANSIENT_USER_VISIBLE_PATTERNS.some((pattern) => pattern.test(error.message))) {
    return "manual-retry";
  }
  return "none";
}

export function classifyAppRecoveryCategory(error: AppError): AppRecoveryCategory {
  if (error.type === "Diagnostics") {
    return "schema";
  }
  if (error.type === "Retryable") {
    return "network";
  }
  if (error.kind === "auth") {
    return "auth";
  }
  if (error.kind === "database_permission_denied") {
    return "permission";
  }
  if (error.kind === "database_corrupt") {
    return "storage";
  }
  if (error.kind !== undefined && !COARSE_ERROR_KINDS.has(error.kind)) {
    return "unknown";
  }

  const normalized = error.message.toLowerCase();
  if (
    normalized.includes("permission denied") ||
    normalized.includes("access denied") ||
    normalized.includes("not allowed") ||
    normalized.includes("read-only database") ||
    normalized.includes("readonly database")
  ) {
    return "permission";
  }
  if (
    normalized.includes("unauthorized") ||
    normalized.includes("forbidden") ||
    normalized.includes("invalid credentials") ||
    normalized.includes("authentication") ||
    normalized.includes("auth failed")
  ) {
    return "auth";
  }
  if (
    normalized.includes("network") ||
    normalized.includes("offline") ||
    normalized.includes("timeout") ||
    normalized.includes("dns") ||
    normalized.includes("connection refused")
  ) {
    return "network";
  }
  if (
    normalized.includes("corrupt") ||
    normalized.includes("malformed") ||
    normalized.includes("not a database") ||
    normalized.includes("database disk image is malformed") ||
    normalized.includes("dev store exceeds maximum size")
  ) {
    return "storage";
  }

  return "unknown";
}

export function isDevCredentialStoreRecoveryError(error: AppError): boolean {
  return error.type !== "Diagnostics" && error.message.toLowerCase().includes("dev store exceeds maximum size");
}

export function getAppRecoveryActionsForCategory(category: AppRecoveryCategory): readonly AppErrorRecoveryAction[] {
  return APP_ERROR_RECOVERY_ACTIONS[category];
}

type RuntimeActionError = AppError & { category: RuntimeActionErrorCategory };

function isRuntimeActionErrorCategory(value: unknown): value is RuntimeActionErrorCategory {
  return (
    value === "runtime_unavailable" ||
    value === "permission_denied" ||
    value === "invalid_text" ||
    value === "invalid_url" ||
    value === "unknown"
  );
}

function isCategorizedActionError(error: AppError): error is RuntimeActionError {
  return "category" in error && isRuntimeActionErrorCategory(error.category);
}

function isAppError(error: unknown): error is AppError {
  if (!error || typeof error !== "object" || !("type" in error) || !("message" in error)) {
    return false;
  }

  return (
    typeof error.message === "string" &&
    (error.type === "UserVisible" || error.type === "Retryable" || error.type === "Diagnostics")
  );
}

function runtimeActionMessage(error: unknown): string {
  return typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);
}

export function toRuntimeActionError(error: unknown): RuntimeActionError {
  if (isAppError(error)) {
    if (isCategorizedActionError(error)) return error;
    return { ...error, message: error.message, category: classifyRuntimeActionErrorCategory(error) };
  }

  return {
    type: "UserVisible",
    message: runtimeActionMessage(error),
    category: classifyRuntimeActionErrorCategory(error),
  };
}

function hasRuntimeActionErrorToken(message: string, token: string): boolean {
  return message.split(/[^a-z0-9]+/).includes(token);
}

type ValidationFallbackCategory = Extract<RuntimeActionErrorCategory, "invalid_text" | "invalid_url">;

const RUNTIME_ACTION_MESSAGE_PHRASES = {
  permission_denied: ["permission", "denied", "not allowed", "insecure context", "secure context"],
  runtime_unavailable: ["unavailable", "not available", "plugin", "unknown command"],
  invalid_url: ["invalid url", "invalid uri", "only http:// and https:// urls"],
} as const satisfies Record<"permission_denied" | "runtime_unavailable" | "invalid_url", readonly string[]>;

function includesAnyPhrase(message: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => message.includes(phrase));
}

function classifyRuntimeValidationKind(
  error: object,
  validationCategory: ValidationFallbackCategory,
): RuntimeActionErrorCategory | undefined {
  if (!(validationKind in error)) return undefined;
  switch (error[validationKind]) {
    case "unsupported_http_url":
    case "private_or_loopback_url":
    case "embedded_credentials_url":
    case "article_url_credentials":
      return "invalid_url";
    case "invalid_clipboard_text":
      return "invalid_text";
    case "response_validation":
      return validationCategory;
    default:
      return undefined;
  }
}

function classifyRuntimeErrorName(error: object): RuntimeActionErrorCategory | undefined {
  if (!("name" in error)) return undefined;
  switch (error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "permission_denied";
    case "NotSupportedError":
      return "runtime_unavailable";
    default:
      return undefined;
  }
}

function classifyAppErrorKind(
  error: AppError,
  validationCategory: ValidationFallbackCategory,
): RuntimeActionErrorCategory | undefined {
  if (error.kind === "invalid_clipboard_text") return validationCategory;
  if (error.kind === "invalid_reading_list_url") return "invalid_url";
  return undefined;
}

function classifyRuntimeActionMessage(
  normalized: string,
  validationCategory: ValidationFallbackCategory,
): RuntimeActionErrorCategory {
  if (includesAnyPhrase(normalized, RUNTIME_ACTION_MESSAGE_PHRASES.permission_denied)) {
    return "permission_denied";
  }
  if (includesAnyPhrase(normalized, RUNTIME_ACTION_MESSAGE_PHRASES.runtime_unavailable)) {
    return "runtime_unavailable";
  }
  if (includesAnyPhrase(normalized, RUNTIME_ACTION_MESSAGE_PHRASES.invalid_url)) {
    return "invalid_url";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("validation") ||
    hasRuntimeActionErrorToken(normalized, "text")
  ) {
    return validationCategory;
  }
  return "unknown";
}

export function classifyRuntimeActionErrorCategory(
  error: unknown,
  { validationCategory = "invalid_text" }: RuntimeActionErrorClassifierOptions = {},
): RuntimeActionErrorCategory {
  if (typeof error === "object" && error !== null) {
    if ("category" in error && isRuntimeActionErrorCategory(error.category)) return error.category;
    const validationCategoryResult = classifyRuntimeValidationKind(error, validationCategory);
    if (validationCategoryResult !== undefined) return validationCategoryResult;
    const nameCategoryResult = classifyRuntimeErrorName(error);
    if (nameCategoryResult !== undefined) return nameCategoryResult;
  }
  if (isAppError(error)) {
    const kindCategoryResult = classifyAppErrorKind(error, validationCategory);
    if (kindCategoryResult !== undefined) return kindCategoryResult;
  }
  return classifyRuntimeActionMessage(runtimeActionMessage(error).toLowerCase(), validationCategory);
}
