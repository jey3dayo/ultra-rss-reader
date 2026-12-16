import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import i18n from "@tests/helpers/i18n-setup";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, describe, expect, it } from "vitest";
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

function fixture(applied: boolean | Promise<boolean>) {
  const user = userEvent.setup();
  const recorder = createTauriMockCallRecorder((cmd) => {
    if (cmd === "preview_feed_tag_import") return preview;
    if (cmd === "import_feed_tags") return applied;
    if (cmd === "export_feed_tags") return { tags: 3, links: 2, omitted: 1 };
    return undefined;
  });
  setupTauriMocks(recorder.handler);
  const { wrapper, queryClient } = createQueryWrapper();
  const mounted = render(<Transfer key="a" accountId="a" />, { wrapper });
  const file = new File([json], "tags.json", { type: "application/json" });
  const select = () => user.upload(screen.getByLabelText(i18n.t("settings:feed_tag_file.select")), file);
  const writes = () => recorder.calls.filter(({ cmd }) => cmd === "import_feed_tags");
  return { user, mounted, select, writes, queryClient };
}

describe("subscription tag files", () => {
  afterEach(teardownTauriMocks);

  it("previews all four outcomes, supports cancel, and applies only the reviewed account and revision", async () => {
    const pending = createDeferred<boolean>();
    const { user, select, writes, queryClient } = fixture(pending.promise);
    const key = queryKeys.feedTags.byAccount("a");
    queryClient.setQueryData(key, []);
    await select();
    expect(await screen.findByText("Tags: 1 to add · 1 existing · 1 conflicting")).toBeVisible();
    expect(screen.getByText("Assignments: 2 to add · 1 existing · 3 unmatched · 4 conflicting")).toBeVisible();
    await user.click(screen.getByText("Details by tag"));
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
    expect(await screen.findByRole("status")).toHaveTextContent("Skipped 1");
  });
});
