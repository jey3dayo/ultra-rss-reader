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

// Mirrors the native approximate_grapheme_count in share_commands.rs so labels the
// webview measures as short enough are not rejected by the Tauri clipboard command.
function isNativeGraphemeExtendLike(codePoint: number): boolean {
  return (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0x1ab0 && codePoint <= 0x1aff) ||
    (codePoint >= 0x1dc0 && codePoint <= 0x1dff) ||
    (codePoint >= 0x20d0 && codePoint <= 0x20ff) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0xfe20 && codePoint <= 0xfe2f) ||
    (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff)
  );
}

function countNativeApproximateGraphemes(value: string): number {
  let count = 0;
  let joinsNext = false;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint === 0x200d) {
      joinsNext = count > 0;
      continue;
    }
    if (joinsNext || isNativeGraphemeExtendLike(codePoint)) {
      joinsNext = false;
      continue;
    }
    joinsNext = false;
    count += 1;
  }
  return count;
}

function measureUtf8Bytes(value: string): number {
  return clipboardTextEncoder.encode(value).length;
}

function fitsClipboardLimits(value: string): boolean {
  return (
    countTextGraphemes(value) <= SHARE_COMMAND_TEXT_MAX_CHARS &&
    countNativeApproximateGraphemes(value) <= SHARE_COMMAND_TEXT_MAX_CHARS &&
    measureUtf8Bytes(value) <= SHARE_COMMAND_TEXT_MAX_BYTES
  );
}

function fitsLabelBudget(value: string, maxGraphemes: number, maxBytes: number): boolean {
  return (
    countTextGraphemes(value) <= maxGraphemes &&
    countNativeApproximateGraphemes(value) <= maxGraphemes &&
    measureUtf8Bytes(value) <= maxBytes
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

function collectWithinBudget(
  rawLabel: string,
  maxGraphemes: number,
  maxBytes: number,
  transform: (segment: string) => string,
): string | null {
  if (maxGraphemes <= 0 || maxBytes <= 0) {
    return null;
  }

  let result = "";
  for (const { segment } of clipboardGraphemeSegmenter.segment(rawLabel)) {
    const candidate = `${result}${transform(segment)}`;
    if (!fitsLabelBudget(candidate, maxGraphemes, maxBytes)) {
      break;
    }
    result = candidate;
  }
  return result.length > 0 ? result : null;
}

function truncateLabelToBudget(
  rawLabel: string,
  maxGraphemes: number,
  maxBytes: number,
  transform: (segment: string) => string,
): string | null {
  if (maxGraphemes >= 2 && maxBytes >= 4) {
    const body = collectWithinBudget(rawLabel, maxGraphemes - 1, maxBytes - 3, transform);
    if (body !== null) {
      const trimmed = body.trimEnd();
      return `${trimmed.length > 0 ? trimmed : body}${LABEL_TRUNCATION_ELLIPSIS}`;
    }
  }
  return collectWithinBudget(rawLabel, maxGraphemes, maxBytes, transform);
}

function remainingLabelBudget(fixed: string): { maxGraphemes: number; maxBytes: number } {
  const fixedGraphemes = Math.max(countTextGraphemes(fixed), countNativeApproximateGraphemes(fixed));
  return {
    maxGraphemes: SHARE_COMMAND_TEXT_MAX_CHARS - fixedGraphemes,
    maxBytes: SHARE_COMMAND_TEXT_MAX_BYTES - measureUtf8Bytes(fixed),
  };
}

function formatArticleLink(url: string, { format, title }: CopyArticleLinkOptions): string {
  const label = title ? sanitizeArticleLabel(title) : undefined;
  if (format === "title" && label) {
    const suffix = ` — ${url}`;
    const full = `${label}${suffix}`;
    if (fitsClipboardLimits(full)) {
      return full;
    }
    const budget = remainingLabelBudget(suffix);
    const truncated = truncateLabelToBudget(label, budget.maxGraphemes, budget.maxBytes, (segment) => segment);
    return truncated ? `${truncated}${suffix}` : url;
  }
  if (format === "markdown") {
    const destination = url.replaceAll(MARKDOWN_DESTINATION_ESCAPE_PATTERN, "\\$&").replaceAll(" ", "%20");
    const rawText = label || url;
    const full = `[${escapeMarkdownText(rawText)}](${destination})`;
    if (fitsClipboardLimits(full)) {
      return full;
    }
    const budget = remainingLabelBudget(`[](${destination})`);
    const truncated = truncateLabelToBudget(rawText, budget.maxGraphemes, budget.maxBytes, escapeMarkdownText);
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
