import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleAccounts, sampleFeeds } from "@tests/helpers/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { LocalFeedSyncStatusDto } from "@/api/tauri-commands";
import * as tauriCommands from "@/api/tauri-commands";
import { useSidebarFetchErrorEntry } from "@/components/reader/hooks/sidebar/use-sidebar-fetch-error-entry";
import { localFeedSyncStatusesQueryKey } from "@/hooks/use-local-feed-sync-statuses";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

const localAccountId = "acc-1";
const remoteAccountId = "acc-2";

function status(feedId: string, errorKind: LocalFeedSyncStatusDto["error_kind"]): LocalFeedSyncStatusDto {
  return {
    feed_id: feedId,
    last_attempt_at: "2026-12-01T00:00:00Z",
    last_success_at: null,
    error_kind: errorKind,
    error_count: errorKind ? 1 : 0,
    diagnostic_id: errorKind ? "b52e8e15-b8c0-46d3-9949-44a6e5aab0b1" : null,
  };
}

describe("useSidebarFetchErrorEntry", () => {
  let queryClient: ReturnType<typeof createQueryWrapper>["queryClient"];
  let wrapper: ReturnType<typeof createQueryWrapper>["wrapper"];

  beforeEach(() => {
    ({ queryClient, wrapper } = createQueryWrapper());
    useUiStore.setState({ selectedAccountId: localAccountId, subscriptionsWorkspace: null });
  });

  afterEach(() => {
    cleanup();
    useUiStore.setState({ subscriptionsWorkspace: null });
    vi.restoreAllMocks();
  });

  function renderEntry(accountId: string, statuses: LocalFeedSyncStatusDto[]) {
    const statusSpy = vi.spyOn(tauriCommands, "getLocalFeedSyncStatuses").mockResolvedValue(Result.succeed(statuses));
    const openSubscriptionsIndex = vi.fn();
    const rendered = renderHook(
      () =>
        useSidebarFetchErrorEntry({
          selectedAccountId: accountId,
          accounts: sampleAccounts,
          feeds: sampleFeeds.filter((feed) => feed.account_id === accountId),
          openSubscriptionsIndex,
        }),
      { wrapper },
    );
    return { ...rendered, statusSpy, openSubscriptionsIndex };
  }

  it("opens the subscriptions index on the fetch-error filter while a current local feed is failing", async () => {
    const { result, openSubscriptionsIndex } = renderEntry(localAccountId, [status("feed-1", "network")]);

    await waitFor(() => expect(result.current.hasFetchErrors).toBe(true));
    act(() => result.current.openSubscriptionsIndex());

    expect(openSubscriptionsIndex).not.toHaveBeenCalled();
    expect(useUiStore.getState().subscriptionsWorkspace?.navigationRequest).toMatchObject({
      accountId: localAccountId,
      summaryFilter: "fetch_errors",
    });
  });

  it("stays silent for healthy feeds and for errors left behind by feeds that no longer exist", async () => {
    const { result, openSubscriptionsIndex } = renderEntry(localAccountId, [
      status("feed-1", null),
      status("deleted-feed", "network"),
    ]);

    await waitFor(() =>
      expect(queryClient.getQueryData(localFeedSyncStatusesQueryKey(localAccountId))).toHaveLength(2),
    );
    expect(result.current.hasFetchErrors).toBe(false);
    act(() => result.current.openSubscriptionsIndex());
    expect(openSubscriptionsIndex).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().subscriptionsWorkspace).toBeNull();
  });

  it("does not query local feed health for a remote account", () => {
    const { result, statusSpy } = renderEntry(remoteAccountId, [status("feed-2", "network")]);

    expect(result.current.hasFetchErrors).toBe(false);
    expect(statusSpy).not.toHaveBeenCalled();
  });
});
