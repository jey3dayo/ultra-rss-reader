import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { AgentInboxView } from "./agent-inbox";

const meta = {
  title: "Settings/Section/AgentInboxView",
  component: AgentInboxView,
  loaders: [loadSettingsNamespace],
  args: {
    status: {
      configured: false,
      enabled: false,
      changes: [],
      report: { conflicts: [], local_conflicts: [], unmatched: 0 },
    },
    pending: false,
    failed: false,
    inboxFailed: false,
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
} satisfies Meta<typeof AgentInboxView>;

export default meta;
type Story = StoryObj<typeof AgentInboxView>;

export const NeedsSync: Story = {};
export const AgentInboxEnabled: Story = {
  args: {
    status: {
      configured: true,
      enabled: true,
      changes: [],
      inbox_folder:
        "urr-feed-tags-v1/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/agents/12345678-abcd-4000-8000-000000000002",
      report: { conflicts: [], unmatched: 0, local_conflicts: [] },
    },
  },
};
