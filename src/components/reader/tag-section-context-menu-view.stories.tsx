import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CONTEXT_MENU_STORY_TRIGGER_CLASS } from "@/components/storybook/context-menu-story-trigger";
import { ContextMenu } from "@/design-system/context-menu";
import i18n from "@/lib/i18n";
import { TagSectionContextMenuView } from "./tag-section-context-menu-view";

const meta = {
  title: "Reader/Menu/TagSectionContextMenuView",
  component: TagSectionContextMenuView,
  tags: ["autodocs"],
  args: {
    manageTagsLabel: i18n.t("sidebar:manage_tags"),
    onManageTags: fn(),
  },
  render: (args) => (
    <div className="min-h-48 bg-background p-16">
      <ContextMenu.Root open>
        <ContextMenu.Trigger className={CONTEXT_MENU_STORY_TRIGGER_CLASS}>{i18n.t("sidebar:tags")}</ContextMenu.Trigger>
        <TagSectionContextMenuView {...args} />
      </ContextMenu.Root>
    </div>
  ),
} satisfies Meta<typeof TagSectionContextMenuView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
