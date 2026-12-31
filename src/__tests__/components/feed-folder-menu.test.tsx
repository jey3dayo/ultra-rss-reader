import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { sampleAccounts, sampleFeeds } from "@tests/helpers/fixtures";
import type { MockHandler } from "@tests/helpers/tauri-mocks";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AccountDto, FolderDto } from "@/api/tauri-commands";
import { FeedFolderMenu } from "@/components/reader/feed-folder-menu";
import { ContextMenu } from "@/design-system/context-menu";
import { useUiStore } from "@/stores/ui-store";

function FolderMenuFixture({ feed }: { feed: (typeof sampleFeeds)[number] }) {
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger render={<button type="button">Feed</button>} />
      <ContextMenu.Portal>
        <ContextMenu.Positioner>
          <ContextMenu.Popup>
            <FeedFolderMenu feed={feed} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

function accountsWithMode(folderOrderMode: "name" | "manual"): AccountDto[] {
  return sampleAccounts.map((account) =>
    account.id === "acc-1" ? { ...account, folder_order_mode: folderOrderMode } : account,
  );
}

function createFolders(): FolderDto[] {
  return [
    { id: "folder-b", account_id: "acc-1", name: "Beta", sort_order: 1 },
    { id: "folder-a", account_id: "acc-1", name: "Alpha", sort_order: 2 },
  ];
}

function setupFolderMocks({
  folderOrderMode = "manual",
  folders = createFolders(),
  updateFeedFolder,
}: {
  folderOrderMode?: "name" | "manual";
  folders?: FolderDto[];
  updateFeedFolder?: (args: Record<string, unknown>) => unknown;
} = {}) {
  const handler: MockHandler = (cmd, args) => {
    if (cmd === "list_accounts") return accountsWithMode(folderOrderMode);
    if (cmd === "list_folders") return folders;
    if (cmd === "update_feed_folder") return updateFeedFolder?.(args as Record<string, unknown>) ?? null;
    return undefined;
  };
  const recorder = createTauriMockCallRecorder(handler);
  setupTauriMocks(recorder.handler);
  return recorder.calls;
}

async function openFolderSubmenu(user: ReturnType<typeof userEvent.setup>) {
  fireEvent.contextMenu(screen.getByRole("button", { name: "Feed" }));
  const trigger = await screen.findByRole("menuitem", { name: "Folder" });
  trigger.focus();
  await user.keyboard("{ArrowRight}");
  return screen.findAllByRole("menuitemradio");
}

describe("FeedFolderMenu", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    teardownTauriMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("orders folders by manual order, marks the current folder, and moves to another folder or no folder", async () => {
    const user = userEvent.setup();
    const calls = setupFolderMocks();
    const { wrapper } = createQueryWrapper();
    const feed = { ...sampleFeeds[0], folder_id: "folder-a" };
    const { rerender } = render(<FolderMenuFixture feed={feed} />, { wrapper });

    const items = await openFolderSubmenu(user);
    expect(items.map((item) => item.textContent)).toEqual(["No folder", "Beta", "Alpha"]);
    expect(items[2]).toHaveAttribute("aria-checked", "true");
    expect(items[1]).toHaveAttribute("aria-checked", "false");

    await user.click(items[1]);
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "update_feed_folder", args: { feedId: feed.id, folderId: "folder-b" } });
    });
    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });

    rerender(<FolderMenuFixture feed={{ ...feed, folder_id: "folder-b" }} />);
    const reopened = await openFolderSubmenu(user);
    expect(reopened[1]).toHaveAttribute("aria-checked", "true");

    await user.click(reopened[0]);
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "update_feed_folder", args: { feedId: feed.id, folderId: null } });
    });
    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });
  });

  it("orders folders by name when the account uses name order", async () => {
    const user = userEvent.setup();
    setupFolderMocks({ folderOrderMode: "name" });
    const { wrapper } = createQueryWrapper();
    render(<FolderMenuFixture feed={{ ...sampleFeeds[0], folder_id: null }} />, { wrapper });

    const items = await openFolderSubmenu(user);
    expect(items.map((item) => item.textContent)).toEqual(["No folder", "Alpha", "Beta"]);
    expect(items[0]).toHaveAttribute("aria-checked", "true");
  });

  it("does not call the update mutation when the current folder is selected again", async () => {
    const user = userEvent.setup();
    const calls = setupFolderMocks();
    const { wrapper } = createQueryWrapper();
    render(<FolderMenuFixture feed={{ ...sampleFeeds[0], folder_id: "folder-a" }} />, { wrapper });

    const items = await openFolderSubmenu(user);
    await user.click(items[2]);

    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });
    expect(calls.filter((call) => call.cmd === "update_feed_folder")).toHaveLength(0);
  });

  it("closes the menu when an update starts and calls the mutation once", async () => {
    const user = userEvent.setup();
    const gate = createDeferred<null>();
    const calls = setupFolderMocks({ updateFeedFolder: () => gate.promise });
    const { wrapper } = createQueryWrapper();
    render(<FolderMenuFixture feed={{ ...sampleFeeds[0], folder_id: "folder-a" }} />, { wrapper });

    const items = await openFolderSubmenu(user);
    await user.click(items[1]);
    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });
    expect(calls.filter((call) => call.cmd === "update_feed_folder")).toHaveLength(1);

    gate.resolve(null);
  });

  it("shows the failure toast exactly once when the update fails", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    setupFolderMocks({
      updateFeedFolder: () => {
        throw { type: "UserVisible", message: "Move failed" };
      },
    });
    const { wrapper } = createQueryWrapper();
    render(<FolderMenuFixture feed={{ ...sampleFeeds[0], folder_id: "folder-a" }} />, { wrapper });

    const items = await openFolderSubmenu(userEvent.setup());
    await userEvent.setup().click(items[1]);

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ severity: "error", message: expect.stringContaining("Failed to update folder") }),
    );
  });

  it("shows the empty state when there are no folders and the feed has no folder", async () => {
    const user = userEvent.setup();
    setupFolderMocks({ folders: [] });
    const { wrapper } = createQueryWrapper();
    render(<FolderMenuFixture feed={{ ...sampleFeeds[0], folder_id: null }} />, { wrapper });

    fireEvent.contextMenu(screen.getByRole("button", { name: "Feed" }));
    const trigger = await screen.findByRole("menuitem", { name: "Folder" });
    trigger.focus();
    await user.keyboard("{ArrowRight}");

    const empty = await screen.findByRole("menuitem", { name: "No folders yet" });
    expect(empty).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
  });
});
