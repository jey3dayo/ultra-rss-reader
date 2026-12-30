import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { FeedTagSyncView } from "./feed-tag-sync-view";

const meta = {
  title: "Settings/Section/FeedTagSyncView",
  component: FeedTagSyncView,
  loaders: [loadSettingsNamespace],
  args: {
    accountId: "account-1",
    status: {
      configured: false,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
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
export const Synced: Story = {
  args: {
    status: {
      ...meta.args.status,
      configured: true,
      enabled: true,
      sync_folder_path: "/Users/alice/Sync/UltraRSSReader/FeedTags",
      last_sync_at: "2026-12-20T12:34:00Z",
      outbox_count: 0,
    },
  },
};
export const Paused: Story = {
  args: {
    status: {
      configured: true,
      enabled: false,
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      changes: [
        { id: "1", name: "Comic", action: "name", feed: null, requires: null },
        { id: "2", name: "Comic", action: "add", feed: "Example", requires: "1" },
        { id: "3", name: "Highlights", action: "delete", feed: null, requires: null },
      ],
    },
  },
};
export const OtherGroupHistory: Story = {
  args: {
    status: {
      configured: true,
      enabled: true,
      other_group_history_only: true,
      outbox_count: 2,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
  },
};
export const Conflict: Story = {
  args: {
    status: {
      configured: true,
      enabled: true,
      changes: [],
      report: {
        conflicts: [{ name: "Comic", first: "a", second: "b" }],
        local_conflicts: ["Highlights"],
        unmatched: 2,
      },
    },
  },
};
