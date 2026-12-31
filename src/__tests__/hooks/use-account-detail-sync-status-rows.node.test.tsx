import { renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { describe, expect, it, vi } from "vite-plus/test";
import type { AccountSyncStatusDto } from "@/api/tauri-commands";
import { useAccountDetailSyncStatusRows } from "@/components/settings/hooks/account-detail/use-account-detail-sync-status-rows";

setupBrowserTestDom();

describe("useAccountDetailSyncStatusRows", () => {
  const createSyncStatus = (overrides: Partial<AccountSyncStatusDto>): AccountSyncStatusDto => ({
    last_success_at: null,
    next_retry_at: null,
    error_count: 0,
    last_error: null,
    waiting_for_credential_access: false,
    ...overrides,
  });

  const formatExpectedRetryDateTime = (retryAt: string | null, language: string): string => {
    if (retryAt === null) {
      throw new Error("retryAt must be present for this test case");
    }

    return new Date(retryAt).toLocaleString(language, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  const t = (key: string, options?: { count?: number; message?: string }) => {
    if (key === "account.consecutive_sync_failures_value") {
      return `${options?.count ?? 0} failures`;
    }

    if (key.startsWith("account.sync_error_detail.")) {
      return `${key}:${options?.message ?? ""}`;
    }

    return `label:${key}`;
  };

  it("returns an empty list when sync status is unavailable", () => {
    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus: undefined,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([]);
  });

  it.each([
    { day: 13, key: "account.synced_today_at" },
    { day: 12, key: "account.synced_date_at" },
  ])("labels the last successful sync on April $day with $key", ({ day, key }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 3, 13, 12));
      const syncStatus = createSyncStatus({ last_success_at: new Date(2026, 3, day, 9).toISOString() });
      const { result } = renderHook(() => useAccountDetailSyncStatusRows({ syncStatus, language: "en", t }));

      expect(result.current).toEqual([{ label: "label:account.last_sync_success", value: `label:${key}` }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("omits a retry time that has already passed", () => {
    const syncStatus = createSyncStatus({ next_retry_at: "2000-04-13T10:00:00Z" });
    const { result } = renderHook(() => useAccountDetailSyncStatusRows({ syncStatus, language: "en", t }));

    expect(result.current).toEqual([]);
  });

  it("adds the retry row with locale-formatted date-time text", () => {
    const syncStatus = createSyncStatus({
      next_retry_at: "2099-04-13T10:00:00Z",
    });
    const expectedRetryAt = formatExpectedRetryDateTime(syncStatus.next_retry_at, "ja");

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "ja",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.next_automatic_retry",
        value: expectedRetryAt,
      },
    ]);
  });

  it("omits an invalid retry date", () => {
    const syncStatus = createSyncStatus({
      next_retry_at: "not-a-date",
    });

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([]);
  });

  it("replaces the retry row with the paused automatic sync row while waiting for credential access", () => {
    const syncStatus = createSyncStatus({
      next_retry_at: "2099-04-13T10:00:00Z",
      waiting_for_credential_access: true,
    });

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.automatic_sync_status",
        value: "label:account.automatic_sync_paused_needs_connection_test",
      },
    ]);
  });

  it("keeps the consecutive failures row while waiting for credential access", () => {
    const syncStatus = createSyncStatus({
      error_count: 3,
      waiting_for_credential_access: true,
    });

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.automatic_sync_status",
        value: "label:account.automatic_sync_paused_needs_connection_test",
      },
      {
        label: "label:account.consecutive_sync_failures",
        value: "3 failures",
      },
    ]);
  });

  it("adds the consecutive failures row with the translated count", () => {
    const syncStatus = createSyncStatus({
      error_count: 3,
    });

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.consecutive_sync_failures",
        value: "3 failures",
      },
    ]);
  });

  it("adds the last error row with a localized kind and the backend detail", () => {
    const syncStatus = createSyncStatus({
      last_error: "Network error: Connection failed",
    });

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.last_sync_error",
        value: "account.sync_error_detail.network:Connection failed",
      },
    ]);
  });

  it("orders retry, consecutive failures, and last error rows", () => {
    const syncStatus = createSyncStatus({
      next_retry_at: "2099-04-13T10:00:00Z",
      error_count: 3,
      last_error: "Network error: Connection failed",
    });
    const expectedRetryAt = formatExpectedRetryDateTime(syncStatus.next_retry_at, "en");

    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus,
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.next_automatic_retry",
        value: expectedRetryAt,
      },
      {
        label: "label:account.consecutive_sync_failures",
        value: "3 failures",
      },
      {
        label: "label:account.last_sync_error",
        value: "account.sync_error_detail.network:Connection failed",
      },
    ]);
  });

  it("keeps legacy unclassified errors as the existing raw detail", () => {
    const { result } = renderHook(() =>
      useAccountDetailSyncStatusRows({
        syncStatus: createSyncStatus({ last_error: "Connection failed" }),
        language: "en",
        t,
      }),
    );

    expect(result.current).toEqual([
      {
        label: "label:account.last_sync_error",
        value: "Connection failed",
      },
    ]);
  });
});
