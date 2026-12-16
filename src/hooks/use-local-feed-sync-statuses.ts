import { Result } from "@praha/byethrow";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { SyncResultDto } from "@/api/schemas";
import { getLocalFeedSyncStatuses, type LocalFeedSyncStatusDto, syncFeed } from "@/api/tauri-commands";
import { useAccountSyncStatus } from "@/hooks/use-account-sync-status";
import { useAccounts } from "@/hooks/use-accounts";
import { getCurrentTimeMs, getDateInputTimeMs } from "@/lib/datetime";
import { invalidateFeedRetryQueries, queryKeys } from "@/lib/query/query-invalidation";
import { summarizeSyncResult } from "@/lib/sync/sync-result-feedback";
import { useUiStore } from "@/stores/ui-store";

export const localFeedSyncStatusesQueryKey = (accountId: string | null) =>
  queryKeys.localFeedSyncStatuses.byAccount(accountId);

export function localFeedSyncStatusesQueryOptions(accountId: string | null, isLocalAccount: boolean) {
  return queryOptions({
    queryKey: localFeedSyncStatusesQueryKey(isLocalAccount ? accountId : null),
    queryFn: async () => {
      if (!accountId || !isLocalAccount) {
        throw new Error("Local feed sync statuses require a local account.");
      }
      return Result.unwrap(await getLocalFeedSyncStatuses(accountId));
    },
    enabled: Boolean(accountId && isLocalAccount),
  });
}

type PendingFeedRetry = { accountId: string; feedId: string };
type FeedRetryAttempt = PendingFeedRetry & {
  attempt: number;
  startedAtMs: number;
  previousDiagnosticId: string | null;
};

type FeedRetryVariables = FeedRetryAttempt & { isFreshRssAccount: boolean };

type FeedRetryResultKind = "succeeded" | "busy" | "incomplete" | "credential" | "failed" | "refresh-failed";
export type FeedRetryOutcomeKind = FeedRetryResultKind | "incomplete-current";
export type FeedRetryOutcomeFor = (
  feedId: string,
  displayedFailure?: LocalFeedSyncStatusDto | null,
) => FeedRetryOutcomeKind | null;

// settledAttemptAt is undefined until the post-retry status refresh settles, then pins the outcome to the status it explains.
type FeedRetryOutcome = FeedRetryAttempt & {
  kind: FeedRetryResultKind;
  completedAtMs: number;
  settledAttemptAt?: string | null;
  currentFailureDiagnosticId?: string;
};

function getPendingFeedRetryKey({ accountId, feedId }: PendingFeedRetry): string {
  return JSON.stringify([accountId, feedId]);
}

// Retry state lives at module scope so it survives hook remounts (account switch, workspace reopen) while a retry
// is in flight; keys stay account-scoped so parallel accounts cannot cross-talk, and deletes remove exactly the
// keys added in retryFeed.
const pendingFeedRetryKeys = new Set<string>();
const feedRetryOutcomes = new Map<string, FeedRetryOutcome>();
const pendingFeedRetryListeners = new Set<() => void>();
let feedRetryStoreVersion = 0;
let lastFeedRetryAttempt = 0;

export function __resetFeedRetryStateForTests(): void {
  pendingFeedRetryKeys.clear();
  feedRetryOutcomes.clear();
}

function subscribePendingFeedRetryChanges(listener: () => void): () => void {
  pendingFeedRetryListeners.add(listener);
  return () => pendingFeedRetryListeners.delete(listener);
}

const getFeedRetryStoreVersion = () => feedRetryStoreVersion;

function notifyPendingFeedRetryChange(): void {
  feedRetryStoreVersion += 1;
  for (const notify of pendingFeedRetryListeners) {
    notify();
  }
}

function resolveRetryOutcomeKind(result: SyncResultDto, isFreshRssAccount: boolean): FeedRetryResultKind {
  const feedback = summarizeSyncResult(result);
  if (feedback.kind === "already-in-progress") return "busy";
  if (feedback.kind === "success") return "succeeded";
  if (isFreshRssAccount && result.failed.some((failure) => failure.reason === "credentials_rejected")) {
    return "credential";
  }
  return "incomplete";
}

function recordFeedRetryOutcome(variables: FeedRetryVariables, kind: FeedRetryResultKind): void {
  feedRetryOutcomes.set(getPendingFeedRetryKey(variables), {
    accountId: variables.accountId,
    feedId: variables.feedId,
    attempt: variables.attempt,
    startedAtMs: variables.startedAtMs,
    previousDiagnosticId: variables.previousDiagnosticId,
    kind,
    completedAtMs: getCurrentTimeMs(),
  });
  notifyPendingFeedRetryChange();
}

function getRefreshedFailureDiagnosticId(
  outcome: FeedRetryOutcome,
  status: LocalFeedSyncStatusDto | null | undefined,
): string | undefined {
  if (!status?.error_kind || !status.diagnostic_id || status.diagnostic_id === outcome.previousDiagnosticId) {
    return undefined;
  }
  const attemptedAt = getDateInputTimeMs(status.last_attempt_at);
  return attemptedAt !== null && attemptedAt >= outcome.startedAtMs && attemptedAt <= outcome.completedAtMs
    ? status.diagnostic_id
    : undefined;
}

function describeRefreshedOutcome(
  outcome: FeedRetryOutcome,
  status: LocalFeedSyncStatusDto | null | undefined,
): FeedRetryOutcome {
  return {
    ...outcome,
    settledAttemptAt: status === undefined ? undefined : (status?.last_attempt_at ?? null),
    currentFailureDiagnosticId:
      outcome.kind === "incomplete" ? getRefreshedFailureDiagnosticId(outcome, status) : undefined,
  };
}

function settleFeedRetryOutcome(
  variables: FeedRetryVariables,
  refreshed: boolean,
  status: LocalFeedSyncStatusDto | null | undefined,
): FeedRetryResultKind | null {
  const key = getPendingFeedRetryKey(variables);
  const outcome = feedRetryOutcomes.get(key);
  if (outcome?.attempt !== variables.attempt) return null;
  if (refreshed && outcome.kind === "succeeded") {
    feedRetryOutcomes.delete(key);
    return outcome.kind;
  }
  const stale = !refreshed && (outcome.kind === "succeeded" || outcome.kind === "incomplete");
  feedRetryOutcomes.set(
    key,
    describeRefreshedOutcome(stale ? { ...outcome, kind: "refresh-failed" } : outcome, status),
  );
  return outcome.kind;
}

// An outcome settled while its status query was inactive has no anchor; the first post-retry status read supplies it.
function anchorDeferredRetryOutcomes(accountId: string, statuses: LocalFeedSyncStatusDto[]): void {
  const statusByFeedId = new Map(statuses.map((status) => [status.feed_id, status]));
  let addedCurrentDiagnostic = false;
  for (const [key, outcome] of feedRetryOutcomes) {
    if (outcome.accountId !== accountId || outcome.settledAttemptAt !== undefined || pendingFeedRetryKeys.has(key)) {
      continue;
    }
    const anchored = describeRefreshedOutcome(outcome, statusByFeedId.get(outcome.feedId) ?? null);
    feedRetryOutcomes.set(key, anchored);
    addedCurrentDiagnostic ||= anchored.currentFailureDiagnosticId !== undefined;
  }
  if (addedCurrentDiagnostic) notifyPendingFeedRetryChange();
}

function isSupersededByAccountSync(outcome: FeedRetryOutcome, lastSuccessAtMs: number | null): boolean {
  return lastSuccessAtMs !== null && lastSuccessAtMs > outcome.completedAtMs;
}

function expireSupersededRetryOutcomes(accountId: string, lastSuccessAtMs: number): void {
  let changed = false;
  for (const [key, outcome] of feedRetryOutcomes) {
    if (outcome.accountId === accountId && isSupersededByAccountSync(outcome, lastSuccessAtMs)) {
      feedRetryOutcomes.delete(key);
      changed = true;
    }
  }
  if (changed) notifyPendingFeedRetryChange();
}

export function useLocalFeedSyncStatuses(accountId: string | null) {
  const { data: accounts, isPending: accountsPending } = useAccounts();
  const { t } = useTranslation("subscriptions");
  const showToast = useUiStore((state) => state.showToast);
  const queryClient = useQueryClient();
  const normalizedAccountId = accountId?.trim() || null;
  const account = accounts?.find((candidate) => candidate.id === normalizedAccountId);
  const isLocalAccount = account?.kind.toLowerCase() === "local";
  const isFreshRssAccount = account?.kind.toLowerCase() === "freshrss";
  const accountSyncStatusQuery = useAccountSyncStatus(isFreshRssAccount ? normalizedAccountId : null);
  const lastSuccessAtMs = getDateInputTimeMs(accountSyncStatusQuery.data?.last_success_at);
  const canRetryFeed = isLocalAccount || isFreshRssAccount;
  useSyncExternalStore(subscribePendingFeedRetryChanges, getFeedRetryStoreVersion);

  useEffect(() => {
    if (!isFreshRssAccount || !normalizedAccountId || lastSuccessAtMs === null) return;
    expireSupersededRetryOutcomes(normalizedAccountId, lastSuccessAtMs);
  }, [isFreshRssAccount, normalizedAccountId, lastSuccessAtMs]);

  const statusQuery = useQuery(localFeedSyncStatusesQueryOptions(normalizedAccountId, isLocalAccount));

  const statusesFresh = statusQuery.isSuccess && !statusQuery.isFetching;
  useEffect(() => {
    if (!normalizedAccountId || !statusesFresh || !statusQuery.data) return;
    const statusKey = localFeedSyncStatusesQueryKey(normalizedAccountId);
    if (queryClient.getQueryState(statusKey)?.isInvalidated !== false) return;
    anchorDeferredRetryOutcomes(normalizedAccountId, statusQuery.data);
  }, [normalizedAccountId, statusesFresh, statusQuery.data, queryClient]);

  const retryMutation = useMutation({
    mutationFn: async ({ feedId }: FeedRetryVariables) => Result.unwrap(await syncFeed(feedId)),
    onSuccess: (result, variables) => {
      const kind = resolveRetryOutcomeKind(result, variables.isFreshRssAccount);
      recordFeedRetryOutcome(variables, kind);
      if (useUiStore.getState().subscriptionsWorkspace?.accountId !== variables.accountId) return;

      // A successful retry clears the error card that would hold its result, so the success needs its own surface.
      if (kind === "succeeded") {
        showToast(
          t(variables.isFreshRssAccount ? "fetch_error_retry_succeeded_freshrss" : "fetch_error_retry_succeeded"),
        );
      }
      if (kind === "busy") {
        const statuses = queryClient.getQueryData<LocalFeedSyncStatusDto[]>(
          localFeedSyncStatusesQueryKey(variables.accountId),
        );
        const hasErrorCard = statuses?.some((status) => status.feed_id === variables.feedId && status.error_kind);
        if (!hasErrorCard) showToast(t("fetch_error_retry_busy"));
      }
    },
    onError: (_error, variables) => {
      recordFeedRetryOutcome(variables, "failed");
    },
    onSettled: async (_data, _error, variables) => {
      try {
        const refreshed = await invalidateFeedRetryQueries(queryClient, variables.accountId, variables.feedId);
        const statusKey = localFeedSyncStatusesQueryKey(variables.accountId);
        // An inactive status query is only marked invalid, so its cache still predates the retry and cannot anchor the outcome.
        const statusRefetched = queryClient.getQueryState(statusKey)?.isInvalidated === false;
        const statuses = queryClient.getQueryData<LocalFeedSyncStatusDto[]>(statusKey);
        const status = statusRefetched
          ? (statuses?.find((status) => status.feed_id === variables.feedId) ?? null)
          : undefined;
        const resolvedKind = settleFeedRetryOutcome(variables, refreshed, status);
        // The refreshed statuses can drop the error card that would hold a refresh failure, so it needs its own surface.
        if (
          !refreshed &&
          resolvedKind === "succeeded" &&
          useUiStore.getState().subscriptionsWorkspace?.accountId === variables.accountId
        ) {
          showToast({ message: t("fetch_error_refresh_failed"), severity: "error", persistent: true });
        }
      } finally {
        pendingFeedRetryKeys.delete(getPendingFeedRetryKey(variables));
        notifyPendingFeedRetryChange();
      }
    },
  });

  return {
    account,
    accountsPending,
    isLocalAccount,
    statusQuery,
    retryFeed: (feedId: string) => {
      if (!normalizedAccountId || !canRetryFeed) return;
      const retryKey = getPendingFeedRetryKey({ accountId: normalizedAccountId, feedId });
      if (pendingFeedRetryKeys.has(retryKey)) return;
      lastFeedRetryAttempt += 1;
      const previousStatus = queryClient
        .getQueryData<LocalFeedSyncStatusDto[]>(localFeedSyncStatusesQueryKey(normalizedAccountId))
        ?.find((status) => status.feed_id === feedId);
      const variables = {
        accountId: normalizedAccountId,
        feedId,
        attempt: lastFeedRetryAttempt,
        isFreshRssAccount,
        startedAtMs: getCurrentTimeMs(),
        previousDiagnosticId: previousStatus?.diagnostic_id ?? null,
      };
      pendingFeedRetryKeys.add(retryKey);
      feedRetryOutcomes.delete(retryKey);
      notifyPendingFeedRetryChange();
      retryMutation.mutate(variables);
    },
    retryOutcomeFor: ((feedId, displayedFailure) => {
      if (!normalizedAccountId) return null;
      const outcome = feedRetryOutcomes.get(getPendingFeedRetryKey({ accountId: normalizedAccountId, feedId }));
      if (!outcome) return null;
      if (isFreshRssAccount && isSupersededByAccountSync(outcome, lastSuccessAtMs)) return null;
      if (outcome.settledAttemptAt !== undefined) {
        const currentAttemptAt = statusQuery.data?.find((status) => status.feed_id === feedId)?.last_attempt_at;
        if ((currentAttemptAt ?? null) !== outcome.settledAttemptAt) return null;
      }
      if (
        outcome.currentFailureDiagnosticId !== undefined &&
        displayedFailure?.feed_id === feedId &&
        displayedFailure.error_kind !== null &&
        displayedFailure.diagnostic_id === outcome.currentFailureDiagnosticId &&
        displayedFailure.last_attempt_at === outcome.settledAttemptAt
      ) {
        return "incomplete-current";
      }
      return outcome.kind;
    }) satisfies FeedRetryOutcomeFor,
    isRetryingFeed: (feedId: string) =>
      Boolean(
        normalizedAccountId &&
          pendingFeedRetryKeys.has(getPendingFeedRetryKey({ accountId: normalizedAccountId, feedId })),
      ),
  };
}
