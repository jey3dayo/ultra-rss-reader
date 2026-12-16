import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useLayoutEffect } from "react";
import { useArgs } from "storybook/preview-api";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { ShortcutsHelpModal } from "./shortcuts-help-modal";

type ShortcutStoreFixtureProps = {
  children: ReactNode;
  platformKind: "macos" | "windows";
};

function ShortcutStoreFixture({ children, platformKind }: ShortcutStoreFixtureProps) {
  useLayoutEffect(() => {
    const { platform } = usePlatformStore.getState();
    const { prefs } = usePreferencesStore.getState();
    const { openSettings } = useUiStore.getState();
    const storyPlatform = { ...platform, kind: platformKind };
    const storyPrefs = {};
    const storyOpenSettings = fn();

    usePlatformStore.setState({ platform: storyPlatform });
    usePreferencesStore.setState({ prefs: storyPrefs });
    useUiStore.setState({ openSettings: storyOpenSettings });

    return () => {
      if (usePlatformStore.getState().platform === storyPlatform) usePlatformStore.setState({ platform });
      if (usePreferencesStore.getState().prefs === storyPrefs) usePreferencesStore.setState({ prefs });
      if (useUiStore.getState().openSettings === storyOpenSettings) useUiStore.setState({ openSettings });
    };
  }, [platformKind]);

  return children;
}

const meta = {
  title: "Reader/Dialog/ShortcutsHelpModal",
  component: ShortcutsHelpModal,
  tags: ["autodocs"],
  parameters: {
    docs: { story: { inline: false, height: "800px" } },
  },
  args: { open: true, onOpenChange: fn() },
  decorators: [
    (Story, { parameters }) => (
      <ShortcutStoreFixture platformKind={parameters.platform === "windows" ? "windows" : "macos"}>
        <Story />
      </ShortcutStoreFixture>
    ),
  ],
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
    const status = await dialog.findByRole("status");
    await waitFor(() => expect(status).toBeVisible());
  },
};
