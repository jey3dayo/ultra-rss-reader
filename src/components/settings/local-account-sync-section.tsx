import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SyncFolderLocation } from "@/components/settings/shared/sync-folder-location";
import { SyncStatusSummary } from "@/components/settings/shared/sync-status-summary";
import { Input, LabeledSelectRow, LabeledSwitchRow, SettingsInfoPopover, SurfaceCard } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { useUiStore } from "@/stores/ui-store";
import { type LocalAccountSyncResult, useLocalAccountSync } from "./hooks/use-local-account-sync";

function LocalSyncSectionFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection heading={t("sync.local_heading")} note={t("sync.local_note")} surface="flat">
      {children}
    </SettingsSection>
  );
}

export function LocalAccountSyncSection() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();

  if (!accounts.data) {
    return (
      <LocalSyncSectionFrame>
        <p role="status" className="text-sm text-foreground-soft">
          {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
        </p>
      </LocalSyncSectionFrame>
    );
  }

  const items = accounts.data.filter(({ kind }) => kind === "Local");
  if (items.length === 0) return null;
  return <LocalAccountSyncPicker items={items} />;
}

function LocalAccountSyncPicker({ items }: { items: readonly AccountDto[] }) {
  const initialAccountId = useUiStore((state) => state.settingsSyncAccountId);
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id);
  const current = items.find(({ id }) => id === accountId) ?? items[0];
  if (!current) return null;

  return <LocalAccountSyncAccount key={current.id} account={current} accounts={items} onAccountChange={setAccountId} />;
}

function LocalAccountSyncAccount({
  account,
  accounts,
  onAccountChange,
}: {
  account: AccountDto;
  accounts: readonly AccountDto[];
  onAccountChange: (accountId: string) => void;
}) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const syncProgress = useUiStore((state) => state.syncProgress);
  const accountSetupSession = useUiStore((state) => state.accountSetupSession);
  const isSyncing =
    syncProgress.active && (syncProgress.kind !== "manual_account" || syncProgress.activeAccountIds.has(account.id));
  const setupState = accountSetupSession?.state;
  const isSetupActive =
    (setupState === "syncing" || setupState === "failed") && accountSetupSession?.accountId === account.id;
  const controls = useLocalAccountSync({ account, queryClient, t });
  const busy =
    controls.loadingLocalSyncSettings ||
    controls.savingLocalSyncSettings ||
    controls.exportingLocalSyncOperations ||
    controls.importingLocalSyncOperations;
  const accountPicker =
    accounts.length === 1 ? (
      <p className="text-sm text-foreground-soft">
        {t("labels.account")} <strong className="font-medium text-foreground">{account.name}</strong>
      </p>
    ) : (
      <LabeledSelectRow
        label={t("labels.account")}
        name="sync-local-account"
        settingsControlId="sync-local-account"
        value={account.id}
        options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
        onChange={onAccountChange}
        disabled={busy}
      />
    );

  return (
    <LocalSyncSectionFrame>
      <div className="min-w-0 space-y-4">
        {accountPicker}
        <LocalAccountSyncBody accountId={account.id} controls={controls} disabled={isSyncing || isSetupActive} />
      </div>
    </LocalSyncSectionFrame>
  );
}

type LocalSyncSummaryState = "attention" | "working" | "syncing" | "off" | "on" | "paused";

function localSyncSummaryState({
  loadState,
  errorMessage,
  savedFolderName,
  disabled,
  busy,
  enabled,
}: {
  loadState: LocalAccountSyncResult["localSyncLoadState"];
  errorMessage: string | null;
  savedFolderName: string | null;
  disabled: boolean;
  busy: boolean;
  enabled: boolean;
}): LocalSyncSummaryState | null {
  if (loadState === "loading") return null;
  if (loadState === "error" || errorMessage) return "attention";
  if (disabled) return "syncing";
  if (!savedFolderName) return "off";
  if (busy) return "working";
  return enabled ? "on" : "paused";
}

function LocalAccountSyncBody({
  accountId,
  controls,
  disabled,
}: {
  accountId: string;
  controls: LocalAccountSyncResult;
  disabled: boolean;
}) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const busy =
    controls.loadingLocalSyncSettings ||
    controls.savingLocalSyncSettings ||
    controls.exportingLocalSyncOperations ||
    controls.importingLocalSyncOperations;
  const localSyncDisabled = disabled || busy;
  const folderReady = controls.localSyncFolderPath.trim().length > 0;
  const actionDisabled = localSyncDisabled || !folderReady;
  const localSyncState = localSyncSummaryState({
    loadState: controls.localSyncLoadState,
    errorMessage: controls.localSyncErrorMessage,
    savedFolderName: controls.savedLocalSyncFolderName,
    disabled,
    busy,
    enabled: controls.localSyncEnabled,
  });

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="flex items-center gap-1">
            <h3 className="text-sm font-semibold text-foreground">{t("account.local_sync_heading")}</h3>
            <SettingsInfoPopover
              title={t("account.local_sync_heading")}
              content={t("account.local_sync_description")}
              ariaLabel={t("account.local_sync_info_aria_label")}
            />
          </div>
          {localSyncState ? (
            <span
              role="status"
              className={
                localSyncState === "attention" ? "text-xs text-state-danger-foreground" : "text-xs text-foreground-soft"
              }
            >
              {t(`tag_sync.summary_${localSyncState}`)}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-sm text-foreground-soft">{t("account.local_sync_summary")}</p>
      </div>
      {controls.localSyncErrorMessage ? (
        <SurfaceCard variant="info" tone="danger" padding="compact" role="alert">
          <p className="text-sm leading-[1.5]">{controls.localSyncErrorMessage}</p>
        </SurfaceCard>
      ) : null}
      {controls.localSyncLoadState === "loading" ? (
        <p role="status" className="text-sm text-foreground-soft">
          {tc("loading")}
        </p>
      ) : null}
      {controls.localSyncLoadState === "ready" ? (
        <>
          <div data-testid="local-sync-enabled-toggle">
            <LabeledSwitchRow
              label={t("account.local_sync_enabled_label")}
              description={t("account.local_sync_enabled_summary")}
              labelAccessory={
                <SettingsInfoPopover
                  title={t("account.local_sync_enabled_label")}
                  content={t("account.local_sync_enabled_description")}
                  ariaLabel={t("account.local_sync_enabled_info_aria_label")}
                />
              }
              checked={controls.localSyncEnabled}
              onChange={controls.handleToggleLocalSyncEnabled}
              disabled={localSyncDisabled}
            />
          </div>
          <SyncFolderLocation
            key={controls.savedLocalSyncFolderPath ?? controls.savedLocalSyncFolderName ?? "sync-folder"}
            accountId={accountId}
            folderName={controls.savedLocalSyncFolderName}
            folderPath={controls.savedLocalSyncFolderPath}
            disabled={localSyncDisabled}
          />
          {controls.localSyncStatus ? (
            <SyncStatusSummary
              lastSyncAt={controls.localSyncStatus.lastSyncAt}
              outboxCount={controls.localSyncStatus.outboxCount}
            />
          ) : null}
          <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
            {t("account.local_sync_folder")}
            <Input
              value={controls.localSyncFolderPath}
              placeholder={t("account.local_sync_folder_placeholder")}
              disabled={localSyncDisabled}
              onChange={(event) => controls.setLocalSyncFolderPath(event.currentTarget.value)}
            />
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <SettingsLoadingActionButton
              size="standalone"
              onClick={controls.handleSaveLocalSyncFolder}
              loading={controls.savingLocalSyncSettings}
              loadingLabel={t("account.local_sync_saving")}
              disabled={actionDisabled}
            >
              {t("account.local_sync_save")}
            </SettingsLoadingActionButton>
            <SettingsLoadingActionButton
              size="standalone"
              onClick={controls.handleExportLocalSyncOperations}
              loading={controls.exportingLocalSyncOperations}
              loadingLabel={t("account.local_sync_exporting")}
              disabled={actionDisabled}
            >
              {t("account.local_sync_export")}
            </SettingsLoadingActionButton>
            <SettingsLoadingActionButton
              size="standalone"
              onClick={controls.handleImportLocalSyncOperations}
              loading={controls.importingLocalSyncOperations}
              loadingLabel={t("account.local_sync_importing")}
              disabled={actionDisabled}
            >
              {t("account.local_sync_import")}
            </SettingsLoadingActionButton>
          </div>
        </>
      ) : null}
    </div>
  );
}
