import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, fn, userEvent, within } from "storybook/test";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { CONTEXT_MENU_STORY_TRIGGER_CLASS } from "@/components/storybook/context-menu-story-trigger";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import { ContextMenu } from "@/design-system/context-menu";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { contextMenuStyles } from "./context-menu-styles";
import { FeedLabelMenu } from "./feed-label-menu";

const feed = {
  id: "story-feed",
  account_id: "story-account",
  folder_id: null,
  remote_id: null,
  title: "Tech Blog",
  url: "https://example.com/feed.xml",
  site_url: "https://example.com",
  icon_url: null,
  unread_count: 0,
  reader_mode: "inherit",
  web_preview_mode: "inherit",
  created_at: null,
} satisfies FeedDto;

const issueTags: FeedTagDto[] = [
  { id: "must-read", account_id: feed.account_id, name: "@Must Read", feed_ids: [] },
  { id: "matter-read", account_id: feed.account_id, name: "@Matter Read", feed_ids: [] },
  { id: "huge", account_id: feed.account_id, name: "@huge", feed_ids: [feed.id] },
  { id: "shelf-primary", account_id: feed.account_id, name: "@Shelf:Primary", feed_ids: [feed.id] },
  { id: "shelf-secondary", account_id: feed.account_id, name: "@Shelf:Secondary", feed_ids: [] },
  { id: "shelf-tertiary", account_id: feed.account_id, name: "@Shelf:Tertiary", feed_ids: [] },
  { id: "site-comic", account_id: feed.account_id, name: "site:comic-walker", feed_ids: [] },
  {
    id: "site-gaugau",
    account_id: feed.account_id,
    name: "site:gaugau.futaban-very-long-category-label",
    feed_ids: [],
  },
  { id: "site-manga", account_id: feed.account_id, name: "site:manga-feeds", feed_ids: [feed.id] },
];

const standaloneTags: FeedTagDto[] = issueTags.filter((entry) => !entry.name.includes(":"));
const groupedTags: FeedTagDto[] = issueTags.filter((entry) => entry.name.includes(":"));

function mockFeedTags(tags: FeedTagDto[]) {
  mockIPC((command) => {
    if (command === "list_feed_tags") return tags;
    if (command === "add_feed_tag_links" || command === "remove_feed_tag_links") return null;
    return undefined;
  });
}

const meta = {
  title: "Reader/Menu/FeedLabelMenu",
  component: FeedLabelMenu,
  tags: ["autodocs"],
  args: {
    feed,
    onManage: fn(),
  },
  beforeEach: async () => {
    await loadI18nResourceNamespace(i18n, "reader");
    const restore = installStoryRuntimeTauriInternals();
    mockFeedTags(issueTags);
    return restore;
  },
  render: (args) => (
    <StoryQueryClientProvider>
      <div className="min-h-64 bg-background p-16">
        <ContextMenu.Root open>
          <ContextMenu.Trigger className={CONTEXT_MENU_STORY_TRIGGER_CLASS}>Feed</ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Positioner className={contextMenuStyles.positioner}>
              <ContextMenu.Popup className={contextMenuStyles.popup}>
                <FeedLabelMenu {...args} />
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      </div>
    </StoryQueryClientProvider>
  ),
} satisfies Meta<typeof FeedLabelMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openSubmenu(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  const trigger = await page.findByRole("menuitem", { name: i18n.t("reader:feed_tags.title") });
  trigger.focus();
  await userEvent.keyboard("{ArrowRight}");
  const editItem = await page.findByRole("menuitem", { name: i18n.t("reader:feed_tags.edit_menu") });
  const menu = editItem.closest('[role="menu"]');
  if (!(menu instanceof HTMLElement)) throw new Error("Expected feed tags submenu");
  return { page, menu: within(menu) };
}

export const StandaloneAndGroupedTags: Story = {
  play: async ({ canvasElement }) => {
    const { page, menu } = await openSubmenu(canvasElement);

    await expect(menu.getAllByRole("menuitemcheckbox").map((row) => row.textContent)).toEqual([
      "@Must Read",
      "@Matter Read",
      "@huge",
      "Primary",
      "Secondary",
      "Tertiary",
      "comic-walker",
      "gaugau.futaban-very-long-category-label",
      "manga-feeds",
    ]);
    await expect(menu.getAllByRole("separator")).toHaveLength(2);
    await expect(menu.getByRole("menuitemcheckbox", { name: "@Must Read" })).not.toBeChecked();
    await expect(menu.getByRole("menuitemcheckbox", { name: "@huge" })).toBeChecked();
    await expect(menu.getByRole("menuitemcheckbox", { name: "site:manga-feeds" })).toBeChecked();
    await expect(menu.getAllByRole("group")).toHaveLength(2);
    await expect(page.findByText("@Shelf")).resolves.toBeInTheDocument();
  },
};

export const StandaloneTagsOnly: Story = {
  beforeEach: () => {
    mockFeedTags(standaloneTags);
  },
  play: async ({ canvasElement }) => {
    const { menu } = await openSubmenu(canvasElement);

    await expect(menu.getAllByRole("menuitemcheckbox").map((row) => row.textContent)).toEqual([
      "@Must Read",
      "@Matter Read",
      "@huge",
    ]);
    await expect(menu.queryByRole("group")).toBeNull();
    await expect(menu.getAllByRole("separator")).toHaveLength(1);
  },
};

export const GroupedTagsOnly: Story = {
  beforeEach: () => {
    mockFeedTags(groupedTags);
  },
  play: async ({ canvasElement }) => {
    const { menu } = await openSubmenu(canvasElement);

    await expect(menu.getAllByRole("group")).toHaveLength(2);
    await expect(menu.getAllByRole("separator")).toHaveLength(1);
    const primary = menu.getByRole("menuitemcheckbox", { name: "@Shelf:Primary" });
    await expect(primary).toBeChecked();
    await expect(primary).toHaveTextContent("Primary");
  },
};
