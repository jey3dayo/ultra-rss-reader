import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import enCommon from "@/locales/en/common.json";
import jaCommon from "@/locales/ja/common.json";
import { PreferenceSaveFailureBanner } from "./preference-save-failure-banner";

const meta = {
  title: "Settings/Shell/PreferenceSaveFailureBanner",
  component: PreferenceSaveFailureBanner,
  tags: ["autodocs"],
  args: {
    message: enCommon.preference_save_failed_banner,
    retryLabel: enCommon.preference_save_retry,
    onRetry: fn(),
  },
} satisfies Meta<typeof PreferenceSaveFailureBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NarrowJapanese: Story = {
  args: {
    message: jaCommon.preference_save_failed_banner,
    retryLabel: jaCommon.preference_save_retry,
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[360px]">
        <Story />
      </div>
    ),
  ],
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: args.retryLabel }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};
