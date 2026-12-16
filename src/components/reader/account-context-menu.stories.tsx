import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { CONTEXT_MENU_STORY_TRIGGER_CLASS } from "@/components/storybook/context-menu-story-trigger";
import { ContextMenu } from "@/design-system/context-menu";
import enSidebar from "@/locales/en/sidebar.json";
import jaSidebar from "@/locales/ja/sidebar.json";
import { AccountContextMenuContent } from "./account-context-menu";

const meta = {
  title: "Reader/Menu/AccountContextMenuContent",
  component: AccountContextMenuContent,
  tags: ["autodocs"],
  parameters: { docs: { story: { inline: false, height: "240px" } } },
  args: {
    settingsLabel: jaSidebar.account_settings,
    subscriptionsLabel: jaSidebar.open_subscriptions_index,
    onOpenSettings: fn(),
    onOpenSubscriptions: fn(),
  },
  render: (args) => (
    <div className="min-h-48 bg-background p-16">
      <ContextMenu.Root open>
        <ContextMenu.Trigger className={CONTEXT_MENU_STORY_TRIGGER_CLASS}>FreshRSS</ContextMenu.Trigger>
        <AccountContextMenuContent {...args} />
      </ContextMenu.Root>
    </div>
  ),
} satisfies Meta<typeof AccountContextMenuContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const English: Story = {
  args: {
    settingsLabel: enSidebar.account_settings,
    subscriptionsLabel: enSidebar.open_subscriptions_index,
  },
};

export const SettingsOnly: Story = {
  args: { subscriptionsLabel: undefined, onOpenSubscriptions: undefined },
};
