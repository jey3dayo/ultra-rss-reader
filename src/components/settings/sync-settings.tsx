import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { FeedTagSyncDisclosureContext } from "@/components/settings/account-detail/feed-tag-sync-disclosure-context";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { AgentInboxSection } from "@/components/settings/agent-inbox";
import { LocalAccountSyncSection } from "@/components/settings/local-account-sync-section";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SyncManualFileTransfer } from "@/components/settings/sync-manual-file-transfer";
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
      <div className="grid gap-4">
        <SyncAccountSettings />
        <LocalAccountSyncSection />
        <SyncManualFileTransfer />
      </div>
    </SettingsContentLayout>
  );
}

function SyncSection({ children }: { children: ReactNode }) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection heading={t("sync.folder_heading")} surface="flat">
      {children}
    </SettingsSection>
  );
}

function SyncAccountSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  if (!accounts.data) {
    return (
      <SyncSection>
        <p role="status" className="text-sm text-foreground-soft">
          {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
        </p>
      </SyncSection>
    );
  }
  const items = accounts.data.filter(({ kind }) => kind === "FreshRss");
  if (items.length === 0) {
    return (
      <SyncSection>
        <p role="status" className="text-sm text-foreground-soft">
          {t("sync.freshrss_required")}
        </p>
      </SyncSection>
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
    <div className="grid gap-4">
      <SyncSection>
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
      </SyncSection>
      <AccountAgentInbox key={`inbox-${current.id}`} account={current} />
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

function AccountAgentInbox({ account }: { account: AccountDto }) {
  const { t } = useTranslation("settings");
  const serverUrl = account.server_url?.trim() ?? "";
  if (!isValidRequiredHttpServerUrl(serverUrl)) return null;

  return (
    <SettingsSection heading={t("tag_sync.inbox_heading")} surface="flat">
      <AgentInboxSection accountId={account.id} />
    </SettingsSection>
  );
}
