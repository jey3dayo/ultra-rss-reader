import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto } from "@/api/tauri-commands";
import { refetchAccountSyncStatusWithErrorSurface } from "@/components/settings/account-detail/sync-status-refetch";
import { AccountDetailView } from "@/components/settings/account-detail-view";
import { ActionsSettings } from "@/components/settings/actions-settings";
import { AddAccountForm } from "@/components/settings/add-account-form";
import { AppearanceSettings } from "@/components/settings/appearance-settings";
import { DataSettings } from "@/components/settings/data-settings";
import { DebugSettings } from "@/components/settings/debug-settings";
import { FeedLabelsSettings } from "@/components/settings/feed-labels-settings";
import { GeneralSettings } from "@/components/settings/general-settings";
import { HistoryAndLogsSettings } from "@/components/settings/history-and-logs-settings";
import { useAccountDetailController } from "@/components/settings/hooks/account-detail/use-account-detail-controller";
import { useAccountDetailSyncStatusRows } from "@/components/settings/hooks/account-detail/use-account-detail-sync-status-rows";
import { useAccountDetailViewProps } from "@/components/settings/hooks/account-detail/use-account-detail-view-props";
import {
  canSaveDirtySettingsEntries,
  discardDirtySettingsEntries,
  saveDirtySettingsEntries,
} from "@/components/settings/hooks/settings-dirty-state-registry";
import { useAccountSyncToggle } from "@/components/settings/hooks/use-account-sync-toggle";
import {
  SettingsDirtyStateRegistryProvider,
  useRegisterSettingsDirtyState,
  useSettingsDirtyStateRegistrySnapshot,
} from "@/components/settings/hooks/use-settings-dirty-state-registry";
import { useSettingsModalViewProps } from "@/components/settings/hooks/use-settings-modal-view-props";
import { useSettingsSearchNavigation } from "@/components/settings/hooks/use-settings-search-navigation";
import { InfoSettings } from "@/components/settings/info-settings";
import { McpSettings } from "@/components/settings/mcp-settings";
import { MuteSettings } from "@/components/settings/mute-settings";
import { PreferenceSaveFailureBanner } from "@/components/settings/preference-save-failure-banner";
import { ReadingSettings } from "@/components/settings/reading-settings";
import { SettingsModalView } from "@/components/settings/settings-modal-view";
import { SettingsUnsavedChangesFooter } from "@/components/settings/settings-unsaved-changes-bar";
import { SettingsUnsavedChangesDialog } from "@/components/settings/settings-unsaved-changes-dialog";
import { ShortcutsSettings } from "@/components/settings/shortcuts-settings";
import { SyncSettings } from "@/components/settings/sync-settings";
import { TagsSettings } from "@/components/settings/tags-settings";
import { useAccountSyncStatus } from "@/hooks/use-account-sync-status";
import { useAccounts } from "@/hooks/use-accounts";
import { useScreenSnapshot } from "@/hooks/use-screen-snapshot";
import type { AddAccountProviderKind } from "@/lib/account/add-account-form";
import { useStableOpenTranslation } from "@/lib/i18n/use-stable-open-translation";
import type { SettingsCategory } from "@/lib/settings/settings-category.types";
import { useAccountSyncWriteStore } from "@/stores/account-sync-write-store";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import {
  getActiveSetupAccountId,
  getFirstRunOpmlAccountId,
  getHasSelectedVisibleAccount,
  getIsSetupLocked,
  getPendingSaveLockReason,
  getResolvedSettingsAccountId,
  getSelectedVisibleAccount,
  getSettingsAccountsViewTransition,
  getSetupVisibleAccount,
  getVisibleAccounts,
} from "./settings-modal-account-selection";

function SnapshotBackedAccountDetail({
  account,
  onAccountDeleted,
  onOpenCredentialStorage,
  onOpenSyncSettings,
}: {
  account: AccountDto;
  onAccountDeleted: (accountId: string) => void;
  onOpenCredentialStorage: () => void;
  onOpenSyncSettings: (accountId: string) => void;
}) {
  const { t, i18n } = useTranslation("settings");
  const syncProgress = useUiStore((s) => s.syncProgress);
  const firstRunIntent = useUiStore((s) => s.settingsFirstRunIntent);
  const setupSession = useUiStore((s) => s.accountSetupSession);
  const firstRunSetup =
    account.kind === "Local" &&
    firstRunIntent?.phase === "sync" &&
    firstRunIntent.accountId === account.id &&
    setupSession?.state !== "verifying" &&
    setupSession?.accountId === account.id
      ? setupSession
      : null;
  const focusOpmlImport =
    account.kind === "Local" && firstRunIntent?.phase === "focus-opml" && firstRunIntent.accountId === account.id;
  const syncStatusQuery = useAccountSyncStatus(account.id);
  const loadPlatformInfo = usePlatformStore((s) => s.loadPlatformInfo);
  const platformLoaded = usePlatformStore((s) => s.loaded);
  const platformLoadError = usePlatformStore((s) => s.loadError);
  const usesDevFileCredentials = usePlatformStore((s) => s.platform.capabilities.uses_dev_file_credentials);

  useEffect(() => {
    void loadPlatformInfo();
  }, [loadPlatformInfo]);

  const controller = useAccountDetailController({
    account,
    t,
    accountSetupState: firstRunSetup?.state,
    onAccountDeleted: () => onAccountDeleted(account.id),
    onSyncStatusChanged: () => {
      refetchAccountSyncStatusWithErrorSurface(syncStatusQuery.refetch);
    },
  });
  const syncStatusRows = useAccountDetailSyncStatusRows({
    syncStatus: syncStatusQuery.data,
    language: i18n.language,
    t,
  });
  const isSyncing =
    syncProgress.active && (syncProgress.kind !== "manual_account" || syncProgress.activeAccountIds.has(account.id));
  const viewProps = useAccountDetailViewProps({
    account,
    controller,
    isSyncing: isSyncing || firstRunSetup?.state === "syncing",
    accountSetupState: firstRunSetup?.state,
    accountSetupErrorMessage: firstRunSetup?.state === "failed" ? firstRunSetup.errorMessage : undefined,
    syncStatus: syncStatusQuery.data,
    syncStatusRows,
    t,
    canRecoverDevCredentialsStore: platformLoaded && !platformLoadError && usesDevFileCredentials,
    onOpenCredentialStorage,
    onOpenSync: () => onOpenSyncSettings(account.id),
  });

  return (
    <AccountDetailView
      {...viewProps}
      dangerZone={{
        ...viewProps.dangerZone,
        focusOpmlImport,
        onOpmlImportFocused: () => {
          if (useUiStore.getState().settingsFirstRunIntent === firstRunIntent) {
            useUiStore.setState({ settingsFirstRunIntent: null });
          }
        },
      }}
    />
  );
}

type SettingsContentProps = {
  settingsAddAccount: boolean;
  settingsAddAccountInitialKind: AddAccountProviderKind | null;
  settingsCategory: SettingsCategory;
  selectedAccount?: AccountDto;
  onAccountDeleted: (accountId: string) => void;
  onOpenCredentialStorage: () => void;
  focusCredentialStorage: boolean;
  onCredentialStorageFocused: () => void;
  onOpenSyncSettings: (accountId?: string) => void;
};

function SettingsContent({
  settingsAddAccount,
  settingsAddAccountInitialKind,
  settingsCategory,
  selectedAccount,
  onAccountDeleted,
  onOpenCredentialStorage,
  focusCredentialStorage,
  onCredentialStorageFocused,
  onOpenSyncSettings,
}: SettingsContentProps) {
  if (selectedAccount) {
    return (
      <SnapshotBackedAccountDetail
        key={selectedAccount.id}
        account={selectedAccount}
        onAccountDeleted={onAccountDeleted}
        onOpenCredentialStorage={onOpenCredentialStorage}
        onOpenSyncSettings={onOpenSyncSettings}
      />
    );
  }
  if (settingsCategory === "accounts") {
    if (settingsAddAccount) {
      return <AddAccountForm initialKind={settingsAddAccountInitialKind ?? undefined} />;
    }
    return null;
  }
  return (
    <SettingsCategoryContent
      settingsCategory={settingsCategory}
      focusCredentialStorage={focusCredentialStorage}
      onCredentialStorageFocused={onCredentialStorageFocused}
      onOpenSyncSettings={onOpenSyncSettings}
    />
  );
}

function SettingsCategoryContent({
  settingsCategory,
  focusCredentialStorage,
  onCredentialStorageFocused,
  onOpenSyncSettings,
}: Pick<
  SettingsContentProps,
  "settingsCategory" | "focusCredentialStorage" | "onCredentialStorageFocused" | "onOpenSyncSettings"
>) {
  switch (settingsCategory) {
    case "appearance":
      return <AppearanceSettings />;
    case "reading":
      return <ReadingSettings />;
    case "mute":
      return <MuteSettings />;
    case "tags":
      return <TagsSettings />;
    case "mcp":
      return <McpSettings />;
    case "labels":
      return <FeedLabelsSettings />;
    case "shortcuts":
      return <ShortcutsSettings />;
    case "actions":
      return <ActionsSettings />;
    case "sync":
      return <SyncSettings />;
    case "data":
      return (
        <DataSettings
          focusCredentialStorage={focusCredentialStorage}
          onCredentialStorageFocused={onCredentialStorageFocused}
          onOpenSync={() => onOpenSyncSettings()}
        />
      );
    case "history_and_logs":
      return <HistoryAndLogsSettings />;
    case "debug":
      return <DebugSettings />;
    case "info":
      return <InfoSettings />;
    default:
      return <GeneralSettings />;
  }
}

type SettingsModalProps = { notifications?: ReactNode };

export function SettingsModal({ notifications }: SettingsModalProps) {
  return (
    <SettingsDirtyStateRegistryProvider>
      <SettingsModalContent notifications={notifications} />
    </SettingsDirtyStateRegistryProvider>
  );
}

function SettingsModalContent({ notifications }: SettingsModalProps) {
  const settingsOpen = useUiStore((s) => s.settingsOpen);
  const t = useStableOpenTranslation("settings", settingsOpen);
  const settingsCategory = useUiStore((s) => s.settingsCategory);
  const settingsAccountId = useUiStore((s) => s.settingsAccountId);
  const settingsAddAccount = useUiStore((s) => s.settingsAddAccount);
  const settingsAddAccountInitialKind = useUiStore((s) => s.settingsAddAccountInitialKind);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const openSettings = useUiStore((s) => s.openSettings);
  const setSettingsCategory = useUiStore((s) => s.setSettingsCategory);
  const openSettingsAccount = useUiStore((s) => s.openSettingsAccount);
  const openSettingsAddAccount = useUiStore((s) => s.openSettingsAddAccount);
  const setSettingsAccountsView = useUiStore((s) => s.setSettingsAccountsView);
  const settingsLoading = useUiStore((s) => s.settingsLoading);
  const accountSetupSession = useUiStore((s) => s.accountSetupSession);
  const firstRunOpmlAccountId = useUiStore(getFirstRunOpmlAccountId);
  const pendingPreferenceSaves = usePreferencesStore((s) => s.pendingPreferenceSaves);
  const hasFailedPreferenceSaves = usePreferencesStore((s) => s.failedPreferenceSaveKeys.length > 0);
  const retryFailedPreferenceSaves = usePreferencesStore((s) => s.retryFailedPreferenceSaves);
  const { t: tCommon } = useTranslation();
  const [deletedAccountIds, setDeletedAccountIds] = useState<string[]>([]);
  const { data: accounts } = useAccounts();
  const savedAccountId = usePreferencesStore((s) => s.prefs.selected_account_id ?? "");
  const accountsSnapshotCandidate = accounts ?? null;
  const { snapshot: accountsSnapshot } = useScreenSnapshot(
    accountsSnapshotCandidate,
    accountsSnapshotCandidate !== null,
  );
  const visibleAccounts = getVisibleAccounts(accounts, accountsSnapshot, deletedAccountIds);
  const activeSetupAccountId = getActiveSetupAccountId(accountSetupSession) ?? firstRunOpmlAccountId;
  const setupVisibleAccount = getSetupVisibleAccount(activeSetupAccountId, visibleAccounts);
  const hasSelectedVisibleAccount = getHasSelectedVisibleAccount(settingsAccountId, visibleAccounts);
  const resolvedSettingsAccountId = getResolvedSettingsAccountId({
    settingsCategory,
    settingsAddAccount,
    visibleAccounts,
    activeSetupAccountId,
    setupVisibleAccount,
    firstRunOpmlAccountId,
    hasSelectedVisibleAccount,
    settingsAccountId,
    savedAccountId,
  });
  const selectedVisibleAccount = getSelectedVisibleAccount(
    setupVisibleAccount,
    resolvedSettingsAccountId,
    visibleAccounts,
  );
  const isSetupLocked = getIsSetupLocked({
    accountSetupSession,
    settingsCategory,
    settingsAddAccount,
    selectedVisibleAccount,
    settingsAccountId,
  });
  const settingsAccountsViewTransition = getSettingsAccountsViewTransition({
    activeSetupAccountId,
    hasSelectedVisibleAccount,
    resolvedSettingsAccountId,
    settingsAccountId,
    settingsAddAccount,
    settingsCategory,
    visibleAccounts,
  });
  const transitionAccountId = settingsAccountsViewTransition?.accountId;
  const transitionAddAccount = settingsAccountsViewTransition?.addAccount;
  const dirtyStateSnapshot = useSettingsDirtyStateRegistrySnapshot();
  useRegisterSettingsDirtyState({
    owner: "preferences",
    dirty: false,
    pending: pendingPreferenceSaves > 0,
    blockingReason: pendingPreferenceSaves > 0 ? "preferences-save-pending" : null,
  });
  const dirtyStateLockReason = getPendingSaveLockReason(dirtyStateSnapshot, t);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const [savingBeforeLeave, setSavingBeforeLeave] = useState(false);
  const [focusCredentialStorage, setFocusCredentialStorage] = useState(false);
  useEffect(() => {
    if (!settingsOpen || settingsCategory !== "data") setFocusCredentialStorage(false);
  }, [settingsOpen, settingsCategory]);
  const guardLeave = (leave: () => void) => {
    if (!dirtyStateSnapshot.dirty) {
      leave();
      return;
    }
    setPendingLeave(() => leave);
  };
  const openGuardedSettings = (category: SettingsCategory, accountId?: string) => {
    if (pendingPreferenceSaves > 0 || dirtyStateLockReason || isSetupLocked || settingsLoading) {
      useUiStore.getState().showToast({ message: t("search_locked"), severity: "warning" });
      return;
    }
    guardLeave(() => openSettings(category, accountId));
  };

  const { focusRequest, onFocusResult } = useSettingsSearchNavigation({
    t,
    activeCategory: settingsCategory,
    locked: pendingPreferenceSaves > 0 || Boolean(dirtyStateLockReason) || isSetupLocked || settingsLoading,
    guardLeave,
  });

  const handleLeaveSave = async () => {
    const leave = pendingLeave;
    if (leave === null) {
      return;
    }
    if (!canSaveDirtySettingsEntries(dirtyStateSnapshot)) {
      return;
    }
    setSavingBeforeLeave(true);
    try {
      const saved = await saveDirtySettingsEntries(dirtyStateSnapshot);
      setPendingLeave(null);
      if (saved) {
        leave();
      }
    } finally {
      setSavingBeforeLeave(false);
    }
  };

  const handleLeaveDiscard = () => {
    const leave = pendingLeave;
    setPendingLeave(null);
    discardDirtySettingsEntries(dirtyStateSnapshot);
    leave?.();
  };

  const handleLeaveCancel = () => {
    if (!savingBeforeLeave) {
      setPendingLeave(null);
    }
  };

  const leaveConfirmation = (
    <SettingsUnsavedChangesDialog
      open={pendingLeave !== null}
      canSave={canSaveDirtySettingsEntries(dirtyStateSnapshot)}
      title={t("dirty_state.confirm_title")}
      message={t("dirty_state.confirm_message")}
      saveLabel={t("dirty_state.save")}
      savingLabel={t("dirty_state.saving")}
      discardLabel={t("dirty_state.discard")}
      cancelLabel={t("dirty_state.cancel")}
      saving={savingBeforeLeave}
      onSave={() => void handleLeaveSave()}
      onDiscard={handleLeaveDiscard}
      onCancel={handleLeaveCancel}
    />
  );
  const footer =
    selectedVisibleAccount === undefined ? (
      <SettingsUnsavedChangesFooter
        message={t("dirty_state.unsaved_changes")}
        discardLabel={t("dirty_state.discard")}
        saveLabel={t("account.save_and_test_connection")}
        savingLabel={t("account.testing_connection")}
      />
    ) : undefined;

  useEffect(() => {
    if (deletedAccountIds.length === 0 || accounts === undefined) {
      return;
    }

    const liveAccountIds = new Set(accounts.map((account) => account.id));
    setDeletedAccountIds((current) => {
      const next = current.filter((accountId) => liveAccountIds.has(accountId));
      return next.length === current.length ? current : next;
    });
  }, [accounts, deletedAccountIds]);

  useEffect(() => {
    if (transitionAddAccount === undefined) {
      return;
    }

    setSettingsAccountsView(transitionAccountId ?? null, transitionAddAccount);
  }, [transitionAccountId, transitionAddAccount, setSettingsAccountsView]);

  const handleAccountDeleted = (accountId: string) => {
    setDeletedAccountIds((current) => (current.includes(accountId) ? current : [...current, accountId]));
    setSettingsAccountsView(null, false);
  };

  const syncPendingAccountIds = useAccountSyncWriteStore((s) => s.pendingAccountIds);
  const handleToggleAccountSync = useAccountSyncToggle(visibleAccounts, t);

  const viewProps = useSettingsModalViewProps({
    t,
    settingsOpen,
    settingsCategory,
    settingsAccountId,
    settingsAddAccount,
    settingsAddAccountInitialKind,
    settingsLoading,
    accounts: visibleAccounts,
    onToggleAccountSync: handleToggleAccountSync,
    syncPendingAccountIds,
    content: (
      <SettingsContent
        settingsAddAccount={settingsAddAccount}
        settingsAddAccountInitialKind={settingsAddAccountInitialKind}
        settingsCategory={settingsCategory}
        selectedAccount={selectedVisibleAccount}
        onAccountDeleted={handleAccountDeleted}
        focusCredentialStorage={focusCredentialStorage}
        onCredentialStorageFocused={() => setFocusCredentialStorage(false)}
        onOpenCredentialStorage={() => {
          if (dirtyStateLockReason || isSetupLocked || settingsLoading) return;
          guardLeave(() => {
            setFocusCredentialStorage(true);
            setSettingsCategory("data");
          });
        }}
        onOpenSyncSettings={(accountId) => openGuardedSettings("sync", accountId)}
      />
    ),
    footer,
    statusBanner: hasFailedPreferenceSaves ? (
      <PreferenceSaveFailureBanner
        message={tCommon("preference_save_failed_banner")}
        retryLabel={tCommon("preference_save_retry")}
        onRetry={retryFailedPreferenceSaves}
      />
    ) : undefined,
    guardLeave,
    leaveConfirmation,
    closeSettings,
    openSettings,
    setSettingsCategory,
    openSettingsAccount,
    openSettingsAddAccount,
    setupLockReason: isSetupLocked ? t("account.setup_lock_reason") : dirtyStateLockReason,
  });

  return (
    <SettingsModalView
      {...viewProps}
      notifications={notifications}
      focusRequest={focusRequest}
      onFocusResult={onFocusResult}
    />
  );
}
