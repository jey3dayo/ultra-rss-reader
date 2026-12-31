import { Result } from "@praha/byethrow";
import { is, safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { getSyncState, recordNotificationHistoryEntry } from "@/api/tauri-commands";
import { TOAST_AUTO_DISMISS_TIMEOUT_MS } from "@/constants/ui-runtime";
import type { AccountSetupSessionOwner } from "@/lib/account/account-setup-session.types";
import { queryClient } from "@/lib/query/query-client";
import { queryKeys } from "@/lib/query/query-invalidation";
import type { ToastCoalesceItem, ToastData } from "@/lib/ui/toast.types";
import { getToastIdentityId, resolveToastStackPresentation } from "@/lib/ui/toast-stack";
import { SubscriptionsWorkspaceReturnStateSchema } from "@/schemas/subscriptions-workspace";
import type { UiStoreReaderState, UiStoreSettingsState, UiStoreState } from "../../stores/ui-store";
import { getManualSyncCooldownRemainingMs, isManualSyncCoolingDown, useUiStore } from "../../stores/ui-store";

vi.mock("@/api/tauri-commands", () => ({
  getSyncState: vi.fn(),
  recordNotificationHistoryEntry: vi.fn(),
}));

function startAccountSetup(accountId: string, owner: AccountSetupSessionOwner): number {
  const attemptId = useUiStore.getState().startAccountSetup(accountId, owner);
  expect(attemptId).not.toBeNull();
  if (attemptId === null) {
    throw new Error("Expected account setup to start");
  }
  return attemptId;
}

function getAccountSetupSession() {
  const session = useUiStore.getState().accountSetupSession;
  if (session === null) {
    throw new Error("Expected an account setup session");
  }
  return session;
}

function expectRunningSyncProgress() {
  const progress = useUiStore.getState().syncProgress;
  expect(progress.status).toBe("running");
  if (progress.status !== "running") {
    throw new Error(`Expected running sync progress, received ${progress.status}`);
  }
  return progress;
}

function getReaderStateSnapshot(state: UiStoreReaderState) {
  return {
    selectedAccountId: state.selectedAccountId,
    selection: state.selection,
    selectedArticleId: state.selectedArticleId,
    viewMode: state.viewMode,
    contentMode: state.contentMode,
    browserUrl: state.browserUrl,
    isFeedsSectionOpen: state.isFeedsSectionOpen,
    isTagsSectionOpen: state.isTagsSectionOpen,
  };
}

function getSettingsStateSnapshot(state: UiStoreSettingsState) {
  return {
    settingsOpen: state.settingsOpen,
    settingsCategory: state.settingsCategory,
    settingsAccountId: state.settingsAccountId,
    settingsAddAccount: state.settingsAddAccount,
    settingsAddAccountInitialKind: state.settingsAddAccountInitialKind,
    settingsLoading: state.settingsLoading,
  };
}

function setStaleBrowserState() {
  useUiStore.setState({
    contentMode: "browser",
    browserUrl: "https://example.com/preview",
    browserArticleId: "stale-article",
    browserNavigationState: { canGoBack: true, canGoForward: true },
    browserCloseInFlight: true,
    pendingBrowserCloseAction: "next-article",
    pendingBrowserCloseActionQueue: ["next-article"],
  });
}

function expectBrowserStateReset() {
  expect(useUiStore.getState()).toEqual(
    expect.objectContaining({
      contentMode: "empty",
      browserUrl: null,
      browserArticleId: null,
      browserNavigationState: null,
      browserCloseInFlight: false,
      pendingBrowserCloseAction: null,
      pendingBrowserCloseActionQueue: [],
    }),
  );
}

describe("useUiStore", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    vi.mocked(recordNotificationHistoryEntry).mockReset();
    vi.mocked(recordNotificationHistoryEntry).mockResolvedValue(Result.succeed(null));
    vi.mocked(getSyncState).mockReset().mockResolvedValue(Result.succeed(true));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("normalizes sync progress counts at the store boundary", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_all",
      total: 2,
      completed: 5,
      account_id: "acc-1",
      account_name: "FreshRSS",
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 1,
        total: 2,
        completed: 2,
        currentAccountName: "FreshRSS",
      }),
    );
    expect(expectRunningSyncProgress().activeAccountIds).toEqual(new Set(["acc-1"]));

    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 2,
      kind: "manual_all",
      total: -2,
      completed: -1,
      account_id: "acc-2",
      account_name: null,
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        total: 0,
        completed: 0,
        currentAccountName: null,
      }),
    );
    expect(expectRunningSyncProgress().activeAccountIds).toEqual(new Set(["acc-2"]));
  });

  it("keeps sync progress monotonic within a session and ignores older sessions", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_finished",
      session_id: 2,
      kind: "manual_all",
      total: 3,
      completed: 2,
      account_id: "acc-1",
      account_name: "FreshRSS",
      success: true,
    });

    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 2,
      kind: "manual_all",
      total: 3,
      completed: 1,
      account_id: "acc-2",
      account_name: "Second",
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        completed: 2,
        currentAccountName: "Second",
      }),
    );

    useUiStore.getState().applySyncProgress({
      stage: "account_finished",
      session_id: 1,
      kind: "manual_all",
      total: 3,
      completed: 3,
      account_id: "acc-stale",
      account_name: "Stale",
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        completed: 2,
        currentAccountName: "Second",
      }),
    );
    expect(expectRunningSyncProgress().activeAccountIds).not.toContain("acc-stale");
  });

  it("updates renamed account labels from progress events without remapping the account id", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_account",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "FreshRSS",
    });

    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_account",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Renamed FreshRSS",
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        currentAccountName: "Renamed FreshRSS",
      }),
    );
    expect(expectRunningSyncProgress().activeAccountIds).toEqual(new Set(["acc-1"]));
  });

  it("tracks unknown account ids from progress events until a completion event cleans them up", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_account",
      total: 1,
      completed: 0,
      account_id: "acc-unknown",
      account_name: "Unknown Account",
    });

    expect(expectRunningSyncProgress().activeAccountIds).toEqual(new Set(["acc-unknown"]));

    useUiStore.getState().applySyncProgress({
      stage: "finished",
      session_id: 1,
      kind: "manual_account",
      total: 1,
      completed: 1,
      account_id: "acc-unknown",
      account_name: "Unknown Account",
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });
  });

  it("keeps sync active account ids unchanged when account progress omits the account id", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_all",
      total: 2,
      completed: 0,
      account_id: "acc-1",
      account_name: "FreshRSS",
    });

    useUiStore.getState().applySyncProgress({
      stage: "account_finished",
      session_id: 1,
      kind: "manual_all",
      total: 2,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        total: 2,
        completed: 1,
        currentAccountName: "FreshRSS",
      }),
    );
    expect(expectRunningSyncProgress().activeAccountIds).toEqual(new Set(["acc-1"]));
  });

  it("keeps all-account progress without an account id detached from account selection", () => {
    useUiStore.setState({ selectedAccountId: "acc-1" });

    useUiStore.getState().applySyncProgress({
      stage: "started",
      session_id: 1,
      kind: "manual_all",
      total: 2,
      completed: 0,
    });

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        selectedAccountId: "acc-1",
        syncProgress: expect.objectContaining({
          status: "running",
          kind: "manual_all",
          currentAccountName: null,
          activeAccountIds: new Set(),
        }),
      }),
    );
  });

  it("removes deleted accounts from active sync progress and clears orphan progress", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_all",
      total: 2,
      completed: 0,
      account_id: "acc-1",
      account_name: "Deleted Account",
    });

    useUiStore.getState().handleAccountDeleted("acc-1", ["acc-2"]);

    expect(useUiStore.getState().syncProgress).toEqual({ status: "idle" });
  });

  it("continues syncing the remaining account when another active account is deleted", () => {
    const { applySyncProgress, handleAccountDeleted } = useUiStore.getState();
    for (const accountId of ["acc-1", "acc-2"]) {
      applySyncProgress({
        stage: "account_started",
        session_id: 1,
        kind: "manual_all",
        total: 2,
        completed: 0,
        account_id: accountId,
        account_name: accountId,
      });
    }

    handleAccountDeleted("acc-2", ["acc-1"]);

    expect(useUiStore.getState().syncProgress).toMatchObject({
      status: "running",
      sessionId: 1,
      currentAccountName: null,
      activeAccountIds: new Set(["acc-1"]),
    });
  });

  it("resets the progress display and keeps the cleared session settled", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 7,
      kind: "automatic",
      total: 3,
      completed: 1,
      account_id: "acc-1",
      account_name: "FreshRSS",
    });

    useUiStore.getState().clearSyncProgress();

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 7,
    });
  });

  it("keeps idle progress idle when cleared without an active session", () => {
    expect(useUiStore.getState().syncProgress).toEqual({ status: "idle" });

    useUiStore.getState().clearSyncProgress();

    expect(useUiStore.getState().syncProgress).toEqual({ status: "idle" });
  });

  it("ignores delayed events of a finished session after the progress display was cleared", () => {
    useUiStore.getState().applySyncProgress({
      stage: "finished",
      session_id: 1,
      kind: "manual_account",
      total: 1,
      completed: 1,
      success: true,
    });

    useUiStore.getState().clearSyncProgress();
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 1,
      kind: "manual_account",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });
  });

  it("settles the displayed session on clear and still accepts a newer session", () => {
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 5,
      kind: "manual_account",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    useUiStore.getState().clearSyncProgress();
    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 5,
      kind: "manual_account",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 5,
    });

    useUiStore.getState().applySyncProgress({
      stage: "account_started",
      session_id: 6,
      kind: "automatic",
      total: 1,
      completed: 0,
      account_id: "acc-2",
      account_name: "Account 2",
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 6,
        activeAccountIds: new Set(["acc-2"]),
      }),
    );
  });

  it("handles account_finished from older session when current session is still active", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "manual_account",
      stage: "started",
      total: 1,
      completed: 0,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-2",
      account_name: "Account 2",
    });

    expect(expectRunningSyncProgress().activeAccountIds).toEqual(new Set(["acc-2"]));

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_finished",
      total: 1,
      completed: 1,
      account_id: "acc-1",
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        activeAccountIds: new Set(["acc-2"]),
      }),
    );
  });

  it("ignores a delayed account_started event after its session finished", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "started",
      total: 1,
      completed: 0,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress.status).toBe("running");
    expect(expectRunningSyncProgress().sessionId).toBe(1);

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-2",
      account_name: "Account 2",
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });
  });

  it("stays idle when an older session finishes after the newer session finished", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress.status).toBe("running");
    expect(expectRunningSyncProgress().sessionId).toBe(1);

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "started",
      total: 1,
      completed: 0,
    });

    expect(expectRunningSyncProgress().sessionId).toBe(2);

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 2,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 2,
    });
  });

  it("keeps the newer session active when an older session finishes first", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress.status).toBe("running");

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "started",
      total: 1,
      completed: 0,
    });

    expect(expectRunningSyncProgress().sessionId).toBe(2);

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        lastSettledSessionId: 1,
      }),
    );

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-stale",
      account_name: "Stale",
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        lastSettledSessionId: 1,
        activeAccountIds: new Set(),
      }),
    );

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 2,
    });
  });

  it("ignores active events from an older session while a newer session is running", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "manual_all",
      stage: "started",
      total: 2,
      completed: 0,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_all",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-stale",
      account_name: "Stale",
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
        activeAccountIds: new Set(),
      }),
    );
  });

  it("ignores a delayed event of a finished session while idle", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });
  });

  it("returns to idle when a newer session finishes while an older session is displayed", () => {
    useUiStore.getState().applySyncProgress({
      session_id: 100,
      kind: "manual_account",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().syncProgress.status).toBe("running");
    expect(expectRunningSyncProgress().sessionId).toBe(100);

    useUiStore.getState().applySyncProgress({
      session_id: 101,
      kind: "automatic",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 101,
    });

    useUiStore.getState().applySyncProgress({
      session_id: 100,
      kind: "manual_account",
      stage: "finished",
      total: 1,
      completed: 1,
      success: true,
    });

    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 101,
    });
  });

  it("recovers stuck sync progress only for the running session", () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_all",
      stage: "account_started",
      total: 2,
      completed: 1,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    expect(useUiStore.getState().recoverStuckSyncProgress(2)).toBe(false);
    expect(expectRunningSyncProgress().sessionId).toBe(1);

    expect(useUiStore.getState().recoverStuckSyncProgress(1)).toBe(true);
    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 1,
    });
    expect(consoleWarn).toHaveBeenCalledWith("Cleared stuck sync progress after missing sync-completed event:", {
      kind: "manual_all",
      stage: "account_started",
      total: 2,
      completed: 1,
      activeAccountCount: 1,
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["account-sync-status"],
    });
    expect(useUiStore.getState().recoverStuckSyncProgress(1)).toBe(false);
  });

  it("recovers a stuck session after the timeout without extending it for stale events", () => {
    vi.useFakeTimers();
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "manual_all",
      stage: "started",
      total: 2,
      completed: 0,
    });

    vi.advanceTimersByTime(9 * 60_000);
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_all",
      stage: "account_started",
      total: 1,
      completed: 0,
      account_id: "acc-stale",
      account_name: "Stale",
    });
    expect(useUiStore.getState().syncProgress).toMatchObject({ status: "running", sessionId: 2 });

    vi.advanceTimersByTime(60_000);
    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 2,
    });
    expect(consoleWarn).toHaveBeenCalledOnce();
  });

  it("keeps a newer session running when the previous session timeout expires", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_all",
      stage: "started",
      total: 2,
      completed: 0,
    });

    vi.advanceTimersByTime(9 * 60_000);
    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "started",
      total: 1,
      completed: 0,
    });
    vi.advanceTimersByTime(60_000);
    expect(useUiStore.getState().syncProgress).toMatchObject({ status: "running", sessionId: 2 });

    vi.advanceTimersByTime(9 * 60_000);
    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 2,
    });
  });

  it("reconciles native sync state only for the running session and keeps the latest request", async () => {
    await useUiStore.getState().reconcileSyncProgressWithNativeState();
    expect(getSyncState).not.toHaveBeenCalled();

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_all",
      stage: "started",
      total: 1,
      completed: 0,
    });
    let resolveFirst: (value: Awaited<ReturnType<typeof getSyncState>>) => void = () => {};
    let resolveSecond: (value: Awaited<ReturnType<typeof getSyncState>>) => void = () => {};
    vi.mocked(getSyncState)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSecond = resolve;
        }),
      );

    const first = useUiStore.getState().reconcileSyncProgressWithNativeState();
    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "started",
      total: 1,
      completed: 0,
    });
    const second = useUiStore.getState().reconcileSyncProgressWithNativeState();
    resolveFirst(Result.succeed(false));
    await first;
    expect(useUiStore.getState().syncProgress).toMatchObject({ status: "running", sessionId: 2 });

    resolveSecond(Result.succeed(false));
    await second;
    expect(useUiStore.getState().syncProgress).toEqual({
      status: "settled",
      lastSettledSessionId: 2,
    });
  });

  it("derives manual sync cooldown remaining time and clears it on expiry", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-30T00:00:00.000Z"));
    const setCooldown = useUiStore.getState().setManualSyncCooldownUntil;

    setCooldown(Date.now() + 15_000);
    expect(isManualSyncCoolingDown(useUiStore.getState())).toBe(true);
    expect(getManualSyncCooldownRemainingMs(useUiStore.getState())).toBe(15_000);

    vi.advanceTimersByTime(1_000);
    expect(getManualSyncCooldownRemainingMs(useUiStore.getState())).toBe(14_000);

    vi.advanceTimersByTime(14_000);
    expect(isManualSyncCoolingDown(useUiStore.getState())).toBe(false);
    expect(useUiStore.getState().manualSyncCooldownUntil).toBe(0);
  });

  it("does not let an earlier cooldown ticker clear a newer cooldown", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-30T00:00:00.000Z"));
    const setCooldown = useUiStore.getState().setManualSyncCooldownUntil;

    setCooldown(Date.now() + 15_000);
    vi.advanceTimersByTime(10_000);
    setCooldown(Date.now() + 15_000);
    expect(getManualSyncCooldownRemainingMs(useUiStore.getState())).toBe(15_000);

    vi.advanceTimersByTime(5_000);
    expect(isManualSyncCoolingDown(useUiStore.getState())).toBe(true);
    expect(getManualSyncCooldownRemainingMs(useUiStore.getState())).toBe(10_000);

    vi.advanceTimersByTime(10_000);
    expect(isManualSyncCoolingDown(useUiStore.getState())).toBe(false);
  });

  it("keeps shortcuts help and the command palette mutually exclusive", () => {
    const { openCommandPalette, openShortcutsHelp, toggleCommandPalette } = useUiStore.getState();
    openShortcutsHelp();
    openCommandPalette();
    expect(useUiStore.getState()).toMatchObject({ commandPaletteOpen: true, shortcutsHelpOpen: false });
    openShortcutsHelp();
    expect(useUiStore.getState()).toMatchObject({ commandPaletteOpen: false, shortcutsHelpOpen: true });
    toggleCommandPalette();
    expect(useUiStore.getState()).toMatchObject({ commandPaletteOpen: true, shortcutsHelpOpen: false });
  });

  it("opens, closes, and toggles the command palette", () => {
    useUiStore.getState().openCommandPalette();
    expect(useUiStore.getState().commandPaletteOpen).toBe(true);
    useUiStore.getState().closeCommandPalette();
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);
    useUiStore.getState().toggleCommandPalette();
    expect(useUiStore.getState().commandPaletteOpen).toBe(true);
    useUiStore.getState().toggleCommandPalette();
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);
  });

  it("closes the command palette when the selected account context changes", () => {
    useUiStore.getState().openCommandPalette();
    useUiStore.getState().selectAccount("acc-1");
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);

    useUiStore.getState().openCommandPalette();
    useUiStore.getState().restoreAccountSelection("acc-2");
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);

    useUiStore.getState().openCommandPalette();
    useUiStore.getState().clearSelectedAccount();
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);

    useUiStore.setState({ selectedAccountId: "acc-3" });
    useUiStore.getState().openCommandPalette();
    useUiStore.getState().handleAccountDeleted("acc-3", ["acc-4"]);
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);
  });

  it("resets expanded folders when the selected account context changes", () => {
    useUiStore.setState({ expandedFolderIds: new Set(["folder-1"]) });
    useUiStore.getState().selectAccount("acc-1");
    expect(useUiStore.getState().expandedFolderIds).toEqual(new Set());

    useUiStore.setState({ expandedFolderIds: new Set(["folder-2"]) });
    useUiStore.getState().restoreAccountSelection("acc-2");
    expect(useUiStore.getState().expandedFolderIds).toEqual(new Set());

    useUiStore.setState({ expandedFolderIds: new Set(["folder-3"]) });
    useUiStore.getState().clearSelectedAccount();
    expect(useUiStore.getState().expandedFolderIds).toEqual(new Set());

    useUiStore.setState({
      selectedAccountId: "acc-3",
      expandedFolderIds: new Set(["folder-4"]),
    });
    useUiStore.getState().handleAccountDeleted("acc-3", ["acc-4"]);
    expect(useUiStore.getState().expandedFolderIds).toEqual(new Set());
  });

  it("does not fall back to the deleted account id when handling account deletion", () => {
    setStaleBrowserState();
    useUiStore.setState({
      selectedAccountId: "acc-1",
      settingsAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "article-1",
      accountSetupSession: {
        attemptId: 1,
        accountId: "acc-1",
        owner: "account-detail",
        state: "syncing",
      },
      recentlyReadIds: new Set(["article-1"]),
      retainedArticleIds: new Set(["article-1"]),
    });

    useUiStore.getState().handleAccountDeleted("acc-1", ["acc-1", " acc-2 "]);

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        selectedAccountId: "acc-2",
        settingsAccountId: "acc-2",
        selection: { type: "all" },
        selectedArticleId: null,
        focusedPane: "list",
        accountSetupSession: null,
      }),
    );
    expect(useUiStore.getState().recentlyReadIds).toEqual(new Set());
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());
    expectBrowserStateReset();
  });

  it("clears selected account state when deletion leaves no fallback account", () => {
    useUiStore.setState({
      selectedAccountId: "acc-1",
      settingsAccountId: "acc-1",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "article-1",
    });

    useUiStore.getState().handleAccountDeleted("acc-1", ["acc-1", "   "]);

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        selectedAccountId: null,
        settingsAccountId: null,
        selection: { type: "all" },
        selectedArticleId: null,
        focusedPane: "sidebar",
      }),
    );
  });

  it("tracks account setup verification before an account id exists", () => {
    useUiStore.getState().startAccountSetupVerification();

    const verifyingSession = getAccountSetupSession();
    expect(verifyingSession).toMatchObject({
      owner: "add-account",
      state: "verifying",
    });

    useUiStore.getState().markAccountSetupFailed("acc-new", verifyingSession.attemptId, "Sync failed");
    expect(useUiStore.getState().accountSetupSession).toEqual(verifyingSession);

    const attemptId = startAccountSetup("acc-new", "add-account");
    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-new",
      owner: "add-account",
      state: "syncing",
    });

    useUiStore.getState().markAccountSetupFailed("acc-new", attemptId, "Sync failed");
    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-new",
      owner: "add-account",
      state: "failed",
      errorMessage: "Sync failed",
    });
  });

  it("keeps add-account verification locked at the settings store action boundary", () => {
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: "FreshRss",
    });
    useUiStore.getState().startAccountSetupVerification();

    useUiStore.getState().closeSettings();
    useUiStore.getState().setSettingsCategory("reading");
    useUiStore.getState().openSettingsAccount("acc-1");
    useUiStore.getState().setSettingsAccountsView("acc-1", false);

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        settingsOpen: true,
        settingsCategory: "accounts",
        settingsAccountId: null,
        settingsAddAccount: true,
        settingsAddAccountInitialKind: "FreshRss",
      }),
    );
  });

  it("keeps tracked account setup locked while allowing the active setup account transition", () => {
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: null,
      settingsAddAccount: true,
    });
    startAccountSetup("acc-1", "account-detail");

    useUiStore.getState().setSettingsAccountsView("acc-1", false);
    useUiStore.getState().closeSettings();
    useUiStore.getState().openSettingsAccount("acc-2");
    useUiStore.getState().openSettingsAddAccount();
    useUiStore.getState().setSettingsCategory("reading");

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        settingsOpen: true,
        settingsCategory: "accounts",
        settingsAccountId: "acc-1",
        settingsAddAccount: false,
        settingsAddAccountInitialKind: null,
      }),
    );
  });

  it("keeps account setup transitions scoped to the active attempt", () => {
    useUiStore.getState().startAccountSetupVerification();
    const verifyingSession = getAccountSetupSession();
    useUiStore.getState().markAccountSetupSucceeded("acc-add", verifyingSession.attemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual(verifyingSession);

    const attemptId = startAccountSetup("acc-add", "add-account");
    useUiStore.getState().markAccountSetupSucceeded("acc-other", attemptId);

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-add",
      owner: "add-account",
      state: "syncing",
    });

    expect(useUiStore.getState().startAccountSetup("acc-detail", "account-detail")).toBeNull();
    useUiStore.getState().markAccountSetupFailed("acc-detail", attemptId, "stale account result");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-add",
      owner: "add-account",
      state: "syncing",
    });

    useUiStore.getState().markAccountSetupFailed("acc-add", attemptId, "add-account sync failed");

    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId,
      accountId: "acc-add",
      owner: "add-account",
      state: "failed",
      errorMessage: "add-account sync failed",
    });
  });

  it("opens and closes the subscriptions index workspace", () => {
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
    expect("feedCleanupOpen" in useUiStore.getState()).toBe(false);

    useUiStore.getState().openSubscriptionsIndex();
    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: null,
    });
    expect(useUiStore.getState().focusedPane).toBe("content");
    expect("feedCleanupOpen" in useUiStore.getState()).toBe(false);

    useUiStore.getState().closeSubscriptionsWorkspace();
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
    expect("feedCleanupOpen" in useUiStore.getState()).toBe(false);
    expect(useUiStore.getState().focusedPane).toBe("list");
  });

  it("opens the subscriptions index for a given account without changing the reader account", () => {
    useUiStore.setState({ ...useUiStore.getInitialState(), selectedAccountId: "acc-reader" });

    useUiStore.getState().openSubscriptionsIndex(undefined, undefined, "acc-other");

    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-other",
    });
    expect(useUiStore.getState().selectedAccountId).toBe("acc-reader");
  });

  it("keeps reader article and feed selection unchanged while subscriptions workspace is open", () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      subscriptionsWorkspace: { kind: "index", accountId: null },
      selection: { type: "feed", feedId: "feed-before" },
      selectedArticleId: "article-before",
      contentMode: "reader",
      focusedPane: "content",
      articleNavigationDirection: null,
      retainedArticleIds: new Set(["article-before"]),
    });

    useUiStore.getState().selectFeed("feed-after");
    useUiStore.getState().selectFeedFromCurrentContext("feed-current-context");
    useUiStore.getState().selectArticle("article-after", { navigationDirection: 1 });

    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: null,
    });
    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "feed-before",
    });
    expect(useUiStore.getState().selectedArticleId).toBe("article-before");
    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().focusedPane).toBe("content");
    expect(useUiStore.getState().articleNavigationDirection).toBeNull();
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["article-before"]));
  });

  it("retains each subscriptions index and consumes only the current navigation request", () => {
    const store = useUiStore.getState();
    const first = {
      accountId: "acc-1",
      activeSummaryFilter: "frequent",
      selectedFeedId: "feed-1",
      expandedGroups: {},
      listScrollTop: { scrollTop: 42, layoutGeneration: "feed-1", viewportHeight: 720 },
    } as const;
    const second = { ...first, accountId: "acc-2", selectedFeedId: "feed-2" };
    const request = { accountId: "acc-2", summaryFilter: "stale" } as const;
    store.openSubscriptionsIndex(first);
    store.retainSubscriptionsIndexState(second);
    expect(useUiStore.getState().subscriptionsIndexReturnStates.has("acc-2")).toBe(false);
    store.openSubscriptionsIndex(undefined, request);
    store.switchSubscriptionsAccount("acc-2", first, true);
    expect(useUiStore.getState().subscriptionsWorkspace).toMatchObject({
      accountId: "acc-2",
      navigationRequest: request,
    });

    store.consumeSubscriptionsNavigationRequest({ ...request });
    expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toBe(request);
    store.consumeSubscriptionsNavigationRequest(request);
    expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toBeUndefined();
    store.retainSubscriptionsIndexState(second);
    expect(useUiStore.getState().subscriptionsIndexReturnStates.get("acc-2")).toEqual(second);
    expect(useUiStore.getState().subscriptionsWorkspace?.returnState).toEqual(second);

    store.openSubscriptionsIndex(undefined, request);
    store.switchSubscriptionsAccount("acc-1", second);
    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
      returnState: first,
    });
  });

  it("validates subscriptions index return state before storing it", () => {
    const legacyReturnState: unknown = {
      accountId: " acc-1 ",
      activeSummaryFilter: "review",
      selectedFeedId: " feed-1 ",
      expandedGroups: {
        "group:subscription-list:1-folder:folder-1": false,
      },
      listScrollTop: {
        scrollTop: 18,
        layoutGeneration: "feed-1",
        viewportHeight: 720,
      },
    };
    const returnState = safeParse(SubscriptionsWorkspaceReturnStateSchema, legacyReturnState);
    expect(returnState.success).toBe(true);
    if (!returnState.success) throw new Error("expected legacy subscriptions return state to normalize");

    useUiStore.setState({ selectedAccountId: "acc-1" });
    useUiStore.getState().openSubscriptionsIndex(returnState.output);

    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: "acc-1",
      returnState: {
        accountId: "acc-1",
        activeSummaryFilter: "all",
        selectedFeedId: "feed-1",
        expandedGroups: {
          "group:subscription-list:1-folder:folder-1": false,
        },
        listScrollTop: {
          scrollTop: 18,
          layoutGeneration: "feed-1",
          viewportHeight: 720,
        },
      },
    });

    const arrayExpandedGroupsReturnState: unknown = {
      accountId: "acc-1",
      activeSummaryFilter: "stale",
      selectedFeedId: "feed-1",
      expandedGroups: [],
      listScrollTop: {
        scrollTop: 18,
        layoutGeneration: "feed-1",
        viewportHeight: 720,
      },
    };
    expect(is(SubscriptionsWorkspaceReturnStateSchema, arrayExpandedGroupsReturnState)).toBe(false);

    expect(
      safeParse(SubscriptionsWorkspaceReturnStateSchema, {
        accountId: "acc-1",
        activeSummaryFilter: "stale",
        selectedFeedId: "feed-1",
        expandedGroups: {
          "subscription-list:1-folder:folder-1": false,
        },
        listScrollTop: {
          scrollTop: 18,
          layoutGeneration: "feed-1",
          viewportHeight: 720,
        },
      }).success,
    ).toBe(false);

    expect(
      safeParse(SubscriptionsWorkspaceReturnStateSchema, {
        accountId: "acc-1",
        activeSummaryFilter: "stale",
        selectedFeedId: "feed-1",
        expandedGroups: {},
        listScrollTop: {
          scrollTop: 18,
          layoutGeneration: "feed-1",
          viewportHeight: 720,
        },
        searchQuery: "Example",
      }).success,
    ).toBe(true);

    useUiStore.getState().closeSubscriptionsWorkspace();
    expect(() =>
      useUiStore.getState().openSubscriptionsIndex({
        accountId: "acc-1",
        activeSummaryFilter: "stale",
        selectedFeedId: "feed-1",
        expandedGroups: {},
        listScrollTop: {
          scrollTop: -1,
          layoutGeneration: "feed-1",
          viewportHeight: 720,
        },
      }),
    ).toThrow();
  });

  it("persists and restores the frequent summary filter without throwing at the schema boundary", () => {
    const returnState = {
      accountId: "acc-1",
      activeSummaryFilter: "frequent",
      selectedFeedId: "feed-1",
      expandedGroups: {},
      listScrollTop: {
        scrollTop: 0,
        layoutGeneration: "feed-1",
        viewportHeight: 720,
      },
    } satisfies Parameters<UiStoreState["openSubscriptionsIndex"]>[0];

    expect(safeParse(SubscriptionsWorkspaceReturnStateSchema, returnState).success).toBe(true);
    useUiStore.setState({ selectedAccountId: "acc-1" });
    expect(() => useUiStore.getState().openSubscriptionsIndex(returnState)).not.toThrow();
    expect(useUiStore.getState().subscriptionsWorkspace).toMatchObject({
      kind: "index",
      accountId: "acc-1",
      returnState: { activeSummaryFilter: "frequent" },
    });
  });

  it("selectFeed updates selection", () => {
    useUiStore.getState().selectFeed("f1");
    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "f1",
    });
    expect(useUiStore.getState().selectedArticleId).toBeNull();
  });

  it("keeps reader scroll through browser return but clears it across reader scope changes", () => {
    useUiStore.setState({
      selectedAccountId: "acc-1",
      selectedArticleId: "article-1",
      contentMode: "reader",
      articleReaderScrollPositions: new Map([["article-1", 240]]),
    });

    useUiStore.getState().openBrowser("https://example.com/article-1");
    useUiStore.getState().closeBrowser();
    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().articleReaderScrollPositions.get("article-1")).toBe(240);

    useUiStore.getState().selectFeed("feed-2");
    expect(useUiStore.getState().articleReaderScrollPositions.size).toBe(0);

    useUiStore.setState({
      articleReaderScrollPositions: new Map([["article-1", 240]]),
    });
    useUiStore.getState().selectAccount("acc-2");
    expect(useUiStore.getState().articleReaderScrollPositions.size).toBe(0);
  });

  it("clamps and rounds reader scroll positions before checking for changes", () => {
    const { setArticleReaderScrollPosition } = useUiStore.getState();
    setArticleReaderScrollPosition("a", -4);
    expect(useUiStore.getState().articleReaderScrollPositions.get("a")).toBe(0);
    setArticleReaderScrollPosition("a", 4.5);
    const before = useUiStore.getState();
    expect(before.articleReaderScrollPositions.get("a")).toBe(5);
    setArticleReaderScrollPosition("a", 5.1);
    expect(useUiStore.getState()).toBe(before);
  });

  it("caps articleReaderScrollPositions at the entry limit and evicts the oldest insertion", () => {
    const maxEntries = 100;
    const setScrollPosition = useUiStore.getState().setArticleReaderScrollPosition;
    for (let index = 0; index <= maxEntries; index += 1) {
      setScrollPosition(`article-${index}`, index);
    }

    const scrollPositions = useUiStore.getState().articleReaderScrollPositions;
    expect(scrollPositions.size).toBe(maxEntries);
    expect(scrollPositions.has("article-0")).toBe(false);
    for (let index = 1; index <= maxEntries; index += 1) {
      expect(scrollPositions.get(`article-${index}`)).toBe(index);
    }
  });

  it("keeps an already tracked article when its scroll position is re-set", () => {
    const maxEntries = 100;
    const setScrollPosition = useUiStore.getState().setArticleReaderScrollPosition;
    for (let index = 0; index < maxEntries; index += 1) {
      setScrollPosition(`article-${index}`, index);
    }

    setScrollPosition("article-0", 500);

    const scrollPositions = useUiStore.getState().articleReaderScrollPositions;
    expect(scrollPositions.size).toBe(maxEntries);
    expect(scrollPositions.get("article-0")).toBe(500);
    for (let index = 1; index < maxEntries; index += 1) {
      expect(scrollPositions.get(`article-${index}`)).toBe(index);
    }
  });

  it("prunes the closed article scroll position on clearArticle and keeps others", () => {
    useUiStore.setState({
      selectedArticleId: "article-1",
      articleReaderScrollPositions: new Map([
        ["article-1", 240],
        ["article-2", 480],
      ]),
    });

    useUiStore.getState().clearArticle();

    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expect(useUiStore.getState().contentMode).toBe("empty");
    expect(useUiStore.getState().articleReaderScrollPositions).toEqual(new Map([["article-2", 480]]));
  });

  it("context-aware selection returns feeds and folders to unread outside starred context and opens tags with all", () => {
    useUiStore.setState({ viewMode: "all", selection: { type: "all" } });

    useUiStore.getState().selectFeedFromCurrentContext("feed-1");
    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "feed-1",
    });
    expect(useUiStore.getState().viewMode).toBe("unread");

    useUiStore.getState().selectFolderFromCurrentContext("folder-1");
    expect(useUiStore.getState().selection).toEqual({
      type: "folder",
      folderId: "folder-1",
    });
    expect(useUiStore.getState().viewMode).toBe("unread");
    expect(useUiStore.getState().expandedFolderIds.has("folder-1")).toBe(true);

    useUiStore.getState().selectTagFromCurrentContext("tag-1");
    expect(useUiStore.getState().selection).toEqual({
      type: "tag",
      tagId: "tag-1",
    });
    expect(useUiStore.getState().viewMode).toBe("all");
  });

  it("context-aware selection preserves starred context for feeds and folders and opens tags with all", () => {
    useUiStore.setState({
      selection: { type: "smart", kind: "starred" },
      viewMode: "all",
    });
    useUiStore.getState().selectFeedFromCurrentContext("feed-1");
    expect(useUiStore.getState().selection).toEqual({
      type: "feed",
      feedId: "feed-1",
    });
    expect(useUiStore.getState().viewMode).toBe("starred");

    useUiStore.setState({ selection: { type: "all" }, viewMode: "starred" });
    useUiStore.getState().selectFolderFromCurrentContext("folder-1");
    expect(useUiStore.getState().selection).toEqual({
      type: "folder",
      folderId: "folder-1",
    });
    expect(useUiStore.getState().viewMode).toBe("starred");

    useUiStore.setState({
      selection: { type: "smart", kind: "starred" },
      viewMode: "all",
    });
    useUiStore.getState().selectTagFromCurrentContext("tag-1");
    expect(useUiStore.getState().selection).toEqual({
      type: "tag",
      tagId: "tag-1",
    });
    expect(useUiStore.getState().viewMode).toBe("all");
  });

  it("keeps the current footer filter when selecting a feed", () => {
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectFeed("f1");
    expect(useUiStore.getState().viewMode).toBe("all");

    useUiStore.getState().setViewMode("starred");
    useUiStore.getState().selectFeed("f2");
    expect(useUiStore.getState().viewMode).toBe("starred");
  });

  it("selectSmartView('unread') keeps unread as a complete smart view without footer filtering", () => {
    useUiStore.getState().setViewMode("starred");
    useUiStore.getState().selectSmartView("unread");

    expect(useUiStore.getState().selection).toEqual({
      type: "smart",
      kind: "unread",
    });
    expect(useUiStore.getState().viewMode).toBe("unread");
  });

  it("selectSmartView('starred') selects the starred footer filter", () => {
    useUiStore.getState().setViewMode("starred");
    useUiStore.getState().selectSmartView("starred");

    expect(useUiStore.getState().selection).toEqual({
      type: "smart",
      kind: "starred",
    });
    expect(useUiStore.getState().viewMode).toBe("starred");

    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectSmartView("starred");
    expect(useUiStore.getState().viewMode).toBe("starred");
  });

  it("selectSmartView('recent') selects the all footer filter", () => {
    useUiStore.getState().setViewMode("starred");
    useUiStore.getState().selectSmartView("recent");

    expect(useUiStore.getState().selection).toEqual({
      type: "smart",
      kind: "recent",
    });
    expect(useUiStore.getState().viewMode).toBe("all");

    useUiStore.getState().setViewMode("unread");
    useUiStore.getState().selectSmartView("recent");
    expect(useUiStore.getState().viewMode).toBe("all");
  });

  it("keeps the current footer filter when changing list scopes", () => {
    useUiStore.getState().setViewMode("starred");
    useUiStore.getState().selectFolder("folder-1");
    expect(useUiStore.getState().viewMode).toBe("starred");

    useUiStore.getState().setViewMode("all");
    useUiStore.getState().selectTag("tag-1");
    expect(useUiStore.getState().viewMode).toBe("all");

    useUiStore.getState().setViewMode("starred");
    useUiStore.getState().selectAll();
    expect(useUiStore.getState().viewMode).toBe("starred");
  });

  it("falls back from a deleted selected tag and ignores unrelated deleted tags", () => {
    useUiStore.getState().selectTag("tag-1");
    useUiStore.getState().selectArticle("article-1");
    setStaleBrowserState();

    useUiStore.getState().handleTagDeleted("tag-2");

    expect(useUiStore.getState().selection).toEqual({
      type: "tag",
      tagId: "tag-1",
    });
    expect(useUiStore.getState().browserUrl).toBe("https://example.com/preview");

    useUiStore.getState().handleTagDeleted("tag-1");

    expect(useUiStore.getState().selection).toEqual({ type: "all" });
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expectBrowserStateReset();
  });

  it("clears stale browser state when switching reader scopes", () => {
    const cases = [
      ["selectAccount", () => useUiStore.getState().selectAccount("acc-1")],
      ["selectFeed", () => useUiStore.getState().selectFeed("feed-1")],
      ["selectFeedFromCurrentContext", () => useUiStore.getState().selectFeedFromCurrentContext("feed-1")],
      ["selectSmartView", () => useUiStore.getState().selectSmartView("unread")],
      ["selectTag", () => useUiStore.getState().selectTag("tag-1")],
      ["selectTagFromCurrentContext", () => useUiStore.getState().selectTagFromCurrentContext("tag-1")],
    ] as const;

    for (const [name, runAction] of cases) {
      useUiStore.setState(useUiStore.getInitialState());
      setStaleBrowserState();

      runAction();

      expectBrowserStateReset();
      expect(useUiStore.getState().focusedPane, name).toBe("list");
    }
  });

  it("selectArticle sets reader mode", () => {
    useUiStore.getState().selectArticle("a1");
    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().selectedArticleId).toBe("a1");
  });

  it("tracks automatic article landing as preview", () => {
    useUiStore.getState().selectArticle("a1", { engagement: "preview" });

    expect(useUiStore.getState().selectedArticleId).toBe("a1");
    expect(useUiStore.getState().articleEngagement).toBe("preview");
  });

  it("defaults direct selection to reading and promotes the same previewed article", () => {
    useUiStore.getState().selectArticle("a1", { engagement: "preview" });
    useUiStore.getState().selectArticle("a1");

    expect(useUiStore.getState().selectedArticleId).toBe("a1");
    expect(useUiStore.getState().articleEngagement).toBe("reading");
  });

  it("keeps selected articles retained in unread mode until the screen changes", () => {
    useUiStore.getState().retainArticle("art-1");
    useUiStore.getState().selectArticle("art-1");
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));

    useUiStore.getState().selectArticle("art-2");
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1", "art-2"]));
  });

  it("does not change retained articles when selecting in all mode", () => {
    useUiStore.getState().setViewMode("all");
    useUiStore.getState().retainArticle("art-1");

    useUiStore.getState().selectArticle("art-2");

    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("openBrowser switches mode", () => {
    useUiStore.getState().openBrowser("https://ex.com");
    expect(useUiStore.getState().contentMode).toBe("browser");
    expect(useUiStore.getState().browserUrl).toBe("https://ex.com");
    expect(useUiStore.getState().focusedPane).toBe("content");
  });

  it("retains the browser article owner across selection until navigation or reset", () => {
    useUiStore.getState().selectArticle("article-1");
    useUiStore.getState().openBrowser("https://other.example.com/intentional");
    expect(useUiStore.getState().browserArticleId).toBe("article-1");
    useUiStore.getState().selectArticle("article-2");
    expect(useUiStore.getState().browserArticleId).toBe("article-1");
    useUiStore.getState().openBrowser("https://example.com/article-2");
    expect(useUiStore.getState().browserArticleId).toBe("article-2");
    useUiStore.getState().closeBrowser();
    expect(useUiStore.getState().browserArticleId).toBeNull();
    useUiStore.getState().clearArticle();
    useUiStore.getState().openBrowser("https://example.com/site");
    expect(useUiStore.getState().browserArticleId).toBeNull();
  });

  it("keeps browser navigation and buffered close actions as a store contract", () => {
    useUiStore.getState().setBrowserNavigationState({ canGoBack: true, canGoForward: false });
    useUiStore.getState().setBrowserCloseInFlight(true);
    useUiStore.getState().setPendingBrowserCloseAction("next-article");
    useUiStore.getState().setPendingBrowserCloseAction("prev-feed");

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        browserNavigationState: { canGoBack: true, canGoForward: false },
        browserCloseInFlight: true,
        pendingBrowserCloseAction: "prev-feed",
        pendingBrowserCloseActionQueue: ["next-article", "prev-feed"],
      }),
    );

    useUiStore.getState().setPendingBrowserCloseAction(null);
    useUiStore.getState().setBrowserCloseInFlight(false);

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        browserCloseInFlight: false,
        pendingBrowserCloseAction: null,
        pendingBrowserCloseActionQueue: [],
      }),
    );
  });

  it("closeBrowser returns to reader and list focus if article selected", () => {
    useUiStore.getState().selectArticle("a1");
    useUiStore.getState().closeSidebar();
    useUiStore.getState().openBrowser("https://ex.com");
    useUiStore.getState().closeBrowser();
    expect(useUiStore.getState().contentMode).toBe("reader");
    expect(useUiStore.getState().focusedPane).toBe("list");
    expect(useUiStore.getState().sidebarOpen).toBe(true);
  });

  it("closeBrowser returns to the list when no article is selected", () => {
    useUiStore.getState().setFocusedPane("sidebar");
    useUiStore.getState().closeSidebar();
    useUiStore.getState().openBrowser("https://ex.com");
    useUiStore.getState().closeBrowser();

    expect(useUiStore.getState().contentMode).toBe("empty");
    expect(useUiStore.getState().browserUrl).toBeNull();
    expect(useUiStore.getState().focusedPane).toBe("list");
    expect(useUiStore.getState().sidebarOpen).toBe(true);
  });

  it("closeBrowser clears in-flight browser state and returns focus to the list", () => {
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com",
      browserCloseInFlight: true,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      focusedPane: "sidebar",
    });

    useUiStore.getState().closeBrowser();

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        contentMode: "reader",
        browserUrl: null,
        browserNavigationState: null,
        browserCloseInFlight: false,
        pendingBrowserCloseAction: null,
        pendingBrowserCloseActionQueue: [],
        sidebarOpen: true,
        focusedPane: "list",
      }),
    );

    useUiStore.setState({
      selectedArticleId: null,
      contentMode: "browser",
      browserUrl: "https://example.com",
      browserCloseInFlight: true,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      focusedPane: "content",
    });

    useUiStore.getState().closeBrowser();

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        contentMode: "empty",
        browserUrl: null,
        browserNavigationState: null,
        browserCloseInFlight: false,
        pendingBrowserCloseAction: null,
        pendingBrowserCloseActionQueue: [],
        focusedPane: "list",
      }),
    );
  });

  it("forcing Web Preview off exits browser mode and restores sidebar navigation", () => {
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com",
      browserNavigationState: { canGoBack: true, canGoForward: false },
      browserCloseInFlight: true,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      sidebarOpen: false,
      focusedPane: "content",
    });

    useUiStore.getState().setWebPreviewSessionMode("forced-off");

    expect(useUiStore.getState()).toEqual(
      expect.objectContaining({
        webPreviewSessionMode: "forced-off",
        contentMode: "reader",
        browserUrl: null,
        browserNavigationState: null,
        browserCloseInFlight: false,
        pendingBrowserCloseAction: null,
        pendingBrowserCloseActionQueue: [],
        sidebarOpen: true,
        focusedPane: "list",
      }),
    );
  });

  it("toggleFolder adds and removes", () => {
    useUiStore.getState().toggleFolder("f1");
    expect(useUiStore.getState().expandedFolderIds.has("f1")).toBe(true);
    useUiStore.getState().toggleFolder("f1");
    expect(useUiStore.getState().expandedFolderIds.has("f1")).toBe(false);
  });

  it("focuses the list pane for list-oriented selections", () => {
    useUiStore.getState().setFocusedPane("sidebar");
    useUiStore.getState().selectAccount("acc-1");
    expect(useUiStore.getState().focusedPane).toBe("list");

    useUiStore.getState().setFocusedPane("sidebar");
    useUiStore.getState().selectFolder("folder-1");
    expect(useUiStore.getState().focusedPane).toBe("list");

    useUiStore.getState().setFocusedPane("sidebar");
    useUiStore.getState().selectSmartView("unread");
    expect(useUiStore.getState().focusedPane).toBe("list");

    useUiStore.getState().setFocusedPane("sidebar");
    useUiStore.getState().selectAll();
    expect(useUiStore.getState().focusedPane).toBe("list");
  });

  it("keeps settings state stable when reader selection actions run", () => {
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "acc-settings",
      settingsAddAccount: false,
      settingsAddAccountInitialKind: null,
      settingsLoading: true,
    });
    const before = getSettingsStateSnapshot(useUiStore.getState());

    useUiStore.getState().selectFeed("feed-1");

    expect(getSettingsStateSnapshot(useUiStore.getState())).toEqual(before);
  });

  it("keeps reader state stable when settings navigation actions run", () => {
    useUiStore.setState({
      selectedAccountId: "acc-reader",
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "article-1",
      viewMode: "starred",
      contentMode: "reader",
      browserUrl: null,
    });
    const before = getReaderStateSnapshot(useUiStore.getState());

    useUiStore.getState().openSettingsAccount("acc-settings");
    useUiStore.getState().setSettingsLoading(true);
    useUiStore.getState().closeSettings();

    expect(getReaderStateSnapshot(useUiStore.getState())).toEqual(before);
  });

  it("resets settings loading when settings close", () => {
    useUiStore.getState().openSettings("sync");
    useUiStore.getState().setSettingsLoading(true);

    useUiStore.getState().closeSettings();

    expect(useUiStore.getState().settingsLoading).toBe(false);
  });

  it("clears retained articles when the user changes the current screen", () => {
    useUiStore.getState().retainArticle("art-1");
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set(["art-1"]));

    useUiStore.getState().setViewMode("starred");
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());

    useUiStore.getState().retainArticle("art-2");
    useUiStore.getState().selectFeed("feed-1");
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());
  });

  it("toggleSidebar closes the wide sidebar and falls back to the content pane when needed", () => {
    useUiStore.setState({
      layoutMode: "wide",
      focusedPane: "sidebar",
      selectedArticleId: "art-1",
      contentMode: "reader",
    });

    useUiStore.getState().toggleSidebar();

    expect(useUiStore.getState().sidebarOpen).toBe(false);
    expect(useUiStore.getState().focusedPane).toBe("content");
  });

  it("openSidebar reopens the sidebar and focuses it", () => {
    useUiStore.setState({
      layoutMode: "wide",
      sidebarOpen: false,
      focusedPane: "content",
      selectedArticleId: "art-1",
      contentMode: "reader",
    });

    useUiStore.getState().openSidebar();

    expect(useUiStore.getState().sidebarOpen).toBe(true);
    expect(useUiStore.getState().focusedPane).toBe("sidebar");
  });

  it("opens, closes, and toggles the transient account pane", () => {
    useUiStore.getState().openAccountPane();
    expect(useUiStore.getState().accountPaneOpen).toBe(true);

    useUiStore.getState().toggleAccountPane();
    expect(useUiStore.getState().accountPaneOpen).toBe(false);

    useUiStore.getState().toggleAccountPane();
    expect(useUiStore.getState().accountPaneOpen).toBe(true);

    useUiStore.getState().closeAccountPane();
    expect(useUiStore.getState().accountPaneOpen).toBe(false);
  });

  it("closes the account pane when navigation leaves the account rail context", () => {
    useUiStore.setState({ accountPaneOpen: true });

    useUiStore.getState().selectAccount("acc-1");
    expect(useUiStore.getState().accountPaneOpen).toBe(false);

    useUiStore.setState({ accountPaneOpen: true, focusedPane: "sidebar" });
    useUiStore.getState().closeSidebar();
    expect(useUiStore.getState().accountPaneOpen).toBe(false);

    useUiStore.setState({ accountPaneOpen: true });
    useUiStore.getState().openSubscriptionsIndex();
    expect(useUiStore.getState().accountPaneOpen).toBe(false);
  });

  it("falls back the selected reader account when the current account is deleted", () => {
    useUiStore.setState({
      selectedAccountId: "acc-1",
      accountPaneOpen: true,
      selection: { type: "feed", feedId: "feed-1" },
      selectedArticleId: "article-1",
      contentMode: "reader",
      browserUrl: "https://example.com/deleted-account",
      browserNavigationState: { canGoBack: true, canGoForward: true },
      browserCloseInFlight: true,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      viewMode: "starred",
      focusedPane: "content",
      recentlyReadIds: new Set(["article-1"]),
      retainedArticleIds: new Set(["article-1"]),
      accountSetupSession: {
        attemptId: 1,
        accountId: "acc-1",
        owner: "account-detail",
        state: "syncing",
      },
    });

    useUiStore.getState().handleAccountDeleted("acc-1", ["acc-2"]);

    expect(useUiStore.getState().selectedAccountId).toBe("acc-2");
    expect(useUiStore.getState().accountPaneOpen).toBe(false);
    expect(useUiStore.getState().selection).toEqual({ type: "all" });
    expect(useUiStore.getState().selectedArticleId).toBeNull();
    expect(useUiStore.getState().contentMode).toBe("empty");
    expect(useUiStore.getState().browserUrl).toBeNull();
    expect(useUiStore.getState().browserNavigationState).toBeNull();
    expect(useUiStore.getState().browserCloseInFlight).toBe(false);
    expect(useUiStore.getState().pendingBrowserCloseAction).toBeNull();
    expect(useUiStore.getState().pendingBrowserCloseActionQueue).toEqual([]);
    expect(useUiStore.getState().viewMode).toBe("unread");
    expect(useUiStore.getState().focusedPane).toBe("list");
    expect(useUiStore.getState().recentlyReadIds).toEqual(new Set());
    expect(useUiStore.getState().retainedArticleIds).toEqual(new Set());
    expect(useUiStore.getState().accountSetupSession).toBeNull();

    useUiStore.getState().handleAccountDeleted("acc-2", []);

    expect(useUiStore.getState().selectedAccountId).toBeNull();
    expect(useUiStore.getState().focusedPane).toBe("sidebar");
  });

  it("falls back settings account detail without changing unrelated reader or setup state", () => {
    useUiStore.setState({
      selectedAccountId: "reader-acc",
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "acc-1",
      settingsAddAccount: false,
      settingsAddAccountInitialKind: null,
      accountSetupSession: {
        attemptId: 1,
        accountId: "setup-acc",
        owner: "account-detail",
        state: "syncing",
      },
    });

    useUiStore.getState().handleAccountDeleted("acc-1", ["acc-2"]);

    expect(useUiStore.getState().selectedAccountId).toBe("reader-acc");
    expect(useUiStore.getState().accountSetupSession).toEqual({
      attemptId: 1,
      accountId: "setup-acc",
      owner: "account-detail",
      state: "syncing",
    });
    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().settingsCategory).toBe("accounts");
    expect(useUiStore.getState().settingsAccountId).toBe("acc-2");
    expect(useUiStore.getState().settingsAddAccount).toBe(false);
    expect(useUiStore.getState().settingsAddAccountInitialKind).toBeNull();

    useUiStore.getState().handleAccountDeleted("acc-2", []);

    expect(useUiStore.getState().selectedAccountId).toBe("reader-acc");
    expect(useUiStore.getState().settingsCategory).toBe("accounts");
    expect(useUiStore.getState().settingsAccountId).toBeNull();
    expect(useUiStore.getState().settingsAddAccount).toBe(false);
    expect(useUiStore.getState().settingsAddAccountInitialKind).toBeNull();
  });

  it("blocks user-facing settings navigation actions while account setup is locked", () => {
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "acc-setup",
      settingsAddAccount: false,
      accountSetupSession: {
        attemptId: 1,
        accountId: "acc-setup",
        owner: "account-detail",
        state: "syncing",
      },
    });

    useUiStore.getState().closeSettings();
    useUiStore.getState().setSettingsCategory("reading");
    useUiStore.getState().openSettingsAccount("acc-other");
    useUiStore.getState().openSettingsAddAccount("FreshRss");
    useUiStore.getState().setSettingsAccountId("acc-other");
    useUiStore.getState().setSettingsAddAccount(true);

    expect(getSettingsStateSnapshot(useUiStore.getState())).toEqual({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "acc-setup",
      settingsAddAccount: false,
      settingsAddAccountInitialKind: null,
      settingsLoading: false,
    });

    useUiStore.getState().setSettingsAccountsView("acc-setup", false);
    expect(useUiStore.getState().settingsAccountId).toBe("acc-setup");
  });

  it("replaces the previous toast dismiss timer when showing another transient toast", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("First");
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS - 1);

    useUiStore.getState().showToast("Second");
    vi.advanceTimersByTime(1);

    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second" });

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS - 2);
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second" });

    vi.advanceTimersByTime(1);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("queues toast live-region announcements independently from the visible toast", () => {
    useUiStore.getState().showToast({ message: "Downloading", persistent: true });
    useUiStore.getState().showToast("Saved");

    expect(useUiStore.getState().toastMessage).toEqual({ message: "Saved" });
    expect(useUiStore.getState().toastAnnouncements.map((announcement) => announcement.message)).toEqual([
      "Downloading",
      "Saved",
    ]);

    useUiStore.getState().clearToast();

    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().toastAnnouncements.map((announcement) => announcement.message)).toEqual([
      "Downloading",
      "Saved",
    ]);
  });

  it("suppresses duplicate adjacent toast announcements", () => {
    useUiStore.getState().showToast("Saved");
    useUiStore.getState().showToast("Saved");
    useUiStore.getState().showToast("Copied");

    expect(useUiStore.getState().toastAnnouncements.map((announcement) => announcement.message)).toEqual([
      "Saved",
      "Copied",
    ]);
  });

  it("removes one toast announcement without changing the visible toast", () => {
    useUiStore.getState().showToast({ message: "First", persistent: true });
    useUiStore.getState().showToast({ message: "Second", persistent: true });

    const firstAnnouncement = useUiStore.getState().toastAnnouncements[0];
    if (firstAnnouncement === undefined) {
      throw new Error("Expected the first toast announcement to exist.");
    }

    useUiStore.getState().clearToastAnnouncement(firstAnnouncement.id);

    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second", persistent: true });
    expect(useUiStore.getState().toastAnnouncements.map((announcement) => announcement.message)).toEqual(["Second"]);
  });

  it("replaces a displaced operation toast and ignores late replacements for the old toast", () => {
    vi.useFakeTimers();
    const { showToast } = useUiStore.getState();
    const added: ToastData = { message: "Added", variant: "feed-added" };
    const recovery: ToastData = { message: "Reconnect", variant: "sync-recovery", persistent: true };
    const updated: ToastData = { ...added, message: "Added two feeds" };
    showToast(added);
    showToast(recovery);
    showToast(updated, { replaceCurrent: added });
    const before = useUiStore.getState();
    expect(before.toastMessage).toBe(recovery);
    expect(before.operationToast).toBe(updated);

    showToast("Late update", { replaceCurrent: added });
    expect(useUiStore.getState()).toBe(before);
  });

  it("keeps actionable sync recovery visible while stacking a newer error notice", () => {
    vi.useFakeTimers();

    const failure = { message: "Account A needs access", persistent: true, variant: "sync-recovery" } as const;
    useUiStore.getState().showToast(failure);
    useUiStore.getState().showToast("Copied");
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS * 2);

    expect(useUiStore.getState().toastMessage).toBe(failure);
    useUiStore.getState().showToast({ message: "Retry failed", severity: "error" });
    expect(useUiStore.getState().toastMessage).toBe(failure);
    expect(useUiStore.getState().toastStack).toEqual([
      expect.objectContaining({ message: "Retry failed", severity: "error" }),
    ]);

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastStack).toEqual([]);
    expect(useUiStore.getState().toastMessage).toBe(failure);
  });

  it("stacks transient ordinary toasts newest-first and caps the visible stack at three", () => {
    useUiStore.getState().showToast("First");
    useUiStore.getState().showToast("Second");
    useUiStore.getState().showToast("Third");
    useUiStore.getState().showToast("Fourth");

    const state = useUiStore.getState();
    expect(state.toastMessage).toEqual({ message: "Fourth" });
    expect(state.toastStack).toEqual([{ message: "Third" }, { message: "Second" }]);
  });

  it("keeps recovery visible and reachable while ordinary and error notices keep arriving", () => {
    const failure = { message: "Account A needs access", persistent: true, variant: "sync-recovery" } as const;
    useUiStore.getState().showToast(failure);
    useUiStore.getState().showToast("One");
    useUiStore.getState().showToast("Two");
    useUiStore.getState().showToast({ message: "Retry failed", severity: "error" });
    useUiStore.getState().showToast("Four");

    const state = useUiStore.getState();
    expect(state.toastMessage).toBe(failure);
    expect(state.toastStack.map((toast) => toast.message)).toEqual(["Four", "Retry failed", "Two"]);
  });

  it("does not evict persistent actionable notices from the stack display cap", () => {
    const failure = { message: "Reconnect", persistent: true, variant: "sync-recovery" } as const;
    const actionable = {
      message: "Open feed errors",
      severity: "warning" as const,
      persistent: true,
      actions: [{ label: "Open", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(failure);
    useUiStore.getState().showToast(actionable);
    useUiStore.getState().showToast("One");
    useUiStore.getState().showToast("Two");
    useUiStore.getState().showToast("Three");

    const state = useUiStore.getState();
    expect(state.toastMessage).toBe(failure);
    expect(state.toastStack).toContainEqual(actionable);
    expect(state.toastStack.map((toast) => toast.message)).toEqual(["Three", "Two", "One", "Open feed errors"]);
  });

  it("retains an ordinary persistent error when newer notices arrive and after timers expire", () => {
    vi.useFakeTimers();
    const error: ToastData = { message: "Persistent failure", severity: "error", persistent: true };
    useUiStore.getState().showToast(error);
    useUiStore.getState().showToast("Saved");

    let state = useUiStore.getState();
    expect(state.toastMessage).toEqual({ message: "Saved" });
    expect(state.toastStack).toEqual([error]);

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    state = useUiStore.getState();
    expect(state.toastMessage).toBe(error);
    expect(state.toastStack).toEqual([]);

    useUiStore.getState().clearToast(error);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("keeps a stacked persistent error through ordinary cap saturation and timer expiry", () => {
    vi.useFakeTimers();
    const recovery = {
      message: "Reconnect",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry", onClick: vi.fn() }],
    };
    const error: ToastData = { message: "Persistent failure", severity: "error", persistent: true };
    useUiStore.getState().showToast(recovery);
    useUiStore.getState().showToast(error);
    for (const notice of ["One", "Two", "Three", "Four", "Five"]) {
      useUiStore.getState().showToast(notice);
    }

    let state = useUiStore.getState();
    expect(state.toastMessage).toBe(recovery);
    expect(state.toastStack).toContainEqual(error);
    expect(state.toastStack.filter((toast) => !toast.persistent).map((toast) => toast.message)).toEqual([
      "Five",
      "Four",
      "Three",
    ]);

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    state = useUiStore.getState();
    expect(state.toastMessage).toBe(recovery);
    expect(state.toastStack).toEqual([error]);

    useUiStore.getState().clearToast(error);
    expect(useUiStore.getState().toastStack).toEqual([]);
  });

  it("replaces progress updates in place while recovery remains visible", () => {
    const failure = { message: "Reconnect", persistent: true, variant: "sync-recovery" } as const;
    useUiStore.getState().showToast(failure);
    useUiStore.getState().showToast({ message: "Downloading 10%", persistent: true, variant: "update", progress: 10 });
    useUiStore.getState().showToast({ message: "Downloading 20%", persistent: true, variant: "update", progress: 20 });

    const state = useUiStore.getState();
    expect(state.toastMessage).toBe(failure);
    expect(state.toastStack).toHaveLength(1);
    expect(state.toastStack[0]).toMatchObject({ message: "Downloading 20%", progress: 20, variant: "update" });
  });

  it("caps only ordinary stack cards and keeps protected actions with a new ordinary notice", () => {
    vi.useFakeTimers();
    const recovery = {
      message: "Reconnect",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry", onClick: vi.fn() }],
    };
    const protectedCards = [1, 2, 3].map((index) => ({
      message: `Action ${index}`,
      persistent: true,
      actions: [{ label: `Run ${index}`, onClick: vi.fn() }],
    }));
    useUiStore.getState().showToast(recovery);
    for (const card of protectedCards) useUiStore.getState().showToast(card);
    useUiStore.getState().showToast("New ordinary");

    let state = useUiStore.getState();
    expect(state.toastMessage).toBe(recovery);
    expect(state.toastStack).toContainEqual(expect.objectContaining({ message: "New ordinary" }));
    for (const card of protectedCards) expect(state.toastStack).toContainEqual(card);
    expect(vi.getTimerCount()).toBe(1);

    useUiStore.getState().showToast("Second ordinary");
    useUiStore.getState().showToast("Third ordinary");
    useUiStore.getState().showToast("Fourth ordinary");
    state = useUiStore.getState();
    expect(state.toastStack.map((toast) => toast.message)).toEqual([
      "Fourth ordinary",
      "Third ordinary",
      "Second ordinary",
      "Action 3",
      "Action 2",
      "Action 1",
    ]);
    expect(vi.getTimerCount()).toBe(3);

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    state = useUiStore.getState();
    expect(state.toastMessage).toBe(recovery);
    for (const card of protectedCards) expect(state.toastStack).toContainEqual(card);
    expect(state.toastStack.filter((toast) => !toast.persistent)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retains multiple recovery notices and update progress without overwriting either", () => {
    const recoveryA = {
      message: "Recover A",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry A", onClick: vi.fn() }],
    };
    const recoveryB = {
      message: "Recover B",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry B", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(recoveryA);
    useUiStore.getState().showToast(recoveryB);

    let state = useUiStore.getState();
    expect(state.toastMessage).toBe(recoveryB);
    expect(state.toastStack).toContainEqual(recoveryA);

    const update = {
      message: "Downloading 10%",
      persistent: true,
      variant: "update" as const,
      progress: 10,
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(update);
    const nextUpdate = { ...update, message: "Downloading 20%", progress: 20 };
    useUiStore.getState().showToast(nextUpdate);
    state = useUiStore.getState();
    expect(state.toastMessage).toBe(recoveryB);
    expect(state.toastStack).toContainEqual(recoveryA);
    expect(state.toastStack).toContainEqual(nextUpdate);
    expect(state.toastStack.filter((toast) => toast.variant === "update")).toHaveLength(1);

    useUiStore.getState().clearToast(recoveryA);
    state = useUiStore.getState();
    expect(state.toastStack).not.toContainEqual(recoveryA);
    expect(state.toastStack).toContainEqual(nextUpdate);
    expect(state.toastMessage).toBe(recoveryB);
  });

  it("retains update progress when a recovery arrives after it", () => {
    const update = {
      message: "Downloading 10%",
      persistent: true,
      variant: "update" as const,
      progress: 10,
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    const recovery = {
      message: "Reconnect",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(update);
    useUiStore.getState().showToast(recovery);
    useUiStore.getState().showToast({ ...update, message: "Downloading 30%", progress: 30 });

    const state = useUiStore.getState();
    expect(state.toastMessage).toBe(recovery);
    expect(state.toastStack).toContainEqual(
      expect.objectContaining({ message: "Downloading 30%", progress: 30, variant: "update" }),
    );
  });

  it("updates progress in place when it is already retained in the stack behind an ordinary notice", () => {
    const update = {
      message: "Downloading 10%",
      persistent: true,
      variant: "update" as const,
      progress: 10,
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(update);
    useUiStore.getState().showToast("Copied");
    useUiStore.getState().showToast({ ...update, message: "Downloading 40%", progress: 40 });

    const state = useUiStore.getState();
    expect(state.toastMessage).toEqual({ message: "Copied" });
    expect(state.toastStack.filter((toast) => toast.variant === "update")).toHaveLength(1);
    expect(state.toastStack.find((toast) => toast.variant === "update")).toMatchObject({
      message: "Downloading 40%",
      progress: 40,
    });
  });

  it("preserves toast identity across coalescing, replacement, and progress updates", () => {
    const keepToast = (id: string): ToastData => {
      const compose = (items: ToastCoalesceItem[]) => ({
        message: `Kept ${items.map((item) => item.label).join("/")}`,
        actions: [{ label: "Undo", onClick: vi.fn() }],
      });
      const items = [{ id, label: id.toUpperCase() }];
      return { ...compose(items), coalesce: { key: "keep", items, compose } };
    };
    useUiStore.getState().showToast(keepToast("a"));
    const first = useUiStore.getState().toastMessage;
    if (!first) throw new Error("Expected a toast");
    const firstId = getToastIdentityId(first);
    useUiStore.getState().showToast(keepToast("b"));
    const merged = useUiStore.getState().toastMessage;
    if (!merged) throw new Error("Expected a merged toast");
    expect(merged).not.toBe(first);
    expect(getToastIdentityId(merged)).toBe(firstId);

    const replacementTarget: ToastData = { message: "Replace me" };
    useUiStore.getState().showToast(replacementTarget);
    const targetId = getToastIdentityId(replacementTarget);
    const replacement: ToastData = { message: "Replaced" };
    useUiStore.getState().showToast(replacement, { replaceCurrent: replacementTarget });
    expect(useUiStore.getState().toastMessage).toBe(replacement);
    expect(getToastIdentityId(replacement)).toBe(targetId);

    const update: ToastData = { message: "Downloading 10%", persistent: true, variant: "update", progress: 10 };
    useUiStore.getState().showToast(update);
    const updateId = getToastIdentityId(update);
    const nextUpdate: ToastData = { ...update, message: "Downloading 20%", progress: 20 };
    useUiStore.getState().showToast(nextUpdate);
    expect(useUiStore.getState().toastMessage).toBe(nextUpdate);
    expect(getToastIdentityId(nextUpdate)).toBe(updateId);
  });

  it("clears timers for trimmed and replaced toasts without scheduling orphan timers", () => {
    vi.useFakeTimers();
    useUiStore.getState().showToast("First");
    useUiStore.getState().showToast("Second");
    useUiStore.getState().showToast("Third");
    expect(vi.getTimerCount()).toBe(3);
    const fourth = { message: "Fourth" };
    useUiStore.getState().showToast(fourth);
    expect(useUiStore.getState().toastMessage).toEqual(fourth);
    expect(vi.getTimerCount()).toBe(3);

    const replacement = { message: "Replacement" };
    useUiStore.getState().showToast(replacement, { replaceCurrent: fourth });
    expect(useUiStore.getState().toastMessage).toEqual(replacement);
    expect(vi.getTimerCount()).toBe(3);

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().toastStack).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("auto-dismisses transient informational update notices while retaining persistent update progress", () => {
    vi.useFakeTimers();
    const upToDate: ToastData = {
      message: "You're up to date",
      variant: "update",
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(upToDate);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastMessage).toBeNull();

    const updatedTo: ToastData = {
      message: "Updated to v1.2.3",
      variant: "update",
      linkAction: { label: "View release notes", onClick: vi.fn() },
    };
    useUiStore.getState().showToast(updatedTo);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastMessage).toBeNull();

    const progress: ToastData = {
      message: "Downloading 40%",
      persistent: true,
      variant: "update",
      progress: 40,
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(progress);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS * 2);
    expect(useUiStore.getState().toastMessage).toBe(progress);
  });

  it("never auto-dismisses sync-recovery even when persistent is omitted", () => {
    vi.useFakeTimers();
    const recovery: ToastData = {
      message: "Recover without persistent",
      variant: "sync-recovery",
      actions: [{ label: "Retry", onClick: vi.fn() }],
    };
    useUiStore.getState().showToast(recovery);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS * 2);
    expect(useUiStore.getState().toastMessage).toBe(recovery);
  });

  it("pauses all toast auto-dismiss timers while expanded and resumes their remaining time", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("First");
    vi.advanceTimersByTime(1000);
    useUiStore.getState().showToast("Second");
    vi.advanceTimersByTime(1000);
    useUiStore.getState().setToastStackExpanded(true);
    expect(useUiStore.getState().toastStackExpanded).toBe(true);

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS * 3);
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second" });
    expect(useUiStore.getState().toastStack).toEqual([{ message: "First" }]);

    useUiStore.getState().setToastStackExpanded(false);
    vi.advanceTimersByTime(1999);
    expect(useUiStore.getState().toastStack).toEqual([{ message: "First" }]);
    vi.advanceTimersByTime(1);
    expect(useUiStore.getState().toastStack).toEqual([]);
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second" });
    vi.advanceTimersByTime(999);
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second" });
    vi.advanceTimersByTime(1);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("keeps newly arriving toasts paused while expanded and resumes after collapse", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("First");
    useUiStore.getState().showToast("Second");
    useUiStore.getState().setToastStackExpanded(true);
    useUiStore.getState().showToast("Third");
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS * 2);

    expect(useUiStore.getState().toastMessage).toEqual({ message: "Third" });
    expect(useUiStore.getState().toastStack).toEqual([{ message: "Second" }, { message: "First" }]);

    useUiStore.getState().setToastStackExpanded(false);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().toastStack).toEqual([]);
  });

  it("collapses and resumes remaining timers when an expanded stack shrinks to one card", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("First");
    useUiStore.getState().showToast("Second");
    useUiStore.getState().setToastStackExpanded(true);
    const first = useUiStore.getState().toastStack[0];
    if (!first) throw new Error("Expected a stacked toast");
    useUiStore.getState().clearToast(first);

    expect(useUiStore.getState().toastStackExpanded).toBe(false);
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Second" });
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("clears only the toast that owns an invoked action and leaves other stack entries intact", () => {
    const actionA = { label: "Undo A", onClick: vi.fn() };
    const actionB = { label: "Undo B", onClick: vi.fn() };
    const actionC = { label: "Undo C", onClick: vi.fn() };
    const toastA: ToastData = { message: "A", actions: [actionA] };
    const toastB: ToastData = { message: "B", actions: [actionB] };
    const toastC: ToastData = { message: "C", actions: [actionC] };
    useUiStore.getState().showToast(toastA);
    useUiStore.getState().showToast(toastB);
    useUiStore.getState().showToast(toastC);

    useUiStore.getState().clearToastForAction(actionB);
    expect(useUiStore.getState().toastMessage).toBe(toastC);
    expect(useUiStore.getState().toastStack).toEqual([toastA]);

    useUiStore.getState().clearToastForAction(actionC);
    expect(useUiStore.getState().toastMessage).toBe(toastA);
    expect(useUiStore.getState().toastStack).toEqual([]);

    useUiStore.getState().clearToastForAction({ label: "Unknown", onClick: vi.fn() });
    expect(useUiStore.getState().toastMessage).toBe(toastA);

    useUiStore.getState().clearToastForAction(actionA);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("dismisses a specific stacked toast and promotes the next card when the front closes", () => {
    useUiStore.getState().showToast("First");
    useUiStore.getState().showToast("Second");
    useUiStore.getState().showToast("Third");
    const state = useUiStore.getState();
    const second = state.toastStack[0];
    if (!second) throw new Error("Expected a stacked toast");

    useUiStore.getState().clearToast(second);
    expect(useUiStore.getState().toastMessage).toEqual({ message: "Third" });
    expect(useUiStore.getState().toastStack).toEqual([{ message: "First" }]);

    useUiStore.getState().clearToast();
    expect(useUiStore.getState().toastMessage).toEqual({ message: "First" });
    expect(useUiStore.getState().toastStack).toEqual([]);
  });

  it.each(["import", "feed"])("keeps both results during sync recovery when %s finishes first", (first) => {
    vi.useFakeTimers();
    const store = useUiStore.getState();
    const retry = { label: "Retry", onClick: vi.fn() };
    const added: ToastData = {
      message: "Added",
      variant: "feed-added",
      actions: [
        { label: "Open", onClick: vi.fn() },
        { label: "Add another", onClick: vi.fn() },
      ],
    };
    store.showToast({ message: "Reconnect", variant: "sync-recovery", persistent: true, actions: [retry] });
    const completeImport = () => store.showToast("Imported", { keepVisibleDuringSyncRecovery: true });
    if (first === "import") completeImport();
    store.showToast(added);
    if (first === "feed") completeImport();

    const { toastMessage, operationToast } = useUiStore.getState();
    expect(toastMessage).toMatchObject({ message: "Reconnect", completionMessage: "Imported", actions: [retry] });
    expect(operationToast).toEqual(added);

    if (first === "feed") {
      store.clearToast();
      expect(useUiStore.getState().operationToast).toEqual(added);
      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
      expect(useUiStore.getState().operationToast).toBeNull();
    } else {
      store.clearOperationToast();
      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
      expect(useUiStore.getState().toastMessage).toBe(toastMessage);
    }
  });

  it.each(["feed-added", "opml-export"] as const)(
    "moves %s to the secondary slot when recovery arrives later",
    (variant) => {
      vi.useFakeTimers();
      const store = useUiStore.getState();
      const operation: ToastData = { message: "Done", variant, persistent: variant === "opml-export" };
      const recovery: ToastData = { message: "Reconnect", variant: "sync-recovery", persistent: true };
      store.showToast(operation);
      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS - 1);
      store.showToast(recovery);
      expect(useUiStore.getState().operationToast).toBe(operation);
      vi.advanceTimersByTime(1);
      expect(useUiStore.getState().operationToast).toBe(operation.persistent ? operation : null);
      expect(useUiStore.getState().toastMessage).toBe(recovery);
    },
  );

  it.each(["feed", "export"])("preserves the %s follow-up and its lifetime after recovery closes", (first) => {
    vi.useFakeTimers();
    const store = useUiStore.getState();
    const added: ToastData = { message: "Added", variant: "feed-added" };
    const failed: ToastData = { message: "Reveal failed", variant: "opml-export", severity: "error", persistent: true };
    const followUp = first === "feed" ? added : failed;
    const incoming = first === "feed" ? failed : added;

    store.showToast({ message: "Reconnect", variant: "sync-recovery", persistent: true });
    store.showToast(followUp);
    store.clearToast();
    store.showToast(incoming);

    expect(useUiStore.getState().operationToast).toBe(followUp);
    expect(useUiStore.getState().toastMessage).toBe(incoming);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().operationToast).toBe(first === "feed" ? null : failed);
    expect(useUiStore.getState().toastMessage).toBe(first === "feed" ? failed : null);
  });

  it.each(["feed", "export"])("keeps both lifetimes if recovery returns after %s appeared first", (first) => {
    vi.useFakeTimers();
    const store = useUiStore.getState();
    const recovery: ToastData = { message: "Reconnect", variant: "sync-recovery", persistent: true };
    const feed: ToastData = { message: "Added", variant: "feed-added" };
    const failed: ToastData = { message: "Reveal failed", variant: "opml-export", persistent: true, severity: "error" };
    store.showToast(recovery);
    store.showToast(first === "feed" ? feed : failed);
    store.clearToast();
    store.showToast(first === "feed" ? failed : feed);
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS - 1);
    store.showToast(recovery);
    expect(useUiStore.getState().operationToast).toBe(first === "feed" ? feed : failed);
    expect(useUiStore.getState().companionToast).toBe(first === "feed" ? failed : feed);
    vi.advanceTimersByTime(1);
    expect(useUiStore.getState().toastMessage).toBe(recovery);
    expect(useUiStore.getState().operationToast).toBe(first === "feed" ? null : failed);
    expect(useUiStore.getState().companionToast).toBe(first === "feed" ? failed : null);
  });

  describe("coalescing toasts", () => {
    const joinLabels = (items: ToastCoalesceItem[]) => items.map((item) => item.label).join("/");

    const keepToast = (id: string, unkeep: (id: string) => void = () => {}): ToastData => {
      const compose = (items: ToastCoalesceItem[]) => ({
        message: `Kept ${joinLabels(items)}`,
        actions: [
          {
            label: "Undo",
            onClick: () => {
              for (const item of items) unkeep(item.id);
            },
          },
        ],
      });
      const items = [{ id, label: id.toUpperCase() }];
      return { ...compose(items), coalesce: { key: "keep", items, compose } };
    };

    it("merges consecutive same-key toasts into one listing every name", () => {
      useUiStore.getState().showToast(keepToast("a"));
      useUiStore.getState().showToast(keepToast("b"));
      useUiStore.getState().showToast(keepToast("c"));

      expect(useUiStore.getState().toastMessage?.message).toBe("Kept A/B/C");
    });

    it("does not list the same item twice", () => {
      useUiStore.getState().showToast(keepToast("a"));
      useUiStore.getState().showToast(keepToast("a"));

      expect(useUiStore.getState().toastMessage?.message).toBe("Kept A");
    });

    it("starts over once the previous toast has been dismissed", () => {
      vi.useFakeTimers();
      useUiStore.getState().showToast(keepToast("a"));
      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
      useUiStore.getState().showToast(keepToast("b"));

      expect(useUiStore.getState().toastMessage?.message).toBe("Kept B");
    });

    it("does not coalesce across an intervening toast", () => {
      useUiStore.getState().showToast(keepToast("a"));
      useUiStore.getState().showToast("Copied");
      useUiStore.getState().showToast(keepToast("b"));

      expect(useUiStore.getState().toastMessage?.message).toBe("Kept B");
    });

    it("does not merge a toast with a different coalescing key", () => {
      useUiStore.getState().showToast(keepToast("a"));
      const other = keepToast("b");
      useUiStore.getState().showToast({
        ...other,
        coalesce: other.coalesce && { ...other.coalesce, key: "other" },
      });

      expect(useUiStore.getState().toastMessage?.message).toBe("Kept B");
    });

    it("never merges persistent or error toasts", () => {
      useUiStore.getState().showToast(keepToast("a"));
      useUiStore.getState().showToast({ ...keepToast("b"), severity: "error" });
      expect(useUiStore.getState().toastMessage?.message).toBe("Kept B");

      useUiStore.getState().showToast(keepToast("c"));
      useUiStore.getState().showToast({ ...keepToast("d"), persistent: true });
      expect(useUiStore.getState().toastMessage?.message).toBe("Kept D");
    });

    it("lets a sync-recovery toast win over a coalescing toast", () => {
      const failure = { message: "Needs access", persistent: true, variant: "sync-recovery" } as const;
      useUiStore.getState().showToast(failure);
      useUiStore.getState().showToast(keepToast("a"));
      useUiStore.getState().showToast(keepToast("b"));

      expect(useUiStore.getState().toastMessage).toBe(failure);
    });

    it("creates a new toast object and re-arms the dismiss timer on every merge", () => {
      vi.useFakeTimers();
      useUiStore.getState().showToast(keepToast("a"));
      const first = useUiStore.getState().toastMessage;
      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS - 1);

      useUiStore.getState().showToast(keepToast("b"));
      expect(useUiStore.getState().toastMessage).not.toBe(first);

      vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS - 1);
      expect(useUiStore.getState().toastMessage?.message).toBe("Kept A/B");
      vi.advanceTimersByTime(1);
      expect(useUiStore.getState().toastMessage).toBeNull();
    });

    it("undoes every coalesced item from the merged toast", () => {
      const unkeep = vi.fn();
      useUiStore.getState().showToast(keepToast("a", unkeep));
      useUiStore.getState().showToast(keepToast("b", unkeep));

      useUiStore.getState().toastMessage?.actions?.[0]?.onClick();

      expect(unkeep.mock.calls.map(([id]) => id)).toEqual(["a", "b"]);
    });

    it("announces each coalesced toast separately", () => {
      useUiStore.getState().showToast(keepToast("a"));
      useUiStore.getState().showToast(keepToast("b"));

      expect(useUiStore.getState().toastAnnouncements.map((announcement) => announcement.message)).toEqual([
        "Kept A",
        "Kept B",
      ]);
    });
  });

  it("clears pending toast dismiss timers when manually clearing a toast", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("Temporary");
    useUiStore.getState().clearToast();
    useUiStore.getState().showToast({ message: "Persistent", persistent: true });
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);

    expect(useUiStore.getState().toastMessage).toEqual({
      message: "Persistent",
      persistent: true,
    });
  });

  it("clears pending toast dismiss timers when resetting the store state", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("Temporary");
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().showToast({ message: "Persistent", persistent: true });
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);

    expect(useUiStore.getState().toastMessage).toEqual({
      message: "Persistent",
      persistent: true,
    });
  });

  it("does not let a stale transient toast timer clear a later update toast", () => {
    vi.useFakeTimers();

    useUiStore.getState().showToast("Temporary");
    useUiStore.setState((state) => ({
      ...state,
      toastMessage: null,
    }));
    useUiStore.getState().showToast({
      message: "Update ready",
      persistent: true,
      variant: "update",
      actions: [
        {
          label: "Restart",
          onClick: () => {
            useUiStore.getState().showToast("Restarting");
          },
        },
      ],
    });

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);

    expect(useUiStore.getState().toastMessage).toEqual(
      expect.objectContaining({
        message: "Update ready",
        persistent: true,
        variant: "update",
        actions: [
          {
            label: "Restart",
            onClick: expect.any(Function),
          },
        ],
      }),
    );
  });

  it("keeps dialog action toasts from being cleared by older toast dismiss timers", () => {
    vi.useFakeTimers();
    const dialogToastAction = vi.fn(() => {
      useUiStore.getState().showToast({
        message: "Delete failed",
        persistent: true,
      });
    });

    useUiStore.getState().showToast({
      message: "Delete feed?",
      actions: [
        {
          label: "Undo",
          onClick: dialogToastAction,
        },
      ],
    });
    const action = useUiStore.getState().toastMessage?.actions?.[0];
    action?.onClick();

    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);

    expect(dialogToastAction).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().toastMessage).toEqual({
      message: "Delete failed",
      persistent: true,
    });
  });

  it("replaces confirm dialog content and callbacks completely", () => {
    const FirstIcon = () => null;
    const SecondIcon = () => null;
    const firstConfirm = vi.fn();
    const secondConfirm = vi.fn();

    useUiStore.getState().showConfirm("Delete feed?", firstConfirm, {
      actionLabel: "Delete",
      variant: "destructive",
      icon: FirstIcon,
    });
    useUiStore.getState().showConfirm("Archive feed?", secondConfirm, {
      actionLabel: "Archive",
      variant: "default",
      icon: SecondIcon,
    });

    expect(useUiStore.getState().confirmDialog).toEqual({
      open: true,
      message: "Archive feed?",
      actionLabel: "Archive",
      actionAccessibleLabel: null,
      variant: "default",
      icon: SecondIcon,
      onConfirm: secondConfirm,
    });
  });

  it("clears optional confirm dialog fields when replacement omits them", () => {
    const FirstIcon = () => null;
    const firstConfirm = vi.fn();
    const secondConfirm = vi.fn();

    useUiStore.getState().showConfirm("Delete feed?", firstConfirm, {
      actionLabel: "Delete",
      variant: "destructive",
      icon: FirstIcon,
    });
    useUiStore.getState().showConfirm("Continue?", secondConfirm);

    expect(useUiStore.getState().confirmDialog).toEqual({
      open: true,
      message: "Continue?",
      actionLabel: null,
      actionAccessibleLabel: null,
      variant: "default",
      icon: null,
      onConfirm: secondConfirm,
    });
  });

  it("closes confirm dialog without retaining stale callback or icon", () => {
    const Icon = () => null;
    const onConfirm = vi.fn();

    useUiStore.getState().showConfirm("Delete feed?", onConfirm, {
      actionLabel: "Delete",
      variant: "destructive",
      icon: Icon,
    });
    useUiStore.getState().closeConfirm();

    expect(useUiStore.getState().confirmDialog).toEqual({
      open: false,
      message: "",
      actionLabel: null,
      actionAccessibleLabel: null,
      variant: "default",
      icon: null,
      onConfirm: null,
    });
  });

  it("records warning and error toasts once with context", () => {
    useUiStore.getState().showToast({
      message: "Sync failed",
      severity: "warning",
      context: { accountName: "FreshRSS", feedTitle: "Example" },
    });
    useUiStore.getState().showToast({ message: "Fetch failed", severity: "error" });

    expect(vi.mocked(recordNotificationHistoryEntry)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(recordNotificationHistoryEntry)).toHaveBeenNthCalledWith(1, {
      severity: "warning",
      message: "Sync failed",
      accountName: "FreshRSS",
      feedTitle: "Example",
    });
    expect(vi.mocked(recordNotificationHistoryEntry)).toHaveBeenNthCalledWith(2, {
      severity: "error",
      message: "Fetch failed",
    });
  });

  it("does not record success, info, or unspecified severity toasts", () => {
    useUiStore.getState().showToast({ message: "Saved", severity: "success" });
    useUiStore.getState().showToast({ message: "Heads up", severity: "info" });
    useUiStore.getState().showToast("Plain message");

    expect(vi.mocked(recordNotificationHistoryEntry)).not.toHaveBeenCalled();
  });

  it("does not record a rejected replacement", () => {
    const stale: ToastData = { message: "Stale" };
    useUiStore.getState().showToast({ message: "Failure", severity: "error" }, { replaceCurrent: stale });

    expect(vi.mocked(recordNotificationHistoryEntry)).not.toHaveBeenCalled();
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("keeps the toast and dismiss timer when recording fails", () => {
    vi.useFakeTimers();
    vi.mocked(recordNotificationHistoryEntry).mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "record failed" }),
    );

    useUiStore.getState().showToast({ message: "Failure", severity: "error" });

    expect(useUiStore.getState().toastMessage).toEqual(
      expect.objectContaining({ message: "Failure", severity: "error" }),
    );
    vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("truncates over-limit payloads without splitting surrogate pairs", () => {
    const message = `${"a".repeat(1998)}😀${"b".repeat(10)}`;
    const accountName = `${"x".repeat(198)}😀${"y".repeat(10)}`;

    useUiStore.getState().showToast({
      message,
      severity: "error",
      context: { accountName },
    });

    expect(vi.mocked(recordNotificationHistoryEntry)).toHaveBeenCalledTimes(1);
    const entry = vi.mocked(recordNotificationHistoryEntry).mock.calls[0]?.[0];
    expect(entry?.message.length).toBeLessThanOrEqual(2000);
    expect(entry?.message.endsWith("😀")).toBe(true);
    expect(entry?.accountName?.length).toBeLessThanOrEqual(200);
    expect(entry?.accountName?.endsWith("😀")).toBe(true);
  });

  it("invalidates notification history after recording succeeds", async () => {
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    try {
      useUiStore.getState().showToast({ message: "Failure", severity: "error" });
      await vi.waitFor(() =>
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.notificationHistory.root }),
      );
    } finally {
      invalidateSpy.mockRestore();
    }
  });

  it("does not invalidate notification history when recording fails", async () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    vi.mocked(recordNotificationHistoryEntry).mockResolvedValue(
      Result.fail({ type: "UserVisible", message: "record failed" }),
    );
    try {
      useUiStore.getState().showToast({ message: "Failure", severity: "error" });
      await vi.waitFor(() => expect(consoleErrorSpy).toHaveBeenCalled());
      expect(invalidateSpy).not.toHaveBeenCalled();
    } finally {
      invalidateSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    }
  });
});

describe("resolveToastStackPresentation", () => {
  const ordinary = (message: string): ToastData => ({ message });
  const operation = (message: string): ToastData => ({ message, variant: "feed-added" });
  const persistentError = (message: string): ToastData => ({
    message,
    persistent: true,
    severity: "error",
  });

  it("stacks ordinary primary message above ordinary stack and separates protected toasts", () => {
    const primary = ordinary("primary");
    const stacked = ordinary("stacked");
    const protectedToast = persistentError("protected");
    const presentation = resolveToastStackPresentation({
      toastMessage: primary,
      renderedToast: primary,
      toastStack: [stacked, protectedToast],
      operationToast: null,
      companionToast: null,
      browserUrl: null,
      railBounds: null,
    });
    expect(presentation.visibleOrdinaryStack).toEqual([primary, stacked]);
    expect(presentation.protectedStack).toEqual([protectedToast]);
    expect(presentation.usesPrimaryStack).toBe(true);
    expect(presentation.usesSecondaryStack).toBe(false);
    expect(presentation.inRail).toBe(false);
    expect(presentation.paired).toBe(false);
    expect(presentation.fitActions).toBe(false);
  });

  it("keeps an exiting ordinary rendered toast visible after the primary clears", () => {
    const exiting = ordinary("exiting");
    const presentation = resolveToastStackPresentation({
      toastMessage: null,
      renderedToast: exiting,
      toastStack: [ordinary("stacked"), persistentError("protected")],
      operationToast: null,
      companionToast: null,
      browserUrl: null,
      railBounds: null,
    });
    expect(presentation.visibleOrdinaryStack).toEqual([exiting]);
    expect(presentation.protectedStack).toEqual([]);
    expect(presentation.usesPrimaryStack).toBe(false);
    expect(presentation.usesSecondaryStack).toBe(false);
  });

  it("uses the secondary stack when a non-ordinary primary has ordinary stack cards", () => {
    const primary = operation("primary");
    const stacked = ordinary("stacked");
    const presentation = resolveToastStackPresentation({
      toastMessage: primary,
      renderedToast: primary,
      toastStack: [stacked],
      operationToast: null,
      companionToast: null,
      browserUrl: null,
      railBounds: null,
    });
    expect(presentation.visibleOrdinaryStack).toEqual([stacked]);
    expect(presentation.usesPrimaryStack).toBe(false);
    expect(presentation.usesSecondaryStack).toBe(true);
  });

  it("pairs rail operation toast with rendered toast and fits actions", () => {
    const rendered = ordinary("rendered");
    const presentation = resolveToastStackPresentation({
      toastMessage: rendered,
      renderedToast: rendered,
      toastStack: [],
      operationToast: operation("op"),
      companionToast: null,
      browserUrl: "https://example.com",
      railBounds: null,
    });
    expect(presentation.inRail).toBe(true);
    expect(presentation.paired).toBe(true);
    expect(presentation.fitActions).toBe(true);
  });

  it("excludes update toasts from the rail and fits actions on narrow rail bounds", () => {
    const rendered = ordinary("rendered");
    const updateToast: ToastData = { message: "update", variant: "update" };
    const updatePresentation = resolveToastStackPresentation({
      toastMessage: updateToast,
      renderedToast: updateToast,
      toastStack: [],
      operationToast: null,
      companionToast: null,
      browserUrl: "https://example.com",
      railBounds: null,
    });
    expect(updatePresentation.inRail).toBe(false);
    expect(updatePresentation.fitActions).toBe(false);

    const narrowPresentation = resolveToastStackPresentation({
      toastMessage: rendered,
      renderedToast: rendered,
      toastStack: [],
      operationToast: null,
      companionToast: null,
      browserUrl: "https://example.com",
      railBounds: { rightInsetPx: 0, maxWidthPx: 191 },
    });
    expect(narrowPresentation.inRail).toBe(true);
    expect(narrowPresentation.fitActions).toBe(true);

    const widePresentation = resolveToastStackPresentation({
      toastMessage: rendered,
      renderedToast: rendered,
      toastStack: [],
      operationToast: null,
      companionToast: null,
      browserUrl: "https://example.com",
      railBounds: { rightInsetPx: 0, maxWidthPx: 192 },
    });
    expect(widePresentation.inRail).toBe(true);
    expect(widePresentation.fitActions).toBe(false);
  });
});
