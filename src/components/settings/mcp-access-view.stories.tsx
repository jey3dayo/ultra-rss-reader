import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { McpAccessView } from "./mcp-access-view";

const meta = {
  title: "Settings/Section/McpAccessView",
  component: McpAccessView,
  loaders: [loadSettingsNamespace],
  args: {
    accountId: "sample",
    command: "/Applications/Ultra RSS Reader.app/Contents/MacOS/urr-mcp",
    copy: fn(async () => true),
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
export const ClientSetup: Story = {};

export const CopySucceeded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.getByRole("button", { name: "Copy connection settings" }).click();
    await expect(await canvas.findByRole("status")).toHaveTextContent("Copied");
  },
};

export const CopyFailed: Story = {
  args: {
    copy: fn(async () => false),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.getByRole("button", { name: "Copy connection settings" }).click();
    await expect(await canvas.findByRole("status")).toHaveTextContent("Copy failed. Copy the settings below manually.");
    await expect(canvas.getByText(/"mcpServers"/)).toBeVisible();
  },
};
