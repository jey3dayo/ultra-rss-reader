import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { type ChangeEvent, type RefObject, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { FeedTagTransferContent } from "@/components/settings/account-detail/feed-tag-transfer-view";
import { useAccountOpmlTransfer } from "@/components/settings/hooks/account-detail/use-account-opml-transfer";
import { useFeedTagTransfer } from "@/components/settings/hooks/account-detail/use-feed-tag-transfer";
import { useCredentialStorageSetting } from "@/components/settings/hooks/use-credential-storage-setting";
import { useDataSettingsController } from "@/components/settings/hooks/use-data-settings-controller";
import { useOpenLogDir } from "@/components/settings/hooks/use-open-log-dir";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { useSettingsProfileController } from "@/components/settings/hooks/use-settings-profile-controller";
import { LocalAccountSyncSection } from "@/components/settings/local-account-sync-section";
import { MigrationBundleExport } from "@/components/settings/migration-bundle-export";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import {
  SETTINGS_INFO_SURFACE_CLASS,
  SETTINGS_SECTION_PADDING_CLASS,
} from "@/components/settings/shared/settings-surface";
import { SyncDetails } from "@/components/settings/shared/sync-details";
import { FOCUSABLE_HEADING_CLASS_NAME, PHRASE_AWARE_TEXT_CLASS_NAME } from "@/constants";
import {
  ConfirmDialogView,
  LabeledControlRow,
  LabeledSelectRow,
  SettingsInfoPopover,
  SurfaceCard,
} from "@/design-system";
import { useAccounts } from "@/hooks/use-accounts";
import { resolveCredentialStoreKind } from "@/lib/account/credential-failure";
import { isValidRequiredHttpServerUrl } from "@/lib/account/server-url";
import type { OptionWithLabel } from "@/lib/ui/options";
import { usePlatformStore } from "@/stores/platform-store";
import { isAccountSyncRunning, useUiStore } from "@/stores/ui-store";

type SyncSettingsProps = {
  focusCredentialStorage?: boolean;
  onCredentialStorageFocused?: () => void;
};

type DataSettingsController = ReturnType<typeof useDataSettingsController>;
type SettingsProfileController = ReturnType<typeof useSettingsProfileController>;
type CredentialStorageController = ReturnType<typeof useCredentialStorageSetting>;

const ACTION_ROW_CLASS_NAME = "lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 [&>div:last-child]:lg:justify-end";
const TRANSFER_ROW_HEADING_CLASS_NAME =
  "mb-2 font-sans text-(length:--font-size-sm) leading-[1.35] font-semibold text-foreground";
const recommendedStoreCopyKeys = {
  keychain: { name: "account.credential_store_name.keychain", option: "data.credential_storage_keychain" },
  credential_manager: {
    name: "account.credential_store_name.credential_manager",
    option: "data.credential_storage_credential_manager",
  },
  os_store: { name: "account.credential_store_name.os_store", option: "data.credential_storage_os_store" },
  local_file: { name: "account.credential_store_name.os_store", option: "data.credential_storage_os_store" },
} as const;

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
  const showToast = useUiStore((s) => s.showToast);
  const setSettingsLoading = useUiStore((s) => s.setSettingsLoading);
  const controller = useDataSettingsController({ t, showToast, setSettingsLoading });
  const credentialStorage = useCredentialStorageSetting({ t, showToast });
  const profile = useSettingsProfileController({ t, showToast, setSettingsLoading });
  const credentialStorageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusCredentialStorage) return;
    const details = credentialStorageRef.current?.closest("details");
    if (details) details.open = true;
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
    <SettingsContentLayout
      title={t("sync.heading")}
      subtitle={t("sync.subtitle")}
      titleLayout="stacked-left"
      maxWidthClassName="max-w-[820px]"
      alignTitleToCardContent="compact"
      outerTestId="sync-settings-root"
    >
      <div className="grid gap-4">
        <FolderSyncSection />
        <LocalAccountSyncSection />
        <BackupSection controller={controller} />
        <MigrationSection profile={profile} />
        <OtherSettingsSection
          controller={controller}
          credentialStorage={credentialStorage}
          credentialStorageRef={credentialStorageRef}
        />
      </div>
    </SettingsContentLayout>
  );
}

function FolderSyncSection() {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      heading={t("sync.folder_sync_heading")}
      headingControlId="sync-folder"
      headingAccessory={
        <SettingsInfoPopover
          title={t("sync.folder_sync_heading")}
          content={t("tag_sync.folder_sync_info_description")}
          ariaLabel={t("tag_sync.folder_sync_info_aria_label")}
        />
      }
      surface="flat"
      className={SETTINGS_SECTION_PADDING_CLASS}
    >
      <FolderSyncAccountSettings />
    </SettingsSection>
  );
}

function FolderSyncAccountSettings() {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const initialAccountId = useUiStore((state) => state.settingsSyncAccountId);
  const items = accounts.data?.filter(({ kind }) => kind === "FreshRss") ?? [];
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id);
  const selectedId = accountId ?? items.find(({ id }) => id === initialAccountId)?.id ?? items[0]?.id;
  const current = items.find(({ id }) => id === selectedId) ?? items[0];

  if (!accounts.data) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
      </p>
    );
  }
  if (!current) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("sync.freshrss_required")}
      </p>
    );
  }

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
      <p className="text-sm text-foreground-soft">{t("sync.synced_data_feed_tags_description")}</p>
      <AccountFeedTagSync key={current.id} account={current} />
    </div>
  );
}

function AccountFeedTagSync({ account }: { account: AccountDto }) {
  const { t } = useTranslation("settings");
  const serverUrl = account.server_url?.trim() ?? "";
  if (!serverUrl) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("tag_sync.server_url_required")}
      </p>
    );
  }
  if (!isValidRequiredHttpServerUrl(serverUrl)) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("tag_sync.server_url_invalid")}
      </p>
    );
  }

  return <FeedTagSyncSection accountId={account.id} />;
}

function BackupSection({ controller }: { controller: DataSettingsController }) {
  const { t } = useTranslation("settings");
  const backupUnavailable = controller.backingUp || controller.vacuuming;
  return (
    <SettingsSection heading={t("data.backup")} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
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
            loadingDelayMs={200}
            loadingLabel={t("data.backing_up")}
            onClick={() => void controller.handleBackupDatabase()}
          >
            {t("data.backup_action")}
          </SettingsLoadingActionButton>
        )}
      </LabeledControlRow>
      <SettingsErrorAlert message={controller.actionFailures?.backup} />
    </SettingsSection>
  );
}

function MigrationSection({ profile }: { profile: SettingsProfileController }) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const accounts = useAccounts();
  const items = accounts.data?.filter(({ kind }) => kind === "Local" || kind === "FreshRss") ?? [];
  const hasItems = items.length > 0;
  const firstRunIntent = useUiStore((state) => state.settingsFirstRunIntent);
  const focusOpmlAccountId = firstRunIntent?.phase === "focus-opml" ? firstRunIntent.accountId : null;

  return (
    <SettingsSection heading={t("data.migration")} surface="flat" className={SETTINGS_SECTION_PADDING_CLASS}>
      <MigrationBundleExport />
      <SyncDetails label={t("data.individual_formats")}>
        <SettingsProfileRow profile={profile} />
        <div className="mt-4 border-t border-border pt-4">
          <h3
            data-settings-control="opml-transfer"
            tabIndex={-1}
            className={cn(TRANSFER_ROW_HEADING_CLASS_NAME, FOCUSABLE_HEADING_CLASS_NAME)}
          >
            {t("data.opml_target")}
          </h3>
          <p className="mb-4 text-sm leading-[1.5] text-foreground-soft">{t("data.opml_row_description")}</p>
          {!accounts.data ? (
            <p role="status" className="text-sm text-foreground-soft">
              {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
            </p>
          ) : hasItems ? (
            <OpmlTransferPicker items={items} focusAccountId={focusOpmlAccountId} />
          ) : (
            <p role="status" className="text-sm text-foreground-soft">
              {t("data.opml_no_account")}
            </p>
          )}
        </div>

        <div className="mt-4 border-t border-border pt-4">
          <div className="flex items-center gap-1.5">
            <h3
              data-settings-control="feed-tag-transfer"
              tabIndex={-1}
              className={cn(TRANSFER_ROW_HEADING_CLASS_NAME, "mb-0", FOCUSABLE_HEADING_CLASS_NAME)}
            >
              {t("data.feed_tag_transfer_target")}
            </h3>
            <SettingsInfoPopover
              title={t("data.feed_tag_transfer_target")}
              content={t("feed_tag_file.note")}
              ariaLabel={t("feed_tag_file.info_aria_label")}
            />
          </div>
          <p className="mb-4 text-sm leading-[1.5] text-foreground-soft">{t("feed_tag_file.summary")}</p>
          {!accounts.data ? (
            <p role="status" className="text-sm text-foreground-soft">
              {accounts.isPending ? tc("loading") : t("labels.accounts_failed")}
            </p>
          ) : hasItems ? (
            <ManualFeedTagTransferPicker items={items} />
          ) : (
            <p role="status" className="text-sm text-foreground-soft">
              {t("data.feed_tag_transfer_no_account")}
            </p>
          )}
        </div>
      </SyncDetails>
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
      <div className="grid grid-cols-1 gap-y-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-x-6">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-1.5">
            <h3
              data-settings-control="settings-profile"
              tabIndex={-1}
              className={cn(TRANSFER_ROW_HEADING_CLASS_NAME, "mb-0", FOCUSABLE_HEADING_CLASS_NAME)}
            >
              {t("data.settings_profile")}
            </h3>
            <SettingsInfoPopover
              title={t("data.settings_profile")}
              content={t("data.settings_profile_description")}
              ariaLabel={t("data.settings_profile_info_aria_label")}
            />
          </div>
          <p className={cn(PHRASE_AWARE_TEXT_CLASS_NAME, "text-sm leading-[1.5] text-foreground-soft")}>
            {t("data.settings_profile_transfer_description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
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
      </div>
      <SettingsErrorAlert message={profile.actionFailures.exportProfile} />
      <SettingsErrorAlert message={profile.actionFailures.importProfile} />
    </>
  );
}

function OpmlTransferPicker({
  items,
  focusAccountId,
}: {
  items: readonly AccountDto[];
  focusAccountId: string | null;
}) {
  const initialAccountId = useUiStore((state) => state.settingsSyncAccountId);
  const preferredId = focusAccountId ?? initialAccountId;
  const [accountId, setAccountId] = useState(() => items.find(({ id }) => id === preferredId)?.id ?? items[0]?.id);
  const current = items.find(({ id }) => id === accountId) ?? items[0];
  if (!current) return null;

  return (
    <OpmlTransferRow
      key={current.id}
      account={current}
      accounts={items}
      onAccountChange={setAccountId}
      focusImport={focusAccountId === current.id}
    />
  );
}

function OpmlTransferRow({
  account,
  accounts,
  onAccountChange,
  focusImport,
}: {
  account: AccountDto;
  accounts: readonly AccountDto[];
  onAccountChange: (accountId: string) => void;
  focusImport: boolean;
}) {
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const transfer = useAccountOpmlTransfer({ account, queryClient, t });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importButtonRef = useRef<HTMLButtonElement | null>(null);
  const unavailable = transfer.importingOpml || transfer.exportingOpml;

  useEffect(() => {
    if (!focusImport || unavailable) return;
    const button = importButtonRef.current;
    if (!button) return;
    const details = button.closest("details");
    if (details) details.open = true;
    button.scrollIntoView?.({ block: "center" });
    button.focus();
    const ui = useUiStore.getState();
    if (ui.settingsFirstRunIntent?.phase === "focus-opml" && ui.settingsFirstRunIntent.accountId === account.id) {
      useUiStore.setState({ settingsFirstRunIntent: null });
    }
  }, [focusImport, unavailable, account.id]);

  const accountPicker =
    accounts.length === 1 ? (
      <p className="text-sm text-foreground-soft">
        {t("data.opml_account")} <strong className="font-medium text-foreground">{account.name}</strong>
      </p>
    ) : (
      <LabeledSelectRow
        label={t("data.opml_account")}
        name="sync-opml-account"
        settingsControlId="sync-opml-account"
        value={account.id}
        options={accounts.map(({ id, name }) => ({ value: id, label: name }))}
        onChange={onAccountChange}
        disabled={unavailable}
      />
    );

  const handleImportClick = () => {
    if (unavailable) return;
    fileInputRef.current?.click();
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (file && !unavailable) {
      void transfer.handleImportOpml(file);
    }
  };

  return (
    <div className="space-y-4">
      {accountPicker}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:justify-end">
        <input
          ref={fileInputRef}
          data-testid="opml-import-input"
          type="file"
          accept=".opml,.xml"
          className="sr-only"
          tabIndex={-1}
          aria-label={t("account.import_opml")}
          disabled={unavailable}
          onChange={handleImportFileChange}
        />
        <SettingsLoadingActionButton
          size="standalone"
          disabled={unavailable}
          loading={transfer.exportingOpml}
          loadingLabel={t("account.exporting_opml")}
          onClick={() => void transfer.handleExportOpml()}
        >
          {transfer.exportingOpml ? t("account.exporting_opml") : t("account.export_opml")}
        </SettingsLoadingActionButton>
        <SettingsLoadingActionButton
          ref={importButtonRef}
          size="standalone"
          disabled={unavailable}
          loading={transfer.importingOpml}
          loadingLabel={t("account.importing_opml")}
          onClick={handleImportClick}
        >
          {transfer.importingOpml ? t("account.importing_opml") : t("account.import_opml")}
        </SettingsLoadingActionButton>
      </div>
      <SettingsErrorAlert message={transfer.errorMessage} />
      {transfer.importSummary ? (
        <p role="status" className="text-sm text-foreground-soft">
          {transfer.importSummary}
        </p>
      ) : null}
    </div>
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
  const isSyncing = isAccountSyncRunning(syncProgress, account.id);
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

  return (
    <div className="space-y-4">
      <FeedTagTransferContent {...transfer} accountPicker={accountPicker} actionsClassName="lg:justify-end" />
    </div>
  );
}

function OtherSettingsSection({
  controller,
  credentialStorage,
  credentialStorageRef,
}: {
  controller: DataSettingsController;
  credentialStorage: CredentialStorageController;
  credentialStorageRef: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation("settings");
  const showToast = useUiStore((s) => s.showToast);
  const setSettingsLoading = useUiStore((s) => s.setSettingsLoading);
  const { openingLogDir, openLogDirError, handleOpenLogDir } = useOpenLogDir({ t, showToast, setSettingsLoading });
  const databaseSizeDisplayValue =
    controller.databaseSizeStatus === "ready"
      ? controller.databaseSizeValue
      : controller.databaseSizeStatus === "loading"
        ? t("data.database_size_loading")
        : t("data.database_size_error");
  const vacuumUnavailable = controller.databaseSizeStatus !== "ready";
  const vacuumDescriptionText =
    controller.databaseSizeStatus === "error" ? t("data.vacuum_size_unavailable") : t("data.vacuum_summary");
  const vacuumActionUnavailable = controller.backingUp || controller.vacuuming || vacuumUnavailable;
  const logActionLabel = openingLogDir ? t("history_and_logs.opening_log_dir") : t("history_and_logs.open_log_dir");

  return (
    <section aria-label={t("data.other")} className={cn(SETTINGS_INFO_SURFACE_CLASS, SETTINGS_SECTION_PADDING_CLASS)}>
      <SyncDetails
        label={t("data.other")}
        reveal={Boolean(
          credentialStorage.errorMessage ||
            credentialStorage.loadErrorMessage ||
            credentialStorage.cleanupNotice ||
            controller.actionFailures?.vacuum ||
            openLogDirError,
        )}
      >
        <div ref={credentialStorageRef}>
          <CredentialStorageRow credentialStorage={credentialStorage} />
        </div>
        <LabeledControlRow
          label={t("data.optimize_row")}
          description={vacuumDescriptionText}
          labelAccessory={
            <SettingsInfoPopover
              title={t("data.optimize_row")}
              content={t("data.vacuum_description")}
              ariaLabel={t("data.vacuum_info_aria_label")}
            />
          }
          className={ACTION_ROW_CLASS_NAME}
        >
          {({ descriptionId }) => (
            <div className="flex flex-wrap items-center gap-3 lg:justify-end">
              <span
                className="text-sm text-foreground-soft"
                data-database-size-status={controller.databaseSizeStatus}
                role="status"
                aria-live="polite"
              >
                {databaseSizeDisplayValue}
              </span>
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
            </div>
          )}
        </LabeledControlRow>
        <SettingsErrorAlert message={controller.actionFailures?.vacuum} />
        <LabeledControlRow
          label={t("history_and_logs.logs")}
          description={t("history_and_logs.open_log_dir_description")}
          className={ACTION_ROW_CLASS_NAME}
        >
          <SettingsLoadingActionButton
            size="standalone"
            disabled={openingLogDir}
            loading={openingLogDir}
            loadingLabel={logActionLabel}
            onClick={() => void handleOpenLogDir()}
          >
            {logActionLabel}
          </SettingsLoadingActionButton>
        </LabeledControlRow>
        {openLogDirError ? (
          <p role="alert" className="mt-2.5 text-sm leading-[1.5] text-state-danger-foreground">
            {openLogDirError}
          </p>
        ) : null}
      </SyncDetails>
    </section>
  );
}

function CredentialStorageRow({ credentialStorage }: { credentialStorage: CredentialStorageController }) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const platformKind = usePlatformStore((s) => s.platform.kind);
  const recommendedStoreKind = resolveCredentialStoreKind({
    platform: platformKind,
    storage: "os_keychain",
    usesDevFileCredentials: false,
  });
  const recommendedStoreCopy = recommendedStoreCopyKeys[recommendedStoreKind];
  const recommendedStore = t(recommendedStoreCopy.name);
  const {
    loaded,
    storage,
    configurable,
    loadErrorMessage,
    saving,
    errorMessage,
    cleanupNotice,
    pendingStorage,
    handleChange,
    confirmPendingChange,
    cancelPendingChange,
  } = credentialStorage;
  if (loadErrorMessage) {
    return (
      <div className="border-b border-border/60 pb-4">
        <SettingsErrorCard message={loadErrorMessage} />
      </div>
    );
  }
  if (!loaded || storage === null) {
    return null;
  }
  if (!configurable) {
    return (
      <div className="border-b border-border/60 pb-4">
        <SurfaceCard variant="info" tone="warning" padding="compact">
          <p className={cn("text-sm leading-[1.5]", PHRASE_AWARE_TEXT_CLASS_NAME)}>
            {t("data.credential_storage_dev_file")}
          </p>
        </SurfaceCard>
      </div>
    );
  }
  const options: OptionWithLabel[] = [
    { value: "os_keychain", label: t(recommendedStoreCopy.option) },
    { value: "local_file", label: t("data.credential_storage_local_file") },
  ];

  return (
    <>
      <div className="space-y-3 border-b border-border/60 pb-4">
        <LabeledSelectRow
          label={t("data.credential_storage_label")}
          description={t("data.credential_storage_description")}
          labelAccessory={
            <SettingsInfoPopover
              title={t("data.credential_storage_label")}
              content={t("data.credential_storage_info_description", { store: recommendedStore })}
              ariaLabel={t("data.credential_storage_info_aria_label")}
            />
          }
          name="credential_storage"
          value={storage}
          options={options}
          onChange={(next) => void handleChange(next)}
          disabled={saving}
          rowClassName="border-b-0 py-0"
          triggerClassName="sm:min-w-[220px]"
        />
        {storage === "local_file" ? (
          <SurfaceCard variant="info" tone="warning" padding="compact">
            <p className={cn("text-sm leading-[1.5]", PHRASE_AWARE_TEXT_CLASS_NAME)}>
              {t("data.credential_storage_local_file_warning")}
            </p>
          </SurfaceCard>
        ) : null}
        {errorMessage ? <SettingsErrorCard message={errorMessage} /> : null}
        {cleanupNotice ? (
          <SurfaceCard variant="info" tone="warning" padding="compact" role="status">
            <p className="text-sm leading-[1.5]">{cleanupNotice}</p>
          </SurfaceCard>
        ) : null}
      </div>
      <ConfirmDialogView
        open={pendingStorage === "local_file"}
        title={t("data.credential_storage_local_file_confirm_title")}
        message={t("data.credential_storage_local_file_confirm_message")}
        actionLabel={t("data.credential_storage_local_file_confirm_action")}
        cancelLabel={tc("cancel")}
        variant="warning"
        confirmDisabled={saving}
        cancelDisabled={saving}
        onOpenChange={(open) => {
          if (!open) cancelPendingChange();
        }}
        onConfirm={() => void confirmPendingChange()}
        onCancel={cancelPendingChange}
      />
    </>
  );
}
