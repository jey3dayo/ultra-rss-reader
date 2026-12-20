import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { FeedTagTransferContent } from "@/components/settings/account-detail/feed-tag-transfer-view";
import { useFeedTagTransfer } from "@/components/settings/hooks/account-detail/use-feed-tag-transfer";
import { useSettingsProfileController } from "@/components/settings/hooks/use-settings-profile-controller";
import { SettingsProfileSection } from "@/components/settings/settings-profile-section";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSelectRow, SectionHeading } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { useUiStore } from "@/stores/ui-store";

export function SyncManualFileTransfer() {
  const { t } = useTranslation("settings");
  const showToast = useUiStore((s) => s.showToast);
  const setSettingsLoading = useUiStore((s) => s.setSettingsLoading);
  const profile = useSettingsProfileController({ t, showToast, setSettingsLoading });

  return (
    <>
      <div className="min-w-0">
        <SectionHeading className="mb-1.5">{t("sync.manual_heading")}</SectionHeading>
        <p className="text-sm leading-[1.5] text-foreground-soft">{t("sync.manual_lead")}</p>
      </div>
      <SettingsProfileSection
        exporting={profile.exporting}
        importing={profile.importing}
        actionFailures={profile.actionFailures}
        onExport={() => void profile.handleExportSettingsProfile()}
        onImport={(file) => void profile.handleImportSettingsProfileFile(file)}
      />
      <ManualFeedTagTransferSection />
    </>
  );
}

function ManualFeedTagTransferSection() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const items = accounts.data?.filter(({ kind }) => kind === "Local" || kind === "FreshRss") ?? [];
  const hasItems = items.length > 0;

  return (
    <SettingsSection
      heading={t("feed_tag_file.heading")}
      headingControlId="feed-tag-transfer"
      note={hasItems ? t("feed_tag_file.note") : undefined}
      surface="flat"
      contentClassName={hasItems ? "flex flex-col gap-3 pt-1" : "pt-1"}
    >
      {!accounts.data ? (
        <p role="status" className="text-sm text-foreground-soft">
          {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
        </p>
      ) : hasItems ? (
        <ManualFeedTagTransferPicker items={items} />
      ) : (
        <p role="status" className="text-sm text-foreground-soft">
          {t("labels.no_account")}
        </p>
      )}
    </SettingsSection>
  );
}

function ManualFeedTagTransferPicker({ items }: { items: readonly AccountDto[] }) {
  const initialAccountId = useUiStore((state) => state.settingsSyncAccountId);
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id);
  const current = items.find(({ id }) => id === accountId) ?? items[0];
  if (!current) return null;

  return (
    <ManualFeedTagTransferAccount key={current.id} account={current} accounts={items} onAccountChange={setAccountId} />
  );
}

function ManualFeedTagTransferAccount({
  account,
  accounts,
  onAccountChange,
}: {
  account: AccountDto;
  accounts: readonly AccountDto[];
  onAccountChange: (accountId: string) => void;
}) {
  const { t } = useTranslation("settings");
  const syncProgress = useUiStore((state) => state.syncProgress);
  const accountSetupSession = useUiStore((state) => state.accountSetupSession);
  const isSyncing =
    syncProgress.active && (syncProgress.kind !== "manual_account" || syncProgress.activeAccountIds.has(account.id));
  const setupState = accountSetupSession?.state;
  const isSetupActive =
    (setupState === "syncing" || setupState === "failed") && accountSetupSession?.accountId === account.id;
  const transfer = useFeedTagTransfer(account.id, isSyncing || isSetupActive);
  const accountPicker =
    accounts.length === 1 ? (
      <p className="text-sm text-foreground-soft">
        {t("sync.manual_account")} <strong className="font-medium text-foreground">{account.name}</strong>
      </p>
    ) : (
      <LabeledSelectRow
        label={t("sync.manual_account")}
        name="sync-manual-account"
        settingsControlId="sync-manual-account"
        value={account.id}
        options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
        onChange={onAccountChange}
        disabled={!!transfer.pending}
      />
    );

  return <FeedTagTransferContent {...transfer} accountPicker={accountPicker} />;
}
