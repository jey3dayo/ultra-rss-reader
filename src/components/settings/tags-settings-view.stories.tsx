import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { TAG_COLOR_PRESETS } from "@/design-system";
import { TagsSettingsView } from "./tags-settings-view";

const meta = {
  title: "Settings/Category/TagsSettingsView",
  component: TagsSettingsView,
  tags: ["autodocs"],
  args: {
    title: "Legacy article tags",
    feedTagsHint: "Use stars for articles. Add subscription tags from Manage subscriptions.",
    savedHeading: "Saved tags",
    emptyState: "No legacy article tags.",
    tags: [
      {
        id: "tag-1",
        name: "Later",
        color: TAG_COLOR_PRESETS[0],
      },
      {
        id: "tag-2",
        name: "Reference",
        color: null,
      },
    ],
    editAriaLabel: (name: string) => `Edit ${name}`,
    deleteAriaLabel: (name: string) => `Delete ${name}`,
    onEdit: fn(),
    onDelete: fn(),
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[420px] bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TagsSettingsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: {
    tags: [],
  },
};

export const TagsUnavailable: Story = {
  args: {
    ...Empty.args,
    loadFailureState: "Tags unavailable.",
  },
};
