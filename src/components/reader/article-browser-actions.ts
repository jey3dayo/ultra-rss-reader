import { Result } from "@praha/byethrow";
import { SHARE_COMMAND_TEXT_MAX_BYTES, SHARE_COMMAND_TEXT_MAX_CHARS } from "@/api/schemas/commands";
import { type AppError, addToReadingList, openInBrowser } from "@/api/tauri-commands";
import {
  type ArticleActionError,
  categorizeArticleActionError,
  normalizeArticleExternalBrowserUrl,
  toArticleActionError,
} from "@/lib/articles/article-actions";
import { copyTextToClipboard } from "@/lib/runtime/clipboard";
import { logRuntimeDiagnostic } from "@/lib/runtime/diagnostics";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastData } from "@/lib/ui/toast.types";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

export type ArticleStatusToast = (message: string | ToastData) => void;

export type ArticleToastActionParams = {
  showToast: ArticleStatusToast;
  successMessage: string;
};

type ArticleBrowserToastOperation<T> = () => Result.ResultAsync<T, AppError>;
type OpenExternalBrowserParams = {
  background: boolean;
  showToast: ArticleStatusToast;
  errorLabel: string;
};
type PendingExternalBrowserOpen = Promise<Result.Result<null, AppError>>;

const pendingExternalBrowserOpens = new Map<string, PendingExternalBrowserOpen>();

function logArticleActionFailure(errorLabel: string, error: ArticleActionError): void {
  logRuntimeDiagnostic("article-action", `${errorLabel}:`, error);
}

function resolveArticleBrowserFailure(errorLabel: string, showToast: ArticleStatusToast, error: unknown) {
  const actionError = toArticleActionError(error);
  logArticleActionFailure(errorLabel, actionError);
  showToast({ message: localizeUserVisibleAppErrorMessage(actionError), severity: "error" });
  return Result.fail(actionError);
}

function runToastOperation<T>(
  operation: ArticleBrowserToastOperation<T>,
  { showToast, successMessage }: ArticleToastActionParams,
  errorLabel: string,
) {
  return operation()
    .then((result) =>
      Result.pipe(
        result,
        Result.inspect(() => showToast(successMessage)),
        Result.inspectError((error) => {
          logArticleActionFailure(errorLabel, categorizeArticleActionError(error));
          showToast({ message: localizeUserVisibleAppErrorMessage(error), severity: "error" });
        }),
      ),
    )
    .catch((error: unknown) => resolveArticleBrowserFailure(errorLabel, showToast, error));
}

function runExternalBrowserOperation(
  operation: ArticleBrowserToastOperation<null>,
  { showToast, errorLabel }: Pick<OpenExternalBrowserParams, "showToast" | "errorLabel">,
): PendingExternalBrowserOpen {
  return operation()
    .then((result) =>
      Result.pipe(
        result,
        Result.inspectError((error) => {
          logArticleActionFailure(errorLabel, categorizeArticleActionError(error));
          showToast({ message: localizeUserVisibleAppErrorMessage(error), severity: "error" });
        }),
      ),
    )
    .catch((error: unknown) => resolveArticleBrowserFailure(errorLabel, showToast, error));
}

export function resolveExternalBrowserUrl(url: string): string | null {
  const normalizedUrlResult = normalizeArticleExternalBrowserUrl(url);
  return Result.isSuccess(normalizedUrlResult) ? Result.unwrap(normalizedUrlResult) : null;
}

export function openArticleInExternalBrowser(
  url: string,
  showToast: ArticleStatusToast = useUiStore.getState().showToast,
) {
  const bg = (usePreferencesStore.getState().prefs.open_links_background ?? "false") === "true";

  return openUrlInExternalBrowser(url, {
    background: bg,
    showToast,
    errorLabel: "Failed to open in browser",
  });
}

export function openUrlInExternalBrowser(
  url: string,
  { background, showToast, errorLabel }: OpenExternalBrowserParams,
) {
  const normalizedUrlResult = normalizeArticleExternalBrowserUrl(url);
  if (Result.isFailure(normalizedUrlResult)) {
    const actionError = Result.unwrapError(normalizedUrlResult);
    logArticleActionFailure(errorLabel, actionError);
    showToast({ message: localizeUserVisibleAppErrorMessage(actionError), severity: "error" });
    return Promise.resolve(Result.fail(actionError));
  }

  const normalizedUrl = Result.unwrap(normalizedUrlResult);
  const pendingKey = `${background ? "background" : "foreground"}:${normalizedUrl}`;
  const pendingOpen = pendingExternalBrowserOpens.get(pendingKey);
  if (pendingOpen) {
    return pendingOpen;
  }

  const openPromise = runExternalBrowserOperation(() => openInBrowser(normalizedUrl, background), {
    showToast,
    errorLabel,
  }).finally(() => {
    pendingExternalBrowserOpens.delete(pendingKey);
  });
  pendingExternalBrowserOpens.set(pendingKey, openPromise);
  return openPromise;
}

type CopyArticleLinkOptions = ArticleToastActionParams & {
  format?: "url" | "title" | "markdown";
  title?: string | null;
};

const clipboardGraphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const clipboardTextEncoder = new TextEncoder();
const MARKDOWN_TEXT_ESCAPE_PATTERN = /[\\[\]*_`~<>&]/g;
const MARKDOWN_DESTINATION_ESCAPE_PATTERN = /[\\()<>&]/g;
const LABEL_TRUNCATION_ELLIPSIS = "…";

function countTextGraphemes(value: string): number {
  return Array.from(clipboardGraphemeSegmenter.segment(value)).length;
}

function measureUtf8Bytes(value: string): number {
  return clipboardTextEncoder.encode(value).length;
}

function fitsClipboardLimits(value: string): boolean {
  return (
    countTextGraphemes(value) <= SHARE_COMMAND_TEXT_MAX_CHARS && measureUtf8Bytes(value) <= SHARE_COMMAND_TEXT_MAX_BYTES
  );
}

function escapeMarkdownText(value: string): string {
  return value.replaceAll(MARKDOWN_TEXT_ESCAPE_PATTERN, "\\$&");
}

function stripControlCharacters(value: string): string {
  let result = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x20 && (code < 0x7f || code > 0x9f)) {
      result += character;
    }
  }
  return result;
}

function sanitizeArticleLabel(title: string): string {
  return stripControlCharacters(title.replaceAll(/[\t\r\n]+/g, " ")).trim();
}

function truncateLabelToBudget(
  rawLabel: string,
  maxGraphemes: number,
  maxBytes: number,
  transform: (segment: string) => string,
): string | null {
  if (maxGraphemes <= 0 || maxBytes <= 0) {
    return null;
  }

  const withEllipsis = maxGraphemes >= 2 && maxBytes >= 4;
  const graphemeBudget = withEllipsis ? maxGraphemes - 1 : maxGraphemes;
  const byteBudget = withEllipsis ? maxBytes - 3 : maxBytes;

  let result = "";
  let usedGraphemes = 0;
  let usedBytes = 0;
  for (const { segment } of clipboardGraphemeSegmenter.segment(rawLabel)) {
    const transformed = transform(segment);
    const segmentGraphemes = countTextGraphemes(transformed);
    const segmentBytes = measureUtf8Bytes(transformed);
    if (usedGraphemes + segmentGraphemes > graphemeBudget || usedBytes + segmentBytes > byteBudget) {
      break;
    }
    result += transformed;
    usedGraphemes += segmentGraphemes;
    usedBytes += segmentBytes;
  }

  if (result.length === 0) {
    return null;
  }
  if (!withEllipsis) {
    return result;
  }
  const trimmed = result.trimEnd();
  return `${trimmed.length > 0 ? trimmed : result}${LABEL_TRUNCATION_ELLIPSIS}`;
}

function formatArticleLink(url: string, { format, title }: CopyArticleLinkOptions): string {
  const label = title ? sanitizeArticleLabel(title) : undefined;
  if (format === "title" && label) {
    const suffix = ` — ${url}`;
    const full = `${label}${suffix}`;
    if (fitsClipboardLimits(full)) {
      return full;
    }
    const truncated = truncateLabelToBudget(
      label,
      SHARE_COMMAND_TEXT_MAX_CHARS - countTextGraphemes(suffix),
      SHARE_COMMAND_TEXT_MAX_BYTES - measureUtf8Bytes(suffix),
      (segment) => segment,
    );
    return truncated ? `${truncated}${suffix}` : url;
  }
  if (format === "markdown") {
    const destination = url.replaceAll(MARKDOWN_DESTINATION_ESCAPE_PATTERN, "\\$&").replaceAll(" ", "%20");
    const rawText = label || url;
    const full = `[${escapeMarkdownText(rawText)}](${destination})`;
    if (fitsClipboardLimits(full)) {
      return full;
    }
    const fixed = `[](${destination})`;
    const truncated = truncateLabelToBudget(
      rawText,
      SHARE_COMMAND_TEXT_MAX_CHARS - countTextGraphemes(fixed),
      SHARE_COMMAND_TEXT_MAX_BYTES - measureUtf8Bytes(fixed),
      escapeMarkdownText,
    );
    return truncated ? `[${truncated}](${destination})` : url;
  }
  return url;
}

export function copyArticleLink(url: string, options: CopyArticleLinkOptions) {
  const { showToast, successMessage } = options;
  if (url.trim().length === 0) {
    return runToastOperation(
      () => copyTextToClipboard(url, { category: "article_link" }),
      { showToast, successMessage },
      "Copy failed",
    );
  }

  const normalizedUrlResult = normalizeArticleExternalBrowserUrl(url);
  if (Result.isFailure(normalizedUrlResult)) {
    const actionError = Result.unwrapError(normalizedUrlResult);
    logArticleActionFailure("Copy failed", actionError);
    showToast({ message: localizeUserVisibleAppErrorMessage(actionError), severity: "error" });
    return Promise.resolve(Result.fail(actionError));
  }

  const normalizedUrl = Result.unwrap(normalizedUrlResult);

  return runToastOperation(
    () =>
      copyTextToClipboard(formatArticleLink(normalizedUrl, options), {
        category: options.format && options.format !== "url" ? "plain_text" : "article_link",
      }),
    { showToast, successMessage },
    "Copy failed",
  );
}

export function addArticleToReadingList(url: string, { showToast, successMessage }: ArticleToastActionParams) {
  const normalizedUrlResult = normalizeArticleExternalBrowserUrl(url);
  if (Result.isFailure(normalizedUrlResult)) {
    const actionError = Result.unwrapError(normalizedUrlResult);
    logArticleActionFailure("Add to reading list failed", actionError);
    showToast({ message: localizeUserVisibleAppErrorMessage(actionError), severity: "error" });
    return Promise.resolve(Result.fail(actionError));
  }

  const normalizedUrl = Result.unwrap(normalizedUrlResult);

  return runToastOperation(
    () => addToReadingList(normalizedUrl),
    { showToast, successMessage },
    "Add to reading list failed",
  );
}
