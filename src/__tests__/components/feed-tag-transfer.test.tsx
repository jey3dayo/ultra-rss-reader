import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import i18n from "@tests/helpers/i18n-setup";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { FeedTagTransferView } from "@/components/settings/account-detail/feed-tag-transfer-view";
import { useFeedTagTransfer } from "@/components/settings/hooks/account-detail/use-feed-tag-transfer";
import { queryKeys } from "@/lib/query/query-invalidation";

const json = JSON.stringify({ version: 1, tags: [], assignments: [] });
const preview = {
  revision: "b".repeat(64),
  rows: [
    { name: "Comic", status: "existing", links: { add: 2, existing: 1, unmatched: 3, conflict: 0 } },
    { name: "Unused", status: "add", links: { add: 0, existing: 0, unmatched: 0, conflict: 0 } },
    { name: "Daily", status: "conflict", links: { add: 0, existing: 0, unmatched: 0, conflict: 4 } },
  ],
};

function Transfer({ accountId }: { accountId: string }) {
  const props = useFeedTagTransfer(accountId, false);
  return <FeedTagTransferView {...props} />;
}

function fixture(
  applied: boolean | Promise<boolean>,
  exported: () => unknown = () => ({ tags: 3, links: 2, omitted: 1 }),
) {
  const user = userEvent.setup();
  const recorder = createTauriMockCallRecorder((cmd) => {
    if (cmd === "preview_feed_tag_import") return preview;
    if (cmd === "import_feed_tags") return applied;
    if (cmd === "export_feed_tags") return exported();
    return undefined;
  });
  setupTauriMocks(recorder.handler);
  const { wrapper, queryClient } = createQueryWrapper();
  const mounted = render(<Transfer key="a" accountId="a" />, { wrapper });
  const file = new File([json], "tags.json", { type: "application/json" });
  const select = () => user.upload(screen.getByLabelText(i18n.t("settings:feed_tag_file.select")), file);
  const writes = () => recorder.calls.filter(({ cmd }) => cmd === "import_feed_tags");
  return { user, mounted, select, writes, queryClient, recorder };
}

describe("subscription tag files", () => {
  afterEach(() => {
    teardownTauriMocks();
    vi.restoreAllMocks();
  });

  it("previews all four outcomes, supports cancel, and applies only the reviewed account and revision", async () => {
    const pending = createDeferred<boolean>();
    const { user, select, writes, queryClient } = fixture(pending.promise);
    const key = queryKeys.feedTags.byAccount("a");
    queryClient.setQueryData(key, []);
    await select();
    expect(await screen.findByText("Feed tags: 1 to add · 1 existing · 1 conflicting")).toBeVisible();
    expect(screen.getByText("Assignments: 2 to add · 1 existing · 3 unmatched · 4 conflicting")).toBeVisible();
    await user.click(screen.getByText("Details by feed tag"));
    expect(screen.getByText("Unused")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(writes()).toEqual([]);
    expect(screen.getByRole("button", { name: "Import JSON…" })).toHaveFocus();
    await select();
    await user.click(await screen.findByRole("button", { name: "Apply additions only" }));
    expect(writes()).toEqual([
      { cmd: "import_feed_tags", args: { accountId: "a", tagJson: json, revision: preview.revision } },
    ]);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    pending.resolve(true);
    expect(await screen.findByText("Additions applied.")).toBeVisible();
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it("rejects empty and malformed UTF-8 files before they reach the native commands", async () => {
    const { user, recorder } = fixture(true);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const bytes of [new Uint8Array(), new Uint8Array([0xff])]) {
      const file = new File([bytes], "bad.json", { type: "application/json" });
      await user.upload(screen.getByLabelText(i18n.t("settings:feed_tag_file.select")), file);
      expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("settings:feed_tag_file.preview_failed"));
    }
    expect(recorder.calls).toEqual([]);
    expect(log.mock.calls).toEqual([["Subscription tag transfer failed", { operation: "preview", type: "exception" }]]);
  });

  it("reports the native failure inline but logs only the operation and error category", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const pending = createDeferred<boolean>();
    const { user, select } = fixture(pending.promise);
    await select();
    await user.click(await screen.findByRole("button", { name: "Apply additions only" }));
    pending.reject({ type: "Retryable", kind: "database_locked", message: "private tag or URL" });
    expect(await screen.findByRole("alert")).toHaveTextContent(i18n.t("common:errors.database_locked"));
    expect(log.mock.calls).toEqual([
      ["Subscription tag transfer failed", { operation: "apply", type: "Retryable", kind: "database_locked" }],
    ]);
  });

  it.each([
    ["invalid_feed_tag_file_extension", "Save the file with a name ending in .json."],
    ["invalid_feed_tag_transfer_target", "Check the account settings."],
  ])("explains export failure %s without logging private details", async (kind, message) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { user } = fixture(true, () => Promise.reject({ type: "UserVisible", kind, message: "private path" }));
    await user.click(screen.getByRole("button", { name: "Export JSON…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(log.mock.calls).toEqual([
      ["Subscription tag transfer failed", { operation: "export", type: "UserVisible", kind }],
    ]);
  });

  it("inflects each export count independently", async () => {
    const { user } = fixture(true, () => ({ tags: 1, links: 1, omitted: 2 }));
    await user.click(screen.getByRole("button", { name: "Export JSON…" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Exported 1 feed tag and 1 assignment. Skipped 2 assignments",
    );
  });

  it("requires another preview after a stale response instead of reporting success", async () => {
    const { user, select, writes } = fixture(false);
    await select();
    await user.click(await screen.findByRole("button", { name: "Apply additions only" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The data changed");
    expect(screen.queryByRole("button", { name: "Apply additions only" })).not.toBeInTheDocument();
    expect(writes()).toHaveLength(1);
  });

  it("drops the previous account's preview and discloses excluded export assignments", async () => {
    const { mounted, user, select, writes } = fixture(true);
    await select();
    await screen.findByText("Review additions");
    mounted.rerender(<Transfer key="b" accountId="b" />);
    expect(screen.queryByText("Review additions")).not.toBeInTheDocument();
    expect(writes()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Export JSON…" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Exported 3 feed tags and 2 assignments. Skipped 1 assignment without",
    );
  });
});
