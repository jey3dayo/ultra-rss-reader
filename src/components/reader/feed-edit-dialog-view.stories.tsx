import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import { Globe, Rss } from "lucide-react";
import { expect, fn, within } from "storybook/test";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import i18n from "@/lib/i18n";
import { loadI18nResourceNamespace } from "@/lib/i18n-resources";
import { FeedEditDialogView } from "./feed-edit-dialog-view";

const meta = {
  title: "Reader/Dialog/FeedEditDialogView",
  component: FeedEditDialogView,
  tags: ["autodocs"],
  args: {
    open: true,
    title: "Tech Blog",
    loading: false,
    displayMode: "standard",
    displayModeOptions: [
      { value: "default", label: "Default" },
      { value: "standard", label: "Standard" },
      { value: "preview", label: "Preview" },
    ],
    urlFields: [
      {
        key: "website-url",
        icon: Globe,
        label: "Website URL",
        value: "https://example.com",
      },
      {
        key: "feed-url",
        icon: Rss,
        label: "Feed URL",
        value: "https://example.com/feed.xml",
      },
    ],
    folderSelectProps: {
      labelId: "folder-story-label",
      label: "Folder",
      value: "folder-1",
      options: [
        { value: "", label: "No folder" },
        { value: "folder-1", label: "Work" },
        { value: "folder-2", label: "Personal" },
      ],
      canCreateFolder: true,
      disabled: false,
      isCreatingFolder: false,
      newFolderOptionLabel: "New folder",
      newFolderLabel: "Folder name",
      newFolderName: "",
      newFolderPlaceholder: "Enter folder name",
      onValueChange: fn(),
      onNewFolderNameChange: fn(),
    },
    labels: {
      title: "Edit Feed",
      titleField: "Title",
      displayMode: "Display Mode",
      cancel: "Cancel",
      save: "Save",
      saving: "Saving",
      unsubscribe: "Unsubscribe",
      unsubscribeAction: "Unsubscribe…",
      feedInformation: "Feed information",
      unsubscribeDescription: "Articles from this feed will also be deleted.",
    },
    onOpenChange: fn(),
    onTitleChange: fn(),
    onDisplayModeChange: fn(),
    onSubmit: fn(),
    onRequestUnsubscribe: fn(),
  },
} satisfies Meta<typeof FeedEditDialogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Loading: Story = {
  args: {
    loading: true,
  },
};

export const TitleRequired: Story = {
  args: {
    title: "",
    titleErrorMessage: "Title is required",
  },
};

export const SaveFailed: Story = {
  args: {
    saveErrorMessages: ["Failed to rename: The database is locked."],
  },
};

export const Japanese: Story = {
  args: {
    title: "窓際のトットちゃん",
    displayMode: "default",
    displayModeOptions: [
      { value: "default", label: "既定の表示" },
      { value: "standard", label: "リーダー" },
      { value: "preview", label: "Webプレビュー" },
    ],
    urlFields: [
      {
        key: "website-url",
        icon: Globe,
        label: "サイトURL",
        value: "https://example.com",
      },
      {
        key: "feed-url",
        icon: Rss,
        label: "フィードURL",
        value: "https://example.com/rss.xml",
      },
    ],
    folderSelectProps: {
      labelId: "folder-story-label-ja",
      label: "フォルダ",
      value: "folder-comic-manga",
      options: [
        { value: "", label: "フォルダなし" },
        { value: "folder-comic-manga", label: "Comic - Manga RSS" },
      ],
      canCreateFolder: true,
      disabled: false,
      isCreatingFolder: false,
      newFolderOptionLabel: "新規フォルダ…",
      newFolderLabel: "フォルダ名",
      newFolderName: "",
      newFolderPlaceholder: "フォルダ名を入力",
      onValueChange: fn(),
      onNewFolderNameChange: fn(),
    },
    labels: {
      title: "フィードを編集",
      titleField: "タイトル",
      displayMode: "記事の表示",
      cancel: "キャンセル",
      save: "保存",
      saving: "保存中…",
      unsubscribe: "購読解除",
      unsubscribeAction: "購読解除…",
      feedInformation: "フィード情報",
      unsubscribeDescription: "このフィードの記事も削除されます。",
    },
  },
};

export const WithSubscriptionTags: Story = {
  args: {
    tagRow: { accountId: "story-account", feedId: "story-feed", disabled: false, buttonRef: fn(), edit: fn() },
  },
  decorators: [
    (Story) => (
      <StoryQueryClientProvider>
        <Story />
      </StoryQueryClientProvider>
    ),
  ],
  beforeEach: async () => {
    await loadI18nResourceNamespace(i18n, "subscriptions");
    const restore = installStoryRuntimeTauriInternals();
    mockIPC((command) => {
      if (command === "list_feed_tags") {
        return ["Priority", "Design"].map((name) => ({
          id: name,
          account_id: "story-account",
          name,
          feed_ids: ["story-feed"],
        }));
      }
      throw new Error(`Unhandled story command: ${command}`);
    });
    return restore;
  },
  play: async ({ canvasElement }) => {
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
    const edit = await dialog.findByRole("button", { name: i18n.t("reader:feed_tags.edit") });
    await expect(edit).toBeEnabled();
    await expect(await dialog.findByText("Priority")).toBeVisible();
    await expect(dialog.getByText("Design")).toBeVisible();
  },
};
