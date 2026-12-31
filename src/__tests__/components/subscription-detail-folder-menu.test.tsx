import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { sampleAccounts, sampleFeeds } from "@tests/helpers/fixtures";
import type { MockHandler } from "@tests/helpers/tauri-mocks";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AccountDto, FolderDto } from "@/api/tauri-commands";
import { SubscriptionDetailFolderMenu } from "@/components/subscriptions-index/subscription-detail-folder-menu";
import { useUiStore } from "@/stores/ui-store";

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
  updateFeedFolder?: (args: unknown) => unknown;
} = {}) {
  const handler: MockHandler = (cmd, args) => {
    if (cmd === "list_accounts") return accountsWithMode(folderOrderMode);
    if (cmd === "list_folders") return folders;
    if (cmd === "update_feed_folder") return updateFeedFolder?.(args) ?? null;
    return undefined;
  };
  const recorder = createTauriMockCallRecorder(handler);
  setupTauriMocks(recorder.handler);
  return recorder.calls;
}

function renderFolderMenu(feed: (typeof sampleFeeds)[number], folderName: string | null) {
  const { wrapper } = createQueryWrapper();
  return render(
    <SubscriptionDetailFolderMenu
      feed={feed}
      folderName={folderName}
      folderLabel="Folder"
      folderNoneLabel="No folder"
    />,
    { wrapper },
  );
}

async function openFolderMenu(user: ReturnType<typeof userEvent.setup>, buttonName: string) {
  await user.click(screen.getByRole("button", { name: buttonName }));
  return screen.findAllByRole("menuitemradio");
}

describe("SubscriptionDetailFolderMenu", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    teardownTauriMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("marks the current folder and moves to another folder, then closes the menu", async () => {
    const user = userEvent.setup();
    const calls = setupFolderMocks();
    const feed = { ...sampleFeeds[0], folder_id: "folder-a" };
    const { rerender } = renderFolderMenu(feed, "Alpha");

    const items = await openFolderMenu(user, "Folder: Alpha");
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

    rerender(
      <SubscriptionDetailFolderMenu
        feed={{ ...feed, folder_id: "folder-b" }}
        folderName="Beta"
        folderLabel="Folder"
        folderNoneLabel="No folder"
      />,
    );
    const reopened = await openFolderMenu(user, "Folder: Beta");
    expect(reopened[1]).toHaveAttribute("aria-checked", "true");
  });

  it("moves to no folder and does not call the update mutation for the current folder", async () => {
    const user = userEvent.setup();
    const calls = setupFolderMocks();
    const feed = { ...sampleFeeds[0], folder_id: "folder-a" };
    renderFolderMenu(feed, "Alpha");

    const items = await openFolderMenu(user, "Folder: Alpha");
    await user.click(items[2]);
    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });
    expect(calls.filter((call) => call.cmd === "update_feed_folder")).toHaveLength(0);

    const reopened = await openFolderMenu(user, "Folder: Alpha");
    await user.click(reopened[0]);
    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "update_feed_folder", args: { feedId: feed.id, folderId: null } });
    });
    await waitFor(() => {
      expect(screen.queryByRole("menuitemradio")).not.toBeInTheDocument();
    });
  });

  it("shows the failure toast exactly once when the update fails", async () => {
    const showToast = vi.fn();
    useUiStore.setState({ showToast });
    setupFolderMocks({
      updateFeedFolder: () => {
        throw { type: "UserVisible", message: "Move failed" };
      },
    });
    renderFolderMenu({ ...sampleFeeds[0], folder_id: "folder-a" }, "Alpha");

    const items = await openFolderMenu(userEvent.setup(), "Folder: Alpha");
    await userEvent.setup().click(items[1]);

    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith(
      expect.objectContaining({ severity: "error", message: expect.stringContaining("Failed to update folder") }),
    );
  });

  it("shows the empty state when there are no folders and the feed has no folder", async () => {
    const user = userEvent.setup();
    setupFolderMocks({ folders: [] });
    renderFolderMenu({ ...sampleFeeds[0], folder_id: null }, null);

    await user.click(screen.getByRole("button", { name: "Folder: No folder" }));

    const empty = await screen.findByRole("menuitem", { name: "No folders yet" });
    expect(empty).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryAllByRole("menuitemradio")).toHaveLength(0);
  });
});
