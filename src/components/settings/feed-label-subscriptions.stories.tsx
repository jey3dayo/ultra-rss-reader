import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, fn, within } from "storybook/test";
import { addFeedTagLinksArgs } from "@/api/schemas";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import { parseWithSchema } from "@/schemas/parse";
import { FeedLabelSubscriptionsView } from "./feed-label-subscriptions";

const accountId = "story-account";

const feedTitles = [
  "Fine Software Writings",
  "FreshRSS releases",
  "gori.me",
  "週末に読みたい技術とデザインの記事",
  "しむふり生活",
  "はてなアンテナ",
  "ゆーすけべー日記",
  "新貝文将",
  "男子ハック",
  "Available Feed One",
  "Available Feed Two",
  "Available Feed Three",
];

const feeds: FeedDto[] = feedTitles.map((title, index) => {
  const id = `story-feed-${index + 1}`;
  const host = `feed-${index + 1}.example`;
  return {
    id,
    account_id: accountId,
    folder_id: null,
    remote_id: null,
    title,
    url: `https://${host}/feed.xml`,
    site_url: `https://${host}`,
    icon_url: null,
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  };
});

const tag: FeedTagDto = {
  id: "must-read",
  account_id: accountId,
  name: "@Must Read",
  feed_ids: feeds.slice(0, 9).map((feed) => feed.id),
};

const manyFeeds: FeedDto[] = Array.from({ length: 126 }, (_, index) => {
  const number = String(index + 1).padStart(3, "0");
  const id = `many-feed-${number}`;
  const host = `feed-${number}.example`;
  return {
    id,
    account_id: accountId,
    folder_id: null,
    remote_id: null,
    title: `Assigned Feed ${number}`,
    url: `https://${host}/feed.xml`,
    site_url: `https://${host}`,
    icon_url: null,
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  };
});

const manyTag: FeedTagDto = {
  id: "many",
  account_id: accountId,
  name: "@Many Reads",
  feed_ids: manyFeeds.map((feed) => feed.id),
};

type StoryFeedFixture = {
  feeds: readonly FeedDto[];
  tag: FeedTagDto;
};

function setupStoryFeeds({ feeds: fixtureFeeds, tag: fixtureTag }: StoryFeedFixture) {
  let assignedIds = [...fixtureTag.feed_ids];
  const restore = installStoryRuntimeTauriInternals();
  mockIPC((command, payload) => {
    if (command === "list_feeds") return fixtureFeeds;
    if (command === "list_feed_tags") return [{ ...fixtureTag, feed_ids: assignedIds }];
    if (command === "add_feed_tag_links" || command === "remove_feed_tag_links") {
      const { feedIds } = parseWithSchema(addFeedTagLinksArgs, payload);
      assignedIds =
        command === "add_feed_tag_links"
          ? [...new Set([...assignedIds, ...feedIds])]
          : assignedIds.filter((id) => !feedIds.includes(id));
      return null;
    }
    if (command === "get_feed_tag_sync") {
      return {
        configured: false,
        enabled: false,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      };
    }
    return undefined;
  });
  return restore;
}

const meta = {
  title: "Settings/Category/FeedLabelSubscriptionsView",
  component: FeedLabelSubscriptionsView,
  loaders: [loadSettingsNamespace],
  tags: ["autodocs"],
  args: {
    accountId,
    tag,
    onBack: fn(),
  },
  beforeEach: async ({ args, parameters }) =>
    setupStoryFeeds(parameters.feedFixture === "many" ? { feeds: manyFeeds, tag: manyTag } : { feeds, tag: args.tag }),
  decorators: [
    (Story) => (
      <div className="h-[640px] w-full max-w-[760px] bg-background p-4">
        <StoryQueryClientProvider>
          <Story />
        </StoryQueryClientProvider>
      </div>
    ),
  ],
} satisfies Meta<typeof FeedLabelSubscriptionsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("button", { name: "Add subscriptions" })).toBeVisible();
    await expect(canvas.getByRole("checkbox", { name: "Fine Software Writings" })).toBeVisible();
  },
};

export const AddPanelOpen: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Add subscriptions" }));
    await expect(await canvas.findByRole("searchbox", { name: "Search subscriptions" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Add subscriptions" })).not.toBeInTheDocument();
  },
};

export const AssignedSelectionPartial: Story = {
  play: async ({ canvas, userEvent }) => {
    const first = await canvas.findByRole("checkbox", { name: "Fine Software Writings" });
    const second = canvas.getByRole("checkbox", { name: "FreshRSS releases" });
    await userEvent.click(first);
    await userEvent.click(second);
    await expect(first).toBeChecked();
    await expect(first.closest("label")).toHaveClass("bg-surface-selected");
    await expect(second.closest("label")).toHaveClass("bg-surface-selected");
    await expect(canvas.getByRole("checkbox", { name: "gori.me" }).closest("label")).not.toHaveClass(
      "bg-surface-selected",
    );
    await expect(canvas.getByRole("status")).toHaveTextContent("2 selected");
  },
};

export const AssignedSelectionAll: Story = {
  play: async ({ canvas, userEvent }) => {
    const checkboxes = await canvas.findAllByRole("checkbox");
    for (const checkbox of checkboxes) {
      await userEvent.click(checkbox);
    }
    await expect(checkboxes).toHaveLength(9);
    for (const checkbox of checkboxes) {
      await expect(checkbox).toBeChecked();
      await expect(checkbox.closest("label")).toHaveClass("bg-surface-selected");
    }
    await expect(canvas.getByRole("status")).toHaveTextContent("9 selected");
  },
};

export const ManyAssignedFeeds: Story = {
  args: { tag: manyTag },
  parameters: { feedFixture: "many" },
  play: async ({ canvasElement, canvas, userEvent }) => {
    const heading = await canvas.findByRole("heading", { name: "@Many Reads" });
    const back = canvas.getByRole("button", { name: "Back" });
    await expect(canvas.getByText("126 subscriptions")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Add subscriptions" })).toBeVisible();
    expect(heading.getBoundingClientRect().bottom).toBeLessThanOrEqual(back.getBoundingClientRect().top);

    await userEvent.click(canvas.getByRole("checkbox", { name: "Assigned Feed 001" }));
    const footer = canvas.getByTestId("feed-label-assigned-footer");
    const removeButton = canvas.getByRole("button", { name: "Remove feed tag" });
    await expect(footer).toHaveTextContent("1 selected");
    await expect(removeButton).toBeEnabled();

    const viewport = canvasElement.querySelector(
      '[data-testid="settings-content-scroll-area"] [data-slot="scroll-area-viewport"]',
    );
    if (!(viewport instanceof HTMLElement)) throw new Error("Expected scroll viewport");
    const maxScroll = viewport.scrollHeight - viewport.clientHeight;
    expect(maxScroll).toBeGreaterThan(0);

    const positions = [0, Math.round(maxScroll / 2), maxScroll];
    const footerTops: number[] = [];
    for (const scrollTop of positions) {
      viewport.scrollTop = scrollTop;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(Math.round(viewport.scrollTop)).toBeGreaterThanOrEqual(scrollTop - 1);
      await expect(removeButton).toBeVisible();
      await expect(footer).toHaveTextContent("1 selected");
      const footerRect = footer.getBoundingClientRect();
      const containerRect = canvasElement.getBoundingClientRect();
      expect(footerRect.top).toBeGreaterThanOrEqual(containerRect.top);
      expect(footerRect.bottom).toBeLessThanOrEqual(containerRect.bottom + 1);
      footerTops.push(Math.round(footerRect.top));
    }
    expect(new Set(footerTops).size).toBe(1);
  },
};
