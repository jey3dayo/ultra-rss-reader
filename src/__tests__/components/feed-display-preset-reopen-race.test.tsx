import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred, type Deferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeedContextMenuContent } from "@/components/reader/feed-context-menu";
import { ContextMenu } from "@/design-system/context-menu";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useUiStore } from "@/stores/ui-store";

function FeedMenuHarness({
  feed,
  allFeeds,
}: {
  feed: (typeof sampleFeeds)[number];
  allFeeds: (typeof sampleFeeds)[number][];
}) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<button type="button">Feed</button>} />
      <FeedContextMenuContent feed={feed} allFeeds={allFeeds} sameSiteFeedIndex={new Map()} />
    </ContextMenu.Root>
  );
}

async function openDisplayPresetSubmenu(user: ReturnType<typeof userEvent.setup>) {
  fireEvent.contextMenu(screen.getByRole("button", { name: "Feed" }));
  const trigger = await screen.findByRole("menuitem", { name: "Article display" });
  trigger.focus();
  await user.keyboard("{ArrowRight}");
  return screen.findAllByRole("menuitemradio");
}

describe("FeedContextMenuContent display preset reopen race", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    teardownTauriMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("blocks a second pick while the first update is in flight, then accepts it after settling", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    const updateDeferreds: Deferred<null>[] = [];
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "update_feed_display_settings") {
        const deferred = createDeferred<null>();
        updateDeferreds.push(deferred);
        return deferred.promise;
      }
      return null;
    });
    setupTauriMocks(recorder.handler);
    const { queryClient, wrapper } = createQueryWrapper();
    const feed: (typeof sampleFeeds)[number] = {
      ...sampleFeeds[0],
      reader_mode: "inherit",
      web_preview_mode: "inherit",
    };
    queryClient.setQueryData(queryKeys.feeds.byAccount(feed.account_id), [feed]);
    const { rerender } = render(<FeedMenuHarness feed={feed} allFeeds={[feed]} />, { wrapper });
    const user = userEvent.setup();

    const firstItems = await openDisplayPresetSubmenu(user);
    await user.click(firstItems[2]);
    await waitFor(() => expect(updateDeferreds).toHaveLength(1));
    await user.keyboard("{Escape}");

    const secondItems = await openDisplayPresetSubmenu(user);
    await user.click(secondItems[1]);
    await act(async () => {});
    expect(updateDeferreds).toHaveLength(1);
    const optimistic = queryClient.getQueryData<(typeof sampleFeeds)[number][]>(
      queryKeys.feeds.byAccount(feed.account_id),
    );
    expect(optimistic?.[0]).toMatchObject({ reader_mode: "on", web_preview_mode: "on" });

    await act(async () => {
      updateDeferreds[0].resolve(null);
    });
    await act(async () => {});
    const afterFirst = queryClient.getQueryData<(typeof sampleFeeds)[number][]>(
      queryKeys.feeds.byAccount(feed.account_id),
    );
    expect(afterFirst?.[0]).toMatchObject({ reader_mode: "on", web_preview_mode: "on" });

    await user.click(secondItems[1]);
    await waitFor(() => expect(updateDeferreds).toHaveLength(2));

    await act(async () => {
      updateDeferreds[1].resolve(null);
    });
    await act(async () => {});

    const cached = queryClient.getQueryData<(typeof sampleFeeds)[number][]>(queryKeys.feeds.byAccount(feed.account_id));
    expect(cached?.[0]).toMatchObject({ reader_mode: "on", web_preview_mode: "off" });
    expect(showToast).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    rerender(<FeedMenuHarness feed={feed} allFeeds={cached ? [cached[0]] : [feed]} />);
    const reopenedItems = await openDisplayPresetSubmenu(user);
    expect(reopenedItems[1]).toHaveAttribute("aria-checked", "true");
    expect(reopenedItems[2]).toHaveAttribute("aria-checked", "false");
  });
});
