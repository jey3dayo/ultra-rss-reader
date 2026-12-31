import { Result } from "@praha/byethrow";
import "@testing-library/react/dont-cleanup-after-each";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { SyncProgressEventDto } from "@/api/schemas/sync-progress";
import type { SyncResultDto } from "@/api/schemas/sync-result";
import { getSyncState } from "@/api/tauri-commands";
import {
  isSidebarSyncCompletedPayload,
  resetSidebarSyncDiagnosticsForTests,
  resolveSidebarLastSyncedLabel,
  resolveSidebarSyncProgressPayload,
  resolveSidebarSyncWarningPayload,
  useSidebarSync,
} from "@/components/reader/hooks/sidebar/use-sidebar-sync";
import { accountSyncStatusQueryKey } from "@/hooks/use-account-sync-status";
import i18n from "@/lib/i18n";
import { queryClient } from "@/lib/query/query-client";
import { queryKeys } from "@/lib/query/query-invalidation";
import {
  getManualSyncCooldownUntil,
  setManualSyncCooldownListenerErrorReporterForDiagnostics,
  subscribeManualSyncCooldown,
  triggerManualSyncWithCooldown,
} from "@/lib/sync/manual-sync";
import { createSchemaParseAppError } from "@/lib/ui-errors";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

type EventCallback = (event: unknown) => void;
type Cleanup = () => void;

const listenMock = vi.hoisted(() => vi.fn<(eventName: string, callback: EventCallback) => Promise<Cleanup>>());

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

vi.mock("@/lib/sync/manual-sync", () => ({
  getManualSyncCooldownUntil: vi.fn(() => 0),
  setManualSyncCooldownListenerErrorReporterForDiagnostics: vi.fn(() => () => {}),
  subscribeManualSyncCooldown: vi.fn(() => () => {}),
  triggerManualSyncWithCooldown: vi.fn(),
}));

vi.mock("@/api/tauri-commands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/tauri-commands")>()),
  getSyncState: vi.fn(),
}));

const labels = {
  todayAt: (time: string) => `today:${time}`,
  dateAt: (date: string, time: string) => `date:${date}:${time}`,
  checkingSyncStatus: "checking",
  syncStatusUnavailable: "status unavailable",
  notSyncedYet: "not synced",
};

const syncProgressPayload = {
  stage: "account_started",
  session_id: 1,
  kind: "manual_all",
  total: 2,
  completed: 1,
  account_id: "acc-1",
  account_name: "Account 1",
  success: null,
} as const;

function getRegisteredListener(eventName: string): EventCallback {
  const call = listenMock.mock.calls.find(([registeredEventName]) => registeredEventName === eventName);
  if (!call) {
    throw new Error(`Missing listener for ${eventName}`);
  }
  return call[1];
}

function createSyncHookParams(
  overrides?: Partial<Parameters<typeof useSidebarSync>[0]>,
): Parameters<typeof useSidebarSync>[0] {
  return {
    selectedAccountId: null,
    showToast: vi.fn(),
    ...overrides,
  };
}

function startRunningSync(sessionId = 1, overrides?: Partial<SyncProgressEventDto>) {
  useUiStore.getState().applySyncProgress({
    stage: "started",
    session_id: sessionId,
    kind: "manual_all",
    total: 2,
    completed: 0,
    ...overrides,
  });
}

function getSyncProgress() {
  return useUiStore.getState().syncProgress;
}

let cooldownListener: (() => void) | null = null;
let currentCooldownUntil = 0;

type QueryInvalidationSpy = {
  mock: {
    calls: ReadonlyArray<ReadonlyArray<unknown>>;
  };
};

function countQueryInvalidations(invalidateQueriesSpy: QueryInvalidationSpy, queryKey: readonly unknown[]): number {
  return invalidateQueriesSpy.mock.calls.filter(([filters]) => {
    const actualQueryKey =
      typeof filters === "object" && filters !== null && "queryKey" in filters ? filters.queryKey : undefined;
    return JSON.stringify(actualQueryKey) === JSON.stringify(queryKey);
  }).length;
}

describe("resolveSidebarLastSyncedLabel", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
    listenMock.mockReset().mockResolvedValue(() => {});
    vi.mocked(triggerManualSyncWithCooldown).mockReset();
    vi.mocked(getSyncState).mockReset().mockResolvedValue(Result.succeed(true));
    cooldownListener = null;
    currentCooldownUntil = 0;
    vi.mocked(getManualSyncCooldownUntil).mockImplementation(() => currentCooldownUntil);
    vi.mocked(setManualSyncCooldownListenerErrorReporterForDiagnostics).mockReturnValue(() => {});
    vi.mocked(subscribeManualSyncCooldown).mockImplementation((listener) => {
      cooldownListener = listener;
      return () => {
        if (cooldownListener === listener) {
          cooldownListener = null;
        }
      };
    });
    resetSidebarSyncDiagnosticsForTests();
  });

  afterEach(async () => {
    cleanup();
    useUiStore.setState(useUiStore.getInitialState());
    vi.useRealTimers();
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  });

  it("does not collapse sync status query failures into the never-synced label", () => {
    expect(
      resolveSidebarLastSyncedLabel({
        selectedAccountId: "acc-1",
        lastSuccessAt: undefined,
        isPending: false,
        isError: true,
        language: "en",
        labels,
      }),
    ).toBe("status unavailable");
  });

  it("keeps empty account state on the never-synced label", () => {
    expect(
      resolveSidebarLastSyncedLabel({
        selectedAccountId: null,
        lastSuccessAt: undefined,
        isPending: false,
        isError: false,
        language: "en",
        labels,
      }),
    ).toBe("not synced");
  });

  it("invalidates account sync statuses when manual sync reports an error", async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onError({ type: "UserVisible", message: "boom" });
    });

    const { result } = renderHook(
      () =>
        useSidebarSync({
          ...createSyncHookParams(),
        }),
      { wrapper },
    );

    await act(async () => {
      await result.current.handleSync();
    });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: accountSyncStatusQueryKey(),
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith("Sync failed:", {
      type: "UserVisible",
      message: "boom",
    });
  });

  it.each([
    [{ type: "UserVisible", message: "Connection refused token=secret-token" }, "Connection refused token=<redacted>"],
    [{ ...createSchemaParseAppError("response", ""), message: "Changed" }, i18n.t("errors.response_validation")],
  ] as const)("keeps a safe manual sync failure and account settings action: %s", async (error, expected) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onError(error);
    });
    const showToast = vi.fn();

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
      wrapper: createQueryWrapper().wrapper,
    });

    await act(async () => {
      await result.current.handleSync();
    });

    expect(showToast).toHaveBeenCalledWith({
      message: i18n.t("sidebar:sync_failed_with_message", { message: expected }),
      severity: "error",
      persistent: true,
      variant: "sync-recovery",
      actions: [
        { label: i18n.t("sidebar:account_settings"), onClick: expect.any(Function) },
        { label: i18n.t("sidebar:history_and_logs"), onClick: expect.any(Function) },
      ],
    });
  });

  it.each<[string, SyncResultDto, "error" | "warning"]>([
    [
      "partial failure",
      {
        synced: true,
        total: 2,
        succeeded: 1,
        failed: [{ account_id: "a", account_name: "Local", message: "failed" }],
        warnings: [],
      },
      "error",
    ],
    [
      "retry pending",
      {
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [
          { account_id: "a", account_name: "FreshRSS", kind: "retry_pending", message: "Retry later", detail: null },
        ],
      },
      "warning",
    ],
    [
      "warnings",
      {
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [{ account_id: "a", account_name: "FreshRSS", kind: "generic", message: "Warn", detail: null }],
      },
      "warning",
    ],
  ])("shows a %s manual sync result with a severity", async (_name, syncResult, severity) => {
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onSuccess(syncResult);
    });
    const showToast = vi.fn();

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
      wrapper: createQueryWrapper().wrapper,
    });

    await act(async () => {
      await result.current.handleSync();
    });

    expect(showToast).toHaveBeenCalledWith(
      syncResult.failed.length > 0
        ? {
            message: expect.any(String),
            severity,
            persistent: true,
            variant: "sync-recovery",
            context: { accountName: "Local" },
            actions: [
              { label: i18n.t("sidebar:account_settings"), onClick: expect.any(Function) },
              { label: i18n.t("sidebar:history_and_logs"), onClick: expect.any(Function) },
            ],
          }
        : {
            message: expect.any(String),
            severity,
            context: { accountName: "FreshRSS" },
            actions: [{ label: i18n.t("sidebar:history_and_logs"), onClick: expect.any(Function) }],
          },
    );
  });

  it("keeps background credential access warnings actionable even alongside other warnings", () => {
    useUiStore.setState(useUiStore.getInitialState());
    renderHook(() => useSidebarSync(createSyncHookParams({ showToast: useUiStore.getState().showToast })), {
      wrapper: createQueryWrapper().wrapper,
    });

    act(() => {
      getRegisteredListener("sync-warning")({
        payload: [
          {
            account_id: "a",
            account_name: "FreshRSS",
            message: "skipped entries",
            detail: { type: "feed_skipped_entries", feed_title: "News", count: 1 },
          },
          {
            account_id: "b",
            account_name: "Other account",
            message: "credential access",
            detail: { type: "credential_access_required", account_name: "Other account" },
          },
        ],
      });
    });

    const toast = useUiStore.getState().toastMessage;
    expect(toast).toMatchObject({
      persistent: true,
      variant: "sync-recovery",
      severity: "warning",
      actions: [{ label: i18n.t("sidebar:account_settings") }, { label: i18n.t("sidebar:history_and_logs") }],
    });
    expect(toast?.message).toContain(
      i18n.t("sidebar:sync_warning_detail.credential_access_required", { accountName: "Other account" }),
    );
    act(() => toast?.actions?.[0]?.onClick());
    expect(useUiStore.getState()).toMatchObject({
      settingsOpen: true,
      settingsCategory: "accounts",
      settingsAccountId: "b",
    });
  });

  it.each<[string, SyncResultDto]>([
    ["clean success", { synced: true, total: 1, succeeded: 1, failed: [], warnings: [] }],
  ])("keeps a %s manual sync result as a plain toast", async (_name, syncResult) => {
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onSuccess(syncResult);
    });
    const showToast = vi.fn();

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
      wrapper: createQueryWrapper().wrapper,
    });

    await act(async () => {
      await result.current.handleSync();
    });

    expect(showToast).toHaveBeenCalledWith(expect.any(String));
  });

  it("keeps the manual sync cooldown notice as a plain toast without a severity", async () => {
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onCooldown();
    });
    const showToast = vi.fn();

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
      wrapper: createQueryWrapper().wrapper,
    });

    await act(async () => {
      await result.current.handleSync();
    });

    expect(showToast).toHaveBeenCalledWith(expect.any(String));
  });

  it("logs manual account sync status invalidation failures with the manual sync owner", async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidationError = new Error("manual sync status cache refresh failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(queryClient, "invalidateQueries").mockRejectedValue(invalidationError);
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onError({ type: "UserVisible", message: "boom" });
    });

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });

    await act(async () => {
      await result.current.handleSync();
    });

    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith("Query invalidation failed:", {
        failures: [
          {
            actionOwner: "manual-sync-completed",
            queryKey: accountSyncStatusQueryKey(),
            error: invalidationError,
          },
        ],
      });
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith("Sync failed:", {
      type: "UserVisible",
      message: "boom",
    });
  });

  it("passes the selected account id to manual sync", async () => {
    const { wrapper } = createQueryWrapper();
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onSuccess({
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [],
      });
    });

    const { result } = renderHook(
      () =>
        useSidebarSync({
          ...createSyncHookParams({ selectedAccountId: "acc-1" }),
        }),
      { wrapper },
    );

    await act(async () => {
      await result.current.handleSync();
    });

    expect(triggerManualSyncWithCooldown).toHaveBeenCalledWith(expect.objectContaining({ selectedAccountId: "acc-1" }));
  });

  // The feed-list invalidation has exactly one owner, the native
  // `sync-completed` listener in App.tsx. A second owner on this path races
  // with that listener (a late onSuccess from an earlier run could re-arm it),
  // so manual sync only refreshes the account sync status here.
  it("leaves feed-list invalidation to the sync-completed listener after a successful manual sync", async () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onSuccess({
        synced: true,
        total: 1,
        succeeded: 1,
        failed: [],
        warnings: [],
      });
    });

    const { result } = renderHook(
      () =>
        useSidebarSync({
          ...createSyncHookParams({ selectedAccountId: "acc-1" }),
        }),
      { wrapper },
    );

    await act(async () => {
      await result.current.handleSync();
    });

    expect(countQueryInvalidations(invalidateQueriesSpy, queryKeys.feeds.root)).toBe(0);
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: accountSyncStatusQueryKey(),
    });
  });

  it("accepts wrapped and raw sync progress payloads but ignores unknown payloads", () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(resolveSidebarSyncProgressPayload({ payload: syncProgressPayload })).toEqual(syncProgressPayload);
    expect(resolveSidebarSyncProgressPayload(syncProgressPayload)).toEqual(syncProgressPayload);
    expect(
      resolveSidebarSyncProgressPayload({
        payload: { ...syncProgressPayload, total: -1 },
      }),
    ).toBeNull();
    expect(resolveSidebarSyncProgressPayload({ payload: "not-progress" })).toBeNull();
    expect(consoleWarn).toHaveBeenCalledTimes(2);
    expect(consoleWarn).toHaveBeenCalledWith("Ignored malformed sync-progress payload: payloadType=object issue=total");
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-progress payload: payloadType=string issue=payload",
    );
  });

  it("accepts missing account ids and out-of-range completed counts for store normalization", () => {
    expect(
      resolveSidebarSyncProgressPayload({
        payload: {
          ...syncProgressPayload,
          completed: 4,
          account_id: undefined,
          account_name: undefined,
        },
      }),
    ).toEqual({
      ...syncProgressPayload,
      completed: 4,
      account_id: undefined,
      account_name: undefined,
    });
  });

  it("accepts wrapped and raw sync warning payloads but ignores unknown payloads", () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const syncWarningPayload = [
      {
        account_id: "acc-1",
        account_name: "Account 1",
        message: "Network timeout",
        detail: null,
      },
    ];

    expect(resolveSidebarSyncWarningPayload({ payload: syncWarningPayload })).toEqual(syncWarningPayload);
    expect(resolveSidebarSyncWarningPayload(syncWarningPayload)).toEqual(syncWarningPayload);
    expect(resolveSidebarSyncWarningPayload({ payload: [{ account_id: "acc-1" }] })).toBeNull();
    expect(resolveSidebarSyncWarningPayload({ payload: "not-warnings" })).toBeNull();
    expect(consoleWarn).toHaveBeenCalledTimes(2);
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-warning payload: payloadType=array issue=0.account_name",
    );
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-warning payload: payloadType=string issue=payload",
    );
  });

  it("accepts null sync completed payloads but rejects malformed payloads", () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(isSidebarSyncCompletedPayload({ payload: null })).toBe(true);
    expect(isSidebarSyncCompletedPayload(null)).toBe(true);
    expect(isSidebarSyncCompletedPayload({ payload: undefined })).toBe(false);
    expect(isSidebarSyncCompletedPayload({ payload: {} })).toBe(false);
    expect(consoleWarn).toHaveBeenCalledOnce();
  });

  it("reports malformed sync progress events once without applying progress", () => {
    const { wrapper } = createQueryWrapper();
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });

    act(() => {
      getRegisteredListener("sync-progress")({
        payload: { ...syncProgressPayload, completed: Number.NaN },
      });
      getRegisteredListener("sync-progress")({
        payload: { ...syncProgressPayload, stage: "unknown" },
      });
    });

    expect(getSyncProgress()).toEqual({ status: "idle" });
    expect(consoleWarn).toHaveBeenCalledTimes(2);
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-progress payload: payloadType=object issue=completed",
    );
    expect(consoleWarn).toHaveBeenCalledWith("Ignored malformed sync-progress payload: payloadType=object issue=stage");

    act(() => {
      getRegisteredListener("sync-progress")({ payload: syncProgressPayload });
    });

    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 1 });
  });

  it("reports each malformed sync event issue only once", () => {
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    resolveSidebarSyncProgressPayload({
      payload: { ...syncProgressPayload, completed: Number.NaN },
    });
    resolveSidebarSyncProgressPayload({
      payload: { ...syncProgressPayload, completed: Number.POSITIVE_INFINITY },
    });
    resolveSidebarSyncProgressPayload({
      payload: { ...syncProgressPayload, stage: "unknown" },
    });

    expect(consoleWarn).toHaveBeenCalledTimes(2);
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-progress payload: payloadType=object issue=completed",
    );
    expect(consoleWarn).toHaveBeenCalledWith("Ignored malformed sync-progress payload: payloadType=object issue=stage");
  });

  it("reports malformed sync completed events and clears progress only on valid completion", () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    startRunningSync();

    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });

    act(() => {
      getRegisteredListener("sync-completed")({ payload: { completed: true } });
    });

    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 1 });
    expect(invalidateQueriesSpy).not.toHaveBeenCalled();
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-completed payload: payloadType=object issue=payload",
    );

    act(() => {
      getRegisteredListener("sync-completed")({ payload: null });
    });

    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
  });

  it("reports malformed sync warning events without invalidating or showing a toast", () => {
    const { queryClient, wrapper } = createQueryWrapper();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const showToast = vi.fn();
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
      wrapper,
    });

    act(() => {
      getRegisteredListener("sync-warning")({
        payload: [
          {
            account_id: "acc-1",
            account_name: "Account 1",
          },
        ],
      });
    });

    expect(invalidateQueriesSpy).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(consoleWarn).toHaveBeenCalledWith(
      "Ignored malformed sync-warning payload: payloadType=array issue=0.message",
    );
  });

  it.each([true, false])(
    "shows an info toast for backend busy rejection when frontend active is %s",
    async (active) => {
      const showToast = vi.fn();
      if (active) {
        startRunningSync();
      }
      vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
        params.onSuccess({ synced: false, total: 0, succeeded: 0, failed: [], warnings: [] });
      });
      const { result } = renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
        wrapper: createQueryWrapper().wrapper,
      });
      await act(async () => {
        await result.current.handleSync();
      });
      expect(showToast).toHaveBeenCalledExactlyOnceWith({
        message: i18n.t("sidebar:sync_already_in_progress"),
        severity: "info",
      });
      expect(triggerManualSyncWithCooldown).toHaveBeenCalledOnce();
    },
  );

  it("allows manual sync with stale active frontend progress when the backend accepts it", async () => {
    const showToast = vi.fn();
    startRunningSync();
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onSuccess({ synced: true, total: 1, succeeded: 1, failed: [], warnings: [] });
    });
    const { result } = renderHook(
      () => useSidebarSync(createSyncHookParams({ selectedAccountId: "acc-1", showToast })),
      { wrapper: createQueryWrapper().wrapper },
    );

    await act(async () => {
      await result.current.handleSync();
    });

    expect(triggerManualSyncWithCooldown).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ selectedAccountId: "acc-1" }),
    );
    expect(showToast).toHaveBeenCalledExactlyOnceWith(i18n.t("sidebar:sync_completed"));
  });

  it.each(["focus", "visibilitychange"])(
    "clears missed completion on %s only when native state is idle",
    async (event) => {
      const { wrapper } = createQueryWrapper();
      const invalidate = vi.spyOn(queryClient, "invalidateQueries");
      vi.spyOn(console, "warn").mockImplementation(() => {});
      startRunningSync();
      renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });
      const resume = () => (event === "focus" ? window : document).dispatchEvent(new Event(event));
      await act(async () => {
        resume();
      });
      expect(getSyncState).toHaveBeenCalledOnce();
      expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 1 });
      vi.mocked(getSyncState).mockResolvedValue(Result.succeed(false));
      await act(async () => {
        resume();
      });
      expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
      expect(countQueryInvalidations(invalidate, accountSyncStatusQueryKey())).toBe(1);
      expect(countQueryInvalidations(invalidate, queryKeys.feeds.root)).toBe(0);
    },
  );

  it("ignores an idle response after a newer progress event before React rerenders", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const idle = createDeferred<Awaited<ReturnType<typeof getSyncState>>>();
    vi.mocked(getSyncState).mockReturnValue(idle.promise);
    startRunningSync(1);
    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper: createQueryWrapper().wrapper });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      getRegisteredListener("sync-progress")({ payload: { ...syncProgressPayload, session_id: 2 } });
      idle.resolve(Result.succeed(false));
    });
    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 2 });
    vi.mocked(getSyncState).mockResolvedValueOnce(Result.succeed(false));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 2 });
  });

  it("does not invalidate account status when an earlier idle query settles after completion", async () => {
    const idle = createDeferred<Awaited<ReturnType<typeof getSyncState>>>();
    vi.mocked(getSyncState).mockReturnValue(idle.promise);
    const { wrapper } = createQueryWrapper();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    startRunningSync(1);
    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      getRegisteredListener("sync-completed")({ payload: null });
      idle.resolve(Result.succeed(false));
    });
    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
    expect(countQueryInvalidations(invalidate, accountSyncStatusQueryKey())).toBe(0);
  });

  it("ignores hidden visibility changes and idle frontend state", async () => {
    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper: createQueryWrapper().wrapper });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(getSyncState).not.toHaveBeenCalled();
    startRunningSync();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(getSyncState).not.toHaveBeenCalled();
    visibility.mockRestore();
  });

  it("ignores older overlapping state queries and keeps recovery independent of hook lifetime", async () => {
    const first = createDeferred<Awaited<ReturnType<typeof getSyncState>>>();
    const last = createDeferred<Awaited<ReturnType<typeof getSyncState>>>();
    vi.mocked(getSyncState)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(Result.succeed(true))
      .mockReturnValueOnce(last.promise);
    startRunningSync(1);
    const { unmount } = renderHook(() => useSidebarSync(createSyncHookParams()), {
      wrapper: createQueryWrapper().wrapper,
    });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("focus"));
    });
    await act(async () => {
      first.resolve(Result.succeed(false));
    });
    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 1 });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    unmount();
    await act(async () => {
      last.resolve(Result.succeed(false));
    });
    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
    window.dispatchEvent(new Event("focus"));
    expect(getSyncState).toHaveBeenCalledTimes(3);
  });

  it.each(["failure", "rejection"])("retains progress on state query %s and allows retry", async (kind) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    startRunningSync(1);
    if (kind === "failure")
      vi.mocked(getSyncState).mockResolvedValueOnce(Result.fail({ type: "UserVisible", message: "Unavailable" }));
    else vi.mocked(getSyncState).mockRejectedValueOnce(new Error("Unavailable"));
    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper: createQueryWrapper().wrapper });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 1 });
    vi.mocked(getSyncState).mockResolvedValueOnce(Result.succeed(false));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
  });

  it("does not let a fallback timer clear newer progress before effect cleanup", () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    startRunningSync(1);
    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper: createQueryWrapper().wrapper });

    act(() => {
      vi.advanceTimersByTime(10 * 60_000 - 1);
      getRegisteredListener("sync-progress")({ payload: { ...syncProgressPayload, session_id: 2 } });
      vi.advanceTimersByTime(1);
    });

    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 2 });
    expect(invalidate).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 2 });
  });

  it("does not extend stuck recovery for stale session events", () => {
    vi.useFakeTimers();
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    startRunningSync(2, { stage: "account_started", total: 2, completed: 1, account_id: "acc-2" });
    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper: createQueryWrapper().wrapper });
    const progressBefore = getSyncProgress();

    act(() => {
      vi.advanceTimersByTime(9 * 60_000);
      getRegisteredListener("sync-progress")({ payload: syncProgressPayload });
    });
    expect(getSyncProgress()).toBe(progressBefore);
    expect(invalidate).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 2 });
    expect(countQueryInvalidations(invalidate, accountSyncStatusQueryKey())).toBe(1);
    expect(consoleWarn).toHaveBeenCalledWith("Cleared stuck sync progress after missing sync-completed event:", {
      kind: "manual_all",
      stage: "account_started",
      total: 2,
      completed: 1,
      activeAccountCount: 1,
    });
  });

  it("clears stuck sync progress when sync-completed is missing", async () => {
    vi.useFakeTimers();
    const invalidateQueriesSpy = vi.spyOn(queryClient, "invalidateQueries");
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    startRunningSync(1, {
      stage: "account_started",
      total: 2,
      completed: 1,
      account_id: "acc-1",
      account_name: "Account 1",
    });

    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper: createQueryWrapper().wrapper });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(getSyncProgress()).toMatchObject({ status: "running", sessionId: 1 });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(9 * 60_000);
    });

    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({
      queryKey: accountSyncStatusQueryKey(),
    });
    expect(consoleWarn).toHaveBeenCalledWith("Cleared stuck sync progress after missing sync-completed event:", {
      kind: "manual_all",
      stage: "account_started",
      total: 2,
      completed: 1,
      activeAccountCount: 1,
    });
  });

  it("stays idle when a delayed sync-progress event arrives after sync-completed", () => {
    const { wrapper } = createQueryWrapper();

    renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });
    const emitSyncProgress = getRegisteredListener("sync-progress");
    const emitSyncCompleted = getRegisteredListener("sync-completed");

    act(() => {
      emitSyncProgress({ payload: { ...syncProgressPayload, kind: "manual_account", total: 1, completed: 1 } });
      emitSyncProgress({
        payload: { ...syncProgressPayload, stage: "finished", kind: "manual_account", total: 1, completed: 1 },
      });
      emitSyncCompleted({ payload: null });
      emitSyncProgress({ payload: { ...syncProgressPayload, kind: "manual_account", total: 1, completed: 0 } });
    });

    expect(getSyncProgress()).toEqual({ status: "settled", lastSettledSessionId: 1 });
  });

  it("connects manual sync cooldown listener aggregation to diagnostics", () => {
    const restoreReporter = vi.fn();
    vi.mocked(setManualSyncCooldownListenerErrorReporterForDiagnostics).mockReturnValue(restoreReporter);
    const { wrapper } = createQueryWrapper();

    const { unmount } = renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });

    expect(setManualSyncCooldownListenerErrorReporterForDiagnostics).toHaveBeenCalledWith(expect.any(Function));

    unmount();

    expect(restoreReporter).toHaveBeenCalledOnce();
  });

  it("keeps account switches from accumulating sidebar Tauri sync listeners", async () => {
    const activeListeners = new Set<string>();
    listenMock.mockImplementation((eventName) => {
      const listenerKey = `${eventName}:${listenMock.mock.calls.length}`;
      activeListeners.add(listenerKey);
      return Promise.resolve(() => {
        activeListeners.delete(listenerKey);
      });
    });
    const { wrapper } = createQueryWrapper();

    const { rerender, unmount } = renderHook(
      ({ selectedAccountId }) =>
        useSidebarSync(
          createSyncHookParams({
            selectedAccountId,
            showToast: vi.fn(),
          }),
        ),
      { initialProps: { selectedAccountId: "acc-1" }, wrapper },
    );

    await waitFor(() => {
      expect(activeListeners.size).toBe(3);
    });

    rerender({ selectedAccountId: "acc-2" });
    await waitFor(() => {
      expect(activeListeners.size).toBe(3);
    });

    unmount();
    expect(activeListeners.size).toBe(0);
  });

  it("selects the cooldown countdown from the ui store and clears it on expiry", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-30T00:00:00.000Z"));
    const { wrapper } = createQueryWrapper();

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams()), { wrapper });

    expect(result.current.isSyncCoolingDown).toBe(false);
    expect(result.current.syncTooltipLabel).toBeNull();

    act(() => {
      currentCooldownUntil = Date.now() + 15_000;
      cooldownListener?.();
    });

    expect(result.current.isSyncCoolingDown).toBe(true);
    expect(result.current.syncTooltipLabel).toBe(i18n.t("sidebar:sync_cooldown_remaining", { seconds: 15 }));

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current.syncTooltipLabel).toBe(i18n.t("sidebar:sync_cooldown_remaining", { seconds: 14 }));

    act(() => {
      vi.advanceTimersByTime(14_000);
    });
    expect(result.current.isSyncCoolingDown).toBe(false);
    expect(result.current.syncTooltipLabel).toBeNull();
    expect(useUiStore.getState().manualSyncCooldownUntil).toBe(0);
  });

  it("keeps the active cooldown when a manual sync is rejected during cooldown", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-30T00:00:00.000Z"));
    const showToast = vi.fn();
    vi.mocked(triggerManualSyncWithCooldown).mockImplementation(async (params) => {
      params.onCooldown();
    });
    const { result } = renderHook(() => useSidebarSync(createSyncHookParams({ showToast })), {
      wrapper: createQueryWrapper().wrapper,
    });
    act(() => {
      currentCooldownUntil = Date.now() + 15_000;
      cooldownListener?.();
    });
    const cooldownBefore = {
      manualSyncCooldownUntil: useUiStore.getState().manualSyncCooldownUntil,
      manualSyncCooldownNow: useUiStore.getState().manualSyncCooldownNow,
    };

    await act(async () => {
      await result.current.handleSync();
    });

    expect(showToast).toHaveBeenCalledExactlyOnceWith(i18n.t("sidebar:sync_cooldown_active"));
    expect({
      manualSyncCooldownUntil: useUiStore.getState().manualSyncCooldownUntil,
      manualSyncCooldownNow: useUiStore.getState().manualSyncCooldownNow,
    }).toEqual(cooldownBefore);
  });

  it("keeps rendering when the cooldown interval runtime is unavailable", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-30T00:00:00.000Z"));
    const intervalError = new Error("interval unavailable");
    const consoleWarn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(window, "setInterval").mockImplementation(() => {
      throw intervalError;
    });
    const clearIntervalSpy = vi.spyOn(window, "clearInterval");
    currentCooldownUntil = Date.now() + 15_000;

    const { result } = renderHook(() => useSidebarSync(createSyncHookParams()), {
      wrapper: createQueryWrapper().wrapper,
    });

    expect(result.current.isSyncCoolingDown).toBe(true);
    expect(result.current.syncTooltipLabel).toBe(i18n.t("sidebar:sync_cooldown_remaining", { seconds: 15 }));
    expect(consoleWarn).toHaveBeenCalledWith("Sidebar sync cooldown interval unavailable:", intervalError);
    expect(clearIntervalSpy).not.toHaveBeenCalled();
  });
});
