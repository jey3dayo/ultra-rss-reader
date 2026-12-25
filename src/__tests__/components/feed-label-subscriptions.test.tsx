import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper } from "@tests/helpers/create-wrapper";
import { createModernMatchMedia } from "@tests/helpers/match-media";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, expect, it, vi } from "vitest";
import { addFeedTagLinksArgs } from "@/api/schemas";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { FeedLabelsSettings } from "@/components/settings/feed-labels-settings";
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

function setup() {
  const labels = structuredClone(baseLabels);
  const feeds = structuredClone(baseFeeds);
  const failure = { addOnce: false, removeOnce: false };
  const recorder = createTauriMockCallRecorder((command, args) => {
    switch (command) {
      case "list_accounts":
        return accounts;
      case "list_feeds":
        return feeds.filter((item) => item.account_id === args.accountId);
      case "list_feed_tags":
        return labels.filter((tag) => tag.account_id === args.accountId);
      case "add_feed_tag_links": {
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
      }
      case "remove_feed_tag_links": {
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
  useUiStore.setState({ selectedAccountId: "account-1" });
  const { wrapper } = createQueryWrapper();
  render(<FeedLabelsSettings />, { wrapper });
  return { calls: recorder.calls, labels, feeds, failure };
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
  await user.click(screen.getByRole("button", { name: "Remove tag" }));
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
  await user.click(screen.getByRole("button", { name: "Remove tag" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not remove the feed tag: Remove failed");
  expect(screen.getByRole("checkbox", { name: "Beta" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Gamma" })).toBeChecked();

  await user.click(screen.getByRole("button", { name: "Remove tag" }));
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
