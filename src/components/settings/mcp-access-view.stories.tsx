import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { McpAccessView } from "./mcp-access-view";

const meta = {
  title: "Settings/Section/McpAccessView",
  component: McpAccessView,
  loaders: [loadSettingsNamespace],
  args: {
    status: "disabled",
    paired: false,
    command: "/Applications/Ultra RSS Reader.app/Contents/MacOS/urr-mcp",
    pending: false,
    failed: false,
    change: fn(),
    copy: fn(async () => Result.succeed(null)),
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[420px] space-y-4 bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof McpAccessView>;

export default meta;
type Story = StoryObj<typeof meta>;
export const NotApproved: Story = {};
export const WaitingForPairing: Story = { args: { status: "enabled" } };
export const PairedWithWrite: Story = {
  args: { status: "write_enabled", paired: true, command: String.raw`C:\Program Files\Ultra RSS Reader\urr-mcp.exe` },
};
export const MissingCompanion: Story = { args: { status: "blocked", command: null } };
