import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred, type Deferred } from "@tests/helpers/deferred";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

  it("keeps the second menu's success when the first menu's update fails late after reopening", async () => {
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

    const firstItems = await openDisplayPresetSubmenu(userEvent.setup());
    await userEvent.setup().click(firstItems[2]);
    await waitFor(() => expect(updateDeferreds).toHaveLength(1));
    await userEvent.setup().keyboard("{Escape}");

    const secondItems = await openDisplayPresetSubmenu(userEvent.setup());
    await userEvent.setup().click(secondItems[1]);
    await waitFor(() => expect(updateDeferreds).toHaveLength(2));

    await act(async () => {
      updateDeferreds[1].resolve(null);
    });
    const afterSecond = queryClient.getQueryData<(typeof sampleFeeds)[number][]>(
      queryKeys.feeds.byAccount(feed.account_id),
    );
    expect(afterSecond?.[0]).toMatchObject({ reader_mode: "on", web_preview_mode: "off" });

    rerender(<FeedMenuHarness feed={feed} allFeeds={afterSecond ?? [feed]} />);

    await act(async () => {
      updateDeferreds[0].reject({ type: "UserVisible", message: "Display update failed" });
    });
    await act(async () => {});

    const cached = queryClient.getQueryData<(typeof sampleFeeds)[number][]>(queryKeys.feeds.byAccount(feed.account_id));
    expect(cached?.[0]).toMatchObject({ reader_mode: "on", web_preview_mode: "off" });
    expect(showToast).not.toHaveBeenCalled();

    const reopenedItems = await openDisplayPresetSubmenu(userEvent.setup());
    expect(reopenedItems[1]).toHaveAttribute("aria-checked", "true");
    expect(reopenedItems[2]).toHaveAttribute("aria-checked", "false");
  });
});
