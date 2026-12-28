import { Result } from "@praha/byethrow";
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

function formatArticleLink(url: string, { format, title }: CopyArticleLinkOptions): string {
  const label = title?.trim().replaceAll(/[\t\r\n]+/g, " ");
  if (format === "title" && label) return `${label} — ${url}`;
  if (format === "markdown") {
    const text = (label || url).replaceAll(/[\\[\]*_`~<>&]/g, "\\$&");
    const destination = url.replaceAll(/[\\()<>&]/g, "\\$&").replaceAll(" ", "%20");
    return `[${text}](${destination})`;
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
