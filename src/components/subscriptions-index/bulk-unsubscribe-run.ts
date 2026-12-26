import { Result } from "@praha/byethrow";
import type { QueryClient } from "@tanstack/react-query";
import { type AppError, deleteFeed } from "@/api/tauri-commands";
import { invalidateDeleteFeedQueries } from "@/lib/query/query-invalidation";
import { getErrorMessage } from "@/lib/ui/errors";
import {
  isDatabaseMaintenanceBusyError,
  localizeUserVisibleAppErrorMessage,
} from "@/lib/ui/localize-app-error-message";
import {
  type BulkUnsubscribeOutcome,
  type BulkUnsubscribeRunRequest,
  useBulkUnsubscribeStore,
} from "@/stores/bulk-unsubscribe-store";
import { useUiStore } from "@/stores/ui-store";
import { nextBusyRetryDelayMs, waitForBusyRetry } from "./bulk-unsubscribe-wait";

type RunDeps = {
  queryClient: QueryClient;
};

type BulkUnsubscribeStore = ReturnType<typeof useBulkUnsubscribeStore.getState>;

type RunContext = {
  queryClient: QueryClient;
  accountId: string | null;
  runId: number;
  isCurrent: () => boolean;
  succeededFeedIds: string[];
  invalidatedSucceededCount: number;
};

type RunState = {
  position: number;
  failureCount: number;
  cancelled: boolean;
  inFlightIndex: number | null;
  busyDelayMs: number | null;
  firstAttempt: boolean;
};

type Attempt = {
  index: number;
  feedId: string;
};

async function unsubscribeFeed(feedId: string): Promise<AppError | null> {
  const result = await deleteFeed(feedId);
  return Result.isFailure(result) ? result.error : null;
}

function createRunState(): RunState {
  return {
    position: 0,
    failureCount: 0,
    cancelled: false,
    inFlightIndex: null,
    busyDelayMs: null,
    firstAttempt: true,
  };
}

function shouldStopRun(accountId: string | null): boolean {
  const stoppedByUser = useBulkUnsubscribeStore.getState().run.stopRequested;
  const accountChanged = useUiStore.getState().subscriptionsWorkspace?.accountId !== accountId;
  return stoppedByUser || accountChanged;
}

function refreshSucceededFeeds(context: RunContext): void {
  if (context.succeededFeedIds.length <= context.invalidatedSucceededCount) {
    return;
  }
  context.invalidatedSucceededCount = context.succeededFeedIds.length;
  invalidateDeleteFeedQueries(context.queryClient, { accountId: context.accountId });
}

function startAttempt(store: BulkUnsubscribeStore, state: RunState, index: number): void {
  state.inFlightIndex = index;
  if (!state.firstAttempt) {
    return;
  }
  store.rowRunning(index);
  state.firstAttempt = false;
}

async function waitOutBusyFailure(
  context: RunContext,
  state: RunState,
  store: BulkUnsubscribeStore,
  attempt: Attempt,
  syncCompletedSeqAtAttempt: number,
): Promise<void> {
  if (context.isCurrent()) {
    store.syncWaiting(attempt.index);
  }
  // The wait can stretch for a while, so feeds already unsubscribed stop lingering in the list behind.
  refreshSucceededFeeds(context);
  state.busyDelayMs = nextBusyRetryDelayMs(state.busyDelayMs);
  await waitForBusyRetry({
    delayMs: state.busyDelayMs,
    runId: context.runId,
    accountId: context.accountId,
    syncCompletedSeqAtAttempt,
  });
}

function completeAttempt(
  context: RunContext,
  state: RunState,
  store: BulkUnsubscribeStore,
  attempt: Attempt,
  failure: AppError | null,
): void {
  state.position += 1;
  state.busyDelayMs = null;
  state.firstAttempt = true;

  if (failure === null) {
    context.succeededFeedIds.push(attempt.feedId);
    if (context.isCurrent()) {
      store.rowDone(attempt.index);
    }
    return;
  }

  state.failureCount += 1;
  if (context.isCurrent()) {
    store.rowFailed(attempt.index, localizeUserVisibleAppErrorMessage(failure));
  }
}

function handleUnexpectedError(
  context: RunContext,
  state: RunState,
  store: BulkUnsubscribeStore,
  error: unknown,
): void {
  console.error("Bulk unsubscribe stopped on an unexpected error.", error);
  state.failureCount += 1;
  if (state.inFlightIndex === null) {
    return;
  }
  state.position += 1;
  if (context.isCurrent()) {
    store.rowFailed(state.inFlightIndex, getErrorMessage(error));
  }
}

function finishRun(
  request: BulkUnsubscribeRunRequest,
  context: RunContext,
  store: BulkUnsubscribeStore,
  state: RunState,
): void {
  let outcome: BulkUnsubscribeOutcome | null = null;
  if (context.isCurrent()) {
    outcome = state.cancelled ? "cancelled" : state.failureCount > 0 ? "partial" : "completed";
    store.finish(outcome, request.queue.slice(state.position));
  }
  refreshSucceededFeeds(context);
  if (outcome !== null) {
    store.settle({
      runId: request.runId,
      accountId: request.accountId,
      outcome,
      succeededFeedIds: [...context.succeededFeedIds],
    });
  }
}

async function runQueue(
  request: BulkUnsubscribeRunRequest,
  context: RunContext,
  store: BulkUnsubscribeStore,
  state: RunState,
): Promise<void> {
  const { snapshot, queue } = request;
  while (state.position < queue.length && context.isCurrent()) {
    if (shouldStopRun(context.accountId)) {
      state.cancelled = true;
      break;
    }

    const index = queue[state.position];
    const attempt: Attempt = { index, feedId: snapshot[index].row.feed.id };
    startAttempt(store, state, index);
    const syncCompletedSeqAtAttempt = useBulkUnsubscribeStore.getState().syncCompletedSeq;
    const failure = await unsubscribeFeed(attempt.feedId);
    state.inFlightIndex = null;

    if (failure !== null && isDatabaseMaintenanceBusyError(failure)) {
      await waitOutBusyFailure(context, state, store, attempt, syncCompletedSeqAtAttempt);
      continue;
    }

    completeAttempt(context, state, store, attempt, failure);
  }
}

export async function executeRun(request: BulkUnsubscribeRunRequest, { queryClient }: RunDeps) {
  const { accountId, runId } = request;
  const store = useBulkUnsubscribeStore.getState();
  const context: RunContext = {
    queryClient,
    accountId,
    runId,
    isCurrent: () => useBulkUnsubscribeStore.getState().runId === runId,
    succeededFeedIds: [],
    invalidatedSucceededCount: 0,
  };
  const state = createRunState();
  try {
    await runQueue(request, context, store, state);
  } catch (error) {
    handleUnexpectedError(context, state, store, error);
  } finally {
    finishRun(request, context, store, state);
  }
}
