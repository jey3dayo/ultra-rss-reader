import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CONTEXT_MENU_STORY_TRIGGER_CLASS } from "@/components/storybook/context-menu-story-trigger";
import { ContextMenu } from "@/design-system/context-menu";
import { SubscriptionsSectionContextMenuView } from "./subscriptions-section-context-menu-view";

const meta = {
  title: "Reader/Menu/SubscriptionsSectionContextMenuView",
  component: SubscriptionsSectionContextMenuView,
  tags: ["autodocs"],
  args: {
    openSubscriptionsIndexLabel: "Open subscriptions index",
    expandAllFoldersLabel: "Expand all folders",
    collapseAllFoldersLabel: "Collapse all folders",
    onOpenSubscriptionsIndex: fn(),
    onExpandAllFolders: fn(),
    onCollapseAllFolders: fn(),
  },
  render: (args) => (
    <div className="min-h-48 bg-background p-16">
      <ContextMenu.Root open>
        <ContextMenu.Trigger className={CONTEXT_MENU_STORY_TRIGGER_CLASS}>Subscriptions</ContextMenu.Trigger>
        <SubscriptionsSectionContextMenuView {...args} />
      </ContextMenu.Root>
    </div>
  ),
} satisfies Meta<typeof SubscriptionsSectionContextMenuView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
