import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred, type Deferred } from "@tests/helpers/deferred";
import { createModernMatchMedia } from "@tests/helpers/match-media";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { addFeedTagLinksArgs } from "@/api/schemas";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { FeedLabelsSettings } from "@/components/settings/feed-labels-settings";
import { getSettingsDirtyStateSnapshot } from "@/components/settings/hooks/settings-dirty-state-registry";
import { SettingsDirtyStateRegistryProvider } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { parseWithSchema } from "@/schemas/parse";
import { useUiStore } from "@/stores/ui-store";

const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, "matchMedia");

afterEach(() => {
  vi.restoreAllMocks();
  useUiStore.setState(useUiStore.getInitialState());
  if (originalMatchMediaDescriptor) {
    Object.defineProperty(window, "matchMedia", originalMatchMediaDescriptor);
  } else {
    Reflect.deleteProperty(window, "matchMedia");
  }
});

const accounts = createSampleAccounts()
  .slice(0, 2)
  .map((account, index) => ({
    ...account,
    id: `account-${index + 1}`,
    name: index === 0 ? "Local fixture" : "FreshRSS fixture",
    kind: index === 0 ? "Local" : "FreshRss",
    server_url: index === 0 ? null : "https://reader.example.test",
  }));

function feed(id: string, accountId: string, title: string): FeedDto {
  const host = title.toLowerCase();
  return {
    id,
    account_id: accountId,
    folder_id: null,
    remote_id: null,
    title,
    url: `https://${host}.example/feed.xml`,
    site_url: `https://${host}.example`,
    icon_url: null,
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  };
}

const baseFeeds = [
  feed("feed-1", "account-1", "Alpha"),
  feed("feed-2", "account-1", "Beta"),
  feed("feed-3", "account-1", "Gamma"),
  feed("feed-4", "account-1", "Delta"),
  feed("feed-5", "account-2", "Outside"),
];

const baseLabels: FeedTagDto[] = [
  { id: "work", account_id: "account-1", name: "Work", feed_ids: ["feed-1"] },
  { id: "other", account_id: "account-1", name: "Other", feed_ids: ["feed-2", "feed-3"] },
  { id: "art", account_id: "account-1", name: "Art", feed_ids: [] },
  { id: "news", account_id: "account-2", name: "News", feed_ids: ["feed-5"] },
];

function setup({ selectedAccountId = "account-1" }: { selectedAccountId?: string } = {}) {
  const labels = structuredClone(baseLabels);
  const feeds = structuredClone(baseFeeds);
  const failure = { addOnce: false, removeOnce: false };
  const pending: {
    create: Deferred<void> | null;
    add: Deferred<void> | null;
    remove: Deferred<void> | null;
  } = { create: null, add: null, remove: null };
  const recorder = createTauriMockCallRecorder((command, args) => {
    switch (command) {
      case "list_accounts":
        return accounts;
      case "list_feeds":
        return feeds.filter((item) => item.account_id === args.accountId);
      case "list_feed_tags":
        return labels.filter((tag) => tag.account_id === args.accountId);
      case "create_feed_tag": {
        const createEntry = () => {
          const entry = { id: "new", account_id: args.accountId, name: args.name, feed_ids: [] };
          labels.push(entry);
          return entry;
        };
        if (pending.create) {
          const gate = pending.create;
          pending.create = null;
          return gate.promise.then(createEntry);
        }
        return createEntry();
      }
      case "add_feed_tag_links": {
        const apply = () => {
          if (failure.addOnce) {
            failure.addOnce = false;
            throw { type: "UserVisible", message: "Add failed" };
          }
          const { accountId, tagIds, feedIds } = parseWithSchema(addFeedTagLinksArgs, args);
          for (const tag of labels) {
            if (tag.account_id !== accountId || !tagIds.includes(tag.id)) continue;
            for (const feedId of feedIds) {
              if (!tag.feed_ids.includes(feedId)) tag.feed_ids.push(feedId);
            }
          }
          return null;
        };
        if (pending.add) {
          const gate = pending.add;
          pending.add = null;
          return gate.promise.then(apply);
        }
        return apply();
      }
      case "remove_feed_tag_links": {
        const apply = () => {
          if (failure.removeOnce) {
            failure.removeOnce = false;
            throw { type: "UserVisible", message: "Remove failed" };
          }
          const { accountId, tagIds, feedIds } = parseWithSchema(addFeedTagLinksArgs, args);
          for (const tag of labels) {
            if (tag.account_id !== accountId || !tagIds.includes(tag.id)) continue;
            tag.feed_ids = tag.feed_ids.filter((feedId) => !feedIds.includes(feedId));
          }
          return null;
        };
        if (pending.remove) {
          const gate = pending.remove;
          pending.remove = null;
          return gate.promise.then(apply);
        }
        return apply();
      }
      case "get_feed_tag_sync":
        return {
          configured: false,
          enabled: false,
          changes: [],
          report: { conflicts: [], local_conflicts: [], unmatched: 0 },
        };
      default:
        return undefined;
    }
  });
  setupTauriMocks(recorder.handler);
  useUiStore.setState({ selectedAccountId });
  const { wrapper } = createQueryWrapper();
  render(
    <SettingsDirtyStateRegistryProvider>
      <FeedLabelsSettings />
    </SettingsDirtyStateRegistryProvider>,
    { wrapper },
  );
  return { calls: recorder.calls, labels, feeds, failure, pending };
}

function requireScrollViewport(): HTMLElement {
  const viewport = document.querySelector(
    '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]',
  );
  if (!(viewport instanceof HTMLElement)) throw new Error("Expected settings scroll viewport");
  return viewport;
}

async function openDetail(user: ReturnType<typeof userEvent.setup>, name: string, count: number) {
  const countLabel = `${count} ${count === 1 ? "subscription" : "subscriptions"}`;
  await user.click(await screen.findByRole("button", { name: `Open ${countLabel} for ${name}` }));
  await screen.findByTestId("feed-label-subscriptions-root");
}

it("opens a zero-subscription tag detail and returns to the list", async () => {
  const user = userEvent.setup();
  setup();
  const row = await screen.findByTestId("tags-settings-row-art");
  expect(within(row).getByRole("button", { name: "Open 0 subscriptions for Art" })).toBeVisible();

  await openDetail(user, "Art", 0);

  expect(screen.getByRole("heading", { name: "Art" })).toBeVisible();
  expect(screen.getByText("0 subscriptions")).toBeVisible();
  expect(screen.getByText("No subscriptions have this feed tag yet.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add subscriptions" })).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByTestId("tags-settings-row-art")).toBeVisible();
});

it("opens the requested feed tag detail directly and returns to that account's tag list", async () => {
  const user = userEvent.setup();
  useUiStore.getState().openSettings("labels", "account-1", "other");
  setup();

  expect(await screen.findByRole("heading", { name: "Other" })).toBeVisible();
  expect(screen.getByText("2 subscriptions")).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByTestId("tags-settings-row-other")).toBeVisible();
  expect(useUiStore.getState().settingsLabelsTagId).toBeNull();
});

it("switches the detail when another feed tag is requested while one is open", async () => {
  const user = userEvent.setup();
  setup();
  await openDetail(user, "Work", 1);
  expect(screen.getByRole("heading", { name: "Work" })).toBeVisible();

  act(() => useUiStore.getState().openSettings("labels", "account-1", "art"));

  expect(await screen.findByRole("heading", { name: "Art" })).toBeVisible();
  expect(screen.getByText("No subscriptions have this feed tag yet.")).toBeVisible();
});

it("uses the unified full-width detail layout and pairs back with add in one wrapping toolbar row", async () => {
  const user = userEvent.setup();
  setup();
  await openDetail(user, "Work", 1);

  const root = screen.getByTestId("feed-label-subscriptions-root");
  const scrollContent = root.querySelector('[data-slot="scroll-area-content"]');
  expect(scrollContent).toHaveClass("w-full", "px-5", "sm:px-6");
  expect(scrollContent).not.toHaveClass("max-w-[640px]", "mx-auto");
  const header = screen.getByTestId("settings-content-header");
  expect(header.firstElementChild).toHaveClass("px-5", "sm:px-6");
  expect(header.firstElementChild).not.toHaveClass("px-[calc(1.25rem+1px+1rem)]");

  const back = screen.getByRole("button", { name: "Back" });
  const addTrigger = screen.getByRole("button", { name: "Add subscriptions" });
  const toolbar = back.parentElement;
  if (!toolbar) throw new Error("Expected toolbar row");
  expect(toolbar).toBe(addTrigger.parentElement);
  expect(toolbar).toHaveClass("flex-wrap", "justify-between", "items-center");
  expect(addTrigger).toHaveClass("ms-auto");
  expect(back.compareDocumentPosition(addTrigger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(addTrigger).toHaveAttribute("data-slot", "button");
  expect(addTrigger).toHaveClass("bg-surface-3");
  const assignedHeading = screen.getByRole("heading", { name: "Assigned subscriptions" });
  expect(toolbar.compareDocumentPosition(assignedHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("hides the toolbar add trigger while adding and restores focus to it on cancel and success", async () => {
  const user = userEvent.setup();
  setup();
  await openDetail(user, "Work", 1);

  const addTrigger = screen.getByRole("button", { name: "Add subscriptions" });
  await user.click(addTrigger);
  expect(screen.queryByRole("button", { name: "Add subscriptions" })).not.toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Search subscriptions" })).toHaveFocus();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const restoredTrigger = await screen.findByRole("button", { name: "Add subscriptions" });
  expect(restoredTrigger).toHaveFocus();

  await user.click(restoredTrigger);
  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(screen.queryByRole("searchbox", { name: "Search subscriptions" })).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("button", { name: "Add subscriptions" })).toHaveFocus();
});

it("uses neutral checkboxes and tints the selected row surface in assigned and candidate lists", async () => {
  const user = userEvent.setup();
  setup();
  await openDetail(user, "Work", 1);

  const assigned = screen.getByRole("checkbox", { name: "Alpha" });
  expect(assigned).toHaveAttribute("data-tone", "neutral");
  expect(assigned.closest("label")).not.toHaveClass("bg-surface-selected");
  await user.click(assigned);
  expect(assigned).toBeChecked();
  expect(assigned.closest("label")).toHaveClass("bg-surface-selected");

  await user.click(screen.getByRole("button", { name: "Add subscriptions" }));
  const candidate = screen.getByRole("checkbox", { name: "Beta" });
  expect(candidate).toHaveAttribute("data-tone", "neutral");
  expect(candidate.closest("label")).not.toHaveClass("bg-surface-selected");
  await user.click(candidate);
  expect(candidate).toBeChecked();
  expect(candidate.closest("label")).toHaveClass("bg-surface-selected");
});

it("keeps the assigned bulk action in the footer outside the scroll area with the selection count", async () => {
  const user = userEvent.setup();
  setup();
  await openDetail(user, "Other", 2);

  const root = screen.getByTestId("feed-label-subscriptions-root");
  const scrollArea = within(root).getByTestId("settings-content-scroll-area");
  const footer = screen.getByTestId("feed-label-assigned-footer");
  expect(footer).toHaveClass("border-t", "overflow-hidden", "[scrollbar-gutter:stable_both-edges]");
  expect(scrollArea.contains(footer)).toBe(false);
  const footerRow = footer.firstElementChild;
  expect(footerRow).toHaveClass("w-full", "px-[calc(1.25rem+1px+1rem)]", "sm:px-[calc(1.5rem+1px+1.25rem)]");
  expect(footerRow).not.toHaveClass("max-w-[640px]", "mx-auto");
  expect(footer.querySelector(".justify-end")).not.toBeNull();
  const removeButton = within(footer).getByRole("button", { name: "Remove feed tag" });
  expect(removeButton).toBeDisabled();
  expect(within(footer).queryByRole("status")).not.toBeInTheDocument();

  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  const count = within(footer).getByRole("status");
  expect(count).toHaveTextContent("1 selected");
  expect(count.compareDocumentPosition(removeButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(removeButton).toBeEnabled();
});

it("hides the assigned remove action bar while the add panel is open so selection counts stay unambiguous", async () => {
  const user = userEvent.setup();
  setup();
  await openDetail(user, "Work", 1);

  await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
  expect(screen.getByTestId("feed-label-assigned-footer")).toHaveTextContent("1 selected");

  await user.click(screen.getByRole("button", { name: "Add subscriptions" }));
  expect(screen.queryByTestId("feed-label-assigned-footer")).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  const root = screen.getByTestId("feed-label-subscriptions-root");
  expect(within(root).getAllByRole("status")).toHaveLength(1);
  expect(within(root).getByRole("status")).toHaveTextContent("1 selected");

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByTestId("feed-label-assigned-footer")).toHaveTextContent("1 selected");
});

it("adds searched subscriptions in bulk and removes only this tag while updating counts", async () => {
  const user = userEvent.setup();
  const { calls, labels, feeds } = setup();
  await openDetail(user, "Work", 1);

  await user.click(screen.getByRole("button", { name: "Add subscriptions" }));
  const search = screen.getByRole("searchbox", { name: "Search subscriptions" });
  await user.type(search, "be");
  expect(screen.getByRole("checkbox", { name: "Beta" })).toBeVisible();
  expect(screen.queryByRole("checkbox", { name: "Gamma" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Outside" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Beta" }));

  await user.clear(search);
  await user.type(search, "gam");
  expect(screen.queryByRole("checkbox", { name: "Beta" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Gamma" }));
  expect(screen.getByText("2 selected")).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() =>
    expect(calls).toContainEqual({
      cmd: "add_feed_tag_links",
      args: { accountId: "account-1", tagIds: ["work"], feedIds: ["feed-2", "feed-3"] },
    }),
  );
  await waitFor(() => expect(screen.getByText("3 subscriptions")).toBeVisible());
  expect(screen.getByRole("checkbox", { name: "Beta" })).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "Gamma" })).toBeVisible();
  expect(labels.find((tag) => tag.id === "other")?.feed_ids).toEqual(["feed-2", "feed-3"]);
  expect(labels.find((tag) => tag.id === "work")?.feed_ids).toEqual(["feed-1", "feed-2", "feed-3"]);

  await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
  await user.click(screen.getByRole("checkbox", { name: "Gamma" }));
  await user.click(screen.getByRole("button", { name: "Remove feed tag" }));
  await waitFor(() =>
    expect(calls).toContainEqual({
      cmd: "remove_feed_tag_links",
      args: { accountId: "account-1", tagIds: ["work"], feedIds: ["feed-1", "feed-3"] },
    }),
  );
  await waitFor(() => expect(screen.getByText("1 subscription")).toBeVisible());
  expect(screen.queryByRole("checkbox", { name: "Alpha" })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Gamma" })).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: "Beta" })).not.toBeChecked();
  expect(labels.find((tag) => tag.id === "other")?.feed_ids).toEqual(["feed-2", "feed-3"]);
  expect(labels.find((tag) => tag.id === "work")?.feed_ids).toEqual(["feed-2"]);
  expect(feeds).toHaveLength(baseFeeds.length);

  await user.click(screen.getByRole("button", { name: "Back" }));
  const workRow = await screen.findByTestId("tags-settings-row-work");
  expect(within(workRow).getByText("1 subscription")).toBeVisible();
});

it("keeps the detail view and pending lock until an add settles, then retains selection for retry", async () => {
  const user = userEvent.setup();
  const { calls, failure, pending } = setup();
  await openDetail(user, "Work", 1);

  await user.click(screen.getByRole("button", { name: "Add subscriptions" }));
  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  const gate = createDeferred<void>();
  pending.add = gate;
  failure.addOnce = true;
  await user.click(screen.getByRole("button", { name: "Add" }));

  const back = screen.getByRole("button", { name: "Back" });
  expect(back).toBeDisabled();
  expect(screen.getByTestId("feed-label-subscriptions-root")).toBeVisible();
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({
    pending: true,
    blockingReasons: ["tag-save-pending"],
  });

  await act(async () => {
    gate.resolve();
    await gate.promise;
  });

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not add the feed tag: Add failed");
  expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked();
  expect(back).toBeEnabled();
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({ pending: false, blockingReasons: [] });

  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links")).toHaveLength(2));
  await waitFor(() => expect(screen.getByText("2 subscriptions")).toBeVisible());
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({ pending: false, entries: [] });
});

it("keeps the detail view and pending lock until a remove settles, then retains selection for retry", async () => {
  const user = userEvent.setup();
  const { failure, pending } = setup();
  await openDetail(user, "Work", 1);

  await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
  const gate = createDeferred<void>();
  pending.remove = gate;
  failure.removeOnce = true;
  await user.click(screen.getByRole("button", { name: "Remove feed tag" }));

  const back = screen.getByRole("button", { name: "Back" });
  const addTrigger = screen.getByRole("button", { name: "Add subscriptions" });
  expect(back).toBeDisabled();
  expect(addTrigger).toBeDisabled();
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({
    pending: true,
    blockingReasons: ["tag-save-pending"],
  });

  await act(async () => {
    gate.resolve();
    await gate.promise;
  });

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove the feed tag: Remove failed");
  expect(screen.getByRole("checkbox", { name: "Alpha" })).toBeChecked();
  expect(back).toBeEnabled();
  expect(addTrigger).toBeEnabled();
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({ pending: false, blockingReasons: [] });
});

it("clears a stale remove error when the add panel opens", async () => {
  const user = userEvent.setup();
  const { failure } = setup();
  await openDetail(user, "Work", 1);

  await user.click(screen.getByRole("checkbox", { name: "Alpha" }));
  failure.removeOnce = true;
  await user.click(screen.getByRole("button", { name: "Remove feed tag" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove the feed tag: Remove failed");

  await user.click(screen.getByRole("button", { name: "Add subscriptions" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Search subscriptions" })).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(await screen.findByTestId("feed-label-assigned-footer")).toHaveTextContent("1 selected");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("keeps the list write lock and blocks count, account, and sync navigation until the write settles", async () => {
  const user = userEvent.setup();
  const { pending } = setup({ selectedAccountId: "account-2" });
  await screen.findByText("News");

  const gate = createDeferred<void>();
  pending.create = gate;
  await user.type(screen.getByRole("textbox", { name: "New feed tag" }), "Reading");
  await user.click(screen.getByRole("button", { name: "Add" }));

  const countButton = screen.getByRole("button", { name: "Open 1 subscription for News" });
  expect(countButton).toBeDisabled();
  expect(screen.getByRole("button", { name: "Open Sync and data settings" })).toBeDisabled();
  expect(screen.getByRole("combobox", { name: "Account" })).toBeDisabled();
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({
    pending: true,
    blockingReasons: ["tag-save-pending"],
  });

  await user.click(countButton);
  expect(screen.queryByTestId("feed-label-subscriptions-root")).not.toBeInTheDocument();
  expect(screen.getByTestId("tags-settings-root")).toBeVisible();

  await act(async () => {
    gate.resolve();
    await gate.promise;
  });

  expect(await screen.findByText("Reading")).toBeVisible();
  expect(await screen.findByRole("button", { name: "Open 1 subscription for News" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Open Sync and data settings" })).toBeEnabled();
  expect(getSettingsDirtyStateSnapshot()).toMatchObject({ pending: false, entries: [] });
});

it("keeps selections and search for retry after add and remove failures", async () => {
  const user = userEvent.setup();
  const { calls, failure } = setup();
  await openDetail(user, "Work", 1);

  await user.click(screen.getByRole("button", { name: "Add subscriptions" }));
  const search = screen.getByRole("searchbox", { name: "Search subscriptions" });
  await user.type(search, "a");
  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  await user.click(screen.getByRole("checkbox", { name: "Gamma" }));
  failure.addOnce = true;
  await user.click(screen.getByRole("button", { name: "Add" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not add the feed tag: Add failed");
  expect(search).toHaveValue("a");
  expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Gamma" })).toBeChecked();
  expect(screen.getByText("2 selected")).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "add_feed_tag_links")).toHaveLength(2));
  await waitFor(() =>
    expect(screen.queryByRole("searchbox", { name: "Search subscriptions" })).not.toBeInTheDocument(),
  );

  await user.click(screen.getByRole("checkbox", { name: "Beta" }));
  await user.click(screen.getByRole("checkbox", { name: "Gamma" }));
  failure.removeOnce = true;
  await user.click(screen.getByRole("button", { name: "Remove feed tag" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove the feed tag: Remove failed");
  expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Gamma" })).toBeChecked();

  await user.click(screen.getByRole("button", { name: "Remove feed tag" }));
  await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "remove_feed_tag_links")).toHaveLength(2));
  await waitFor(() => expect(screen.getByText("1 subscription")).toBeVisible());
});

it("restores list scroll and count-button focus and uses opposite route directions", async () => {
  const user = userEvent.setup();
  setup();
  const row = await screen.findByTestId("tags-settings-row-work");
  const countButton = within(row).getByRole("button", { name: "Open 1 subscription for Work" });
  requireScrollViewport().scrollTop = 180;
  countButton.focus();
  await user.click(countButton);

  const forwardRoute = screen.getByTestId("feed-labels-route");
  expect(forwardRoute).toHaveAttribute("data-motion-route-direction", "forward");
  expect(forwardRoute).toHaveClass("motion-settings-route");

  await user.click(screen.getByRole("button", { name: "Back" }));
  const backRoute = screen.getByTestId("feed-labels-route");
  expect(backRoute).toHaveAttribute("data-motion-route-direction", "back");
  expect(backRoute).toHaveClass("motion-settings-route");

  const restoredRow = await screen.findByTestId("tags-settings-row-work");
  const restoredButton = within(restoredRow).getByRole("button", { name: "Open 1 subscription for Work" });
  await waitFor(() => expect(restoredButton).toHaveFocus());
  expect(requireScrollViewport().scrollTop).toBe(180);
});

it("switches routes immediately under reduced motion and keeps opposite slide keyframes", async () => {
  const motionCss = readFileSync(join(process.cwd(), "src/styles/motion.css"), "utf8");
  expect(motionCss).toMatch(
    /\.motion-settings-route\[data-motion-route-direction="forward"\]\s*\{[^}]*calc\(var\(--motion-settings-route-offset\) \* 1\)/,
  );
  expect(motionCss).toMatch(
    /\.motion-settings-route\[data-motion-route-direction="back"\]\s*\{[^}]*calc\(var\(--motion-settings-route-offset\) \* -1\)/,
  );
  const reducedMotionCss = motionCss.slice(motionCss.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  expect(reducedMotionCss).toMatch(
    /\.motion-settings-route\[data-motion-route-direction\]\s*\{[^}]*animation: none;[^}]*transform: translateX\(0\);/,
  );

  const reducedMotionQuery = createModernMatchMedia(true, "(prefers-reduced-motion: reduce)");
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) =>
      query === "(prefers-reduced-motion: reduce)" ? reducedMotionQuery : createModernMatchMedia(false, query),
    ),
  });
  const user = userEvent.setup();
  setup();

  await user.click(await screen.findByRole("button", { name: "Open 1 subscription for Work" }));
  const forwardRoute = screen.getByTestId("feed-labels-route");
  expect(forwardRoute).not.toHaveClass("motion-settings-route");
  expect(forwardRoute).not.toHaveAttribute("data-motion-route-direction");

  await user.click(screen.getByRole("button", { name: "Back" }));
  const backRoute = screen.getByTestId("feed-labels-route");
  expect(backRoute).not.toHaveClass("motion-settings-route");
  expect(backRoute).not.toHaveAttribute("data-motion-route-direction");
});
