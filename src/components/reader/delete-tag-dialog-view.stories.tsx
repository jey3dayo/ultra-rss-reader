import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { DeleteTagDialogView } from "./delete-tag-dialog-view";

const meta = {
  title: "Reader/Dialog/DeleteTagDialogView",
  component: DeleteTagDialogView,
  tags: ["autodocs"],
  args: {
    open: true,
    tagName: "Work",
    onOpenChange: fn(),
    onConfirm: fn(),
  },
} satisfies Meta<typeof DeleteTagDialogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {
  args: { loading: true },
};

export const TagUnavailable: Story = {
  args: {
    confirmDisabled: true,
    confirmDisabledReason: "The tag could not be reloaded. Deleting is disabled until the target is known.",
  },
};

export const DeleteFailed: Story = {
  args: { errorMessage: "Failed to delete tag: Database is unavailable." },
};
