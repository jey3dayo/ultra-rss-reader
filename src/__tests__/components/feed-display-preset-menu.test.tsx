import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FeedDisplayPresetMenu } from "@/components/reader/feed-display-preset-menu";
import { ContextMenu } from "@/design-system/context-menu";
import { useUpdateFeedDisplaySettings } from "@/hooks/use-update-feed-display-mode";
import { useUiStore } from "@/stores/ui-store";

function DisplayPresetMenuFixture({
  feed,
  liveFeed,
}: {
  feed: (typeof sampleFeeds)[number];
  liveFeed?: (typeof sampleFeeds)[number];
}) {
  const updateDisplaySettings = useUpdateFeedDisplaySettings();
  const inFlightRef = useRef(false);
  const [pending, setPending] = useState(false);
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<button type="button">Feed</button>} />
      <ContextMenu.Portal>
        <ContextMenu.Positioner>
          <ContextMenu.Popup>
            <FeedDisplayPresetMenu
              feed={feed}
              liveFeed={liveFeed}
              updateDisplaySettings={updateDisplaySettings}
              inFlightRef={inFlightRef}
              pending={pending}
              setPending={setPending}
            />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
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

describe("FeedDisplayPresetMenu", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    teardownTauriMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("marks the current preset and applies a new one through the display settings update", async () => {
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder(() => null);
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    const feed: (typeof sampleFeeds)[number] = { ...sampleFeeds[0], reader_mode: "on", web_preview_mode: "off" };
    render(<DisplayPresetMenuFixture feed={feed} />, { wrapper });

    const items = await openDisplayPresetSubmenu(user);
    expect(items.map((item) => item.textContent)).toEqual([
      "Use default",
      "Article text only",
      "Article text + Web Preview",
    ]);
    expect(items[1]).toHaveAttribute("aria-checked", "true");
    expect(items[1]).toHaveAttribute("data-action-id", "feed-set-display-preset");
    expect(items[1]).toHaveAttribute("data-action-value", "standard");

    await user.click(items[2]);

    await waitFor(() => {
      expect(recorder.calls).toContainEqual({
        cmd: "update_feed_display_settings",
        args: { feedId: feed.id, readerMode: "on", webPreviewMode: "on" },
      });
    });
  });

  it("applies the default preset as inherited modes", async () => {
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder(() => null);
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    const feed: (typeof sampleFeeds)[number] = { ...sampleFeeds[0], reader_mode: "on", web_preview_mode: "off" };
    render(<DisplayPresetMenuFixture feed={feed} />, { wrapper });

    const items = await openDisplayPresetSubmenu(user);
    await user.click(items[0]);

    await waitFor(() => {
      expect(recorder.calls).toContainEqual({
        cmd: "update_feed_display_settings",
        args: { feedId: feed.id, readerMode: "inherit", webPreviewMode: "inherit" },
      });
    });
  });

  it("does not call the update when the current preset is selected again", async () => {
    const user = userEvent.setup();
    const recorder = createTauriMockCallRecorder(() => null);
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<DisplayPresetMenuFixture feed={sampleFeeds[0]} />, { wrapper });

    const items = await openDisplayPresetSubmenu(user);
    await user.click(items[0]);

    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });
    expect(recorder.calls.filter((call) => call.cmd === "update_feed_display_settings")).toHaveLength(0);
  });

  it("surfaces a single toast when the query cancel rejects before the update", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    const cancelSpy = vi
      .spyOn(QueryClient.prototype, "cancelQueries")
      .mockRejectedValueOnce(new Error("cancel failed"));
    const recorder = createTauriMockCallRecorder(() => null);
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<DisplayPresetMenuFixture feed={sampleFeeds[0]} />, { wrapper });

    const items = await openDisplayPresetSubmenu(userEvent.setup());
    await userEvent.setup().click(items[2]);

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ severity: "error", message: expect.stringContaining("cancel failed") }),
    );
    expect(recorder.calls.filter((call) => call.cmd === "update_feed_display_settings")).toHaveLength(0);
    cancelSpy.mockRestore();
  });

  it("follows the live feed through optimistic update and rollback on failure", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    let rejectUpdate!: (error: unknown) => void;
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "update_feed_display_settings") {
        return new Promise((_, reject) => {
          rejectUpdate = reject;
        });
      }
      return null;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    const feed: (typeof sampleFeeds)[number] = {
      ...sampleFeeds[0],
      reader_mode: "inherit",
      web_preview_mode: "inherit",
    };
    const previewFeed: (typeof sampleFeeds)[number] = { ...feed, reader_mode: "on", web_preview_mode: "on" };
    const { rerender, unmount } = render(<DisplayPresetMenuFixture feed={feed} liveFeed={feed} />, { wrapper });

    const items = await openDisplayPresetSubmenu(userEvent.setup());
    expect(items[0]).toHaveAttribute("aria-checked", "true");
    await userEvent.setup().click(items[2]);

    await waitFor(() =>
      expect(recorder.calls).toContainEqual({
        cmd: "update_feed_display_settings",
        args: { feedId: feed.id, readerMode: "on", webPreviewMode: "on" },
      }),
    );

    rerender(<DisplayPresetMenuFixture feed={feed} liveFeed={previewFeed} />);
    await userEvent.setup().keyboard("{Escape}");
    const optimisticItems = await openDisplayPresetSubmenu(userEvent.setup());
    expect(optimisticItems[2]).toHaveAttribute("aria-checked", "true");

    rejectUpdate({ type: "UserVisible", message: "Display update failed" });
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));

    unmount();
    render(<DisplayPresetMenuFixture feed={feed} liveFeed={feed} />, { wrapper });
    const rolledBackItems = await openDisplayPresetSubmenu(userEvent.setup());
    expect(rolledBackItems[0]).toHaveAttribute("aria-checked", "true");
    expect(rolledBackItems[2]).toHaveAttribute("aria-checked", "false");
  });

  it("surfaces the failure toast exactly once when the update fails", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    const recorder = createTauriMockCallRecorder((cmd) => {
      if (cmd === "update_feed_display_settings") {
        throw { type: "UserVisible", message: "Display update failed" };
      }
      return null;
    });
    setupTauriMocks(recorder.handler);
    const { wrapper } = createQueryWrapper();
    render(<DisplayPresetMenuFixture feed={sampleFeeds[0]} />, { wrapper });

    const items = await openDisplayPresetSubmenu(userEvent.setup());
    await userEvent.setup().click(items[2]);

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ severity: "error", message: expect.stringContaining("Display update failed") }),
    );
  });
});
