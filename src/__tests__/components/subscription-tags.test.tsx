import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts, requireSampleFeed } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it } from "vitest";
import type { FeedTagDto } from "@/api/tauri-commands";
import { SubscriptionsIndexPage } from "@/components/subscriptions-index/subscriptions-index-page";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import { useSubscriptionReviewStore } from "@/stores/subscription-review-store";
import { useUiStore } from "@/stores/ui-store";

function setup(kind = "local", loadTags?: () => FeedTagDto[]) {
  const accountId = "acc-1";
  const feeds = ["Alpha", "Beta", "Other", "Hidden"].map((title, index) => ({
    ...requireSampleFeed("feed-1"),
    id: title,
    title,
    folder_id: index === 3 ? "f2" : "f1",
    url: `https://relay.example/feed/${title}`,
    site_url: index === 2 ? "https://other.example" : `https://site.example/${title}`,
  }));
  let tags: FeedTagDto[] = [
    { id: "a", account_id: accountId, name: "Web", feed_ids: ["Alpha", "Hidden"] },
    { id: "b", account_id: accountId, name: "Art", feed_ids: ["Beta", "Other"] },
  ];
  let reject = true;
  const recorder = createTauriMockCallRecorder((cmd, args) => {
    switch (cmd) {
      case "list_accounts":
        return createSampleAccounts().map((account) => ({ ...account, kind }));
      case "list_feeds":
        return feeds;
      case "list_folders":
        return ["f1", "f2"].map((id, sort_order) => ({ id, account_id: accountId, name: "Comic", sort_order }));
      case "list_feed_tags":
        return loadTags ? loadTags() : tags;
      case "create_feed_tag": {
        const tag = { id: "new", account_id: accountId, name: args.name, feed_ids: [] };
        tags = [...tags, tag];
        return tag;
      }
      case "rename_feed_tag":
        tags = tags.map((tag) => (tag.id === args.tagId ? { ...tag, name: args.name } : tag));
        return tags.find((tag) => tag.id === args.tagId);
      case "delete_feed_tag":
        tags = tags.filter((tag) => tag.id !== args.tagId);
        return null;
      case "add_feed_tag_links":
        if (reject) {
          reject = false;
          throw { type: "UserVisible", message: "test failure" };
        }
        return null;
      case "remove_feed_tag_links":
        return null;
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useSubscriptionReviewStore.getState().keep(accountId, "Beta");
  const { queryClient, wrapper } = createQueryWrapper({ includeToastHost: true });
  const { unmount } = render(<SubscriptionsIndexPage />, { wrapper });
  return { calls: recorder.calls, queryClient, unmount };
}

async function selectTagFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "フォルダ・ホスト・タグ" }));
  const filters = within(await screen.findByRole("dialog"));
  await user.click(filters.getByRole("combobox", { name: "フォルダ" }));
  await user.click(await screen.findByRole("option", { name: "Comic · Alpha" }));
  await user.click(filters.getByRole("combobox", { name: "ホスト名" }));
  expect(screen.queryByRole("option", { name: "relay.example" })).toBeNull();
  await user.click(await screen.findByRole("option", { name: "site.example" }));
  await user.click(filters.getByRole("checkbox", { name: "Web" }));
  return filters;
}

describe("Subscription tags", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
    useSubscriptionReviewStore.setState({ kept: new Map() });
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      selectedAccountId: "acc-1",
      subscriptionsWorkspace: { kind: "index", accountId: "acc-1" },
    });
  });

  it("keeps row navigation and keyboard focus separate, creates, renames by ID and confirms deletion", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    const row = (await screen.findAllByRole("button", { name: "購読タグを編集" }))[0];
    expect(row?.closest("[data-feed-id]")).toBeNull();
    row?.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(row).toHaveFocus());
    expect(useUiStore.getState().subscriptionsWorkspace).not.toBeNull();
    await user.keyboard("{Enter}");
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("新しいタグ名"), "Books");
    await user.click(dialog.getByRole("button", { name: "タグを作成" }));
    await waitFor(() => expect(dialog.getByRole("checkbox", { name: "Books" })).toBeChecked());
    await user.click(dialog.getByRole("button", { name: "「Web」の名前を変更" }));
    const name = dialog.getByRole("textbox");
    await user.clear(name);
    await user.type(name, "Tech");
    await user.click(dialog.getByRole("button", { name: "保存" }));
    await user.click(await dialog.findByRole("button", { name: "「Tech」を削除" }));
    expect(calls.some(({ cmd }) => cmd === "delete_feed_tag")).toBe(false);
    const confirm = within(await screen.findByRole("dialog", { name: "「Tech」を削除" }));
    expect(confirm.getByText(/2件の購読から外します/)).toBeVisible();
    await user.click(confirm.getByRole("button", { name: "削除" }));
    await waitFor(() => expect(dialog.queryByRole("checkbox", { name: "Tech" })).toBeNull());
    expect(calls).toContainEqual({ cmd: "delete_feed_tag", args: { accountId: "acc-1", tagId: "a" } });
  });

  it("intersects OR tags, hostname, folder ID and search; never inherits unsubscribe checks, includes kept and retries the same atomic change", async () => {
    const user = userEvent.setup();
    const { calls } = setup("FreshRss");
    await user.click(await screen.findByRole("button", { name: "まとめて選択" }));
    await user.click(await screen.findByRole("checkbox", { name: "Hidden を選択" }));
    const filters = await selectTagFilters(user);
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/購読タグは、選択したうちいずれか/);
    await user.click(filters.getByRole("checkbox", { name: "Art" }));
    await user.click(filters.getByRole("button", { name: "絞り込む" }));
    expect(screen.getAllByRole("button", { name: "購読タグを編集" })).toHaveLength(2);
    const input = screen.getByRole("searchbox");
    await user.type(input, "Beta");
    expect(screen.getAllByRole("button", { name: "購読タグを編集" })).toHaveLength(1);
    await user.clear(input);
    await user.click(screen.getByRole("button", { name: "タグをまとめて編集" }));
    const edit = within(await screen.findByRole("dialog"));
    await user.click(edit.getByRole("checkbox", { name: /展開中の購読をすべて選択/ }));
    expect(edit.getByRole("checkbox", { name: "Web" })).toHaveAccessibleDescription("一部に設定済み（1/2）");
    await user.click(edit.getByRole("checkbox", { name: "Web" }));
    const add = edit.getByRole("button", { name: "1件に追加" });
    await user.click(add);
    expect(await edit.findByRole("alert")).toBeVisible();
    await user.click(add);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const updates = calls.filter(({ cmd }) => cmd === "add_feed_tag_links");
    expect(updates.map((call) => call.args)).toEqual(
      Array(2).fill({ accountId: "acc-1", feedIds: ["Beta"], tagIds: ["a"] }),
    );
    expect(calls.some(({ cmd }) => cmd === "delete_feed")).toBe(false);
    await user.click(screen.getByRole("button", { name: "まとめて選択" }));
    expect(screen.getByRole("checkbox", { name: "Alpha を選択" })).not.toBeChecked();
  });

  it("restores the folder, host and tags only for their account after switching away and reopening", async () => {
    const user = userEvent.setup();
    const { unmount } = setup();
    await screen.findAllByRole("button", { name: "購読タグを編集" });
    const filters = await selectTagFilters(user);
    await user.click(filters.getByRole("button", { name: "絞り込む" }));

    act(() => useUiStore.getState().openSubscriptionsIndex(undefined, { accountId: "acc-2", summaryFilter: "all" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "購読タグを編集" })).toHaveLength(4));
    await user.click(screen.getByRole("button", { name: "閉じる" }));
    unmount();
    act(() => useUiStore.getState().openSubscriptionsIndex());
    render(<SubscriptionsIndexPage />, { wrapper: createWrapper() });

    expect(
      await screen.findByRole("button", { name: "絞り込みを解除：Comic · Alpha · site.example · Web" }),
    ).toBeVisible();
    expect(screen.getAllByRole("button", { name: "購読タグを編集" })).toHaveLength(1);
  });

  it("suspends only the tag filter and editing until tag data is available, including cached data", async () => {
    useUiStore.setState({
      subscriptionsWorkspace: {
        kind: "index",
        accountId: "acc-1",
        returnState: {
          accountId: "acc-1",
          activeSummaryFilter: "all",
          selectedFeedId: "Alpha",
          expandedGroups: {},
          listScrollTop: { scrollTop: 0, layoutGeneration: "", viewportHeight: window.innerHeight },
          tagFilters: { folder: "subscription-list:1-folder:f1", host: "site.example", tagIds: ["a"] },
        },
      },
    });
    const { queryClient } = setup("local", () => {
      throw { type: "UserVisible", message: "offline" };
    });
    const retry = await screen.findByRole("button", { name: "購読タグを再読み込み" });
    const bulk = screen.getByRole("button", { name: "タグをまとめて編集" });
    expect(await screen.findByRole("button", { name: /Beta/ })).toBeVisible();
    expect(screen.getByText(/タグ以外の条件で表示しています/)).toBeVisible();
    expect(screen.getByRole("button", { name: /絞り込みを解除：.*site.example/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Other|Hidden/ })).toBeNull();
    expect(bulk).toBeDisabled();
    expect(screen.queryByRole("button", { name: "購読タグを編集" })).toBeNull();

    const queryKey = queryKeys.feedTags.byAccount("acc-1");
    act(() => {
      queryClient.setQueryData(queryKey, [{ id: "a", account_id: "acc-1", name: "Web", feed_ids: ["Alpha"] }]);
    });
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(screen.queryByText(/タグ以外の条件で表示しています/)).toBeNull();
    await act(async () => {
      await queryClient.refetchQueries({ queryKey });
    });
    expect(await screen.findByRole("button", { name: "購読タグを再読み込み" })).toBeVisible();
    expect(screen.getByText(/前回取得した購読タグを使用中/)).toBeVisible();
    expect(screen.getByRole("button", { name: /絞り込みを解除：.*Web/ })).toBeVisible();
    expect(screen.getByRole("button", { name: "購読タグを編集", description: /Web/ })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Beta/ })).toBeNull();
    expect(bulk).toBeEnabled();
  });

  it("removes links only in expanded groups and resets the temporary selection", async () => {
    const user = userEvent.setup();
    const { calls } = setup();
    await user.click(await screen.findByTestId("subscriptions-folder-row-f2"));
    const bulk = screen.getByRole("button", { name: "タグをまとめて編集" });
    await user.click(bulk);
    const edit = within(await screen.findByRole("dialog"));
    await user.click(edit.getByRole("checkbox", { name: /展開中の購読をすべて選択/ }));
    await user.click(edit.getByRole("checkbox", { name: "Web" }));
    await user.click(edit.getByRole("button", { name: "1件から外す" }));
    await waitFor(() => expect(bulk).toHaveFocus());
    expect(calls).toContainEqual({
      cmd: "remove_feed_tag_links",
      args: { accountId: "acc-1", tagIds: ["a"], feedIds: ["Alpha"] },
    });
    await user.click(bulk);
    expect(within(await screen.findByRole("dialog")).getByRole("checkbox", { name: /展開中の購読/ })).not.toBeChecked();
  });
});
