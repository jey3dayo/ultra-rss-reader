import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { FeedTagSyncDisclosureContext } from "@/components/settings/account-detail/feed-tag-sync-disclosure-context";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { FeedTagTransferContent } from "@/components/settings/account-detail/feed-tag-transfer-view";
import { CredentialStorageSectionView } from "@/components/settings/credential-storage-section-view";
import { useFeedTagTransfer } from "@/components/settings/hooks/account-detail/use-feed-tag-transfer";
import { useCredentialStorageSetting } from "@/components/settings/hooks/use-credential-storage-setting";
import { useDataSettingsController } from "@/components/settings/hooks/use-data-settings-controller";
import { useOpenLogDir } from "@/components/settings/hooks/use-open-log-dir";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { useSettingsProfileController } from "@/components/settings/hooks/use-settings-profile-controller";
import { LocalAccountSyncSection } from "@/components/settings/local-account-sync-section";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SETTINGS_SECTION_PADDING_CLASS } from "@/components/settings/shared/settings-surface";
import { LabeledControlRow, LabeledSelectRow, SettingsInfoPopover, SurfaceCard } from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import { useUiStore } from "@/stores/ui-store";

type SyncSettingsProps = {
  focusCredentialStorage?: boolean;
  onCredentialStorageFocused?: () => void;
};

type DataSettingsController = ReturnType<typeof useDataSettingsController>;
type SettingsProfileController = ReturnType<typeof useSettingsProfileController>;

const ACTION_ROW_CLASS_NAME = "lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 [&>div:last-child]:lg:justify-end";

function SettingsErrorAlert({ message }: { message?: string | null }) {
  if (!message) {
    return null;
  }

  return (
    <SurfaceCard variant="info" tone="danger" padding="compact" role="alert" className="mt-2.5">
      <p className="text-sm leading-[1.5]">{message}</p>
    </SurfaceCard>
  );
}

export function SyncSettings({ focusCredentialStorage = false, onCredentialStorageFocused }: SyncSettingsProps = {}) {
  const { t } = useTranslation("settings");

  return (
    <SettingsContentLayout
      title={t("sync.heading")}
      subtitle={t("sync.subtitle")}
      titleLayout="stacked-left"
      outerTestId="sync-settings-root"
    >
      <div className="grid max-w-[820px] gap-3.5">
        <SyncAccountSettings />
        <LocalAccountSyncSection />
        <BackupAndDataSections
          focusCredentialStorage={focusCredentialStorage}
          onCredentialStorageFocused={onCredentialStorageFocused}
        />
      </div>
    </SettingsContentLayout>
  );
}

function SyncSection({ children }: { children: ReactNode }) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection heading={t("sync.sync_heading")} headingControlId="sync-folder" surface="flat">
      {children}
    </SettingsSection>
  );
}

function SyncAccountSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const initialAccountId = useUiStore((state) => state.settingsSyncAccountId);
  const items = accounts.data?.filter(({ kind }) => kind === "FreshRss") ?? [];
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id);
  const selectedId = accountId ?? items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id;
  const current = items.find(({ id }) => id === selectedId) ?? items[0];

  return (
    <SyncSection>
      {!accounts.data ? (
        <p role="status" className="text-sm text-foreground-soft">
          {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
        </p>
      ) : current ? (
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
      ) : (
        <p role="status" className="text-sm text-foreground-soft">
          {t("sync.freshrss_required")}
        </p>
      )}
    </SyncSection>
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

function BackupAndDataSections({
  focusCredentialStorage,
  onCredentialStorageFocused,
}: {
  focusCredentialStorage: boolean;
  onCredentialStorageFocused?: () => void;
}) {
  const { t } = useTranslation("settings");
  const showToast = useUiStore((s) => s.showToast);
  const setSettingsLoading = useUiStore((s) => s.setSettingsLoading);
  const controller = useDataSettingsController({ t, showToast, setSettingsLoading });
  const credentialStorage = useCredentialStorageSetting({ t, showToast });
  const profile = useSettingsProfileController({ t, showToast, setSettingsLoading });
  const { openingLogDir, openLogDirError, handleOpenLogDir } = useOpenLogDir({ t, showToast, setSettingsLoading });
  const credentialStorageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusCredentialStorage) return;
    if (credentialStorage.loadErrorMessage || (credentialStorage.loaded && !credentialStorage.configurable)) {
      onCredentialStorageFocused?.();
      return;
    }
    if (!credentialStorage.loaded) return;
    const control = credentialStorageRef.current?.querySelector<HTMLButtonElement>('[role="combobox"]');
    if (!control) return;
    control.scrollIntoView({ block: "center" });
    control.focus();
    onCredentialStorageFocused?.();
  }, [
    focusCredentialStorage,
    credentialStorage.loaded,
    credentialStorage.configurable,
    credentialStorage.loadErrorMessage,
    onCredentialStorageFocused,
  ]);

  const dataActionPending = controller.vacuuming || controller.backingUp || credentialStorage.saving;
  useRegisterSettingsDirtyState({
    owner: "data",
    dirty: false,
    pending: dataActionPending,
    blockingReason: dataActionPending ? "data-action-pending" : null,
  });

  return (
    <>
      <BackupRestoreSection controller={controller} profile={profile} />
      <div ref={credentialStorageRef}>
        <CredentialStorageSectionView
          heading={t("data.credential_storage_heading")}
          label={t("data.credential_storage_label")}
          description={t("data.credential_storage_description")}
          osKeychainLabel={t("data.credential_storage_os_keychain")}
          localFileLabel={t("data.credential_storage_local_file")}
          devFileNotice={t("data.credential_storage_dev_file")}
          localFileWarning={t("data.credential_storage_local_file_warning")}
          storage={credentialStorage.storage}
          loaded={credentialStorage.loaded}
          loadErrorMessage={credentialStorage.loadErrorMessage}
          configurable={credentialStorage.configurable}
          saving={credentialStorage.saving}
          errorMessage={credentialStorage.errorMessage}
          cleanupNotice={credentialStorage.cleanupNotice}
          onStorageChange={(next) => void credentialStorage.handleChange(next)}
        />
      </div>
      <DatabaseSection controller={controller} />
      <LogDirectorySection
        openingLogDir={openingLogDir}
        openLogDirError={openLogDirError}
        onOpenLogDir={() => void handleOpenLogDir()}
      />
    </>
  );
}

function BackupRestoreSection({
  controller,
  profile,
}: {
  controller: DataSettingsController;
  profile: SettingsProfileController;
}) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const items = accounts.data?.filter(({ kind }) => kind === "Local" || kind === "FreshRss") ?? [];
  const hasItems = items.length > 0;
  const backupUnavailable = controller.backingUp || controller.vacuuming;

  return (
    <SettingsSection heading={t("data.safety")} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
      <LabeledControlRow
        label={t("data.backup_target_database")}
        description={t("data.backup_row_description")}
        labelAccessory={
          <SettingsInfoPopover
            title={t("data.backup_action")}
            content={t("data.backup_description")}
            ariaLabel={t("data.backup_info_aria_label")}
          />
        }
        className={ACTION_ROW_CLASS_NAME}
      >
        {({ descriptionId }) => (
          <SettingsLoadingActionButton
            aria-describedby={descriptionId}
            size="standalone"
            disabled={backupUnavailable}
            loading={controller.backingUp}
            loadingLabel={t("data.backing_up")}
            onClick={() => void controller.handleBackupDatabase()}
          >
            {controller.backingUp ? t("data.backing_up") : t("data.backup_action")}
          </SettingsLoadingActionButton>
        )}
      </LabeledControlRow>
      <SettingsErrorAlert message={controller.actionFailures?.backup} />

      <div data-settings-control="settings-profile" tabIndex={-1} className="focus:outline-none">
        <SettingsProfileRow profile={profile} />
      </div>

      <div data-settings-control="feed-tag-transfer" tabIndex={-1} className="pt-3 focus:outline-none">
        <div className="mb-1.5 flex items-center gap-1.5">
          <h3 className="font-sans text-(length:--font-size-sm) leading-[1.35] font-semibold text-foreground">
            {t("data.feed_tag_transfer_target")}
          </h3>
        </div>
        <p className="mb-3 text-sm leading-[1.5] text-foreground-soft">{t("feed_tag_file.note")}</p>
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
      </div>
    </SettingsSection>
  );
}

function SettingsProfileRow({ profile }: { profile: SettingsProfileController }) {
  const { t } = useTranslation("settings");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const unavailable = profile.exporting || profile.importing;

  const handleImportClick = () => {
    if (unavailable) return;
    fileInputRef.current?.click();
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (file && !unavailable) {
      void profile.handleImportSettingsProfileFile(file);
    }
  };

  return (
    <>
      <LabeledControlRow
        label={t("data.settings_profile")}
        description={t("data.settings_profile_transfer_description")}
        labelAccessory={
          <SettingsInfoPopover
            title={t("data.settings_profile")}
            content={t("data.settings_profile_description")}
            ariaLabel={t("data.settings_profile_info_aria_label")}
          />
        }
        className={ACTION_ROW_CLASS_NAME}
      >
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            aria-label={t("data.settings_profile_file_input")}
            disabled={unavailable}
            onChange={handleImportFileChange}
          />
          <SettingsLoadingActionButton
            size="standalone"
            disabled={unavailable}
            loading={profile.exporting}
            loadingLabel={t("data.settings_profile_exporting")}
            onClick={() => void profile.handleExportSettingsProfile()}
          >
            {profile.exporting ? t("data.settings_profile_exporting") : t("data.settings_profile_export")}
          </SettingsLoadingActionButton>
          <SettingsLoadingActionButton
            size="standalone"
            disabled={unavailable}
            loading={profile.importing}
            loadingLabel={t("data.settings_profile_importing")}
            onClick={handleImportClick}
          >
            {profile.importing ? t("data.settings_profile_importing") : t("data.settings_profile_import")}
          </SettingsLoadingActionButton>
        </div>
      </LabeledControlRow>
      <SettingsErrorAlert message={profile.actionFailures.exportProfile} />
      <SettingsErrorAlert message={profile.actionFailures.importProfile} />
    </>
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

function DatabaseSection({ controller }: { controller: DataSettingsController }) {
  const { t } = useTranslation("settings");
  const databaseSizeDisplayValue =
    controller.databaseSizeStatus === "ready"
      ? controller.databaseSizeValue
      : controller.databaseSizeStatus === "loading"
        ? t("data.database_size_loading")
        : t("data.database_size_error");
  const vacuumUnavailable = controller.databaseSizeStatus !== "ready";
  const vacuumDescriptionText =
    controller.databaseSizeStatus === "ready"
      ? t("data.vacuum_summary")
      : `${t("data.vacuum_summary")} ${databaseSizeDisplayValue}`;
  const vacuumActionUnavailable = controller.backingUp || controller.vacuuming || vacuumUnavailable;

  return (
    <SettingsSection heading={t("data.database")} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
      <LabeledControlRow label={t("data.database_size")} className="py-2.5">
        <span
          className="text-sm text-foreground-soft"
          data-database-size-status={controller.databaseSizeStatus}
          role="status"
          aria-live="polite"
        >
          {databaseSizeDisplayValue}
        </span>
      </LabeledControlRow>
      <LabeledControlRow
        label={t("data.vacuum")}
        description={vacuumDescriptionText}
        labelAccessory={
          <SettingsInfoPopover
            title={t("data.vacuum")}
            content={t("data.vacuum_description")}
            ariaLabel={t("data.vacuum_info_aria_label")}
          />
        }
        className={ACTION_ROW_CLASS_NAME}
      >
        {({ descriptionId }) => (
          <SettingsLoadingActionButton
            aria-describedby={descriptionId}
            size="standalone"
            disabled={vacuumActionUnavailable}
            loading={controller.vacuuming}
            loadingLabel={t("data.vacuuming")}
            onClick={() => void controller.handleVacuum()}
          >
            {controller.vacuuming ? t("data.vacuuming") : t("data.vacuum")}
          </SettingsLoadingActionButton>
        )}
      </LabeledControlRow>
      <SettingsErrorAlert message={controller.actionFailures?.vacuum} />
    </SettingsSection>
  );
}

function LogDirectorySection({
  openingLogDir,
  openLogDirError,
  onOpenLogDir,
}: {
  openingLogDir: boolean;
  openLogDirError: string | null;
  onOpenLogDir: () => void;
}) {
  const { t } = useTranslation("settings");
  const actionLabel = openingLogDir ? t("history_and_logs.opening_log_dir") : t("history_and_logs.open_log_dir");

  return (
    <SettingsSection heading={t("history_and_logs.logs")} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
      <LabeledControlRow
        label={t("history_and_logs.open_log_dir")}
        description={t("history_and_logs.open_log_dir_description")}
      >
        <SettingsLoadingActionButton
          size="standalone"
          disabled={openingLogDir}
          loading={openingLogDir}
          loadingLabel={actionLabel}
          onClick={onOpenLogDir}
        >
          {actionLabel}
        </SettingsLoadingActionButton>
      </LabeledControlRow>
      {openLogDirError ? (
        <p role="alert" className="mt-2.5 text-sm leading-[1.5] text-state-danger-foreground">
          {openLogDirError}
        </p>
      ) : null}
    </SettingsSection>
  );
}
