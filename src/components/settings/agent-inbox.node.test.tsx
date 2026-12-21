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
} from "@/api/tauri-commands/feed-tag-sync";
import { syncFeedTags } from "@/hooks/use-feed-tag-sync";
import { AgentInboxSection, AgentInboxView } from "./agent-inbox";
import { agentInboxStatusKey } from "./agent-inbox-status";

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({
  getLocalMcpAccess: vi.fn(async () =>
    Result.succeed({
      status: "unsupported",
      write_status: "unsupported",
      read_granted: false,
      organization_status: "unsupported",
      organization_granted: false,
      command: null,
    }),
  ),
  configureFeedTagSync: vi.fn(),
  getFeedTagSync: vi.fn(),
  runFeedTagSync: vi.fn(),
}));

setupBrowserTestDom();
afterEach(async () => {
  await act(async () => cleanup());
});

it("maps inbox status consistently across on, paused and off states", () => {
  const base = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
  };
  expect(agentInboxStatusKey({ ...base, inbox_folder: "fixture/inbox" })).toBe("local_mcp.on");
  expect(agentInboxStatusKey({ ...base, inbox_folder: "fixture/inbox", inbox_held: true })).toBe("local_mcp.paused");
  expect(agentInboxStatusKey({ ...base, enabled: false, inbox_folder: "fixture/inbox" })).toBe("local_mcp.paused");
  expect(agentInboxStatusKey(base)).toBe("local_mcp.off");
});

it("offers inbox opt-in only when tag sync is enabled and shows the designated inbox", () => {
  const change = vi.fn();
  const props = { change, failed: false, inboxFailed: false, pending: false, retry: vi.fn() };
  const active = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], unmatched: 0, local_conflicts: [] },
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

it("shows the sync requirement directly below the disabled switch without a screen shortcut button", () => {
  const props = { change: vi.fn(), failed: false, inboxFailed: false, pending: false, retry: vi.fn() };
  const status = {
    configured: false,
    enabled: false,
    changes: [],
    report: { conflicts: [], unmatched: 0, local_conflicts: [] },
  };
  const view = render(<AgentInboxView {...props} status={status} />);
  const toggle = view.getByRole("switch");
  expect(toggle.getAttribute("aria-disabled")).toBe("true");
  const notice = view.getByText(/local_mcp\.sync_required|No sync folder is set|同期フォルダが未設定/);
  expect(toggle.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(view.queryByRole("button")).toBeNull();
  view.rerender(<AgentInboxView {...props} status={{ ...status, configured: true }} />);
  expect(view.getByText(/local_mcp\.sync_paused|Sync is paused|同期は一時停止中/)).toBeDefined();
  expect(view.queryByRole("button")).toBeNull();
});

it("shows the single-device notice even when the inbox is off without duplicating it when on", () => {
  const props = { change: vi.fn(), failed: false, inboxFailed: false, pending: false, retry: vi.fn() };
  const status = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], unmatched: 0, local_conflicts: [] },
  };
  const noticePattern = /tag_sync\.inbox_note|取り込みを担当する端末|one receiving device/i;
  const view = render(<AgentInboxView {...props} status={status} />);
  expect(view.getByText(noticePattern)).toBeDefined();
  view.rerender(<AgentInboxView {...props} status={{ ...status, inbox_folder: "fixture/inbox" }} />);
  expect(view.getAllByText(noticePattern)).toHaveLength(1);
});

it("waits for capability disclosure only when retrying an enable action", () => {
  const run = vi.fn();
  const retry = vi.fn();
  const props = {
    status: {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
    pending: false,
    change: vi.fn(),
    failed: true,
    inboxFailed: false,
    retry,
  };
  const view = render(<AgentInboxView {...props} retryInbox={{ action: "enable_inbox", run }} mcpSupport="checking" />);
  fireEvent.click(view.getByRole("button"));
  expect(run).not.toHaveBeenCalled();
  view.rerender(<AgentInboxView {...props} retryInbox={{ action: "enable_inbox", run }} mcpSupport="supported" />);
  fireEvent.click(view.getByRole("button"));
  expect(run).toHaveBeenCalledOnce();
  view.rerender(<AgentInboxView {...props} retryInbox={{ action: "disable_inbox", run }} mcpSupport="checking" />);
  fireEvent.click(view.getByRole("button"));
  expect(run).toHaveBeenCalledTimes(2);
  view.rerender(<AgentInboxView {...props} mcpSupport="checking" />);
  fireEvent.click(view.getByRole("button"));
  expect(retry).toHaveBeenCalledOnce();
});

it.each([
  ["ja", "エージェント受付", "エージェントの依頼は適用されません"],
  ["en", "Agent requests", "Agent requests will not be applied"],
])("loads the translated inbox control and privacy notice in the %s story", async (language, name, notice) => {
  const { default: i18n } = await import("@/lib/i18n");
  const { default: meta, AgentInboxEnabled } = await import("./agent-inbox.stories");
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

function renderSettings(enabled: boolean) {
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
      <AgentInboxSection accountId="a" />
    </QueryClientProvider>,
  );
  return { client, view };
}

it("clears the old inbox failure when intake is disabled and enabled again, before the next sync finishes", async () => {
  vi.resetAllMocks();
  vi.mocked(getLocalMcpAccess).mockImplementation(async () =>
    Result.succeed({
      status: "disabled",
      write_status: "disabled",
      read_granted: false,
      organization_status: "disabled",
      organization_granted: false,
      command: null,
    }),
  );
  const { client, view } = renderSettings(true);
  let inboxFolder: string | undefined = "fixture/inbox";
  const synced = createDeferred<void>();
  const status = {
    configured: true,
    enabled: true,
    changes: [],
    report: { conflicts: [], local_conflicts: [], unmatched: 0 },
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
