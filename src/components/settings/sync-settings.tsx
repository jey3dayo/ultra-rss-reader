import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { FeedTagSyncDisclosureContext } from "@/components/settings/account-detail/feed-tag-sync-disclosure-context";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSelectRow } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { useUiStore } from "@/stores/ui-store";

export function SyncSettings() {
  const { t } = useTranslation("settings");

  return (
    <SettingsContentLayout
      title={t("sync.heading")}
      subtitle={t("sync.subtitle")}
      titleLayout="stacked-left"
      titleControlId="sync"
      outerTestId="sync-settings-root"
    >
      <SettingsSection heading={t("sync.folder_heading")} surface="flat">
        <SyncAccountSettings />
      </SettingsSection>
    </SettingsContentLayout>
  );
}

function SyncAccountSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  if (!accounts.data) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
      </p>
    );
  }
  const items = accounts.data.filter(({ kind }) => kind === "FreshRss");
  if (items.length === 0) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("sync.freshrss_required")}
      </p>
    );
  }
  return <SyncAccountPicker items={items} />;
}

function SyncAccountPicker({ items }: { items: readonly AccountDto[] }) {
  const { t } = useTranslation("settings");
  const initialAccountId = useUiStore((state) => state.settingsSyncAccountId);
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id);
  const current = items.find(({ id }) => id === accountId) ?? items[0];
  if (!current) return null;

  return (
    <div className="min-w-0 space-y-4">
      {items.length === 1 ? (
        <p className="text-sm text-foreground-soft">
          {t("labels.account")} <strong className="font-medium text-foreground">{current.name}</strong>
        </p>
      ) : (
        <LabeledSelectRow
          label={t("labels.account")}
          name="sync-account"
          settingsControlId="sync-account"
          value={current.id}
          options={items.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={setAccountId}
        />
      )}
      <AccountFeedTagSync key={current.id} account={current} />
    </div>
  );
}

function AccountFeedTagSync({ account }: { account: AccountDto }) {
  const { t } = useTranslation("settings");
  const serverUrl = account.server_url?.trim() ?? "";
  if (!serverUrl) {
    return <p className="text-sm text-foreground-soft">{t("tag_sync.server_url_required")}</p>;
  }
  if (!isValidRequiredHttpServerUrl(serverUrl)) return null;

  return (
    <FeedTagSyncDisclosureContext.Provider value>
      <FeedTagSyncSection accountId={account.id} />
    </FeedTagSyncDisclosureContext.Provider>
  );
}
