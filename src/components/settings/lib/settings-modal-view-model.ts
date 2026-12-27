import type { AccountDto } from "@/api/tauri-commands";
import type { AccountNavItem } from "@/components/settings/accounts-nav-view";
import { isAccountQuarantined } from "@/components/settings/lib/account-quarantine";
import type { SettingsNavItemId } from "@/components/settings/settings-nav-view";
import type { AddAccountProviderKind } from "@/lib/account/add-account-form";
import type { SettingsCategory } from "@/lib/settings/settings-category.types";

type SettingsModalTranslator = (key: string) => string;

export type SettingsNavItemModel = {
  id: SettingsNavItemId;
  label: string;
  isActive: boolean;
};

export const settingsCategoryByNavId: Record<SettingsNavItemId, SettingsCategory> = {
  general: "general",
  reading: "reading",
  appearance: "appearance",
  mute: "mute",
  tags: "tags",
  labels: "labels",
  mcp: "mcp",
  shortcuts: "shortcuts",
  actions: "actions",
  sync: "sync",
  history_and_logs: "history_and_logs",
  debug: "debug",
  info: "info",
};

const settingsNavItemIds: readonly SettingsNavItemId[] = [
  "general",
  "reading",
  "appearance",
  "mute",
  "labels",
  "tags",
  "mcp",
  "shortcuts",
  "actions",
  "sync",
  "history_and_logs",
  "debug",
  "info",
];

export function buildSettingsContentResetKey({
  settingsCategory,
  settingsAccountId,
  settingsAddAccount,
  settingsAddAccountInitialKind,
}: {
  settingsCategory: SettingsCategory;
  settingsAccountId: string | null;
  settingsAddAccount: boolean;
  settingsAddAccountInitialKind: AddAccountProviderKind | null;
}): string {
  return JSON.stringify({
    category: settingsCategory,
    accountId: settingsAccountId,
    mode: settingsAddAccount
      ? { type: "add", initialKind: settingsAddAccountInitialKind ?? "pick" }
      : { type: "browse" },
  });
}

export function buildSettingsNavItemModels({
  t,
  settingsCategory,
  settingsAccountId,
  settingsAddAccount,
}: {
  t: SettingsModalTranslator;
  settingsCategory: SettingsCategory;
  settingsAccountId: string | null;
  settingsAddAccount: boolean;
}): SettingsNavItemModel[] {
  return settingsNavItemIds.map((id) => ({
    id,
    label: t(`nav.${id}`),
    isActive: settingsCategory === settingsCategoryByNavId[id] && !settingsAccountId && !settingsAddAccount,
  }));
}

export function buildAccountNavItems({
  accounts,
  settingsAccountId,
  syncPendingAccountIds,
}: {
  accounts: AccountDto[] | undefined;
  settingsAccountId: string | null;
  syncPendingAccountIds?: ReadonlySet<string>;
}): AccountNavItem[] {
  return (accounts ?? []).map((account) => ({
    id: account.id,
    name: account.name,
    kind: account.kind,
    username: account.username,
    serverUrl: account.server_url,
    isActive: settingsAccountId === account.id,
    syncEnabled: account.sync_enabled,
    syncPending: syncPendingAccountIds?.has(account.id) ?? false,
    quarantined: isAccountQuarantined(account),
  }));
}
