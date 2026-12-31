import type { Meta, StoryObj } from "@storybook/react-vite";
import { mockIPC } from "@tauri-apps/api/mocks";
import {
  BellOff,
  BookOpen,
  Bug,
  Command,
  FolderSync,
  History,
  Info,
  Palette,
  Plug,
  Settings,
  Share2,
} from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { fn } from "storybook/test";
import { addFeedTagLinksArgs } from "@/api/schemas";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { loadSettingsNamespace } from "@/components/storybook/settings-namespace-loader";
import { StoryQueryClientProvider } from "@/components/storybook/story-query-client-provider";
import { installStoryRuntimeTauriInternals } from "@/components/storybook/story-tauri-runtime";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import { FeedTagIcon, LabeledSelectRow, TAG_COLOR_PRESETS } from "@/design-system";
import i18n from "@/lib/i18n";
import { parseWithSchema } from "@/schemas/parse";
import { AccountsNavView } from "./accounts-nav-view";
import { FeedLabelSubscriptionsView } from "./feed-label-subscriptions";
import { GeneralSettingsView } from "./general-settings-view";
import { buildSettingsNavItemModels } from "./lib/settings-modal-view-model";
import { SettingsModalView } from "./settings-modal-view";
import { type SettingsNavItemId, SettingsNavView } from "./settings-nav-view";
import { SettingsUnsavedChangesBar } from "./settings-unsaved-changes-bar";
import { SettingsUnsavedChangesDialog } from "./settings-unsaved-changes-dialog";
import { ShortcutsSettingsView } from "./shortcuts-settings-view";
import { TagNameCreateForm } from "./tag-name-create-form";
import { TagsSettingsView } from "./tags-settings-view";

function DefaultNavigation({ disabled = false }: { disabled?: boolean }) {
  return (
    <SettingsNavView
      ariaLabel="Settings"
      items={[
        {
          id: "general",
          label: "General",
          icon: <Settings className="size-5" />,
          isActive: true,
        },
        {
          id: "appearance",
          label: "Appearance",
          icon: <Palette className="size-5" />,
          isActive: false,
        },
        {
          id: "reading",
          label: "Reading",
          icon: <BookOpen className="size-5" />,
          isActive: false,
        },
      ]}
      onSelectCategory={fn()}
      disabled={disabled}
    />
  );
}

function DefaultAccountsNavigation({ disabled = false }: { disabled?: boolean }) {
  return (
    <AccountsNavView
      ariaLabel="Accounts"
      accounts={[
        { id: "acc-1", name: "Local", kind: "local", isActive: false },
        { id: "acc-2", name: "FreshRSS", kind: "freshrss", isActive: false },
      ]}
      addAccountLabel="Add account…"
      isAddAccountActive={false}
      onSelectAccount={fn()}
      onAddAccount={fn()}
      disabled={disabled}
    />
  );
}

function UnsavedChangesFooter({ saving }: { saving: boolean }) {
  return (
    <SettingsUnsavedChangesBar
      message="未保存の変更があります"
      discardLabel="破棄"
      saveLabel="保存して接続確認"
      savingLabel="確認中…"
      saving={saving}
      onDiscard={fn()}
      onSave={fn()}
    />
  );
}

const meta = {
  title: "Settings/Shell/SettingsModalView",
  component: SettingsModalView,
  tags: ["autodocs"],
  parameters: {
    layout: "fullscreen",
  },
  args: {
    open: true,
    title: "Settings",
    closeLabel: "Close settings",
    loadingLabel: "Loading…",
    accountsHeading: "Accounts",
    navigation: <DefaultNavigation />,
    accountsNavigation: <DefaultAccountsNavigation />,
    content: (
      <div className="p-6">
        <h2 className="text-lg font-semibold">General settings</h2>
        <p className="mt-2 text-sm text-foreground-soft">Fixture-only story for the isolated modal layout.</p>
      </div>
    ),
    contentResetKey: "general::false",
    onClose: fn(),
    onOpenChange: fn(),
  },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-background p-8">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof SettingsModalView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Loading: Story = {
  args: {
    isLoading: true,
  },
};

export const SaveLocked: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    isCloseDisabled: true,
    navigation: <DefaultNavigation disabled />,
    accountsNavigation: <DefaultAccountsNavigation disabled />,
    lockMessage: "変更を保存しています。完了するまでこのままお待ちください。",
  },
};

export const UnsavedChanges: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    footer: <UnsavedChangesFooter saving={false} />,
  },
};

export const UnsavedChangesSaving: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    footer: <UnsavedChangesFooter saving={true} />,
  },
};

export const LeaveConfirmation: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    footer: <UnsavedChangesFooter saving={false} />,
    leaveConfirmation: (
      <SettingsUnsavedChangesDialog
        open
        canSave
        title="変更を保存しますか？"
        message="保存せずに移動すると、編集中の内容は失われます。"
        saveLabel="保存"
        savingLabel="確認中…"
        discardLabel="破棄"
        cancelLabel="キャンセル"
        saving={false}
        onSave={fn()}
        onDiscard={fn()}
        onCancel={fn()}
      />
    ),
  },
};

export const LeaveConfirmationSaving: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    footer: <UnsavedChangesFooter saving={false} />,
    leaveConfirmation: (
      <SettingsUnsavedChangesDialog
        open
        canSave
        title="変更を保存しますか？"
        message="保存せずに移動すると、編集中の内容は失われます。"
        saveLabel="保存"
        savingLabel="確認中…"
        discardLabel="破棄"
        cancelLabel="キャンセル"
        saving={true}
        onSave={fn()}
        onDiscard={fn()}
        onCancel={fn()}
      />
    ),
  },
};

export const LeaveConfirmationWithoutSave: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    footer: null,
    leaveConfirmation: (
      <SettingsUnsavedChangesDialog
        open
        canSave={false}
        title="変更を保存しますか？"
        message="保存せずに移動すると、編集中の内容は失われます。"
        saveLabel="保存"
        savingLabel="確認中…"
        discardLabel="破棄"
        cancelLabel="キャンセル"
        saving={false}
        onSave={fn()}
        onDiscard={fn()}
        onCancel={fn()}
      />
    ),
  },
};

export const DenseNarrowViewport: Story = {
  parameters: denseNarrowViewportParameters,
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-background p-2">
        <Story />
      </div>
    ),
  ],
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    loadingLabel: "読み込み中…",
    accountsHeading: "アカウント",
    navigation: (
      <SettingsNavView
        ariaLabel="設定"
        items={[
          {
            id: "general",
            label: "一般設定",
            icon: <Settings className="size-5" />,
            isActive: true,
          },
          {
            id: "appearance",
            label: "表示とテーマ",
            icon: <Palette className="size-5" />,
            isActive: false,
          },
          {
            id: "reading",
            label: "記事の読み方",
            icon: <BookOpen className="size-5" />,
            isActive: false,
          },
        ]}
        onSelectCategory={fn()}
      />
    ),
    accountsNavigation: (
      <AccountsNavView
        ariaLabel="アカウント"
        accounts={[
          {
            id: "acc-long-local",
            name: "ローカル検証用アカウント",
            kind: "local",
            isActive: false,
          },
          {
            id: "acc-long-freshrss",
            name: "FreshRSS 長い表示名の検証",
            kind: "freshrss",
            username: "very-long-localized-account-name",
            serverUrl: "https://reader.example.test/api/greader.php",
            isActive: false,
          },
        ]}
        addAccountLabel="アカウントを追加"
        isAddAccountActive={false}
        onSelectAccount={fn()}
        onAddAccount={fn()}
      />
    ),
    content: (
      <div className="p-6">
        <h2 className="text-lg font-semibold">一般設定</h2>
        <p className="mt-2 text-sm text-foreground-soft">
          狭いビューポートで設定のナビゲーション、アカウント一覧、コンテンツ領域を同時に確認するための fixture。
        </p>
      </div>
    ),
    contentResetKey: "dense-narrow::false",
  },
};

const fullNavigationLabels: Record<string, string> = {
  "nav.general": "一般",
  "nav.reading": "閲覧",
  "nav.appearance": "外観",
  "nav.mute": "ミュート",
  "nav.labels": "フィードタグ",
  "nav.tags": "記事タグ",
  "nav.shortcuts": "ショートカット",
  "nav.actions": "アクションと共有",
  "nav.sync": "同期とデータ",
  "nav.history_and_logs": "診断とログ",
  "nav.mcp": "MCP",
  "nav.debug": "開発",
  "nav.info": "情報",
};

const fullNavigationIcons: Record<string, ReactNode> = {
  general: <Settings className="size-5" />,
  reading: <BookOpen className="size-5" />,
  appearance: <Palette className="size-5" />,
  mute: <BellOff className="size-5" />,
  labels: <FeedTagIcon className="size-5" />,
  tags: <FeedTagIcon className="size-5" />,
  shortcuts: <Command className="size-5" />,
  actions: <Share2 className="size-5" />,
  sync: <FolderSync className="size-5" />,
  history_and_logs: <History className="size-5" />,
  mcp: <Plug className="size-5" />,
  debug: <Bug className="size-5" />,
  info: <Info className="size-5" />,
};

export const FullNavigationWithSettingRows: Story = {
  args: {
    title: "設定",
    closeLabel: "設定を閉じる",
    loadingLabel: "読み込み中…",
    accountsHeading: "アカウント",
    navigation: (
      <SettingsNavView
        ariaLabel="設定"
        items={buildSettingsNavItemModels({
          t: (key) => fullNavigationLabels[key] ?? key,
          settingsCategory: "general",
          settingsAccountId: null,
          settingsAddAccount: false,
        }).map((item) => ({ ...item, icon: fullNavigationIcons[item.id] }))}
        onSelectCategory={fn()}
      />
    ),
    accountsNavigation: (
      <AccountsNavView
        ariaLabel="アカウント"
        accounts={[
          { id: "acc-local", name: "ローカル", kind: "local", isActive: false },
          {
            id: "acc-freshrss",
            name: "FreshRSS",
            kind: "freshrss",
            username: "alice",
            serverUrl: "https://reader.example.test/api/greader.php",
            isActive: false,
          },
          {
            id: "acc-freshrss-work",
            name: "仕事用 FreshRSS",
            kind: "freshrss",
            username: "work-reader",
            serverUrl: "https://work.example.test/api/greader.php",
            isActive: false,
          },
        ]}
        addAccountLabel="アカウントを追加…"
        isAddAccountActive={false}
        onSelectAccount={fn()}
        onAddAccount={fn()}
      />
    ),
    content: (
      <GeneralSettingsView
        title="一般"
        sections={[
          {
            id: "app",
            heading: "アプリ",
            controls: [
              {
                id: "language",
                type: "select",
                name: "language",
                label: "言語",
                value: "system",
                options: [
                  { value: "system", label: "システム設定に従う" },
                  { value: "ja", label: "日本語" },
                  { value: "en", label: "English" },
                ],
                onChange: fn(),
              },
            ],
          },
          {
            id: "navigation",
            heading: "サイドバー",
            controls: [
              {
                id: "show-unread",
                type: "switch",
                label: "未読を表示",
                checked: true,
                onChange: fn(),
              },
              {
                id: "show-starred",
                type: "switch",
                label: "スターを表示",
                checked: true,
                onChange: fn(),
              },
              {
                id: "show-tags",
                type: "switch",
                label: "タグを表示",
                checked: false,
                onChange: fn(),
              },
            ],
          },
        ]}
      />
    ),
    contentResetKey: "full-navigation::general",
    footer: <UnsavedChangesFooter saving={false} />,
  },
};

type CategoryAlignmentCategory = "general" | "labels" | "tags" | "shortcuts";

const categoryAlignmentCategories: readonly CategoryAlignmentCategory[] = ["general", "labels", "tags", "shortcuts"];
const categoryAlignmentAccountId = "alignment-account";
const categoryAlignmentAccountOptions = [
  { value: categoryAlignmentAccountId, label: "ローカル" },
  { value: "alignment-freshrss", label: "FreshRSS" },
];

const categoryAlignmentLabelTag: FeedTagDto = {
  id: "alignment-label-must-read",
  account_id: categoryAlignmentAccountId,
  name: "@Must Read",
  feed_ids: ["alignment-feed-1", "alignment-feed-2"],
};

const categoryAlignmentFeeds: FeedDto[] = ["1", "2", "3"].map((suffix) => ({
  id: `alignment-feed-${suffix}`,
  account_id: categoryAlignmentAccountId,
  folder_id: null,
  remote_id: null,
  title: `Feed ${suffix}`,
  url: `https://feed-${suffix}.example/feed.xml`,
  site_url: `https://feed-${suffix}.example`,
  icon_url: null,
  unread_count: 0,
  reader_mode: "inherit",
  web_preview_mode: "inherit",
  created_at: null,
}));

const categoryAlignmentLabelTags = [
  {
    id: categoryAlignmentLabelTag.id,
    name: categoryAlignmentLabelTag.name,
    color: TAG_COLOR_PRESETS[0],
    countLabel: "2件の購読",
    subscriptionCount: 2,
  },
];

const categoryAlignmentArticleTags = [
  { id: "alignment-tag-later", name: "あとで読む", color: TAG_COLOR_PRESETS[0] },
  { id: "alignment-tag-reference", name: "参考", color: null },
];

const categoryAlignmentShortcutCategories: ComponentProps<typeof ShortcutsSettingsView>["categories"] = [
  {
    id: "navigation",
    heading: "ナビゲーション",
    items: [
      {
        id: "next_article",
        label: "次の記事",
        displayKey: "J",
        isRecording: false,
        resetDisabled: true,
        resetAriaLabel: "次の記事を初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "prev_article",
        label: "前の記事",
        displayKey: "K",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "前の記事を初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "next_feed",
        label: "次のフィード",
        displayKey: "N",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "次のフィードを初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "prev_feed",
        label: "前のフィード",
        displayKey: "P",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "前のフィードを初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "toggle_unread",
        label: "未読と既読を切り替え",
        displayKey: "U",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "未読と既読の切り替えを初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "toggle_star",
        label: "スターを切り替え",
        displayKey: "S",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "スターの切り替えを初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "open_browser",
        label: "Webプレビューを開く",
        displayKey: "V",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "Webプレビューを開くを初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
      {
        id: "mark_all_read",
        label: "すべて既読にする",
        displayKey: "Shift A",
        isRecording: false,
        resetDisabled: false,
        resetAriaLabel: "すべて既読にするを初期設定に戻す",
        onReset: fn(),
        onStartRecording: fn(),
        onKeyDown: fn(),
      },
    ],
  },
  {
    id: "global",
    heading: "全体",
    items: [{ id: "open_settings", label: "設定を開く", displayKey: "⌘ ,", isLocked: true, isRecording: false }],
  },
];

function isCategoryAlignmentCategory(id: SettingsNavItemId): id is CategoryAlignmentCategory {
  return categoryAlignmentCategories.some((category) => category === id);
}

function setupCategoryAlignmentIpc() {
  const restore = installStoryRuntimeTauriInternals();
  mockIPC((command, payload) => {
    if (command === "list_feeds") return categoryAlignmentFeeds;
    if (command === "list_feed_tags") return [categoryAlignmentLabelTag];
    if (command === "add_feed_tag_links" || command === "remove_feed_tag_links") {
      parseWithSchema(addFeedTagLinksArgs, payload);
      return null;
    }
    if (command === "get_feed_tag_sync") {
      return {
        configured: false,
        enabled: false,
        changes: [],
        report: { conflicts: [], local_conflicts: [], unmatched: 0 },
      };
    }
    return undefined;
  });
  return restore;
}

function CategoryAlignmentContent({
  category,
  subscriptionOpen,
  onOpenSubscriptions,
  onCloseSubscriptions,
}: {
  category: CategoryAlignmentCategory;
  subscriptionOpen: boolean;
  onOpenSubscriptions: (tagId: string) => void;
  onCloseSubscriptions: () => void;
}) {
  if (category === "labels" && subscriptionOpen) {
    return (
      <FeedLabelSubscriptionsView
        accountId={categoryAlignmentAccountId}
        tag={categoryAlignmentLabelTag}
        onBack={onCloseSubscriptions}
      />
    );
  }
  switch (category) {
    case "general":
      return (
        <GeneralSettingsView
          title="一般"
          sections={[
            {
              id: "app",
              heading: "アプリ",
              controls: [
                {
                  id: "language",
                  type: "select",
                  name: "language",
                  label: "言語",
                  value: "system",
                  options: [
                    { value: "system", label: "システム設定に従う" },
                    { value: "ja", label: "日本語" },
                    { value: "en", label: "English" },
                  ],
                  onChange: fn(),
                },
              ],
            },
            {
              id: "navigation",
              heading: "サイドバー",
              controls: [
                {
                  id: "show-unread",
                  type: "switch",
                  label: "未読を表示",
                  checked: true,
                  onChange: fn(),
                },
                {
                  id: "show-tags",
                  type: "switch",
                  label: "タグを表示",
                  checked: false,
                  onChange: fn(),
                },
              ],
            },
          ]}
        />
      );
    case "labels":
      return (
        <TagsSettingsView
          title="フィードタグ"
          feedTagsHint="フィードの購読をまとめるタグです。"
          savedHeading="保存済みのフィードタグ"
          emptyState="フィードタグはまだありません。"
          before={
            <LabeledSelectRow
              label="アカウント"
              name="labels-account"
              value={categoryAlignmentAccountId}
              options={categoryAlignmentAccountOptions}
              onChange={fn()}
            />
          }
          createForm={
            <TagNameCreateForm
              label="新しいフィードタグ"
              pending={false}
              disabled={false}
              validate={() => null}
              onCreate={async () => undefined}
            />
          }
          tags={categoryAlignmentLabelTags}
          editAriaLabel={(name) => `${name}を編集`}
          deleteAriaLabel={(name) => `${name}を削除`}
          onEdit={fn()}
          onDelete={fn()}
          onOpenSubscriptions={onOpenSubscriptions}
          subscriptionCountAriaLabel={(tag) => `${tag.name}の購読を管理`}
        />
      );
    case "tags":
      return (
        <TagsSettingsView
          title="記事タグ"
          feedTagsHint="記事に付けるタグです。"
          savedHeading="保存済みの記事タグ"
          emptyState="記事タグはまだありません。"
          createForm={
            <TagNameCreateForm
              label="新しい記事タグ"
              pending={false}
              disabled={false}
              validate={() => null}
              onCreate={async () => undefined}
            />
          }
          tags={categoryAlignmentArticleTags}
          editAriaLabel={(name) => `${name}を編集`}
          deleteAriaLabel={(name) => `${name}を削除`}
          onEdit={fn()}
          onDelete={fn()}
        />
      );
    case "shortcuts":
      return (
        <ShortcutsSettingsView
          title="ショートカット"
          categories={categoryAlignmentShortcutCategories}
          conflictMessage={null}
          pressAKeyLabel="キーを押してください"
          resetAllLabel="初期設定に戻す"
          resetDisabled={false}
          onResetAll={fn()}
        />
      );
  }
}

function CategoryAlignmentPreview() {
  const [category, setCategory] = useState<CategoryAlignmentCategory>("general");
  const [subscriptionOpen, setSubscriptionOpen] = useState(false);
  const selectCategory = (next: CategoryAlignmentCategory) => {
    setSubscriptionOpen(false);
    setCategory(next);
  };
  const navigationItems = buildSettingsNavItemModels({
    t: (key) => fullNavigationLabels[key] ?? key,
    settingsCategory: category,
    settingsAccountId: null,
    settingsAddAccount: false,
  }).flatMap((item) =>
    isCategoryAlignmentCategory(item.id) ? [{ ...item, id: item.id, icon: fullNavigationIcons[item.id] }] : [],
  );
  return (
    <StoryQueryClientProvider>
      <SettingsModalView
        open
        title="設定"
        closeLabel="設定を閉じる"
        loadingLabel="読み込み中…"
        accountsHeading="アカウント"
        navigation={<SettingsNavView ariaLabel="設定" items={navigationItems} onSelectCategory={selectCategory} />}
        accountsNavigation={
          <AccountsNavView
            ariaLabel="アカウント"
            accounts={[
              { id: "acc-local", name: "ローカル", kind: "local", isActive: false },
              {
                id: "acc-freshrss",
                name: "FreshRSS",
                kind: "freshrss",
                username: "alice",
                serverUrl: "https://reader.example.test/api/greader.php",
                isActive: false,
              },
            ]}
            addAccountLabel="アカウントを追加…"
            isAddAccountActive={false}
            onSelectAccount={fn()}
            onAddAccount={fn()}
          />
        }
        content={
          <CategoryAlignmentContent
            category={category}
            subscriptionOpen={subscriptionOpen}
            onOpenSubscriptions={() => setSubscriptionOpen(true)}
            onCloseSubscriptions={() => setSubscriptionOpen(false)}
          />
        }
        contentResetKey={`category-alignment::${category}::${subscriptionOpen ? "subscriptions" : "list"}`}
        onClose={fn()}
        onOpenChange={fn()}
      />
    </StoryQueryClientProvider>
  );
}

export const CategoryAlignment: Story = {
  tags: ["!autodocs"],
  loaders: [loadSettingsNamespace],
  parameters: {
    docs: {
      description: {
        story:
          "Switch categories without resizing the dialog. Compare the heading and first group, then check the reset button and footer as the list begins to scroll.",
      },
    },
  },
  beforeEach: async () => {
    const previousLanguage = i18n.resolvedLanguage ?? i18n.language;
    await i18n.changeLanguage("ja");
    const restoreIpc = setupCategoryAlignmentIpc();
    return () => {
      restoreIpc();
      void i18n.changeLanguage(previousLanguage);
    };
  },
  render: () => <CategoryAlignmentPreview />,
};
