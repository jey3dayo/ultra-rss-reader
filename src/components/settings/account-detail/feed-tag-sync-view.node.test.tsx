import "@testing-library/react/dont-cleanup-after-each";
import { Result } from "@praha/byethrow";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, expect, it, vi } from "vitest";
import { configureFeedTagSync, getFeedTagSync, runFeedTagSync } from "@/api/tauri-commands/feed-tag-sync";
import { openSyncFolder } from "@/api/tauri-commands/sync";
import { APP_EVENTS } from "@/constants/events";
import { syncFeedTags, useAutomaticFeedTagSync } from "@/hooks/use-feed-tag-sync";
import i18n from "@/lib/i18n";
import { queryKeys, resolveDeleteFeedInvalidationQueryKeys } from "@/lib/query/query-invalidation";
import { FeedTagSyncDisclosureContext } from "./feed-tag-sync-disclosure-context";
import { FeedTagSyncSection } from "./feed-tag-sync-section";
import { FeedTagSyncView } from "./feed-tag-sync-view";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({
  configureFeedTagSync: vi.fn(),
  getFeedTagSync: vi.fn(),
  runFeedTagSync: vi.fn(),
}));

vi.mock("@/api/tauri-commands/sync", () => ({
  openSyncFolder: vi.fn(),
}));

setupBrowserTestDom();
afterEach(async () => {
  await act(async () => cleanup());
});

it("does not send paused edits by default and drops dependent links when a new tag is deselected", () => {
  const change = vi.fn();
  const view = render(
    <FeedTagSyncView
      accountId="a"
      change={change}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: false,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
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
      accountId="a"
      change={change}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: true,
        report: { conflicts: [], local_conflicts: ["Pick", "Archive"], unmatched: 0 },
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
      accountId="a"
      change={change}
      retry={retry}
      pending={false}
      failed={false}
      status={{
        configured: true,
        enabled: false,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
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

it("warns when the folder has history from another group", () => {
  const view = render(
    <FeedTagSyncView
      accountId="a"
      change={vi.fn()}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: true,
        other_group_history_only: true,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        changes: [],
      }}
    />,
  );
  expect(
    view.getByText(/contains history from another sync group|別の同期グループの履歴が含まれています/u),
  ).toBeDefined();
  expect(view.queryByText(/history only from another sync group|別の同期グループの履歴だけ/u)).toBeNull();
  view.rerender(
    <FeedTagSyncView
      accountId="a"
      change={vi.fn()}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: true,
        other_group_history_only: false,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        changes: [],
      }}
    />,
  );
  expect(view.queryByText(/another sync group|別の同期グループ/u)).toBeNull();
});

it("shows the saved folder full path and opens it for the account", async () => {
  vi.clearAllMocks();
  vi.mocked(openSyncFolder).mockResolvedValueOnce(Result.succeed(null));
  const fullPath = "/Users/alice/Sync/Shared Sync";
  const view = render(
    <FeedTagSyncView
      accountId="a"
      change={vi.fn()}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: false,
        sync_folder_name: "Shared Sync",
        sync_folder_path: fullPath,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        changes: [],
      }}
    />,
  );
  const path = view.getByText(fullPath);
  expect(path.className).toContain("select-text");
  fireEvent.click(view.getByRole("button", { name: /sync\.open_folder|Open folder|フォルダを開く/u }));
  await waitFor(() => expect(openSyncFolder).toHaveBeenCalledWith("a"));
});

it("shows the last sync time and the pending outbox count", () => {
  const view = render(
    <FeedTagSyncView
      accountId="a"
      change={vi.fn()}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: true,
        last_sync_at: "2026-12-20T12:34:00Z",
        outbox_count: 3,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        changes: [],
      }}
    />,
  );
  expect(view.getByText(/sync\.last_sync|Last synced|最終同期/u)).toBeDefined();
  expect(view.getByText(/sync\.outbox$|Unsent|未送信/u)).toBeDefined();
  expect(view.getByText(/sync\.outbox_count|3 items|3 件/u)).toBeDefined();
  expect(view.queryByText(/sync\.last_sync_never|Not synced yet|まだ同期していません/u)).toBeNull();
});

it("shows that sync has not run yet and that there are no unsent items", () => {
  const view = render(
    <FeedTagSyncView
      accountId="a"
      change={vi.fn()}
      failed={false}
      pending={false}
      retry={vi.fn()}
      status={{
        configured: true,
        enabled: false,
        last_sync_at: null,
        outbox_count: 0,
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        changes: [],
      }}
    />,
  );
  expect(view.getByText(/sync\.last_sync_never|Not synced yet|まだ同期していません/u)).toBeDefined();
  expect(view.getByText(/sync\.outbox_count|0 items|0 件/u)).toBeDefined();
});

it.each(["failure", "rejection"] as const)(
  "shows an inline error when opening the folder ends with %s",
  async (outcome) => {
    vi.clearAllMocks();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      if (outcome === "failure") {
        vi.mocked(openSyncFolder).mockResolvedValueOnce(
          Result.fail({ type: "UserVisible", message: "Could not open the sync folder" }),
        );
      } else {
        vi.mocked(openSyncFolder).mockRejectedValueOnce(new Error("native opener unavailable"));
      }
      const view = render(
        <FeedTagSyncView
          accountId="a"
          change={vi.fn()}
          failed={false}
          pending={false}
          retry={vi.fn()}
          status={{
            configured: true,
            enabled: true,
            sync_folder_name: "Shared Sync",
            report: { conflicts: [], local_conflicts: [], unmatched: 0 },
            changes: [],
          }}
        />,
      );
      fireEvent.click(view.getByRole("button", { name: /sync\.open_folder|Open folder|フォルダを開く/u }));
      expect((await view.findByRole("alert")).textContent).toMatch(
        /sync\.open_folder_failed|Could not open the folder|フォルダを開けませんでした/u,
      );
    } finally {
      consoleError.mockRestore();
    }
  },
);

function renderSettings(enabled: boolean, Section = FeedTagSyncSection) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  vi.mocked(getFeedTagSync).mockResolvedValue(
    Result.succeed({
      configured: enabled,
      enabled,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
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

it.each([
  ["feed_tag_sync_unsupported_folder", /unsupported_folder|hard link|ハードリンク/i],
  ["feed_tag_sync_folder_unavailable", /folder_unavailable|read and write|読み書き/i],
] as const)("shows the folder validation reason for %s", async (kind, message) => {
  vi.clearAllMocks();
  vi.mocked(configureFeedTagSync).mockResolvedValueOnce(
    Result.fail({ type: "UserVisible", message: "Folder validation failed", kind }),
  );
  const { view } = renderSettings(false);
  fireEvent.click(await view.findByRole("button"));
  expect((await view.findByRole("alert")).textContent).toMatch(message);
  expect(runFeedTagSync).not.toHaveBeenCalled();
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
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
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

it("refreshes subscriptions and folder results after an MCP move", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const keys = [
    queryKeys.feeds.byAccount("a"),
    [...queryKeys.folders.root, "a"],
    [...queryKeys.folderArticles.root, "folder"],
  ];
  for (const key of keys) client.setQueryData(key, []);
  const view = render(
    <QueryClientProvider client={client}>
      <Automatic />
    </QueryClientProvider>,
  );
  try {
    const event = APP_EVENTS.mcpFoldersChanged;
    const listener = vi.mocked(listen).mock.calls.find(([name]) => name === event)?.[1];
    listener?.({ id: 1, event, payload: "a" });
    await waitFor(() => {
      for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    });
  } finally {
    view.unmount();
    client.clear();
  }
});

it("refreshes deletion-dependent caches after an MCP unsubscribe", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  const keys = resolveDeleteFeedInvalidationQueryKeys({ accountId: "a" });
  for (const key of keys) client.setQueryData(key, []);
  const view = render(
    <QueryClientProvider client={client}>
      <Automatic />
    </QueryClientProvider>,
  );
  try {
    const event = APP_EVENTS.mcpUnsubscribed;
    const listener = vi.mocked(listen).mock.calls.find(([name]) => name === event)?.[1];
    listener?.({ id: 1, event, payload: "a" });
    await waitFor(() => {
      for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    });
  } finally {
    view.unmount();
    client.clear();
  }
});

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

it.each([
  [
    "ja",
    /起動時.*スリープ復帰時.*通常の同期完了時.*購読一覧の更新時.*フィードタグの編集時.*MCP/u,
    /一時停止中は.*フォルダを変更しても同期履歴と送信待ちの変更は引き継がれます/u,
  ],
  [
    "en",
    /Syncs automatically when the app starts.*waking from sleep.*regular sync completes.*subscriptions refresh.*feed tags are edited.*MCP/u,
    /While paused.*Changing folders keeps sync history and unsent changes/u,
  ],
] as const)("explains automatic sync timing and pause/folder impact in %s", async (language, timing, impact) => {
  const previous = i18n.language;
  await i18n.changeLanguage(language);
  try {
    const view = render(
      <FeedTagSyncView
        accountId="a"
        change={vi.fn()}
        failed={false}
        pending={false}
        retry={vi.fn()}
        status={{
          configured: true,
          enabled: true,
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
          changes: [],
        }}
      />,
    );
    expect(view.getByText(timing)).toBeDefined();
    expect(view.getByText(impact)).toBeDefined();
    view.rerender(
      <FeedTagSyncView
        accountId="a"
        change={vi.fn()}
        failed={false}
        pending={false}
        retry={vi.fn()}
        status={{
          configured: true,
          enabled: false,
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
          changes: [],
        }}
      />,
    );
    expect(view.queryByText(timing)).toBeNull();
    expect(view.getByText(impact)).toBeDefined();
  } finally {
    await i18n.changeLanguage(previous);
  }
});

it("collapses again when attention clears without a manual close", async () => {
  const disclosure = (status: Parameters<typeof FeedTagSyncView>[0]["status"]) => (
    <FeedTagSyncDisclosureContext.Provider value>
      <FeedTagSyncView accountId="a" change={vi.fn()} failed={false} pending={false} retry={vi.fn()} status={status} />
    </FeedTagSyncDisclosureContext.Provider>
  );
  const attention = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 1 },
  };
  const clean = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  const view = render(disclosure(clean));
  const details = () => view.container.querySelector("details");
  expect(details()?.open).toBe(false);
  view.rerender(disclosure(attention));
  await waitFor(() => expect(details()?.open).toBe(true));
  view.rerender(disclosure(clean));
  await waitFor(() => expect(details()?.open).toBe(false));
});

it("re-opens the disclosure when attention returns after a manual collapse", async () => {
  const disclosure = (status: Parameters<typeof FeedTagSyncView>[0]["status"]) => (
    <FeedTagSyncDisclosureContext.Provider value>
      <FeedTagSyncView accountId="a" change={vi.fn()} failed={false} pending={false} retry={vi.fn()} status={status} />
    </FeedTagSyncDisclosureContext.Provider>
  );
  const attention = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 1 },
  };
  const clean = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  const view = render(disclosure(attention));
  const details = () => view.container.querySelector("details");
  const collapse = () => {
    const element = details();
    if (!element) throw new Error("The disclosure element must be rendered");
    element.open = false;
    fireEvent(element, new Event("toggle"));
  };
  expect(details()?.open).toBe(true);
  collapse();
  expect(details()?.open).toBe(false);
  view.rerender(disclosure(attention));
  await waitFor(() => expect(details()?.open).toBe(false));
  view.rerender(disclosure(clean));
  await waitFor(() => expect(details()?.open).toBe(false));
  view.rerender(disclosure(attention));
  await waitFor(() => expect(details()?.open).toBe(true));
  collapse();
  expect(details()?.open).toBe(false);
  view.rerender(disclosure(attention));
  await waitFor(() => expect(details()?.open).toBe(false));
});
