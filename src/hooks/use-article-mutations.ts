// Article read/star/view-history mutation hooks.
import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AppError } from "@/api/schemas/error";
import {
  clearArticleViewHistory,
  markAccountRead,
  markAccountStarredRead,
  markArticleRead,
  markFeedRead,
  markFeedTagRead,
  markFolderRead,
  markOldUnreadRead,
  recordArticleView,
  toggleArticleStar,
  unstarAccountArticles,
} from "@/api/tauri-commands";
import {
  classifyAppErrorForReadDiagnostics,
  READ_STATE_PENDING_SLOW_THRESHOLD_MS,
  recordAutoMarkPendingSlow,
  recordAutoMarkSettled,
} from "@/components/reader/hooks/article/read-state-diagnostics";
import {
  clearArticleQueryData,
  createInfiniteArticleQueryData,
  getRecentArticleQueryKeysForAccount,
  isAccountKnownDeleted,
  patchCachedArticleReadState,
  patchCachedArticleStarState,
  patchCachedArticlesMarkedRead,
  shouldInvalidateAfterRecordArticleView,
} from "@/hooks/article-cache-projection";
import { createMutation } from "@/hooks/create-mutation";
import { shouldRetainBulkMarkedRead } from "@/lib/articles/article-read-projection";
import i18n from "@/lib/i18n";
import {
  invalidateArticleMutationQueries,
  invalidateQueryKeysLogOnly,
  invalidateSingleArticleMutationQueries,
} from "@/lib/query/query-invalidation";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import { clearReadingPosition } from "@/lib/reader/reading-position-storage";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";
import type {
  ClearArticleViewHistoryContext,
  MarkOldUnreadReadMutationInput,
  RecordArticleViewMutationInput,
  SetReadMutationInput,
  ToggleStarMutationInput,
} from "./article-mutation-requests";
import {
  normalizeManualArticleQueryId,
  readRequestStatesByArticleId,
  registerArticleMutationRequest,
  settleArticleMutationRequest,
  starRequestStatesByArticleId,
} from "./article-mutation-requests";

function runSetReadMutation({ id, read, diagnostics }: SetReadMutationInput) {
  if (!diagnostics) {
    return markArticleRead(id, read).then(Result.unwrap());
  }

  const { requestId, generation, isStaleOwner } = diagnostics;
  const startedAt = Date.now();
  let settled = false;
  const pendingSlowTimer = setTimeout(() => {
    if (!settled) {
      recordAutoMarkPendingSlow(requestId, generation, Date.now() - startedAt);
    }
  }, READ_STATE_PENDING_SLOW_THRESHOLD_MS);

  return markArticleRead(id, read, { requestId, source: "auto" }).then((result) => {
    settled = true;
    clearTimeout(pendingSlowTimer);
    const durationMs = Date.now() - startedAt;
    const staleOwner = isStaleOwner();
    if (Result.isSuccess(result)) {
      recordAutoMarkSettled(requestId, generation, "success", durationMs, undefined, staleOwner);
    } else {
      recordAutoMarkSettled(
        requestId,
        generation,
        "failure",
        durationMs,
        classifyAppErrorForReadDiagnostics(result.error),
        staleOwner,
      );
    }
    return Result.unwrap()(result);
  });
}

export function useSetRead() {
  const qc = useQueryClient();
  const [instanceId] = useState(() => Symbol("useSetRead"));
  const nextRequestIdRef = useRef(0);

  return useMutation({
    mutationFn: runSetReadMutation,
    onMutate: (variables) => {
      const requestId = nextRequestIdRef.current + 1;
      nextRequestIdRef.current = requestId;
      const requestToken = registerArticleMutationRequest(
        readRequestStatesByArticleId,
        variables.id,
        instanceId,
        requestId,
        variables,
      );
      return { requestToken };
    },
    onSuccess: (_data, variables, context) => {
      const settled = settleArticleMutationRequest(
        readRequestStatesByArticleId,
        variables.id,
        context.requestToken,
        "success",
      );
      if (settled === null) {
        return;
      }

      const hasCurrentDetail = patchCachedArticleReadState(qc, variables.id, settled.variables.read);
      if (settled.isConcurrent) {
        invalidateArticleMutationQueries(qc, "article-read");
      } else {
        invalidateSingleArticleMutationQueries(qc, "article-read", variables.id, hasCurrentDetail);
      }
    },
    onError: (_error, variables, context) => {
      if (!context) {
        return;
      }

      const settled = settleArticleMutationRequest(
        readRequestStatesByArticleId,
        variables.id,
        context.requestToken,
        "failure",
      );
      if (settled === null) {
        return;
      }

      patchCachedArticleReadState(qc, variables.id, settled.variables.read);
      invalidateArticleMutationQueries(qc, "article-read");
    },
  });
}

function guardBulkRead<TArgs, TData>(action: (args: TArgs) => Result.ResultAsync<TData, AppError>) {
  return (args: TArgs) =>
    hasFeedTagFilter(useUiStore.getState().selection)
      ? Promise.resolve(
          Result.fail({ message: i18n.t("reader:feed_tags.bulk_disabled"), type: "UserVisible" as const }),
        )
      : action(args);
}

export const useMarkAccountRead = createMutation(guardBulkRead(markAccountRead), (qc) =>
  invalidateArticleMutationQueries(qc, "article-read"),
);

export const useMarkAccountStarredRead = createMutation(guardBulkRead(markAccountStarredRead), (qc) =>
  invalidateArticleMutationQueries(qc, "article-read"),
);

export const useMarkOldUnreadRead = createMutation(
  guardBulkRead(({ scopeKind, targetId, olderThanDays }: MarkOldUnreadReadMutationInput) =>
    markOldUnreadRead(scopeKind, targetId, olderThanDays),
  ),
  (qc) => invalidateArticleMutationQueries(qc, "article-read"),
);

export const useUnstarAccountArticles = createMutation(guardBulkRead(unstarAccountArticles), (qc) =>
  invalidateArticleMutationQueries(qc, "article-star"),
);

export function useRecordArticleView() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: ({ accountId, articleId }: RecordArticleViewMutationInput) => {
      const normalizedAccountId = normalizeManualArticleQueryId(accountId);
      const normalizedArticleId = normalizeManualArticleQueryId(articleId);

      if (!normalizedAccountId || !normalizedArticleId) {
        return Promise.resolve(null);
      }

      return recordArticleView(normalizedAccountId, normalizedArticleId).then((result) => Result.unwrap(result));
    },
    onSuccess: (_data, variables) => {
      const normalizedAccountId = normalizeManualArticleQueryId(variables.accountId);
      const normalizedArticleId = normalizeManualArticleQueryId(variables.articleId);

      if (
        !normalizedAccountId ||
        !normalizedArticleId ||
        !shouldInvalidateAfterRecordArticleView(qc, normalizedAccountId)
      ) {
        return;
      }

      invalidateArticleMutationQueries(qc, "article-view-recorded");
    },
  });
}

export function useClearArticleViewHistory() {
  const { t } = useTranslation("reader");
  const qc = useQueryClient();
  const showToast = useUiStore((state) => state.showToast);

  return useMutation<number, Error, string, ClearArticleViewHistoryContext>({
    mutationFn: (accountId: string) => {
      const normalizedAccountId = normalizeManualArticleQueryId(accountId);

      if (!normalizedAccountId || isAccountKnownDeleted(qc, normalizedAccountId)) {
        return Promise.resolve(0);
      }

      return clearArticleViewHistory(normalizedAccountId).then((result) => Result.unwrap(result));
    },
    onMutate: async (accountId) => {
      const normalizedAccountId = normalizeManualArticleQueryId(accountId);
      if (!normalizedAccountId) {
        return { previousRecentArticleQueries: [] };
      }

      const recentArticleQueryKeys = getRecentArticleQueryKeysForAccount(normalizedAccountId);
      await Promise.all(recentArticleQueryKeys.map((queryKey) => qc.cancelQueries({ queryKey })));
      const previousRecentArticleQueries = recentArticleQueryKeys.map((queryKey) => ({
        queryKey,
        previousData: qc.getQueryData(queryKey),
        optimisticData: undefined,
      }));
      for (const recentArticleQuery of previousRecentArticleQueries) {
        const optimisticData =
          clearArticleQueryData(recentArticleQuery.previousData) ?? createInfiniteArticleQueryData();
        qc.setQueryData(recentArticleQuery.queryKey, optimisticData);
        recentArticleQuery.optimisticData = qc.getQueryData(recentArticleQuery.queryKey);
      }

      return { previousRecentArticleQueries };
    },
    onSuccess: (_data, accountId) => {
      const normalizedAccountId = normalizeManualArticleQueryId(accountId);
      if (!normalizedAccountId || isAccountKnownDeleted(qc, normalizedAccountId)) {
        return;
      }

      clearReadingPosition(normalizedAccountId);
      invalidateQueryKeysLogOnly(qc, getRecentArticleQueryKeysForAccount(normalizedAccountId), {
        actionOwner: "article-mutation",
      });
    },
    onError: (error, _accountId, context) => {
      for (const { queryKey, previousData, optimisticData } of context?.previousRecentArticleQueries ?? []) {
        if (qc.getQueryData(queryKey) === optimisticData) {
          qc.setQueryData(queryKey, previousData);
        }
      }
      showToast({
        message: t("clear_recent_history_failed", { message: localizeUserVisibleAppErrorMessage(error.message) }),
        severity: "error",
      });
    },
  });
}

function patchMarkedArticlesReadAndInvalidate(
  qc: QueryClient,
  markedArticleIds: readonly string[],
  retainDespiteTagFilter = false,
) {
  // Bulk mark-read retention policy contract: see article-read-projection.ts.
  // The tag scope itself is the filter, so tag-scoped mark-read retains even
  // when the current selection carries a feed-tag filter.
  const { viewMode, retainArticles } = useUiStore.getState();
  if (
    (retainDespiteTagFilter || !hasFeedTagFilter(useUiStore.getState().selection)) &&
    shouldRetainBulkMarkedRead(viewMode)
  ) {
    retainArticles(markedArticleIds);
  }

  // Patch cached lists synchronously so unread dots clear even when the
  // background refetch is slow or fails; invalidation stays the durable sync path.
  patchCachedArticlesMarkedRead(qc, new Set(markedArticleIds));
  invalidateArticleMutationQueries(qc, "article-read");
}

export const useMarkFeedRead = createMutation(guardBulkRead(markFeedRead), (qc, _feedId, markedArticleIds) =>
  patchMarkedArticlesReadAndInvalidate(qc, markedArticleIds),
);

export const useMarkFolderRead = createMutation(guardBulkRead(markFolderRead), (qc, _folderId, markedArticleIds) =>
  patchMarkedArticlesReadAndInvalidate(qc, markedArticleIds),
);

// Unguarded: the tag scope itself is the filter, so a tag-filtered
// selection must not block marking that tag's articles read. Unlike the
// feed/folder bulk marks, failures surface as a localized error toast
// instead of being silently dropped.
export function useMarkFeedTagRead() {
  const { t } = useTranslation("reader");
  const qc = useQueryClient();
  const showToast = useUiStore((state) => state.showToast);

  return useMutation<readonly string[], Error, { accountId: string; tagId: string }>({
    mutationFn: ({ accountId, tagId }) => markFeedTagRead(accountId, tagId).then((result) => Result.unwrap(result)),
    onSuccess: (markedArticleIds) => patchMarkedArticlesReadAndInvalidate(qc, markedArticleIds, true),
    onError: (error) => {
      showToast({
        message: t("failed_to_mark_feed_tag_read", {
          message: localizeUserVisibleAppErrorMessage(error.message),
        }),
        severity: "error",
        // Context-menu trigger, so a 4s auto-dismiss toast could be missed.
        persistent: true,
      });
    },
  });
}
export function useToggleStar() {
  const qc = useQueryClient();
  const [instanceId] = useState(() => Symbol("useToggleStar"));
  const nextRequestIdRef = useRef(0);

  return useMutation({
    mutationFn: ({ id, starred }: ToggleStarMutationInput) => toggleArticleStar(id, starred).then(Result.unwrap()),
    onMutate: (variables) => {
      const requestId = nextRequestIdRef.current + 1;
      nextRequestIdRef.current = requestId;
      const requestToken = registerArticleMutationRequest(
        starRequestStatesByArticleId,
        variables.id,
        instanceId,
        requestId,
        variables,
      );
      return { requestToken };
    },
    onSuccess: (_data, variables, context) => {
      const settled = settleArticleMutationRequest(
        starRequestStatesByArticleId,
        variables.id,
        context.requestToken,
        "success",
      );
      if (settled === null) {
        return;
      }

      const hasCurrentDetail = patchCachedArticleStarState(qc, variables.id, settled.variables.starred);
      if (settled.isConcurrent) {
        invalidateArticleMutationQueries(qc, "article-star");
      } else {
        invalidateSingleArticleMutationQueries(qc, "article-star", variables.id, hasCurrentDetail);
      }
    },
    onError: (_error, variables, context) => {
      if (!context) {
        return;
      }

      const settled = settleArticleMutationRequest(
        starRequestStatesByArticleId,
        variables.id,
        context.requestToken,
        "failure",
      );
      if (settled === null) {
        return;
      }

      patchCachedArticleStarState(qc, variables.id, settled.variables.starred);
      invalidateArticleMutationQueries(qc, "article-star");
    },
  });
}
