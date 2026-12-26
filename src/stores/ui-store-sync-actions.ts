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

export function getIdleSyncProgress(): SyncProgressUiState {
  return {
    active: false,
    sessionId: null,
    kind: null,
    stage: null,
    total: 0,
    completed: 0,
    currentAccountName: null,
    activeAccountIds: new Set(),
    lastSettledSessionId: 0,
  };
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
  const lastSettledSessionId = Math.max(progress.lastSettledSessionId, sessionId);
  if (progress.sessionId !== null && sessionId >= progress.sessionId) {
    return {
      ...getIdleSyncProgress(),
      lastSettledSessionId,
    };
  }
  return {
    ...progress,
    lastSettledSessionId,
  };
}

function updateActiveAccountIds(
  progress: SyncProgressUiState,
  event: SyncProgressEventDto,
  isCurrentSession: boolean,
): Set<string> {
  const activeAccountIds = isCurrentSession ? new Set(progress.activeAccountIds) : new Set<string>();
  if (!event.account_id) {
    return activeAccountIds;
  }
  if (event.stage === "account_finished") {
    activeAccountIds.delete(event.account_id);
  } else if (event.stage === "account_started") {
    activeAccountIds.add(event.account_id);
  }
  return activeAccountIds;
}

function applyActiveSyncEvent(
  progress: SyncProgressUiState,
  event: SyncProgressEventDto,
  isCurrentSession: boolean,
): SyncProgressUiState {
  const counts = normalizeSyncProgressCounts(event);
  const total = isCurrentSession ? Math.max(progress.total, counts.total) : counts.total;
  const completed = Math.min(
    isCurrentSession ? Math.max(progress.completed, counts.completed) : counts.completed,
    total,
  );
  return {
    active: true,
    sessionId: event.session_id,
    kind: event.kind,
    stage: event.stage,
    total,
    completed,
    currentAccountName: event.account_name ?? (isCurrentSession ? progress.currentAccountName : null),
    activeAccountIds: updateActiveAccountIds(progress, event, isCurrentSession),
    lastSettledSessionId: progress.lastSettledSessionId,
  };
}

function resolveSyncProgressUpdate(
  progress: SyncProgressUiState,
  event: SyncProgressEventDto,
): SyncProgressUiState | null {
  if (event.session_id <= progress.lastSettledSessionId) {
    return null;
  }
  if (event.stage === "finished") {
    return applyFinishedSyncEvent(progress, event.session_id);
  }
  const isCurrentSession = progress.sessionId === event.session_id;
  const isNewerSession = progress.sessionId === null || event.session_id > progress.sessionId;
  if (!isNewerSession && !isCurrentSession) {
    return null;
  }
  return applyActiveSyncEvent(progress, event, isCurrentSession);
}

export function createUiStoreSyncActions(set: UiStoreSet): UiStoreSyncActions {
  return {
    startAccountSetupVerification: () =>
      set({
        accountSetupSession: {
          owner: "add-account",
          state: "verifying",
        },
      }),
    startAccountSetup: (accountId, options) =>
      set((state) => {
        const normalizedAccountId = normalizeAccountSetupAccountId(accountId);
        if (!normalizedAccountId) {
          return state;
        }

        return {
          accountSetupSession: {
            accountId: normalizedAccountId,
            owner: options?.owner ?? state.accountSetupSession?.owner ?? "account-detail",
            state: "syncing",
          },
        };
      }),
    markAccountSetupFailed: (accountId, errorMessage) =>
      set((state) => {
        const normalizedAccountId = normalizeAccountSetupAccountId(accountId);
        return !normalizedAccountId ||
          state.accountSetupSession?.state === "verifying" ||
          state.accountSetupSession?.accountId !== normalizedAccountId
          ? state
          : {
              accountSetupSession: {
                accountId: normalizedAccountId,
                owner: state.accountSetupSession.owner,
                state: "failed",
                ...(errorMessage ? { errorMessage } : {}),
              },
            };
      }),
    markAccountSetupSucceeded: (accountId) =>
      set((state) => {
        const normalizedAccountId = normalizeAccountSetupAccountId(accountId);
        return !normalizedAccountId ||
          state.accountSetupSession?.state === "verifying" ||
          state.accountSetupSession?.accountId !== normalizedAccountId
          ? state
          : {
              accountSetupSession: {
                accountId: normalizedAccountId,
                owner: state.accountSetupSession.owner,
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
        syncProgress: {
          ...getIdleSyncProgress(),
          lastSettledSessionId: Math.max(state.syncProgress.lastSettledSessionId, state.syncProgress.sessionId ?? 0),
        },
      })),
  };
}
