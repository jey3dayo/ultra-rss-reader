import type { Meta, StoryObj } from "@storybook/react-vite";
import { Globe, Rss } from "lucide-react";
import { FeedUrlRow } from "./feed-url-row";

const meta = {
  title: "Shared/Data Display/FeedUrlRow",
  component: FeedUrlRow,
  tags: ["autodocs"],
  parameters: {
    layout: "padded",
  },
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
  args: {
    label: "フィードURL",
    value: "https://example.com/feed.xml",
    icon: Rss,
  },
} satisfies Meta<typeof FeedUrlRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PlainLabel: Story = {};

export const LinkedLabel: Story = {
  args: {
    label: "サイトURL",
    value: "https://example.com/",
    icon: Globe,
    href: "https://example.com/",
  },
};

export const EmptyValue: Story = {
  args: {
    value: "",
  },
};
