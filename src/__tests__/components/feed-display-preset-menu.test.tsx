import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleFeeds } from "@tests/helpers/fixtures";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedDisplayPresetMenu } from "@/components/reader/feed-display-preset-menu";
import { ContextMenu } from "@/design-system/context-menu";
import { useUiStore } from "@/stores/ui-store";

function DisplayPresetMenuFixture({ feed }: { feed: (typeof sampleFeeds)[number] }) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<button type="button">Feed</button>} />
      <ContextMenu.Portal>
        <ContextMenu.Positioner>
          <ContextMenu.Popup>
            <FeedDisplayPresetMenu feed={feed} />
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
