import "@testing-library/react/dont-cleanup-after-each";
import { Result } from "@praha/byethrow";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import i18n from "@tests/helpers/i18n-setup";
import { afterEach, expect, it, vi } from "vite-plus/test";
import {
  configureFeedTagSync,
  getFeedTagSync,
  getLocalMcpAccess,
  runFeedTagSync,
} from "@/api/tauri-commands/feed-tag-sync";
import { FeedTagSyncSection } from "./feed-tag-sync-section";
import { LocalMcpAccessSetting } from "./local-mcp-access-setting";

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({
  configureFeedTagSync: vi.fn(),
  getFeedTagSync: vi.fn(),
  getLocalMcpAccess: vi.fn(),
  runFeedTagSync: vi.fn(),
}));

setupBrowserTestDom();
afterEach(async () => {
  await act(async () => cleanup());
});

function accessInfo(status: "enabled" | "disabled" | "blocked", legacyInboxOnly = false) {
  return Result.succeed({
    status,
    read_granted: false,
    organization_status: "disabled",
    organization_granted: false,
    legacy_inbox_only: legacyInboxOnly,
    command: "/fixture/urr-mcp",
  });
}

const changeFolderName = /tag_sync\.change_folder|Change folder|フォルダを変更/u;
const mcpSyncStatus = {
  configured: true,
  enabled: true,
  changes: [],
  report: { conflicts: [], local_conflicts: [], unmatched: 0 },
};

it("reloads MCP access after a successful folder change without switching accounts", async () => {
  vi.clearAllMocks();
  let access: "disabled" | "enabled" = "enabled";
  vi.mocked(getFeedTagSync).mockResolvedValue(Result.succeed(mcpSyncStatus));
  vi.mocked(getLocalMcpAccess).mockImplementation(async () => accessInfo(access));
  vi.mocked(configureFeedTagSync).mockImplementationOnce(async () => {
    access = "disabled";
    return Result.succeed(true);
  });
  vi.mocked(runFeedTagSync).mockResolvedValueOnce(Result.succeed([]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <FeedTagSyncSection accountId="a" />
      <LocalMcpAccessSetting accountId="a" />
    </QueryClientProvider>,
  );
  await view.findByText(/local_mcp\.copy|Copy connection settings/u);
  fireEvent.click(view.getByRole("button", { name: changeFolderName }));
  await waitFor(() => expect(view.queryByText(/local_mcp\.copy|Copy connection settings/u)).toBeNull());
  expect(configureFeedTagSync).toHaveBeenCalledWith("a", { action: "change_folder" });
  expect(getLocalMcpAccess).toHaveBeenCalledTimes(2);
  view.unmount();
  client.clear();
});

function renderMcpDuringFolderChange() {
  const nextSyncStatus = createDeferred<void>();
  vi.mocked(getFeedTagSync)
    .mockResolvedValueOnce(Result.succeed(mcpSyncStatus))
    .mockImplementation(async () => {
      await nextSyncStatus.promise;
      return Result.succeed(mcpSyncStatus);
    });
  vi.mocked(configureFeedTagSync).mockResolvedValueOnce(Result.succeed(true));
  vi.mocked(runFeedTagSync).mockResolvedValueOnce(Result.succeed([]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <FeedTagSyncSection accountId="a" />
      <LocalMcpAccessSetting accountId="a" />
    </QueryClientProvider>,
  );
  return { client, view, nextSyncStatus };
}

it("discards an initial MCP read that started before a successful folder change", async () => {
  vi.clearAllMocks();
  const oldAccess = createDeferred<"enabled">();
  vi.mocked(getLocalMcpAccess)
    .mockImplementationOnce(async () => accessInfo(await oldAccess.promise))
    .mockResolvedValue(accessInfo("blocked"));
  const { client, view, nextSyncStatus } = renderMcpDuringFolderChange();
  try {
    const changeFolder = await view.findByRole("button", { name: changeFolderName });
    await waitFor(() => expect(getLocalMcpAccess).toHaveBeenCalledTimes(1));
    fireEvent.click(changeFolder);
    await waitFor(() => expect(getFeedTagSync).toHaveBeenCalledTimes(2));
    await act(async () => {
      oldAccess.resolve("enabled");
      await oldAccess.promise;
    });
    await waitFor(() => {
      expect(view.queryByText(/local_mcp\.copy|Copy connection settings/u)).toBeNull();
    });
    expect(getLocalMcpAccess).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => {
      oldAccess.resolve("enabled");
      nextSyncStatus.resolve();
      await Promise.all([oldAccess.promise, nextSyncStatus.promise]);
    });
    view.unmount();
    client.clear();
  }
});

it.each(["cancelled", "failed"] as const)("keeps MCP access enabled when a folder change is %s", async (outcome) => {
  vi.clearAllMocks();
  vi.mocked(getFeedTagSync).mockResolvedValue(Result.succeed(mcpSyncStatus));
  vi.mocked(getLocalMcpAccess).mockResolvedValue(accessInfo("enabled"));
  vi.mocked(configureFeedTagSync).mockImplementationOnce(async () => {
    if (outcome === "failed") throw new Error("fixture folder change failure");
    return Result.succeed(false);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <FeedTagSyncSection accountId="a" />
      <LocalMcpAccessSetting accountId="a" />
    </QueryClientProvider>,
  );
  try {
    const copy = await view.findByText(/local_mcp\.copy|Copy connection settings/u);

    const changeFolder = view.getByRole("button", { name: changeFolderName });
    await act(async () => fireEvent.click(changeFolder));
    await waitFor(() => expect(changeFolder.hasAttribute("disabled")).toBe(false));
    expect(configureFeedTagSync).toHaveBeenCalledWith("a", { action: "change_folder" });
    expect(getLocalMcpAccess).toHaveBeenCalledTimes(1);
    expect(copy.isConnected).toBe(true);
  } finally {
    view.unmount();
    client.clear();
  }
});

it.each([
  {
    freshRss: false,
    canSync: false,
    folderKey: "local_mcp.manage_folders_local",
    subscriptionKey: "local_mcp.manage_subscriptions_local",
  },
  {
    freshRss: true,
    canSync: true,
    folderKey: "local_mcp.manage_folders_remote",
    subscriptionKey: "local_mcp.manage_subscriptions_remote",
  },
  {
    freshRss: true,
    canSync: false,
    folderKey: "local_mcp.manage_folders_requires_url",
    subscriptionKey: "local_mcp.manage_subscriptions_requires_url",
  },
] as const)(
  "lists the exposed tools for freshRss=$freshRss canSync=$canSync",
  async ({ freshRss, canSync, folderKey, subscriptionKey }) => {
    vi.clearAllMocks();
    vi.mocked(getLocalMcpAccess).mockResolvedValue(accessInfo("enabled"));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
    const view = render(
      <QueryClientProvider client={client}>
        <LocalMcpAccessSetting accountId="a" freshRss={freshRss} canSync={canSync} />
      </QueryClientProvider>,
    );
    try {
      const readItem = await view.findByText(i18n.t("settings:local_mcp.read_tools"));
      const readList = readItem.closest("ul");
      expect(readList?.textContent).toContain(i18n.t("settings:local_mcp.read_labels"));
      expect(readList?.textContent).toContain(i18n.t("settings:local_mcp.read_starred_and_mutes"));

      const organizationList = view.getByText(i18n.t("settings:local_mcp.manage_labels")).closest("ul");
      expect(organizationList?.textContent).toContain(i18n.t(`settings:${folderKey}`));
      expect(organizationList?.textContent).toContain(i18n.t(`settings:${subscriptionKey}`));
      expect(organizationList?.textContent).toContain(i18n.t("settings:local_mcp.manage_mute_keywords"));
      const subscriptionKeys = [
        "local_mcp.manage_subscriptions_local",
        "local_mcp.manage_subscriptions_remote",
        "local_mcp.manage_subscriptions_requires_url",
      ] as const;
      for (const key of subscriptionKeys) {
        if (key === subscriptionKey) continue;
        expect(organizationList?.textContent).not.toContain(i18n.t(`settings:${key}`));
      }
    } finally {
      view.unmount();
      client.clear();
    }
  },
);

it("shows a read-only migration hint without granting access to legacy inbox-only users", async () => {
  vi.clearAllMocks();
  vi.mocked(getLocalMcpAccess).mockResolvedValue(accessInfo("disabled", true));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <LocalMcpAccessSetting accountId="a" />
    </QueryClientProvider>,
  );
  try {
    expect((await view.findByRole("note")).textContent).toMatch(
      /local_mcp\.legacy_inbox_hint|Agent requests have been removed/,
    );
    expect(
      view
        .getByRole("switch", { name: /local_mcp\.standalone|Allow MCP clients on this device to read/ })
        .getAttribute("aria-checked"),
    ).toBe("false");
  } finally {
    view.unmount();
    client.clear();
  }
});
