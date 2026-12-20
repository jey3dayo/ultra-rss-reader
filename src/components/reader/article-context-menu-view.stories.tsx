import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CONTEXT_MENU_STORY_TRIGGER_CLASS } from "@/components/storybook/context-menu-story-trigger";
import { ContextMenu } from "@/design-system/context-menu";
import { ArticleContextMenuView } from "./article-context-menu-view";

const meta = {
  title: "Reader/Menu/ArticleContextMenuView",
  component: ArticleContextMenuView,
  tags: ["autodocs"],
  args: {
    toggleReadLabel: "Mark as Read",
    toggleStarLabel: "Star",
    openInBrowserLabel: "Open in Browser",
    copyArticleLinkLabel: "Copy link",
    openFeedSiteLabel: "Open feed site",
    onToggleRead: fn(),
    onToggleStar: fn(),
    onOpenInBrowser: fn(),
    onCopyArticleLink: fn(),
    onOpenFeedSite: fn(),
  },
  render: (args) => (
    <div className="min-h-48 bg-background p-16">
      <ContextMenu.Root open>
        <ContextMenu.Trigger className={CONTEXT_MENU_STORY_TRIGGER_CLASS}>Article</ContextMenu.Trigger>
        <ArticleContextMenuView {...args} />
      </ContextMenu.Root>
    </div>
  ),
} satisfies Meta<typeof ArticleContextMenuView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithoutBrowserAction: Story = {
  args: {
    openInBrowserLabel: undefined,
    onOpenInBrowser: undefined,
  },
};
