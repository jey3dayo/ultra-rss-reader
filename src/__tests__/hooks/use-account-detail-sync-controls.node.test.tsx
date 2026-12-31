import { Result } from "@praha/byethrow";
import { act, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createTestQueryClient } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AccountDto } from "@/api/tauri-commands";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
import {
  runAccountSetupSync,
  type UpdateAccountSyncParams,
  useAccountDetailSyncControls,
} from "@/components/settings/hooks/account-detail/use-account-detail-sync-controls";
import { createFetchErrorsToastAction } from "@/lib/actions";
import { queryClient as appQueryClient } from "@/lib/query/query-client";
import { queryKeys } from "@/lib/query/query-invalidation";
import { createSettingsDirtyStateRegistry } from "@/lib/settings/settings-dirty-state-registry";
import { useUiStore } from "@/stores/ui-store";

const { listAccountsMock, recordNotificationHistoryEntryMock, syncAccountMock, updateAccountSyncMock } = vi.hoisted(
  () => ({
    listAccountsMock: vi.fn(),
    recordNotificationHistoryEntryMock: vi.fn(),
    syncAccountMock: vi.fn(),
    updateAccountSyncMock: vi.fn(),
  }),
);

vi.mock("@/api/tauri-commands", () => ({
  listAccounts: listAccountsMock,
  recordNotificationHistoryEntry: recordNotificationHistoryEntryMock,
  syncAccount: syncAccountMock,
  updateAccountSync: updateAccountSyncMock,
}));

setupBrowserTestDom();

const successfulSyncResult = {
  synced: true,
  total: 1,
  succeeded: 1,
  failed: [],
  warnings: [],
};

const settingsDirtyStateRegistry = createSettingsDirtyStateRegistry();

function clearSettingsDirtyState(): void {
  for (const owner of ["account", "tag", "shortcut", "preferences", "data"] as const) {
    settingsDirtyStateRegistry.deleteEntry(owner);
  }
}

function makeLocalAccount(id: string): AccountDto {
  return { ...sampleAccounts[0], id, kind: "Local" };
}

async function waitForAccountLookup(): Promise<void> {
  await vi.waitFor(() => expect(appQueryClient.getQueryState(queryKeys.accounts.root)?.fetchStatus).toBe("fetching"));
}

async function finishPendingAccountLookup(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function makeUpdatedAccount(account: AccountDetailAccount, partial: UpdateAccountSyncParams): AccountDetailAccount {
  return {
    ...account,
    sync_interval_secs: partial.syncIntervalSecs ?? account.sync_interval_secs,
    sync_on_startup: partial.syncOnStartup ?? account.sync_on_startup,
    sync_on_wake: partial.syncOnWake ?? account.sync_on_wake,
    sync_enabled: account.sync_enabled,
    keep_read_items_days: partial.keepReadItemsDays ?? account.keep_read_items_days,
  };
}

describe("useAccountDetailSyncControls", () => {
  const t = i18n.getFixedT("en", "settings");

  beforeEach(() => {
    recordNotificationHistoryEntryMock.mockReset();
    recordNotificationHistoryEntryMock.mockResolvedValue(Result.succeed(null));
    listAccountsMock.mockReset();
    syncAccountMock.mockReset();
    updateAccountSyncMock.mockReset();
    useUiStore.setState(useUiStore.getInitialState());
    clearSettingsDirtyState();
  });

  afterEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    clearSettingsDirtyState();
    appQueryClient.clear();
  });

  it("blocks another sync setting update until the current save finishes", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    const save = createDeferred<ReturnType<typeof Result.succeed<AccountDetailAccount>>>();
    updateAccountSyncMock.mockReturnValueOnce(save.promise);
    const { result } = renderHook(() => useAccountDetailSyncControls({ account, queryClient, t }));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.handleSyncUpdate({ syncIntervalSecs: 900 });
      void result.current.handleSyncUpdate({ syncOnWake: true });
    });
    expect(updateAccountSyncMock).toHaveBeenCalledTimes(1);
    expect(result.current.syncSavePending).toBe(true);
    await act(async () => {
      save.resolve(Result.succeed(makeUpdatedAccount(account, { syncIntervalSecs: 900 })));
      await pending;
    });
    expect(result.current.syncSaveStatus).toEqual({ field: "syncIntervalSecs", state: "saved" });
    expect(queryClient.getQueryData<AccountDetailAccount[]>(queryKeys.accounts.root)?.[0]).toEqual(
      expect.objectContaining({ sync_interval_secs: 900 }),
    );
  });

  it("keeps the saved settings and reports an error at the changed setting", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    updateAccountSyncMock.mockResolvedValueOnce(Result.fail(new Error("save failed username=secret-user@example.com")));
    const { result } = renderHook(() => useAccountDetailSyncControls({ account, queryClient, t }));
    await act(async () => {
      await result.current.handleSyncUpdate({ syncIntervalSecs: 900 });
    });
    expect(result.current.syncSaveStatus).toEqual(
      expect.objectContaining({
        field: "syncIntervalSecs",
        state: "error",
        message: expect.stringContaining("save failed"),
      }),
    );
    expect(result.current.syncSaveStatus?.message).not.toContain("secret-user@example.com");
    expect(queryClient.getQueryData<AccountDetailAccount[]>(queryKeys.accounts.root)?.[0]).toEqual(account);
  });

  it("ignores a late manual sync result after switching selected accounts", async () => {
    const firstAccount = {
      ...sampleAccounts[1],
      id: "acc-1",
      name: "FreshRSS Work",
    };
    const secondAccount = {
      ...sampleAccounts[1],
      id: "acc-2",
      name: "FreshRSS Personal",
    };
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const onSyncStatusChanged = vi.fn();
    const staleSync = createDeferred<ReturnType<typeof Result.fail<Error>>>();
    syncAccountMock.mockReturnValue(staleSync.promise);

    const { result, rerender } = renderHook(
      ({ account }) =>
        useAccountDetailSyncControls({
          account,
          queryClient,
          t,
          onSyncStatusChanged,
        }),
      { initialProps: { account: firstAccount } },
    );

    let syncNow: Promise<void> = Promise.resolve();
    await act(async () => {
      syncNow = result.current.handleSyncNow();
      await Promise.resolve();
    });
    expect(result.current.syncActionInFlight).toBe(true);
    expect(syncAccountMock).toHaveBeenCalledWith(firstAccount.id);

    rerender({ account: secondAccount });

    await act(async () => {
      staleSync.resolve(Result.fail(new Error("stale sync failure")));
      await syncNow;
    });

    expect(result.current.syncActionInFlight).toBe(false);
    expect(onSyncStatusChanged).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("retains the last failure through a skipped retry until a new result arrives", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    const retry = createDeferred<ReturnType<typeof Result.succeed<typeof successfulSyncResult>>>();
    syncAccountMock
      .mockResolvedValueOnce(
        Result.succeed({
          ...successfulSyncResult,
          failed: [{ account_id: account.id, account_name: account.name }],
        }),
      )
      .mockResolvedValueOnce(Result.succeed({ synced: false, total: 0, succeeded: 0, failed: [], warnings: [] }))
      .mockReturnValueOnce(retry.promise);
    const { result } = renderHook(() => useAccountDetailSyncControls({ account, queryClient, t }));

    await act(async () => {
      await result.current.handleSyncNow();
    });
    const failure = result.current.syncSectionErrorMessage;
    expect(failure).toContain(account.name);
    expect(result.current.syncActionInFlight).toBe(false);

    await act(async () => {
      await result.current.handleSyncNow();
    });
    expect(result.current.syncSectionErrorMessage).toBe(failure);
    expect(result.current.syncActionInFlight).toBe(false);

    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = result.current.handleSyncNow();
    });
    expect(result.current.syncActionInFlight).toBe(true);
    expect(result.current.syncSectionErrorMessage).toBe(failure);

    await act(async () => {
      retry.resolve(Result.succeed(successfulSyncResult));
      await pending;
    });
    expect(result.current.syncActionInFlight).toBe(false);
    expect(result.current.syncNowSucceeded).toBe(true);
    expect(result.current.syncSectionErrorMessage).toBeNull();
  });

  it("shows only the current manual sync success and clears it when the next run starts", async () => {
    const account = sampleAccounts[1];
    const otherAccount = { ...account, id: "another-account" };
    const queryClient = createTestQueryClient();
    const warningSync = {
      ...successfulSyncResult,
      warnings: [
        { account_id: account.id, account_name: account.name, kind: "generic" as const, message: "Feed warning" },
      ],
    };
    const warningResult = createDeferred<ReturnType<typeof Result.succeed<typeof warningSync>>>();
    syncAccountMock
      .mockResolvedValueOnce(Result.succeed(successfulSyncResult))
      .mockReturnValueOnce(warningResult.promise)
      .mockResolvedValueOnce(Result.succeed(successfulSyncResult));

    const { result, rerender } = renderHook(
      ({ selectedAccount }) =>
        useAccountDetailSyncControls({
          account: selectedAccount,
          queryClient,
          t,
        }),
      { initialProps: { selectedAccount: account } },
    );

    await act(async () => {
      await result.current.handleSyncNow();
    });
    expect(result.current.syncNowSucceeded).toBe(true);

    let secondRun: Promise<void> = Promise.resolve();
    await act(async () => {
      secondRun = result.current.handleSyncNow();
      await Promise.resolve();
    });
    expect(result.current.syncNowSucceeded).toBe(false);
    expect(result.current.syncActionInFlight).toBe(true);

    await act(async () => {
      warningResult.resolve(Result.succeed(warningSync));
      await secondRun;
    });
    expect(result.current.syncNowSucceeded).toBe(false);

    await act(async () => {
      await result.current.handleSyncNow();
    });
    expect(result.current.syncNowSucceeded).toBe(true);

    rerender({ selectedAccount: otherAccount });
    expect(result.current.syncNowSucceeded).toBe(false);
    rerender({ selectedAccount: account });
    expect(result.current.syncNowSucceeded).toBe(false);
  });

  it.each([
    {
      label: "an already-running result",
      result: Result.succeed({ synced: false, total: 0, succeeded: 0, failed: [], warnings: [] }),
    },
    {
      label: "a partial failure",
      result: Result.succeed({
        ...successfulSyncResult,
        failed: [{ account_id: "other-account", account_name: "Other", message: "Unavailable" }],
      }),
    },
    {
      label: "a pending retry",
      result: Result.succeed({
        ...successfulSyncResult,
        warnings: [
          {
            account_id: "other-account",
            account_name: "Other",
            kind: "retry_pending" as const,
            message: "Retry later",
          },
        ],
      }),
    },
    {
      label: "a scheduled retry",
      result: Result.succeed({
        ...successfulSyncResult,
        warnings: [
          {
            account_id: "other-account",
            account_name: "Other",
            kind: "retry_scheduled" as const,
            message: "Retry later",
          },
        ],
      }),
    },
    {
      label: "an operation failure",
      result: Result.fail(new Error("sync unavailable")),
    },
  ])("does not show success for $label", async ({ result: syncResult }) => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    syncAccountMock.mockResolvedValue(syncResult);

    const { result } = renderHook(() =>
      useAccountDetailSyncControls({
        account,
        queryClient,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSyncNow();
    });

    expect(result.current.syncNowSucceeded).toBe(false);
  });

  it.each([
    [
      "partial failure",
      { ...successfulSyncResult, failed: [{ account_id: "acc-fail", account_name: "FreshRSS" }] },
      "error",
    ],
    [
      "retry pending",
      {
        ...successfulSyncResult,
        warnings: [
          { account_id: "acc-warn", account_name: "FreshRSS", kind: "retry_pending" as const, message: "Retry later" },
        ],
      },
      "warning",
    ],
    [
      "generic warning",
      {
        ...successfulSyncResult,
        warnings: [{ account_id: "acc-warn", account_name: "FreshRSS", kind: "generic" as const, message: "Warn" }],
      },
      "warning",
    ],
    ["clean success", successfulSyncResult, undefined],
  ] as const)("sets the manual sync toast severity for %s", async (_name, syncResult, expectedSeverity) => {
    const account = sampleAccounts[1];
    syncAccountMock.mockResolvedValue(Result.succeed(syncResult));

    const { result } = renderHook(() =>
      useAccountDetailSyncControls({ account, queryClient: createTestQueryClient(), t }),
    );

    await act(async () => {
      await result.current.handleSyncNow();
    });

    const toast = useUiStore.getState().toastMessage;
    expect(toast?.severity).toBe(expectedSeverity);
    expect(toast).not.toBeNull();
    expect(toast?.persistent).toBeUndefined();
    expect(result.current.syncSectionErrorMessage).toBe(syncResult.failed.length > 0 ? toast?.message : null);
  });

  it("adds History and Logs action to manual sync warning and error toasts", async () => {
    const account = sampleAccounts[1];
    const queryClient = createTestQueryClient();
    syncAccountMock.mockResolvedValueOnce(
      Result.succeed({
        ...successfulSyncResult,
        warnings: [{ account_id: account.id, account_name: account.name, kind: "generic" as const, message: "Warn" }],
      }),
    );

    const { result } = renderHook(() => useAccountDetailSyncControls({ account, queryClient, t }));

    await act(async () => {
      await result.current.handleSyncNow();
    });

    const warningToast = useUiStore.getState().toastMessage;
    expect(warningToast?.actions).toEqual([
      { label: i18n.t("sidebar:history_and_logs"), onClick: expect.any(Function) },
    ]);
    act(() => warningToast?.actions?.[0]?.onClick());
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "history_and_logs",
    });
    useUiStore.setState(useUiStore.getInitialState());

    syncAccountMock.mockResolvedValueOnce(Result.fail(new Error("sync unavailable")));
    await act(async () => {
      await result.current.handleSyncNow();
    });

    const errorToast = useUiStore.getState().toastMessage;
    expect(errorToast).toMatchObject({ severity: "error" });
    expect(errorToast?.actions).toEqual([{ label: i18n.t("sidebar:history_and_logs"), onClick: expect.any(Function) }]);
    act(() => errorToast?.actions?.[0]?.onClick());
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "history_and_logs",
    });
  });

  it("shows the local feed count and opens fetch errors while preserving in-progress review decisions", async () => {
    const account = { ...sampleAccounts[0], id: "local-account", kind: "Local" };
    const queryClient = createTestQueryClient();
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    useUiStore.setState({
      selectedAccountId: account.id,
      selection: { type: "feed", feedId: "reader-feed" },
      selectedArticleId: "reader-article",
      subscriptionsWorkspace: {
        kind: "index",
        accountId: account.id,
        returnState: {
          accountId: account.id,
          activeSummaryFilter: "all",
          selectedFeedId: "kept-feed",
          expandedGroups: { "group:news": false },
          listScrollTop: { scrollTop: 320, layoutGeneration: "reviews", viewportHeight: 600 },
        },
      },
    });
    syncAccountMock.mockResolvedValue(
      Result.succeed({
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [
          {
            account_id: account.id,
            account_name: account.name,
            message: "large backend diagnostic",
            detail: {
              type: "local_feed_sync_failed",
              feed_title: "News",
              message: "large backend diagnostic",
            },
          },
        ],
      }),
    );

    const { result } = renderHook(() =>
      useAccountDetailSyncControls({
        account,
        queryClient,
        t,
      }),
    );

    await act(async () => {
      await result.current.handleSyncNow();
    });

    const toast = useUiStore.getState().toastMessage;
    expect(result.current.syncSectionErrorMessage).toBe(toast?.message);
    expect(toast).toMatchObject({
      message: "'News' could not be updated.",
      actions: [{ label: "View details" }, { label: i18n.t("sidebar:history_and_logs") }],
      severity: "warning",
    });
    listAccountsMock.mockResolvedValue(Result.succeed([account]));

    await act(async () => {
      toast?.actions?.[0]?.onClick();
      await vi.waitFor(() =>
        expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toMatchObject({
          accountId: account.id,
          summaryFilter: "fetch_errors",
        }),
      );
    });

    expect(useUiStore.getState().selectedArticleId).toBe("reader-article");
    expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "reader-feed" });
    expect(useUiStore.getState().subscriptionsWorkspace).toEqual({
      kind: "index",
      accountId: account.id,
      returnState: {
        accountId: account.id,
        activeSummaryFilter: "all",
        selectedFeedId: "kept-feed",
        expandedGroups: { "group:news": false },
        listScrollTop: { scrollTop: 320, layoutGeneration: "reviews", viewportHeight: 600 },
      },
      navigationRequest: expect.objectContaining({
        accountId: account.id,
        summaryFilter: "fetch_errors",
      }),
    });
  });

  it("does not navigate when the cached Local account was deleted before the toast action is clicked", async () => {
    const deletedAccount = { ...sampleAccounts[0], id: "deleted-local-account", kind: "Local" };
    appQueryClient.setQueryData(queryKeys.accounts.root, [deletedAccount]);
    useUiStore.getState().selectAccount("other-account");
    const action = createFetchErrorsToastAction(deletedAccount.id, "View details");
    expect(action).not.toBeNull();
    const remainingRemoteAccount = { ...sampleAccounts[1], kind: "FreshRss" };
    listAccountsMock.mockResolvedValue(Result.succeed([remainingRemoteAccount]));

    await act(async () => {
      action?.onClick();
      await vi.waitFor(() =>
        expect(appQueryClient.getQueryData(queryKeys.accounts.root)).toEqual([remainingRemoteAccount]),
      );
    });

    expect(useUiStore.getState().selectedAccountId).toBe("other-account");
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
  });

  it("uses the latest toast action when account lookups overlap", async () => {
    const firstAccount = makeLocalAccount("local-first");
    const latestAccount = makeLocalAccount("local-latest");
    appQueryClient.setQueryData(queryKeys.accounts.root, [firstAccount, latestAccount]);
    const pendingAccounts = createDeferred<ReturnType<typeof Result.succeed<AccountDto[]>>>();
    listAccountsMock.mockReturnValue(pendingAccounts.promise);
    const firstAction = createFetchErrorsToastAction(firstAccount.id, "View first details");
    const latestAction = createFetchErrorsToastAction(latestAccount.id, "View latest details");

    act(() => {
      firstAction?.onClick();
      latestAction?.onClick();
    });
    await waitForAccountLookup();

    await act(async () => {
      pendingAccounts.resolve(Result.succeed([firstAccount, latestAccount]));
      await finishPendingAccountLookup();
    });

    expect(useUiStore.getState().selectedAccountId).toBeNull();
    expect(useUiStore.getState().subscriptionsWorkspace?.accountId).toBe(latestAccount.id);
    expect(useUiStore.getState().subscriptionsWorkspace).toMatchObject({
      navigationRequest: { accountId: latestAccount.id, summaryFilter: "fetch_errors" },
    });
  });

  it.each(["applied", "rejected"])(
    "keeps a newer request when the previous request is %s during its lookup",
    async (outcome) => {
      const first = makeLocalAccount("local-first");
      const latest = makeLocalAccount("local-latest");
      appQueryClient.setQueryData(queryKeys.accounts.root, [first, latest]);
      const pendingRequest = { accountId: first.id, summaryFilter: "fetch_errors" } as const;
      useUiStore.setState({
        selectedAccountId: "reader",
        subscriptionsWorkspace: { kind: "index", accountId: "reader", navigationRequest: pendingRequest },
      });
      const pendingAccounts = createDeferred<ReturnType<typeof Result.succeed<AccountDto[]>>>();
      listAccountsMock.mockReturnValue(pendingAccounts.promise);
      const latestAction = createFetchErrorsToastAction(latest.id, "View latest details");
      act(() => latestAction?.onClick());
      await waitForAccountLookup();
      act(() => {
        if (outcome === "applied")
          useUiStore.getState().switchSubscriptionsAccount(
            first.id,
            {
              accountId: "reader",
              activeSummaryFilter: "all",
              selectedFeedId: null,
              expandedGroups: {},
              listScrollTop: { scrollTop: 0, layoutGeneration: "", viewportHeight: 0 },
            },
            true,
          );
        useUiStore.getState().consumeSubscriptionsNavigationRequest(pendingRequest);
      });
      await act(async () => {
        pendingAccounts.resolve(Result.succeed([first, latest]));
        await finishPendingAccountLookup();
      });
      expect(useUiStore.getState().subscriptionsWorkspace).toMatchObject({
        accountId: outcome === "applied" ? first.id : "reader",
        navigationRequest: { accountId: latest.id, summaryFilter: "fetch_errors" },
      });
    },
  );

  it.each<{
    label: string;
    updateScreen: () => void;
  }>([
    {
      label: "account selection",
      updateScreen: () => useUiStore.setState({ selectedAccountId: "newer-account" }),
    },
    {
      label: "settings",
      updateScreen: () => useUiStore.setState({ settingsOpen: true }),
    },
    {
      label: "reader selection",
      updateScreen: () => useUiStore.setState({ selectedArticleId: "newer-article" }),
    },
    {
      label: "subscriptions workspace",
      updateScreen: () => useUiStore.setState({ subscriptionsWorkspace: { kind: "index", accountId: null } }),
    },
    {
      label: "reader selection that returns to its original value",
      updateScreen: () => {
        useUiStore.setState({ selectedArticleId: "newer-article" });
        useUiStore.setState({ selectedArticleId: "article-before-lookup" });
      },
    },
  ])("preserves a newer $label while the account lookup is pending", async ({ updateScreen }) => {
    const account = makeLocalAccount("local-account");
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    useUiStore.setState({ selectedAccountId: "current-account", selectedArticleId: "article-before-lookup" });
    const pendingAccounts = createDeferred<ReturnType<typeof Result.succeed<AccountDto[]>>>();
    listAccountsMock.mockReturnValue(pendingAccounts.promise);
    const action = createFetchErrorsToastAction(account.id, "View details");

    act(() => action?.onClick());
    await waitForAccountLookup();
    updateScreen();
    const workspaceAfterUserChange = useUiStore.getState().subscriptionsWorkspace;

    await act(async () => {
      pendingAccounts.resolve(Result.succeed([account]));
      await finishPendingAccountLookup();
    });

    expect(useUiStore.getState().subscriptionsWorkspace).toBe(workspaceAfterUserChange);
    expect(useUiStore.getState().selectedAccountId).not.toBe(account.id);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("does not show a stale lookup failure after settings change during the request", async () => {
    const account = makeLocalAccount("local-account");
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    const pendingAccounts = createDeferred<ReturnType<typeof Result.fail<Error>>>();
    listAccountsMock.mockReturnValue(pendingAccounts.promise);
    const action = createFetchErrorsToastAction(account.id, "View details");

    act(() => action?.onClick());
    await waitForAccountLookup();
    useUiStore.setState({ settingsOpen: true, settingsCategory: "accounts" });

    await act(async () => {
      pendingAccounts.resolve(Result.fail(new Error("lookup failed")));
      await finishPendingAccountLookup();
    });

    expect(useUiStore.getState().toastMessage).toBeNull();
    expect(useUiStore.getState().settingsOpen).toBe(true);
  });

  it.each([
    {
      label: "dirty",
      dirty: true,
      pending: false,
      message: "Settings have unsaved changes. Save or discard them, then try again.",
    },
    {
      label: "pending",
      dirty: false,
      pending: true,
      message: "Settings are being saved. Wait for this to finish, then try again.",
    },
  ])("keeps settings open and explains a $label settings change", async ({ dirty, pending, message }) => {
    const account = makeLocalAccount("local-account");
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    useUiStore.setState({ selectedAccountId: "current-account", settingsOpen: true });
    settingsDirtyStateRegistry.setEntry({ owner: "account", dirty, pending, blockingReason: null });
    const pendingAccounts = createDeferred<ReturnType<typeof Result.succeed<AccountDto[]>>>();
    listAccountsMock.mockReturnValue(pendingAccounts.promise);
    const action = createFetchErrorsToastAction(account.id, "View details");

    act(() => action?.onClick());
    await waitForAccountLookup();
    await act(async () => {
      pendingAccounts.resolve(Result.succeed([account]));
      await finishPendingAccountLookup();
    });

    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().selectedAccountId).toBe("current-account");
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
    expect(useUiStore.getState().toastMessage).toMatchObject({
      message,
      severity: "warning",
      persistent: true,
      actions: [action],
    });
  });

  it("keeps settings open when the settings dirty state appears during account lookup", async () => {
    const account = makeLocalAccount("local-account");
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    useUiStore.setState({ selectedAccountId: "current-account", settingsOpen: true });
    const pendingAccounts = createDeferred<ReturnType<typeof Result.succeed<AccountDto[]>>>();
    listAccountsMock.mockReturnValue(pendingAccounts.promise);
    const action = createFetchErrorsToastAction(account.id, "View details");

    act(() => action?.onClick());
    await waitForAccountLookup();
    settingsDirtyStateRegistry.setEntry({ owner: "account", dirty: false, pending: true, blockingReason: null });
    await act(async () => {
      pendingAccounts.resolve(Result.succeed([account]));
      await finishPendingAccountLookup();
    });

    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().selectedAccountId).toBe("current-account");
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
  });

  it("does not navigate when closeSettings is blocked by account setup", async () => {
    const account = makeLocalAccount("local-account");
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    useUiStore.setState({
      selectedAccountId: "current-account",
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: account.id,
      accountSetupSession: { attemptId: 1, accountId: account.id, owner: "account-detail", state: "syncing" },
    });
    listAccountsMock.mockResolvedValue(Result.succeed([account]));
    const action = createFetchErrorsToastAction(account.id, "View details");

    act(() => action?.onClick());
    await vi.waitFor(() => expect(appQueryClient.getQueryState(queryKeys.accounts.root)?.status).toBe("success"));
    await finishPendingAccountLookup();

    expect(useUiStore.getState().settingsOpen).toBe(true);
    expect(useUiStore.getState().selectedAccountId).toBe("current-account");
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
    expect(useUiStore.getState().toastMessage).toMatchObject({
      message: "Finish account setup before leaving settings, then try again.",
      severity: "warning",
      actions: [{ label: "View details" }],
    });
  });

  it("allows toast and sync progress updates while the account lookup is pending", async () => {
    const account = makeLocalAccount("local-account");
    appQueryClient.setQueryData(queryKeys.accounts.root, [account]);
    useUiStore.setState({ selection: { type: "feed", feedId: "same-feed" } });
    const pendingAccounts = createDeferred<ReturnType<typeof Result.succeed<AccountDto[]>>>();
    listAccountsMock.mockReturnValue(pendingAccounts.promise);
    const action = createFetchErrorsToastAction(account.id, "View details");

    act(() => action?.onClick());
    await waitForAccountLookup();
    useUiStore.getState().showToast({ message: "Sync is still running", progress: 0.5 });
    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_all",
      stage: "started",
      total: 1,
      completed: 0,
    });
    useUiStore.setState({ selection: { type: "feed", feedId: "same-feed" } });
    await act(async () => {
      pendingAccounts.resolve(Result.succeed([account]));
      await finishPendingAccountLookup();
    });

    expect(useUiStore.getState().subscriptionsWorkspace).toMatchObject({
      navigationRequest: { accountId: account.id, summaryFilter: "fetch_errors" },
    });
    expect(useUiStore.getState().toastMessage).toMatchObject({ message: "Sync is still running", progress: 0.5 });
    expect(useUiStore.getState().syncProgress).toMatchObject({ status: "running", total: 1 });
  });

  it("clears stale account status and feed caches before retrying setup", async () => {
    const account = { ...sampleAccounts[1], id: "acc-setup" };
    const queryClient = createTestQueryClient();
    const staleStatus = {
      account_id: account.id,
      last_success_at: null,
      last_error: "stale error",
    };
    queryClient.setQueryData(["account-sync-status", account.id], staleStatus);
    queryClient.setQueryData(queryKeys.feeds.byAccount(account.id), [{ id: "feed-1", title: "Stale feed" }]);
    syncAccountMock.mockResolvedValue(Result.fail(new Error("still failing")));

    const { result } = renderHook(() =>
      useAccountDetailSyncControls({
        account,
        queryClient,
        t,
        accountSetupState: "failed",
      }),
    );

    await act(async () => {
      await result.current.handleSetupRetry();
    });

    expect(queryClient.getQueryData(["account-sync-status", account.id])).toBeUndefined();
    expect(queryClient.getQueryData(queryKeys.feeds.byAccount(account.id))).toBeUndefined();
    expect(syncAccountMock).toHaveBeenCalledWith(account.id, "interactive");
  });

  it("recovers account setup sync when the native sync promise rejects", async () => {
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const onSyncStatusChanged = vi.fn();
    syncAccountMock.mockRejectedValue(new Error("transport down"));

    await runAccountSetupSync({
      accountId: "acc-setup",
      queryClient,
      t,
      onSyncStatusChanged,
      owner: "account-detail",
    });

    expect(useUiStore.getState().accountSetupSession).toMatchObject({
      accountId: "acc-setup",
      owner: "account-detail",
      state: "failed",
      errorMessage: "Sync failed: transport down",
    });
    expect(onSyncStatusChanged).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ["account-sync-status"],
    });
  });

  it("does not start a second setup sync while an account setup attempt is already running", async () => {
    const queryClient = createTestQueryClient();
    const pendingSetup = createDeferred<ReturnType<typeof Result.succeed<typeof successfulSyncResult>>>();
    syncAccountMock.mockReturnValueOnce(pendingSetup.promise);

    const firstSetup = runAccountSetupSync({
      accountId: "acc-setup",
      queryClient,
      t,
      owner: "account-detail",
    });
    const sessionBeforeSecondStart = useUiStore.getState().accountSetupSession;
    const secondSetup = runAccountSetupSync({
      accountId: "acc-setup",
      queryClient,
      t,
      owner: "account-detail",
    });

    await secondSetup;
    expect(syncAccountMock).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().accountSetupSession).toEqual(sessionBeforeSecondStart);

    pendingSetup.resolve(Result.succeed(successfulSyncResult));
    await firstSetup;

    expect(useUiStore.getState().selectedAccountId).toBe("acc-setup");
    expect(useUiStore.getState().accountSetupSession).toBeNull();
    expect(useUiStore.getState().toastMessage?.message).toBe(t("account.setup_complete"));
  });

  it("ignores stale setup finalization from an attempt cleared before a new attempt starts", async () => {
    const queryClient = createTestQueryClient();
    const staleSetup = createDeferred<ReturnType<typeof Result.fail<Error>>>();
    const currentSetup = createDeferred<ReturnType<typeof Result.succeed<typeof successfulSyncResult>>>();
    syncAccountMock.mockReturnValueOnce(staleSetup.promise).mockReturnValueOnce(currentSetup.promise);

    const firstSetup = runAccountSetupSync({
      accountId: "acc-setup",
      queryClient,
      t,
      owner: "account-detail",
    });
    const firstAttemptId = useUiStore.getState().accountSetupSession?.attemptId;
    useUiStore.getState().clearAccountSetup();

    const secondSetup = runAccountSetupSync({
      accountId: "acc-setup",
      queryClient,
      t,
      owner: "account-detail",
    });
    expect(useUiStore.getState().accountSetupSession?.attemptId).not.toBe(firstAttemptId);

    staleSetup.resolve(Result.fail(new Error("stale setup failed")));
    await firstSetup;

    expect(useUiStore.getState().accountSetupSession).toMatchObject({
      accountId: "acc-setup",
      state: "syncing",
    });
    expect(useUiStore.getState().toastMessage).toBeNull();

    currentSetup.resolve(Result.succeed(successfulSyncResult));
    await secondSetup;

    expect(useUiStore.getState().selectedAccountId).toBe("acc-setup");
    expect(useUiStore.getState().accountSetupSession).toBeNull();
    expect(useUiStore.getState().toastMessage?.message).toBe(t("account.setup_complete"));
  });

  it("handles terminal events from older sessions when sessions interleave", async () => {
    const queryClient = createTestQueryClient();
    const firstAccount = makeLocalAccount("acc-1");
    listAccountsMock.mockResolvedValue(Result.succeed([firstAccount]));

    const manualSyncDeferred = createDeferred<ReturnType<typeof Result.succeed<typeof successfulSyncResult>>>();
    syncAccountMock.mockReturnValueOnce(manualSyncDeferred.promise);

    const { result } = renderHook(() =>
      useAccountDetailSyncControls({
        account: firstAccount,
        queryClient,
        t,
      }),
    );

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
      account_id: firstAccount.id,
      account_name: firstAccount.name,
    });

    expect(useUiStore.getState().syncProgress).toMatchObject({
      status: "running",
      sessionId: 1,
    });
    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({ activeAccountIds: new Set([firstAccount.id]) }),
    );

    useUiStore.getState().applySyncProgress({
      session_id: 2,
      kind: "automatic",
      stage: "started",
      total: 1,
      completed: 0,
    });

    expect(useUiStore.getState().syncProgress).toEqual(
      expect.objectContaining({
        status: "running",
        sessionId: 2,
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

    useUiStore.getState().applySyncProgress({
      session_id: 1,
      kind: "manual_account",
      stage: "account_finished",
      total: 1,
      completed: 1,
      account_id: firstAccount.id,
      account_name: firstAccount.name,
      success: true,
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

    const syncPromise = act(async () => {
      await result.current.handleSyncNow();
    });

    manualSyncDeferred.resolve(Result.succeed(successfulSyncResult));
    await syncPromise;
  });
});
