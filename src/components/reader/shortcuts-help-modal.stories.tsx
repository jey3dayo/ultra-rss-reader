import type { Meta, StoryObj } from "@storybook/react-vite";
import { useArgs } from "storybook/preview-api";
import { expect, fn, userEvent, within } from "storybook/test";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { ShortcutsHelpModal } from "./shortcuts-help-modal";

const meta = {
  title: "Reader/Dialog/ShortcutsHelpModal",
  component: ShortcutsHelpModal,
  tags: ["autodocs"],
  parameters: {
    docs: { story: { inline: false, height: "800px" } },
  },
  args: { open: true, onOpenChange: fn() },
  beforeEach: ({ parameters }) => {
    const { platform } = usePlatformStore.getState();
    const { prefs } = usePreferencesStore.getState();
    const { openSettings } = useUiStore.getState();
    usePlatformStore.setState({
      platform: { ...platform, kind: parameters.platform === "windows" ? "windows" : "macos" },
    });
    usePreferencesStore.setState({ prefs: {} });
    useUiStore.setState({ openSettings: fn() });

    return () => {
      usePlatformStore.setState({ platform });
      usePreferencesStore.setState({ prefs });
      useUiStore.setState({ openSettings });
    };
  },
  render: function HelpDialog(args) {
    const [, updateArgs] = useArgs();
    return (
      <ShortcutsHelpModal
        open={args.open}
        onOpenChange={(open) => {
          args.onOpenChange(open);
          updateArgs({ open });
        }}
      />
    );
  },
} satisfies Meta<typeof ShortcutsHelpModal>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MacOS: Story = {};

export const Windows: Story = {
  parameters: { platform: "windows" },
};

export const NoMatches: Story = {
  play: async ({ canvasElement }) => {
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    await userEvent.type(dialog.getByRole("searchbox"), "no-such-shortcut");
    await expect(await dialog.findByRole("status")).toBeVisible();
  },
};
