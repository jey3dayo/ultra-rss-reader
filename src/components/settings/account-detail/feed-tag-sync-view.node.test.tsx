import "@testing-library/react/dont-cleanup-after-each";
import { Result } from "@praha/byethrow";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, expect, it, vi } from "vitest";
import {
  configureFeedTagSync,
  getFeedTagSync,
  getLocalMcpAccess,
  runFeedTagSync,
  setLocalMcpAccess,
} from "@/api/tauri-commands/feed-tag-sync";
import { syncFeedTags, useAutomaticFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { queryKeys } from "@/lib/query/query-invalidation";
import { AgentInboxSection, AgentInboxView } from "../agent-inbox";
import { FeedTagSyncSection } from "./feed-tag-sync-section";
import { FeedTagSyncView } from "./feed-tag-sync-view";
import { LocalMcpAccessSetting } from "./local-mcp-access-setting";

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({
  getLocalMcpAccess: vi.fn(async () => Result.succeed({ status: "unsupported", paired: false, command: null })),
  setLocalMcpAccess: vi.fn(),
  configureFeedTagSync: vi.fn(),
  getFeedTagSync: vi.fn(),
  runFeedTagSync: vi.fn(),
}));

setupBrowserTestDom();
afterEach(cleanup);

it("does not send paused edits by default and drops dependent links when a new tag is deselected", () => {
  const change = vi.fn();
  const view = render(
    <FeedTagSyncView
      change={change}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: false,
        report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        changes: [
          { id: "1", name: "Comic", action: "name", feed: null, requires: null },
          { id: "2", name: "Comic", action: "add", feed: "Example", requires: "1" },
          { id: "3", name: "Old", action: "delete", feed: null, requires: null },
        ],
      }}
    />,
  );
  const [tag, link, other] = view.getAllByRole("switch");
  const [submit] = view.getAllByRole("button");
  const reviewed = ["1", "2", "3"];
  fireEvent.click(submit);
  expect(change).toHaveBeenCalledWith({ action: "resume", reviewed, selected: [] });
  fireEvent.click(tag);
  fireEvent.click(link);
  fireEvent.click(submit);
  expect(change).toHaveBeenLastCalledWith({ action: "resume", reviewed, selected: ["1", "2"] });
  fireEvent.click(other);
  fireEvent.click(tag);
  fireEvent.click(submit);
  expect(change).toHaveBeenLastCalledWith({ action: "resume", reviewed, selected: ["3"] });
});

it("reports a device-only conflict without presenting a merge action", () => {
  const change = vi.fn();
  const view = render(
    <FeedTagSyncView
      change={change}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: true,
        report: { conflicts: [], local_conflicts: 1, unmatched: 0 },
        changes: [],
      }}
    />,
  );
  expect(view.getByRole("status")).toBeDefined();
  const buttons = view.getAllByRole("button");
  expect(buttons).toHaveLength(4);
  fireEvent.click(buttons[2]);
  expect(change).toHaveBeenLastCalledWith({ action: "change_folder" });
  fireEvent.click(buttons[3]);
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getAllByRole("button")[3]);
  expect(change).toHaveBeenLastCalledWith({ action: "disconnect" });
});

it("keeps only reviewed IDs still present after paused edits refresh", () => {
  const change = vi.fn();
  const retry = vi.fn();
  const page = (ids: string[]) => (
    <FeedTagSyncView
      change={change}
      retry={retry}
      pending={false}
      failed={false}
      status={{
        configured: true,
        enabled: false,
        report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
        changes: ids.map((id) => ({ id, name: id, action: "name", feed: null, requires: null })),
      }}
    />
  );
  const view = render(page(["1", "2"]));
  for (const item of view.getAllByRole("switch")) fireEvent.click(item);
  view.rerender(page(["2", "3"]));
  fireEvent.click(view.getAllByRole("button")[0]);
  expect(change).toHaveBeenCalledWith({ action: "resume", reviewed: ["2", "3"], selected: ["2"] });
});

it("offers inbox opt-in only when tag sync is enabled and shows the designated inbox", () => {
  const change = vi.fn();
  const props = { change, failed: false, inboxFailed: false, pending: false, retry: vi.fn() };
  const active = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], unmatched: 0, local_conflicts: 0 },
  };
  const inbox_folder = "urr-feed-tags-v1/fixture/agents/example-receiver";
  const view = render(<AgentInboxView {...props} status={active} />);
  const toggle = view.getByRole("switch");
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  fireEvent.click(toggle);
  expect(change).toHaveBeenCalledWith({ action: "enable_inbox" });
  view.rerender(<AgentInboxView {...props} status={{ ...active, inbox_folder }} />);
  expect(view.getByText(inbox_folder)).toBeDefined();
  fireEvent.click(view.getByRole("switch"));
  expect(change).toHaveBeenLastCalledWith({ action: "disable_inbox" });
  view.rerender(<AgentInboxView {...props} status={{ ...active, inbox_folder, inbox_held: true }} />);
  expect(view.getByRole("status").textContent).toBeTruthy();
  view.rerender(<AgentInboxView {...props} status={{ ...active, enabled: false, inbox_folder }} />);
  expect(view.getByRole("switch").getAttribute("aria-checked")).toBe("true");
  fireEvent.click(view.getByRole("switch"));
  expect(change).toHaveBeenLastCalledWith({ action: "disable_inbox" });
  expect(view.queryByText(inbox_folder)).toBeNull();
  change.mockClear();
  view.rerender(<AgentInboxView {...props} status={{ ...active, enabled: false }} />);
  fireEvent.click(view.getByRole("switch"));
  expect(change).not.toHaveBeenCalled();
});

it.each([
  ["ja", "エージェントのフィードタグ依頼を受け付ける", "エージェントの依頼は適用されません"],
  ["en", "Accept feed tag requests from agents", "Agent requests will not be applied"],
])("loads the translated inbox control and privacy notice in the %s story", async (language, name, notice) => {
  const { default: i18n } = await import("@/lib/i18n");
  const { default: meta, AgentInboxEnabled } = await import("../agent-inbox.stories");
  const previous = i18n.language;
  await act(async () => {
    await i18n.changeLanguage(language);
    for (const load of meta.loaders) await load();
  });
  const view = render(<AgentInboxView {...meta.args} {...AgentInboxEnabled.args} />);
  try {
    expect(view.getByRole("switch", { name }).getAttribute("aria-checked")).toBe("true");
    const status = AgentInboxEnabled.args?.status;
    if (!status) throw new Error("The enabled inbox story must supply its status");
    view.rerender(
      <AgentInboxView {...meta.args} {...AgentInboxEnabled.args} status={{ ...status, inbox_held: true }} />,
    );
    expect(view.getByRole("status").textContent).toContain(notice);
    view.rerender(<AgentInboxView {...meta.args} {...AgentInboxEnabled.args} inboxFailed />);
    expect(view.getByText(i18n.t("settings:tag_sync.inbox_failed"))).toBeDefined();
    expect(view.queryByText(i18n.t("settings:tag_sync.failed"))).toBeNull();
  } finally {
    view.unmount();
    await act(async () => {
      await i18n.changeLanguage(previous);
    });
  }
});

function renderSettings(enabled: boolean, Section = FeedTagSyncSection) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  vi.mocked(getFeedTagSync).mockResolvedValue(
    Result.succeed({
      configured: enabled,
      enabled,
      changes: [],
      report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
    }),
  );
  const view = render(
    <QueryClientProvider client={client}>
      <Section accountId="a" />
    </QueryClientProvider>,
  );
  return { client, view };
}

it("recovers the setup action after an initial status failure without running a folder exchange", async () => {
  vi.clearAllMocks();
  vi.mocked(getFeedTagSync).mockRejectedValueOnce(new Error("offline"));
  const { view } = renderSettings(false);
  await view.findByRole("alert");
  fireEvent.click(view.getByRole("button"));
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
  expect(getFeedTagSync).toHaveBeenCalledTimes(2);
  expect(runFeedTagSync).not.toHaveBeenCalled();
  vi.mocked(configureFeedTagSync).mockResolvedValueOnce(Result.succeed(false));
  fireEvent.click(view.getByRole("button"));
  await waitFor(() => expect(configureFeedTagSync).toHaveBeenCalledWith("a", { action: "choose" }));
});

it("shows progress, coalesces clicks and confirms even an unchanged manual sync for this account", async () => {
  const done = createDeferred<void>();
  vi.mocked(runFeedTagSync).mockImplementationOnce(async () => {
    await done.promise;
    return Result.succeed([
      { account_id: "b", failed: true, changed: false, rejected: 0 },
      { account_id: "a", failed: false, changed: false, rejected: 0 },
    ]);
  });
  const { view } = renderSettings(true);
  const [sync, pause] = await view.findAllByRole("button");
  fireEvent.click(sync);
  fireEvent.click(sync);
  expect(sync.getAttribute("aria-busy")).toBe("true");
  expect(sync.hasAttribute("disabled")).toBe(true);
  expect(pause.hasAttribute("disabled")).toBe(true);
  expect(sync.textContent).toMatch(/同期中|Syncing|syncing_now/);
  await act(async () => done.resolve());
  await waitFor(() => expect(sync.textContent).toMatch(/同期完了|Sync completed|sync_now_succeeded/));
  expect(runFeedTagSync).toHaveBeenCalledTimes(1);
  expect(sync.hasAttribute("disabled")).toBe(false);
  expect(view.queryByRole("alert")).toBeNull();
});

it.each(["exception", "failed", "rejected", "missing"] as const)(
  "does not report success after %s and lets the user retry",
  async (failure) => {
    const success = { account_id: "a", failed: false, changed: false, rejected: 0 };
    vi.mocked(runFeedTagSync)
      .mockImplementationOnce(async () => {
        if (failure === "exception") throw new Error("private-folder");
        if (failure === "failed") return Result.succeed([{ ...success, failed: true }]);
        return Result.succeed(
          failure === "missing" ? [{ ...success, account_id: "b" }] : [{ ...success, rejected: 1 }],
        );
      })
      .mockResolvedValueOnce(Result.succeed([success]));
    const { view } = renderSettings(true);
    const [sync] = await view.findAllByRole("button");
    fireEvent.click(sync);
    expect((await view.findByRole("alert")).textContent).not.toContain("private-folder");
    expect(sync.textContent).not.toMatch(/同期完了|Sync completed|sync_now_succeeded/);
    fireEvent.click(sync);
    await waitFor(() => expect(sync.textContent).toMatch(/同期完了|Sync completed|sync_now_succeeded/));
    expect(view.queryByRole("alert")).toBeNull();
  },
);

it("does not carry manual sync feedback over to another account", async () => {
  const done = createDeferred<void>();
  vi.mocked(runFeedTagSync).mockImplementationOnce(async () => {
    await done.promise;
    return Result.succeed([{ account_id: "a", failed: false, changed: true, rejected: 0 }]);
  });
  const { view, client } = renderSettings(true);
  const [sync] = await view.findAllByRole("button");
  fireEvent.click(sync);
  view.rerender(
    <QueryClientProvider client={client}>
      <FeedTagSyncSection accountId="b" />
    </QueryClientProvider>,
  );
  const [other] = await view.findAllByRole("button");
  await act(async () => done.resolve());
  expect(other.textContent).toMatch(/今すぐ同期|Sync feed tags now|sync_now$/);
  expect(other.hasAttribute("disabled")).toBe(false);
});

it("shows an iCloud download notice instead of a generic folder change failure", async () => {
  vi.clearAllMocks();
  vi.mocked(configureFeedTagSync).mockResolvedValueOnce(
    Result.fail({ type: "UserVisible", message: "Folder not ready", kind: "feed_tag_sync_download_pending" }),
  );
  const { view } = renderSettings(true);
  const controls = await view.findAllByRole("button");
  fireEvent.click(controls[2]);
  expect((await view.findByRole("alert")).textContent).toMatch(/iCloud|download_pending/);
  expect(runFeedTagSync).not.toHaveBeenCalled();
});

it("keeps the folder recovery instructions while the source still has rejected history", async () => {
  vi.clearAllMocks();
  vi.mocked(configureFeedTagSync).mockResolvedValueOnce(
    Result.fail({ type: "UserVisible", message: "Unreadable history", kind: "feed_tag_sync_incomplete_history" }),
  );
  const { client, view } = renderSettings(true);
  const controls = await view.findAllByRole("button");
  fireEvent.click(controls[2]);
  const warning = (await view.findByRole("alert")).textContent;
  expect(warning).toMatch(/incomplete_history|履歴|history/i);
  for (const rejected of [1, 0]) {
    vi.mocked(runFeedTagSync).mockResolvedValueOnce(
      Result.succeed([{ account_id: "a", failed: false, changed: false, rejected }]),
    );
    await act(async () => {
      await syncFeedTags(client);
    });
    await waitFor(() => expect(view.queryByRole("alert")?.textContent).toBe(rejected ? warning : undefined));
  }
});

it("clears a failed folder configuration after a successful automatic exchange", async () => {
  vi.clearAllMocks();
  vi.mocked(configureFeedTagSync).mockRejectedValueOnce(new Error("offline"));
  vi.mocked(runFeedTagSync).mockResolvedValueOnce(
    Result.succeed([{ account_id: "a", failed: false, changed: false, rejected: 0 }]),
  );
  const { client, view } = renderSettings(true);
  const controls = await view.findAllByRole("button");
  fireEvent.click(controls[1]);
  await view.findByRole("alert");
  await act(async () => {
    await syncFeedTags(client);
  });
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
});

it("clears the old inbox failure when intake is disabled and enabled again, before the next sync finishes", async () => {
  vi.resetAllMocks();
  const { client, view } = renderSettings(true, AgentInboxSection);
  let inboxFolder: string | undefined = "fixture/inbox";
  const synced = createDeferred<void>();
  const status = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
  };
  vi.mocked(getFeedTagSync).mockImplementation(async () => Result.succeed({ ...status, inbox_folder: inboxFolder }));
  vi.mocked(runFeedTagSync)
    .mockResolvedValueOnce(
      Result.succeed([{ account_id: "a", failed: false, changed: false, rejected: 0, inbox_failed: true }]),
    )
    .mockResolvedValueOnce(Result.succeed([]))
    .mockImplementationOnce(async () => {
      await synced.promise;
      return Result.succeed([]);
    });
  vi.mocked(configureFeedTagSync).mockImplementation(async (_, setting) => {
    inboxFolder = setting.action === "enable_inbox" ? "fixture/new-inbox" : undefined;
    return Result.succeed(true);
  });

  try {
    await view.findByRole("switch");
    await act(async () => syncFeedTags(client));
    await view.findByRole("alert");
    fireEvent.click(view.getByRole("switch"));
    await waitFor(() => expect(view.getByRole("switch").getAttribute("aria-checked")).toBe("false"));
    await waitFor(() => expect(view.getByRole("switch").hasAttribute("disabled")).toBe(false));
    fireEvent.click(view.getByRole("switch"));
    expect(await view.findByText("fixture/new-inbox")).toBeDefined();
    expect(view.queryByRole("alert")).toBeNull();
  } finally {
    await act(async () => synced.resolve());
  }
});

it("still exchanges files when the current settings survived a failed background refresh", async () => {
  vi.clearAllMocks();
  const { client, view } = renderSettings(true);
  const controls = await view.findAllByRole("button");
  vi.mocked(getFeedTagSync).mockRejectedValueOnce(new Error("offline"));
  await act(async () => {
    await client.invalidateQueries();
  });
  await view.findByRole("alert");
  vi.mocked(runFeedTagSync).mockResolvedValueOnce(
    Result.succeed([{ account_id: "a", failed: false, changed: false, rejected: 0 }]),
  );
  fireEvent.click(controls[0]);
  await waitFor(() => expect(runFeedTagSync).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
});

it("clears a failed folder choice when the next picker is cancelled without starting sync", async () => {
  vi.clearAllMocks();
  const { view } = renderSettings(false);
  vi.mocked(configureFeedTagSync)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Result.succeed(false));
  fireEvent.click(await view.findByRole("button"));
  await view.findByRole("alert");
  fireEvent.click(view.getByRole("button"));
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
  expect(runFeedTagSync).not.toHaveBeenCalled();
});

it.each([true, false])("reloads stale status after sync was disabled (configured: %s)", async (configured) => {
  vi.clearAllMocks();
  const { client, view } = renderSettings(true);
  const controls = await view.findAllByRole("button");
  vi.mocked(getFeedTagSync)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(
      Result.succeed({
        configured,
        enabled: false,
        changes: [],
        report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
      }),
    );
  await act(async () => {
    await client.invalidateQueries();
  });
  await view.findByRole("alert");
  fireEvent.click(controls[0]);
  await waitFor(() => expect(view.queryByRole("alert")).toBeNull());
  expect(getFeedTagSync).toHaveBeenCalledTimes(3);
  expect(runFeedTagSync).not.toHaveBeenCalled();
});

it("does not erase a failed pause when cancelling a different action", async () => {
  vi.clearAllMocks();
  const { view } = renderSettings(true);
  const controls = await view.findAllByRole("button");
  vi.mocked(configureFeedTagSync)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Result.succeed(false));
  fireEvent.click(controls[1]);
  await view.findByRole("alert");
  fireEvent.click(controls[2]);
  await waitFor(() => expect(configureFeedTagSync).toHaveBeenLastCalledWith("a", { action: "change_folder" }));
  await waitFor(() => expect(controls[2].hasAttribute("disabled")).toBe(false));
  expect(view.getByRole("alert")).toBeDefined();
  expect(runFeedTagSync).not.toHaveBeenCalled();
});

function Automatic() {
  useAutomaticFeedTagSync(true);
  return null;
}

it("a subscription refresh invalidates tag queries only when reconciliation changes tags", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const tags = [queryKeys.feedTags.byAccount("a"), [...queryKeys.feedTagged.root, "a", "tag"]];
  for (const key of tags) client.setQueryData(key, []);
  const view = render(
    <QueryClientProvider client={client}>
      <Automatic />
    </QueryClientProvider>,
  );
  try {
    for (const changed of [false, true]) {
      vi.mocked(runFeedTagSync).mockResolvedValueOnce(
        Result.succeed([{ account_id: "a", failed: false, changed, rejected: 0 }]),
      );
      await act(async () => {
        client.setQueryData(queryKeys.feeds.byAccount("a"), []);
        await syncFeedTags(client);
      });
      for (const key of tags) expect(client.getQueryState(key)?.isInvalidated).toBe(changed);
    }
  } finally {
    view.unmount();
    client.clear();
  }
});

function accessInfo(status: "enabled" | "disabled" | "write_enabled" | "blocked") {
  return Result.succeed({ status, paired: false, command: null });
}

it("enables read access only on explicit opt in for the selected account", async () => {
  let status: "disabled" | "enabled" = "disabled";
  vi.mocked(getLocalMcpAccess).mockImplementation(async () => accessInfo(status));
  vi.mocked(setLocalMcpAccess).mockImplementation(async (_account, enabled) => {
    status = enabled ? "enabled" : "disabled";
    return Result.succeed(status);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <LocalMcpAccessSetting accountId="account-a" />
    </QueryClientProvider>,
  );
  const toggle = await view.findByRole("switch", { name: /local_mcp\.access|Allow read access|読み取りを許可/u });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(setLocalMcpAccess).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
  expect(setLocalMcpAccess).toHaveBeenLastCalledWith("account-a", true);
  await waitFor(() => expect(toggle.hasAttribute("aria-disabled")).toBe(false));
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  expect(setLocalMcpAccess).toHaveBeenLastCalledWith("account-a", false);
  client.clear();
});

it("reloads MCP access after a successful folder change without switching accounts", async () => {
  vi.clearAllMocks();
  let access: "disabled" | "enabled" = "enabled";
  vi.mocked(getFeedTagSync).mockResolvedValue(
    Result.succeed({
      configured: true,
      enabled: true,
      changes: [],
      inbox_folder: "fixture/inbox",
      report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
    }),
  );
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
  const toggle = await view.findByRole("switch", { name: /local_mcp\.access|Allow read access|読み取りを許可/u });
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(view.getAllByRole("button")[2]);
  await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
  expect(configureFeedTagSync).toHaveBeenCalledWith("a", { action: "change_folder" });
  expect(getLocalMcpAccess).toHaveBeenCalledTimes(2);
  client.clear();
});

const mcpReadName = /local_mcp\.access|Allow read access|読み取りを許可/u;
const mcpWriteName = /local_mcp\.write_access|Allow write access|書き込みを許可/u;
const changeFolderName = /tag_sync\.change_folder|Change folder|フォルダを変更/u;
const mcpSyncStatus = {
  configured: true,
  enabled: true,
  changes: [],
  inbox_folder: "fixture/inbox",
  report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
};

function renderMcpDuringFolderChange() {
  const nextSyncStatus = createDeferred<void>();
  vi.mocked(getFeedTagSync)
    .mockResolvedValueOnce(Result.succeed(mcpSyncStatus))
    .mockImplementation(async () => {
      await nextSyncStatus.promise;
      return Result.succeed({ ...mcpSyncStatus, inbox_folder: undefined });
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
  const oldAccess = createDeferred<"write_enabled">();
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
      oldAccess.resolve("write_enabled");
      await oldAccess.promise;
    });
    await waitFor(() => {
      expect(view.getByRole("switch", { name: mcpReadName }).getAttribute("aria-checked")).toBe("false");
      expect(view.getByRole("switch", { name: mcpWriteName }).getAttribute("aria-checked")).toBe("false");
    });
    expect(getLocalMcpAccess).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => {
      oldAccess.resolve("write_enabled");
      nextSyncStatus.resolve();
      await Promise.all([oldAccess.promise, nextSyncStatus.promise]);
    });
    view.unmount();
    client.clear();
  }
});

it("does not re-show revoked access when an earlier MCP permission change returns late", async () => {
  vi.clearAllMocks();
  const oldPermission = createDeferred<"write_enabled">();
  const refreshedPermission = createDeferred<"blocked">();
  vi.mocked(getLocalMcpAccess)
    .mockResolvedValueOnce(accessInfo("enabled"))
    .mockResolvedValueOnce(accessInfo("blocked"))
    .mockImplementation(async () => accessInfo(await refreshedPermission.promise));
  vi.mocked(setLocalMcpAccess).mockImplementationOnce(async () => Result.succeed(await oldPermission.promise));
  const { client, view, nextSyncStatus } = renderMcpDuringFolderChange();
  try {
    const write = await view.findByRole("switch", { name: mcpWriteName });
    await waitFor(() => expect(write.hasAttribute("aria-disabled")).toBe(false));
    fireEvent.click(write);
    await waitFor(() => expect(setLocalMcpAccess).toHaveBeenCalledWith("a", true, true));
    fireEvent.click(view.getByRole("button", { name: changeFolderName }));
    await waitFor(() =>
      expect(view.getByRole("switch", { name: mcpReadName }).getAttribute("aria-checked")).toBe("false"),
    );
    await act(async () => {
      oldPermission.resolve("write_enabled");
      await oldPermission.promise;
    });
    await waitFor(() => expect(getLocalMcpAccess).toHaveBeenCalledTimes(3));
    expect(view.getByRole("switch", { name: mcpReadName }).getAttribute("aria-checked")).toBe("false");
    expect(write.getAttribute("aria-checked")).toBe("false");
  } finally {
    await act(async () => {
      oldPermission.resolve("write_enabled");
      refreshedPermission.resolve("blocked");
      nextSyncStatus.resolve();
      await Promise.all([oldPermission.promise, refreshedPermission.promise, nextSyncStatus.promise]);
    });
    view.unmount();
    client.clear();
  }
});

it.each(["cancelled", "failed"] as const)("keeps MCP access enabled when a folder change is %s", async (outcome) => {
  vi.clearAllMocks();
  vi.mocked(getFeedTagSync).mockResolvedValue(Result.succeed(mcpSyncStatus));
  vi.mocked(getLocalMcpAccess).mockResolvedValue(accessInfo("write_enabled"));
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
    const read = await view.findByRole("switch", { name: mcpReadName });
    const write = await view.findByRole("switch", { name: mcpWriteName });
    const changeFolder = view.getByRole("button", { name: changeFolderName });
    await act(async () => fireEvent.click(changeFolder));
    await waitFor(() => expect(changeFolder.hasAttribute("disabled")).toBe(false));
    expect(configureFeedTagSync).toHaveBeenCalledWith("a", { action: "change_folder" });
    expect(getLocalMcpAccess).toHaveBeenCalledTimes(1);
    expect(read.getAttribute("aria-checked")).toBe("true");
    expect(write.getAttribute("aria-checked")).toBe("true");
  } finally {
    view.unmount();
    client.clear();
  }
});

it("requires a second explicit change before enabling local MCP label writes", async () => {
  vi.clearAllMocks();
  let status: "disabled" | "enabled" | "write_enabled" = "disabled";
  vi.mocked(getLocalMcpAccess).mockImplementation(async () => accessInfo(status));
  vi.mocked(setLocalMcpAccess).mockImplementation(async (_account, enabled, writeAccess) => {
    status = enabled ? (writeAccess === true ? "write_enabled" : "enabled") : "disabled";
    return Result.succeed(status);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <LocalMcpAccessSetting accountId="account-a" />
    </QueryClientProvider>,
  );
  const read = await view.findByRole("switch", { name: /local_mcp\.access|Allow read access|読み取りを許可/u });
  const write = await view.findByRole("switch", {
    name: /local_mcp\.write_access|Allow write access|書き込みを許可/u,
  });
  expect(write.hasAttribute("aria-disabled")).toBe(true);
  expect(write.getAttribute("aria-checked")).toBe("false");

  fireEvent.click(read);
  await waitFor(() => expect(write.hasAttribute("aria-disabled")).toBe(false));
  expect(setLocalMcpAccess).toHaveBeenLastCalledWith("account-a", true);
  expect(write.getAttribute("aria-checked")).toBe("false");

  fireEvent.click(write);
  await waitFor(() => expect(write.getAttribute("aria-checked")).toBe("true"));
  expect(setLocalMcpAccess).toHaveBeenLastCalledWith("account-a", true, true);

  await waitFor(() => expect(write.hasAttribute("aria-disabled")).toBe(false));
  fireEvent.click(write);
  await waitFor(() => expect(write.getAttribute("aria-checked")).toBe("false"));
  expect(setLocalMcpAccess).toHaveBeenLastCalledWith("account-a", true, false);
  expect(read.getAttribute("aria-checked")).toBe("true");
  client.clear();
});
