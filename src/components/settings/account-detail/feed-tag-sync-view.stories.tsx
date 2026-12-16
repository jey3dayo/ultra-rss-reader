import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { FeedTagSyncView } from "./feed-tag-sync-view";

const meta = {
  title: "Settings/Section/FeedTagSyncView",
  component: FeedTagSyncView,
  loaders: [loadSettingsNamespace],
  args: {
    status: {
      configured: false,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
    },
    pending: false,
    failed: false,
    change: fn(),
    retry: fn(),
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[420px] bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FeedTagSyncView>;

export default meta;
type Story = StoryObj<typeof FeedTagSyncView>;

export const Off: Story = {};
export const Paused: Story = {
  args: {
    status: {
      configured: true,
      enabled: false,
      report: { conflicts: [], local_conflicts: 0, unmatched: 0 },
      changes: [
        { id: "1", name: "Comic", action: "name", feed: null, requires: null },
        { id: "2", name: "Comic", action: "add", feed: "Example", requires: "1" },
        { id: "3", name: "Highlights", action: "delete", feed: null, requires: null },
      ],
    },
  },
};
export const Conflict: Story = {
  args: {
    status: {
      configured: true,
      enabled: true,
      changes: [],
      report: { conflicts: [{ name: "Comic", first: "a", second: "b" }], local_conflicts: 1, unmatched: 2 },
    },
  },
};

export const AgentInboxEnabled: Story = {
  args: {
    status: {
      configured: true,
      enabled: true,
      changes: [],
      inbox_folder:
        "urr-feed-tags-v1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/agents/12345678-abcd-4000-8000-000000000002",
      report: { conflicts: [], unmatched: 0, local_conflicts: 0 },
    },
  },
};
