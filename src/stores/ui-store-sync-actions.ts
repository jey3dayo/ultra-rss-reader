import { Result } from "@praha/byethrow";
import type { StoreApi } from "zustand";
import type { SyncProgressEventDto } from "@/api/schemas/sync-progress";
import { getSyncState } from "@/api/tauri-commands";
import { getCurrentTimeMs } from "@/lib/datetime";
import { queryClient } from "@/lib/query/query-client";
import { invalidateQueryKeysLogOnly } from "@/lib/query/query-invalidation";
import { accountSyncStatusQueryKey } from "@/lib/query/query-keys";
import type {
  SyncProgressRunningState,
  SyncProgressUiState,
  UiStoreAccountSetupActions,
  UiStoreState,
  UiStoreSyncProgressActions,
} from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];
type UiStoreGet = StoreApi<UiStoreState>["getState"];
type UiStoreSyncActions = UiStoreSyncProgressActions & UiStoreAccountSetupActions;

const SYNC_PROGRESS_STUCK_RECOVERY_MS = 10 * 60_000;
const MANUAL_SYNC_COOLDOWN_TICK_MS = 1_000;

let nextAccountSetupAttemptId = 0;
let stuckRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
let stuckRecoverySessionId: number | null = null;
let nativeSyncStateCheckSequence = 0;
let cooldownTickStop: (() => void) | null = null;
let cooldownTickUntil = 0;

function clearStuckRecoveryTimer() {
  if (stuckRecoveryTimer !== null) {
    clearTimeout(stuckRecoveryTimer);
    stuckRecoveryTimer = null;
  }
  stuckRecoverySessionId = null;
}

function clearCooldownTickTimer() {
  cooldownTickStop?.();
  cooldownTickStop = null;
  cooldownTickUntil = 0;
}

function startCooldownTickInterval(onTick: () => void): (() => void) | null {
  const setIntervalFn = typeof window !== "undefined" ? window.setInterval : setInterval;
  const clearIntervalFn = typeof window !== "undefined" ? window.clearInterval : clearInterval;
  if (typeof setIntervalFn !== "function" || typeof clearIntervalFn !== "function") {
    return null;
  }
  try {
    const timer = setIntervalFn(onTick, MANUAL_SYNC_COOLDOWN_TICK_MS);
    return () => clearIntervalFn(timer);
  } catch (error) {
    console.warn("Sidebar sync cooldown interval unavailable:", error);
    return null;
  }
}

export function clearSyncProgressStuckRecoveryTimer() {
  clearStuckRecoveryTimer();
}

export function clearManualSyncCooldownTickTimer() {
  clearCooldownTickTimer();
}

export function getManualSyncCooldownRemainingMs(
  state: Pick<UiStoreState, "manualSyncCooldownUntil" | "manualSyncCooldownNow">,
): number {
  return Math.max(0, state.manualSyncCooldownUntil - state.manualSyncCooldownNow);
}

export function isManualSyncCoolingDown(
  state: Pick<UiStoreState, "manualSyncCooldownUntil" | "manualSyncCooldownNow">,
): boolean {
  return getManualSyncCooldownRemainingMs(state) > 0;
}

function reportStuckSyncProgressRecovery(syncProgress: SyncProgressRunningState) {
  console.warn("Cleared stuck sync progress after missing sync-completed event:", {
    kind: syncProgress.kind,
    stage: syncProgress.stage,
    total: syncProgress.total,
    completed: syncProgress.completed,
    activeAccountCount: syncProgress.activeAccountIds.size,
  });
}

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

export function createUiStoreSyncActions(set: UiStoreSet, get: UiStoreGet): UiStoreSyncActions {
  const recoverStuckSyncProgress = (sessionId: number): boolean => {
    const recovered: { progress: SyncProgressRunningState | null } = { progress: null };
    set((state) => {
      if (state.syncProgress.status !== "running" || state.syncProgress.sessionId !== sessionId) {
        return {};
      }
      recovered.progress = state.syncProgress;
      return { syncProgress: settleSyncProgress(state.syncProgress) };
    });
    if (recovered.progress === null) {
      return false;
    }
    clearStuckRecoveryTimer();
    reportStuckSyncProgressRecovery(recovered.progress);
    invalidateQueryKeysLogOnly(queryClient, [accountSyncStatusQueryKey()], {
      actionOwner: "background-sync-completed",
    });
    return true;
  };

  const armStuckRecoveryTimer = (sessionId: number) => {
    clearStuckRecoveryTimer();
    stuckRecoverySessionId = sessionId;
    stuckRecoveryTimer = setTimeout(() => {
      const sessionIdToRecover = stuckRecoverySessionId;
      stuckRecoveryTimer = null;
      stuckRecoverySessionId = null;
      if (sessionIdToRecover !== null) {
        recoverStuckSyncProgress(sessionIdToRecover);
      }
    }, SYNC_PROGRESS_STUCK_RECOVERY_MS);
  };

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
    applySyncProgress: (event) => {
      const applied: { progress: SyncProgressUiState | null } = { progress: null };
      set((state) => {
        const syncProgress = resolveSyncProgressUpdate(state.syncProgress, event);
        if (!syncProgress) {
          return {};
        }
        applied.progress = syncProgress;
        return { syncProgress };
      });
      if (applied.progress === null) {
        return;
      }
      if (applied.progress.status === "running") {
        // Stale finished events for an older session update only lastSettledSessionId;
        // they must not extend the running session's stuck-recovery deadline.
        if (event.session_id === applied.progress.sessionId) {
          armStuckRecoveryTimer(applied.progress.sessionId);
        }
        return;
      }
      clearStuckRecoveryTimer();
    },
    // Keeps the settled ID so delayed events of the cleared session stay ignored.
    clearSyncProgress: () => {
      clearStuckRecoveryTimer();
      set((state) => ({
        syncProgress: settleSyncProgress(state.syncProgress),
      }));
    },
    recoverStuckSyncProgress,
    reconcileSyncProgressWithNativeState: async () => {
      const syncProgress = get().syncProgress;
      if (syncProgress.status !== "running") {
        return;
      }
      const sessionId = syncProgress.sessionId;
      const request = ++nativeSyncStateCheckSequence;
      try {
        const result = await getSyncState();
        if (request !== nativeSyncStateCheckSequence) {
          return;
        }
        if (Result.isFailure(result)) {
          console.warn("Could not check native sync state:", Result.unwrapError(result));
          return;
        }
        if (!Result.unwrap(result)) {
          recoverStuckSyncProgress(sessionId);
        }
      } catch (error) {
        console.warn("Could not check native sync state:", error);
      }
    },
    setManualSyncCooldownUntil: (until) => {
      const now = getCurrentTimeMs();
      const activeUntil = until > now ? until : 0;
      set({ manualSyncCooldownUntil: activeUntil, manualSyncCooldownNow: now });
      if (activeUntil === 0) {
        clearCooldownTickTimer();
        return;
      }
      if (cooldownTickStop !== null && cooldownTickUntil === activeUntil) {
        return;
      }
      clearCooldownTickTimer();
      cooldownTickUntil = activeUntil;
      const stop = startCooldownTickInterval(() => {
        const current = getCurrentTimeMs();
        if (current >= activeUntil) {
          clearCooldownTickTimer();
          set({ manualSyncCooldownUntil: 0, manualSyncCooldownNow: current });
          return;
        }
        set({ manualSyncCooldownNow: current });
      });
      if (stop === null) {
        cooldownTickUntil = 0;
        return;
      }
      cooldownTickStop = stop;
    },
  };
}
