import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { BrowserSurfaceStateCard } from "./browser-surface-state-card";

const meta = {
  title: "Reader/Browser/BrowserSurfaceStateCard",
  component: BrowserSurfaceStateCard,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="min-h-[240px] bg-browser-overlay-shell p-6 text-foreground">
        <div className="flex min-h-[188px] items-center justify-center rounded-xl border border-border/35 bg-surface-2/80 p-6">
          <Story />
        </div>
      </div>
    ),
  ],
  args: {
    issue: {
      kind: "failed",
      title: "Web Preview couldn't display this page.",
      description: "Try again or open the original page in your browser.",
      detail: "Navigation timed out while creating the embedded browser surface.",
      canRetry: true,
    },
    showTechnicalDetail: true,
    onRetry: fn(),
    onOpenExternal: fn(),
    labels: {
      technicalDetail: "Technical detail",
      retryWebPreview: "Retry Web Preview",
      openInExternalBrowser: "Open original page in external browser",
    },
  },
} satisfies Meta<typeof BrowserSurfaceStateCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const RetryableIssue: Story = {};

export const RuntimeUnavailableIssue: Story = {
  args: {
    issue: {
      kind: "runtime_unavailable",
      title: "Web Preview isn't available in this environment.",
      description:
        "The embedded preview requires the desktop app. You can still open the original page in your external browser.",
      detail: null,
      canRetry: false,
    },
    showTechnicalDetail: false,
  },
};

export const UnsupportedPage: Story = {
  args: {
    issue: {
      kind: "unsupported",
      title: "This page can't be shown in Web Preview.",
      description: "Open the original page in your browser instead.",
      detail: null,
      canRetry: false,
    },
    showTechnicalDetail: false,
  },
};
