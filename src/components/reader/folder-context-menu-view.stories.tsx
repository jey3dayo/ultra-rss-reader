import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CONTEXT_MENU_STORY_TRIGGER_CLASS } from "@/components/storybook/context-menu-story-trigger";
import { ContextMenu } from "@/design-system/context-menu";
import { FolderContextMenuView } from "./folder-context-menu-view";

const meta = {
  title: "Reader/Menu/FolderContextMenuView",
  component: FolderContextMenuView,
  tags: ["autodocs"],
  args: {
    markAllReadLabel: "Mark all as read",
    markOldUnreadReadLabel: "Mark old unread as read",
    oldUnreadDayLabel: (days: 7 | 30 | 90) => `${days} days`,
    editLabel: "Edit…",
    onRename: fn(),
    resetOrderLabel: "Reset folder order",
    folderOrderMode: "manual" as const,
    onMarkAllRead: fn(),
    onMarkOldUnreadRead: fn(),
    onResetOrder: fn(),
    movement: {
      upDisabled: true,
      downDisabled: false,
      upLabel: "Move up one",
      downLabel: "Move down one",
      onMove: fn(),
    },
  },
  render: (args) => (
    <div className="min-h-48 bg-background p-16">
      <ContextMenu.Root open>
        <ContextMenu.Trigger className={CONTEXT_MENU_STORY_TRIGGER_CLASS}>Folder</ContextMenu.Trigger>
        <FolderContextMenuView {...args} />
      </ContextMenu.Root>
    </div>
  ),
} satisfies Meta<typeof FolderContextMenuView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
