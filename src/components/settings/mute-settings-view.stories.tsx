import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { MuteSettingsView, type MuteSettingsViewProps } from "./mute-settings-view";

const scopeOptions: MuteSettingsViewProps["scopeOptions"] = [
  { value: "title", label: "Title" },
  { value: "body", label: "Body" },
  { value: "title_and_body", label: "Title and body" },
];

const meta = {
  title: "Settings/Category/MuteSettingsView",
  component: MuteSettingsView,
  tags: ["autodocs"],
  args: {
    title: "Mute",
    addHeading: "Add keyword",
    intro: "Hide matching articles from lists, tags, and search results.",
    keywordLabel: "Keyword",
    keywordHint: "At least 3 characters",
    keywordHelp:
      "Muted keywords are hidden from article lists, tag views, and search results immediately after saving. Use at least 3 characters. Case-insensitive matching applies to ASCII letters only.",
    keywordInfoAriaLabel: "Show keyword rules",
    keywordValue: "spoiler",
    keywordPlaceholder: "Keyword or phrase",
    scopeAriaLabel: "Mute scope",
    scopeValue: "title",
    scopeOptions,
    addLabel: "Add",
    onKeywordChange: fn(),
    onScopeChange: fn(),
    onAdd: fn(),
    addDisabled: false,
    savedHeading: "Saved keywords",
    emptyState: "No muted keywords yet.",
    rules: [
      { id: "rule-1", keyword: "spoiler", scope: "title" },
      { id: "rule-2", keyword: "launch rumor", scope: "title_and_body" },
    ],
    savedScopeAriaLabel: (keyword: string) => `Scope for ${keyword}`,
    onRuleScopeChange: fn(),
    deleteLabel: "Delete",
    onRequestDelete: fn(),
    autoMarkReadHeading: "Auto mark as read",
    autoMarkReadLabel: "Mark muted articles as read",
    autoMarkReadChecked: true,
    autoMarkReadDisabled: false,
    autoMarkReadHint:
      "Turning this on marks existing muted matches as read immediately. Turning it off does not restore unread state.",
    autoMarkReadSummary: "Existing matches become read; turning this off will not restore unread state.",
    autoMarkReadInfoAriaLabel: "Show auto mark as read details",
    onAutoMarkReadChange: fn(),
    confirmOpen: false,
    confirmMessage: "Delete this muted keyword?",
    confirmActionLabel: "Delete keyword",
    cancelLabel: "Cancel",
    onConfirmDelete: fn(),
    onCancelDelete: fn(),
  },
  decorators: [
    (Story) => (
      <div className="w-full max-w-[520px] bg-background p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MuteSettingsView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: {
    keywordValue: "",
    addDisabled: true,
    rules: [],
    autoMarkReadChecked: false,
  },
};

export const Loading: Story = {
  args: { rules: [], hasSavedList: false, loadingMessage: "Loading…" },
};

export const LoadFailure: Story = {
  args: {
    rules: [],
    hasSavedList: false,
    loadRecovery: { message: "Could not load saved keywords.", retryLabel: "Retry", retrying: false, onRetry: fn() },
  },
};

export const Retrying: Story = {
  args: {
    rules: [],
    hasSavedList: false,
    loadRecovery: { message: "Loading…", retryLabel: "Retry", retrying: true, onRetry: fn() },
  },
};

export const RefreshFailure: Story = {
  args: {
    loadRecovery: {
      message: "Could not refresh saved keywords. Showing the previous list.",
      retryLabel: "Retry",
      retrying: false,
      onRetry: fn(),
    },
  },
};

export const EmptyRefreshFailure: Story = {
  args: { ...RefreshFailure.args, rules: [] },
};

export const ConfirmingDelete: Story = {
  args: {
    confirmOpen: true,
  },
};

export const KeywordHelpOpen: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Show keyword rules" }));
  },
};

export const Narrow: Story = {
  decorators: [
    (Story) => (
      <div className="w-full max-w-[320px] bg-background p-3">
        <Story />
      </div>
    ),
  ],
};
