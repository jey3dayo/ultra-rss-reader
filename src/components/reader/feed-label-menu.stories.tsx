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

const tags: FeedTagDto[] = [
  { id: "web", account_id: feed.account_id, name: "Web", feed_ids: [] },
  { id: "shelf-primary", account_id: feed.account_id, name: "@Shelf:Primary", feed_ids: [feed.id] },
  { id: "shelf-secondary", account_id: feed.account_id, name: "@Shelf:Secondary", feed_ids: [] },
  {
    id: "shelf-long",
    account_id: feed.account_id,
    name: "@Shelf:LongUnbrokenShelfLabelForNarrowMenuLayouts",
    feed_ids: [feed.id],
  },
  { id: "site-comic", account_id: feed.account_id, name: "site:comic-walker", feed_ids: [] },
  { id: "trailing", account_id: feed.account_id, name: "trailing:", feed_ids: [] },
];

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
    mockIPC((command) => {
      if (command === "list_feed_tags") return tags;
      if (command === "add_feed_tag_links" || command === "remove_feed_tag_links") return null;
      return undefined;
    });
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

export const GroupedTags: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = await page.findByRole("menuitem", { name: i18n.t("reader:feed_tags.title") });
    trigger.focus();
    await userEvent.keyboard("{ArrowRight}");
    const primary = await page.findByRole("menuitemcheckbox", { name: "@Shelf:Primary" });
    await expect(primary).toBeChecked();
    await expect(primary).toHaveTextContent("Primary");
    await expect(
      page.findByRole("menuitemcheckbox", { name: "@Shelf:LongUnbrokenShelfLabelForNarrowMenuLayouts" }),
    ).resolves.toHaveTextContent("LongUnbrokenShelfLabelForNarrowMenuLayouts");
  },
};
