import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";
import { SyncFolderLocation } from "@/components/settings/shared/sync-folder-location";
import { SyncStatusSummary } from "@/components/settings/shared/sync-status-summary";
import {
  Input,
  LabeledControlRow,
  LabeledSelectRow,
  LabeledSwitchRow,
  SettingsInfoPopover,
  SurfaceCard,
} from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { useUiStore } from "@/stores/ui-store";
import { type LocalAccountSyncResult, useLocalAccountSync } from "./hooks/use-local-account-sync";

function LocalSyncSectionFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      heading={t("sync.local_heading")}
      headingAccessory={
        <SettingsInfoPopover
          title={t("account.local_sync_heading")}
          content={t("account.local_sync_description")}
          ariaLabel={t("account.local_sync_info_aria_label")}
        />
      }
      surface="flat"
      className={SETTINGS_SECTION_PADDING_CLASS}
    >
      <div className="min-w-0 space-y-4">
        <p className="text-sm leading-[1.5] text-foreground-soft">{t("sync.local_description")}</p>
        {children}
      </div>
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
      {accountPicker}
      <LocalAccountSyncBody accountId={account.id} controls={controls} disabled={isSyncing || isSetupActive} />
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

function LocalSyncSavedFolder({
  accountId,
  controls,
  disabled,
}: {
  accountId: string;
  controls: LocalAccountSyncResult;
  disabled: boolean;
}) {
  const { t } = useTranslation("settings");
  const savedFolderDisplay = controls.savedLocalSyncFolderPath ?? controls.savedLocalSyncFolderName;
  if (!savedFolderDisplay) {
    return (
      <LabeledControlRow label={t("sync.folder_location")}>
        <span className="text-sm text-foreground-soft">{t("sync.folder_unset")}</span>
      </LabeledControlRow>
    );
  }
  return (
    <SyncFolderLocation
      key={savedFolderDisplay}
      accountId={accountId}
      folderName={controls.savedLocalSyncFolderName}
      folderPath={controls.savedLocalSyncFolderPath}
      disabled={disabled}
    />
  );
}

function LocalSyncStatusRows({
  controls,
  state,
}: {
  controls: LocalAccountSyncResult;
  state: LocalSyncSummaryState | null;
}) {
  const { t } = useTranslation("settings");
  if (!state) return null;
  return (
    <>
      <LabeledControlRow label={t("tag_sync.status_label")}>
        <span
          role="status"
          className={state === "attention" ? "text-sm text-state-danger-foreground" : "text-sm text-foreground-soft"}
        >
          {t(`tag_sync.summary_${state}`)}
        </span>
      </LabeledControlRow>
      {controls.localSyncStatus ? (
        <SyncStatusSummary
          lastSyncAt={controls.localSyncStatus.lastSyncAt}
          outboxCount={controls.localSyncStatus.outboxCount}
        />
      ) : null}
    </>
  );
}

function LocalSyncFolderInput({
  controls,
  disabled,
  saveDisabled,
}: {
  controls: LocalAccountSyncResult;
  disabled: boolean;
  saveDisabled: boolean;
}) {
  const { t } = useTranslation("settings");
  return (
    <div className="space-y-2">
      <label className="flex flex-col gap-1 text-sm font-medium text-foreground">
        {t("account.local_sync_folder")}
        <Input
          value={controls.localSyncFolderPath}
          placeholder={t("account.local_sync_folder_placeholder")}
          disabled={disabled}
          onChange={(event) => controls.setLocalSyncFolderPath(event.currentTarget.value)}
        />
      </label>
      <SettingsLoadingActionButton
        size="standalone"
        onClick={controls.handleSaveLocalSyncFolder}
        loading={controls.savingLocalSyncSettings}
        loadingLabel={t("account.local_sync_saving")}
        disabled={saveDisabled}
      >
        {t("account.local_sync_save")}
      </SettingsLoadingActionButton>
    </div>
  );
}

function LocalSyncOperations({
  controls,
  disabled,
  hasUnsavedFolderPath,
}: {
  controls: LocalAccountSyncResult;
  disabled: boolean;
  hasUnsavedFolderPath: boolean;
}) {
  const { t } = useTranslation("settings");
  return (
    <div className="space-y-3 border-t border-border pt-4">
      <h4 className="font-sans text-(length:--font-size-sm) leading-[1.35] font-semibold text-foreground">
        {t("account.local_sync_operations")}
      </h4>
      {hasUnsavedFolderPath ? (
        <p role="status" className="text-sm text-foreground-soft">
          {t("account.local_sync_save_first")}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <SettingsLoadingActionButton
          size="standalone"
          onClick={controls.handleExportLocalSyncOperations}
          loading={controls.exportingLocalSyncOperations}
          loadingLabel={t("account.local_sync_exporting")}
          disabled={disabled}
        >
          {t("account.local_sync_export")}
        </SettingsLoadingActionButton>
        <SettingsLoadingActionButton
          size="standalone"
          onClick={controls.handleImportLocalSyncOperations}
          loading={controls.importingLocalSyncOperations}
          loadingLabel={t("account.local_sync_importing")}
          disabled={disabled}
        >
          {t("account.local_sync_import")}
        </SettingsLoadingActionButton>
      </div>
    </div>
  );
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
  const savedFolderPath = controls.savedLocalSyncFolderPath ?? "";
  const hasUnsavedFolderPath =
    controls.localSyncLoadState === "ready" && controls.localSyncFolderPath !== savedFolderPath;
  const saveDisabled = localSyncDisabled || !folderReady;
  const manualDisabled = localSyncDisabled || !folderReady || hasUnsavedFolderPath;
  const localSyncState = localSyncSummaryState({
    loadState: controls.localSyncLoadState,
    errorMessage: controls.localSyncErrorMessage,
    savedFolderName: controls.savedLocalSyncFolderName,
    disabled,
    busy,
    enabled: controls.localSyncEnabled,
  });

  return (
    <div className="flex flex-col gap-4">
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
      {controls.localSyncLoadState === "error" ? (
        <LocalSyncStatusRows controls={controls} state={localSyncState} />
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
              disabled={localSyncDisabled || hasUnsavedFolderPath}
            />
          </div>
          <LocalSyncSavedFolder accountId={accountId} controls={controls} disabled={localSyncDisabled} />
          <LocalSyncStatusRows controls={controls} state={localSyncState} />
          <LocalSyncFolderInput controls={controls} disabled={localSyncDisabled} saveDisabled={saveDisabled} />
          <LocalSyncOperations
            controls={controls}
            disabled={manualDisabled}
            hasUnsavedFolderPath={hasUnsavedFolderPath}
          />
        </>
      ) : null}
    </div>
  );
}
