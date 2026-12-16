import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { ResetKeptDialog } from "./reset-kept-dialog";

const meta = {
  title: "Subscriptions/Dialogs/ResetKeptDialog",
  component: ResetKeptDialog,
  tags: ["autodocs"],
  parameters: { docs: { story: { inline: false, height: "420px" } } },
  beforeEach: () => loadI18nResourceNamespace(i18n, "subscriptions"),
  argTypes: { accountId: { control: false } },
  args: {
    open: true,
    accountId: null,
    accountName: "FreshRSS",
    keptCount: 1,
    onOpenChange: fn(),
    onReset: fn(),
  },
  render: (args) => <ResetKeptDialog {...args} accountId={null} />,
} satisfies Meta<typeof ResetKeptDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SingleFeed: Story = {};

export const MultipleFeeds: Story = {
  args: { keptCount: 12 },
};

export const LongAccountName: Story = {
  args: { accountName: "FreshRSS / 開発チームの技術ニュースとデザインリサーチ用アカウント", keptCount: 1250 },
};
