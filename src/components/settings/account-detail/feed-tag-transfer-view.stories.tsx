import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { FeedTagTransferView } from "./feed-tag-transfer-view";

const meta = {
  title: "Settings/Section/FeedTagTransferView",
  component: FeedTagTransferView,
  loaders: [loadSettingsNamespace],
  args: {
    disabled: false,
    pending: undefined,
    message: undefined,
    error: undefined,
    preview: undefined,
    onApply: fn(),
    onCancel: fn(),
    onExport: fn(),
    onSelect: fn(),
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[420px] bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FeedTagTransferView>;
export default meta;
type Story = StoryObj<typeof FeedTagTransferView>;

export const Default: Story = {};
export const Review: Story = {
  args: {
    preview: {
      revision: "0".repeat(64),
      rows: [
        { name: "Comic", status: "add", links: { add: 4, existing: 0, unmatched: 1, conflict: 0 } },
        { name: "Pick", status: "existing", links: { add: 2, existing: 3, unmatched: 0, conflict: 0 } },
        { name: "Daily", status: "conflict", links: { add: 0, existing: 0, unmatched: 0, conflict: 1 } },
      ],
    },
  },
};
