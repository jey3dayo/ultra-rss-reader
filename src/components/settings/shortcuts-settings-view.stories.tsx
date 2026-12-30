import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ShortcutsSettingsView } from "./shortcuts-settings-view";

const meta = {
  title: "Settings/Category/ShortcutsSettingsView",
  component: ShortcutsSettingsView,
  tags: ["autodocs"],
  args: {
    title: "Shortcuts",
    conflictMessage: null,
    pressAKeyLabel: "Press a key",
    resetAllLabel: "Reset all to defaults",
    resetDisabled: false,
    onResetAll: fn(),
    categories: [
      {
        id: "navigation",
        heading: "Navigation",
        items: [
          {
            id: "next_article",
            label: "Next article",
            displayKey: "J",
            isRecording: false,
            conflictLabel: null,
            resetDisabled: true,
            resetAriaLabel: "Reset Next article shortcut",
            onReset: fn(),
            onStartRecording: fn(),
            onKeyDown: fn(),
          },
          {
            id: "prev_article",
            label: "Previous article",
            displayKey: "K",
            isRecording: false,
            conflictLabel: null,
            resetDisabled: false,
            resetAriaLabel: "Reset Previous article shortcut",
            onReset: fn(),
            onStartRecording: fn(),
            onKeyDown: fn(),
          },
        ],
      },
      {
        id: "global",
        heading: "Global",
        items: [
          {
            id: "open_settings",
            label: "Open settings",
            displayKey: "⌘ ,",
            isLocked: true,
            isRecording: false,
          },
        ],
      },
    ],
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[420px] bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShortcutsSettingsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Recording: Story = {
  args: {
    categories: [
      {
        id: "navigation",
        heading: "Navigation",
        items: [
          {
            id: "next_article",
            label: "Next article",
            displayKey: "J",
            isRecording: true,
            conflictLabel: null,
            onStartRecording: fn(),
            onKeyDown: fn(),
          },
        ],
      },
    ],
  },
};

export const NarrowConflict: Story = {
  args: {
    conflictMessage: {
      id: "cycle_filter",
      message: "「j」は「次の記事」に割り当て済みです。先にそのショートカットを変更してください。",
    },
    title: "ショートカット",
    resetAllLabel: "初期設定に戻す",
    categories: [
      {
        id: "actions",
        heading: "アクション",
        items: [
          {
            id: "cycle_filter",
            label: "フィルターを切り替え (すべて / 未読 / スター)",
            displayKey: "Ctrl f",
            isRecording: false,
            resetDisabled: false,
            resetAriaLabel: "フィルター切り替えを初期設定に戻す",
            onReset: fn(),
            onStartRecording: fn(),
          },
          {
            id: "reload_webview",
            label: "Webプレビューを再読み込み",
            displayKey: "r",
            isRecording: false,
            onStartRecording: fn(),
          },
          {
            id: "open_in_app_browser",
            label: "Webプレビューを開く",
            displayKey: "v",
            isRecording: false,
            onStartRecording: fn(),
          },
        ],
      },
    ],
  },
  decorators: [
    (Story) => (
      <div className="max-w-[320px]">
        <Story />
      </div>
    ),
  ],
};
