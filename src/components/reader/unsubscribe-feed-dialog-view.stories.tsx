import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { UnsubscribeFeedDialogView } from "./unsubscribe-feed-dialog-view";

const meta = {
  title: "Reader/Dialog/UnsubscribeFeedDialogView",
  component: UnsubscribeFeedDialogView,
  tags: ["autodocs"],
  args: {
    open: true,
    title: "Unsubscribe",
    description: (
      <>
        Are you sure you want to unsubscribe from <strong>Tech Blog</strong>? All articles from this feed will be
        deleted. This cannot be undone.
      </>
    ),
    cancelLabel: "Cancel",
    confirmLabel: "Unsubscribe",
    confirmAccessibleLabel: 'Unsubscribe from "Tech Blog". This cannot be undone.',
    onOpenChange: fn(),
    onConfirm: fn(),
  },
} satisfies Meta<typeof UnsubscribeFeedDialogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {
  args: { pending: true },
};

export const FeedUnavailable: Story = {
  args: {
    confirmDisabled: true,
    confirmDisabledReason: "The feed could not be reloaded. Unsubscribe is disabled until the target is known.",
    retryLabel: "Retry",
    onRetry: fn(),
  },
};
