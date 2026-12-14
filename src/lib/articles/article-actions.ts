import { Result } from "@praha/byethrow";
import { normalizeHttpCommandUrl } from "@/api/schemas/commands";
import type { AppError } from "@/api/tauri-commands";
import {
  ARTICLE_URL_CREDENTIALS_MESSAGE,
  classifyRuntimeActionErrorCategory,
  type RuntimeActionErrorCategory,
  toRuntimeActionError,
  UNSUPPORTED_HTTP_URL_MESSAGE,
} from "@/lib/ui-errors";

type ArticleActionErrorCategory = RuntimeActionErrorCategory;

export type ArticleActionError = AppError & {
  category: ArticleActionErrorCategory;
};

function toInvalidArticleUrlError(message = UNSUPPORTED_HTTP_URL_MESSAGE): ArticleActionError {
  return {
    type: "UserVisible",
    message,
    category: "invalid_url",
  };
}

export function normalizeArticleExternalBrowserUrl(url: string): Result.Result<string, ArticleActionError> {
  const normalizedUrl = normalizeHttpCommandUrl(url);
  if (!normalizedUrl) {
    return Result.fail(toInvalidArticleUrlError());
  }

  try {
    const parsedUrl = new URL(normalizedUrl);
    if (parsedUrl.username || parsedUrl.password) {
      return Result.fail(toInvalidArticleUrlError(ARTICLE_URL_CREDENTIALS_MESSAGE));
    }

    return Result.succeed(normalizedUrl);
  } catch {
    return Result.fail(toInvalidArticleUrlError());
  }
}

export function resolveArticleActionErrorCategory(error: unknown): ArticleActionErrorCategory {
  return classifyRuntimeActionErrorCategory(error);
}

export function categorizeArticleActionError(error: AppError): ArticleActionError {
  return toRuntimeActionError(error);
}

export function toArticleActionError(error: unknown): ArticleActionError {
  return toRuntimeActionError(error);
}
