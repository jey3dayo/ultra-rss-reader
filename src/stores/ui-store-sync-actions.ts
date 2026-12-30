import type { StoreApi } from "zustand";
import type { SyncProgressEventDto } from "@/api/schemas/sync-progress";
import type {
  SyncProgressUiState,
  UiStoreAccountSetupActions,
  UiStoreState,
  UiStoreSyncProgressActions,
} from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];
type UiStoreSyncActions = UiStoreSyncProgressActions & UiStoreAccountSetupActions;

let nextAccountSetupAttemptId = 0;

function allocateAccountSetupAttemptId(): number {
  nextAccountSetupAttemptId += 1;
  return nextAccountSetupAttemptId;
}

export function getIdleSyncProgress(): SyncProgressUiState {
  return { status: "idle" };
}

export function isAccountSyncRunning(syncProgress: SyncProgressUiState, accountId: string): boolean {
  return (
    syncProgress.status === "running" &&
    (syncProgress.kind !== "manual_account" || syncProgress.activeAccountIds.has(accountId))
  );
}

function getLastSettledSessionId(progress: SyncProgressUiState): number {
  if (progress.status === "settled") {
    return progress.lastSettledSessionId;
  }
  return progress.status === "running" ? progress.lastSettledSessionId : 0;
}

function normalizeSyncProgressCounts(event: Pick<SyncProgressEventDto, "total" | "completed">) {
  const total = Math.max(0, event.total);
  return {
    total,
    completed: Math.min(Math.max(0, event.completed), total),
  };
}

function normalizeAccountSetupAccountId(accountId: string): string | null {
  const normalizedAccountId = accountId.trim();
  return normalizedAccountId.length > 0 ? normalizedAccountId : null;
}

function applyFinishedSyncEvent(progress: SyncProgressUiState, sessionId: number): SyncProgressUiState {
  const lastSettledSessionId = Math.max(getLastSettledSessionId(progress), sessionId);
  if (progress.status === "running" && sessionId < progress.sessionId) {
    return { ...progress, lastSettledSessionId };
  }
  return { status: "settled", lastSettledSessionId };
}

function applyActiveSyncEvent(
  progress: SyncProgressUiState,
  event: SyncProgressEventDto,
  isCurrentSession: boolean,
): SyncProgressUiState {
  const current = isCurrentSession && progress.status === "running" ? progress : null;
  const counts = normalizeSyncProgressCounts(event);
  const total = current ? Math.max(current.total, counts.total) : counts.total;
  const completed = Math.min(current ? Math.max(current.completed, counts.completed) : counts.completed, total);
  const activeAccountIds = current ? new Set(current.activeAccountIds) : new Set<string>();
  if (event.account_id) {
    if (event.stage === "account_finished") {
      activeAccountIds.delete(event.account_id);
    } else if (event.stage === "account_started") {
      activeAccountIds.add(event.account_id);
    }
  }
  return {
    status: "running",
    sessionId: event.session_id,
    kind: event.kind,
    stage: event.stage,
    total,
    completed,
    currentAccountName: event.account_name ?? current?.currentAccountName ?? null,
    activeAccountIds,
    lastSettledSessionId: getLastSettledSessionId(progress),
  };
}

function resolveSyncProgressUpdate(
  progress: SyncProgressUiState,
  event: SyncProgressEventDto,
): SyncProgressUiState | null {
  if (event.session_id <= getLastSettledSessionId(progress)) {
    return null;
  }
  if (event.stage === "finished") {
    return applyFinishedSyncEvent(progress, event.session_id);
  }
  const isCurrentSession = progress.status === "running" && progress.sessionId === event.session_id;
  const isNewerSession = progress.status !== "running" || event.session_id > progress.sessionId;
  if (!isNewerSession && !isCurrentSession) {
    return null;
  }
  return applyActiveSyncEvent(progress, event, isCurrentSession);
}

function settleSyncProgress(progress: SyncProgressUiState): SyncProgressUiState {
  if (progress.status !== "running") {
    return progress;
  }
  return {
    status: "settled",
    lastSettledSessionId: Math.max(progress.lastSettledSessionId, progress.sessionId),
  };
}

function matchesAccountSetupAttempt(
  session: UiStoreState["accountSetupSession"],
  accountId: string,
  attemptId: number,
): session is Extract<NonNullable<UiStoreState["accountSetupSession"]>, { accountId: string }> {
  return (
    session !== null &&
    session.state !== "verifying" &&
    session.attemptId === attemptId &&
    session.accountId === accountId
  );
}

export function createUiStoreSyncActions(set: UiStoreSet): UiStoreSyncActions {
  return {
    startAccountSetupVerification: () =>
      set({
        accountSetupSession: {
          attemptId: allocateAccountSetupAttemptId(),
          owner: "add-account",
          state: "verifying",
        },
      }),
    startAccountSetup: (accountId, owner) => {
      const normalizedAccountId = normalizeAccountSetupAccountId(accountId);
      if (!normalizedAccountId) {
        return null;
      }
      const started: { attemptId: number | null } = { attemptId: null };
      set((state) => {
        if (state.accountSetupSession?.state === "syncing") {
          return state;
        }
        const attemptId = allocateAccountSetupAttemptId();
        started.attemptId = attemptId;
        return {
          accountSetupSession: {
            attemptId,
            accountId: normalizedAccountId,
            owner,
            state: "syncing",
          },
        };
      });
      return started.attemptId;
    },
    markAccountSetupFailed: (accountId, attemptId, errorMessage) =>
      set((state) => {
        const normalizedAccountId = normalizeAccountSetupAccountId(accountId);
        const session = state.accountSetupSession;
        if (!normalizedAccountId || !matchesAccountSetupAttempt(session, normalizedAccountId, attemptId)) {
          return state;
        }
        return {
          accountSetupSession: {
            attemptId: session.attemptId,
            accountId: normalizedAccountId,
            owner: session.owner,
            state: "failed",
            ...(errorMessage ? { errorMessage } : {}),
          },
        };
      }),
    markAccountSetupSucceeded: (accountId, attemptId) =>
      set((state) => {
        const normalizedAccountId = normalizeAccountSetupAccountId(accountId);
        const session = state.accountSetupSession;
        if (!normalizedAccountId || !matchesAccountSetupAttempt(session, normalizedAccountId, attemptId)) {
          return state;
        }
        return {
          accountSetupSession: {
            attemptId: session.attemptId,
            accountId: normalizedAccountId,
            owner: session.owner,
            state: "succeeded",
          },
        };
      }),
    clearAccountSetup: () => set({ accountSetupSession: null }),
    applySyncProgress: (event) =>
      set((state) => {
        const syncProgress = resolveSyncProgressUpdate(state.syncProgress, event);
        return syncProgress ? { syncProgress } : {};
      }),
    // Keeps the settled ID so delayed events of the cleared session stay ignored.
    clearSyncProgress: () =>
      set((state) => ({
        syncProgress: settleSyncProgress(state.syncProgress),
      })),
  };
}
