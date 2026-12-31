import type { Meta, StoryObj } from "@storybook/react-vite";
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
import type { ReactNode } from "react";
import { fn } from "storybook/test";
import { denseNarrowViewportParameters } from "@/components/storybook/viewport-fixtures";
import { FeedTagIcon } from "@/design-system";
import { AccountsNavView } from "./accounts-nav-view";
import { GeneralSettingsView } from "./general-settings-view";
import { buildSettingsNavItemModels } from "./lib/settings-modal-view-model";
import { SettingsModalView } from "./settings-modal-view";
import { SettingsNavView } from "./settings-nav-view";
import { SettingsUnsavedChangesBar } from "./settings-unsaved-changes-bar";
import { SettingsUnsavedChangesDialog } from "./settings-unsaved-changes-dialog";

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
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
    isCloseDisabled: true,
    navigation: <DefaultNavigation disabled />,
    accountsNavigation: <DefaultAccountsNavigation disabled />,
    lockMessage: "変更を保存しています。完了するまでこのままお待ちください。",
  },
};

export const UnsavedChanges: Story = {
  args: {
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
    footer: <UnsavedChangesFooter saving={false} />,
  },
};

export const UnsavedChangesSaving: Story = {
  args: {
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
    footer: <UnsavedChangesFooter saving={true} />,
  },
};

export const LeaveConfirmation: Story = {
  args: {
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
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
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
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
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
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
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
    loadingLabel: "読み込み中…",
    accountsHeading: "アカウント",
    navigation: (
      <SettingsNavView
        ariaLabel="環境設定"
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
    title: "環境設定",
    closeLabel: "環境設定を閉じる",
    loadingLabel: "読み込み中…",
    accountsHeading: "アカウント",
    navigation: (
      <SettingsNavView
        ariaLabel="環境設定"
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
