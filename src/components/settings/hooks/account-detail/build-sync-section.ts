import type { TFunction } from "i18next";
import type { ComponentProps } from "react";
import type { AccountSyncStatusDto } from "@/api/tauri-commands";
import type {
  AccountSyncSectionView,
  AccountSyncStatusRow,
} from "@/components/settings/account-detail/sync-section-view";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
import { isFreshRssAccount } from "./account-kind";
import type { AccountDetailControllerResult } from "./use-account-detail-controller";

type SyncSectionProps = ComponentProps<typeof AccountSyncSectionView>;

type BuildSyncSectionParams = {
  account: AccountDetailAccount;
  controller: AccountDetailControllerResult;
  t: TFunction<"settings">;
  syncStatusRows: AccountSyncStatusRow[];
  accountSetupErrorMessage?: string | null;
  isSyncing: boolean;
  syncStatus: AccountSyncStatusDto | undefined;
  canRecoverDevCredentialsStore: boolean;
  isSetupSyncing: boolean;
  isSetupFailed: boolean;
  isSetupActive: boolean;
  isQuarantined: boolean;
};

function hasOversizedDevCredentialsStoreError(syncStatus: AccountSyncStatusDto | undefined): boolean {
  return syncStatus?.last_error?.includes("Dev store exceeds maximum size") === true;
}

type SyncPhase = "quarantined" | "setup-syncing" | "setup-failed" | "idle";

const SYNC_HEADING_KEYS = {
  quarantined: "account.quarantine_heading",
  "setup-syncing": "account.setup_syncing_heading",
  "setup-failed": "account.setup_failed_heading",
  idle: "account.syncing",
} as const satisfies Record<SyncPhase, string>;

const SYNC_NOTE_KEYS = {
  quarantined: "account.quarantine_readonly_note",
  "setup-syncing": "account.setup_syncing_description",
  "setup-failed": "account.setup_failed_description",
  idle: undefined,
} as const satisfies Record<SyncPhase, string | undefined>;

function resolveSyncPhase({
  isQuarantined,
  isSetupSyncing,
  isSetupFailed,
}: Pick<BuildSyncSectionParams, "isQuarantined" | "isSetupSyncing" | "isSetupFailed">): SyncPhase {
  if (isQuarantined) return "quarantined";
  if (isSetupSyncing) return "setup-syncing";
  if (isSetupFailed) return "setup-failed";
  return "idle";
}

function buildSyncSettingControls(
  account: AccountDetailAccount,
  controller: AccountDetailControllerResult,
  t: TFunction<"settings">,
  disabled: boolean,
): Pick<SyncSectionProps, "syncInterval" | "syncOnStartup" | "syncOnWake" | "keepReadItems"> {
  const statusFor = (field: keyof import("./use-account-detail-sync-controls").UpdateAccountSyncParams) => {
    const status = controller.syncSaveStatus;
    if (status?.field !== field) return undefined;
    return {
      message:
        status.state === "error"
          ? (status.message ?? "")
          : t(status.state === "saving" ? "dirty_state.saving" : "dirty_state.saved"),
      isError: status.state === "error",
    };
  };
  return {
    syncInterval: {
      name: "sync-interval",
      label: t("account.sync"),
      value: String(account.sync_interval_secs),
      options: controller.syncIntervalOptions,
      onChange: (value) => controller.handleSyncUpdate({ syncIntervalSecs: Number(value) }),
      disabled: disabled || !account.sync_enabled,
      status: statusFor("syncIntervalSecs"),
    },
    syncOnStartup: {
      label: t("account.sync_on_startup"),
      checked: account.sync_on_startup,
      onChange: (value) => controller.handleSyncUpdate({ syncOnStartup: value }),
      disabled: disabled || !account.sync_enabled,
      status: statusFor("syncOnStartup"),
    },
    syncOnWake: {
      label: t("account.sync_on_wake"),
      checked: account.sync_on_wake,
      onChange: (value) => controller.handleSyncUpdate({ syncOnWake: value }),
      disabled: disabled || !account.sync_enabled,
      status: statusFor("syncOnWake"),
    },
    keepReadItems: {
      name: "keep-read-items",
      label: t("account.keep_read_items"),
      value: String(account.keep_read_items_days),
      options: controller.keepReadItemsOptions,
      onChange: (value) => controller.handleSyncUpdate({ keepReadItemsDays: Number(value) }),
      disabled,
      status: statusFor("keepReadItemsDays"),
    },
  };
}

function resolveSyncNowHandler(
  controller: AccountDetailControllerResult,
  isQuarantined: boolean,
  isSetupActive: boolean,
): SyncSectionProps["onSyncNow"] {
  if (isQuarantined) return undefined;
  return isSetupActive ? controller.handleSetupRetry : controller.handleSyncNow;
}

function buildSecondaryAction(
  controller: AccountDetailControllerResult,
  t: TFunction<"settings">,
  showEditCredentials: boolean,
  showTestConnection: boolean,
): Pick<SyncSectionProps, "secondaryActionLabel" | "onSecondaryAction"> {
  if (showEditCredentials) {
    return {
      secondaryActionLabel: t("account.setup_edit_credentials"),
      onSecondaryAction: controller.focusCredentialsEditor,
    };
  }
  if (showTestConnection) {
    return {
      secondaryActionLabel: t("account.test_connection"),
      onSecondaryAction: controller.handleTestConnection,
    };
  }
  return {
    secondaryActionLabel: undefined,
    onSecondaryAction: undefined,
  };
}

function buildDevCredentialsRecovery(
  controller: AccountDetailControllerResult,
  t: TFunction<"settings">,
  canShow: boolean,
): Pick<
  SyncSectionProps,
  | "devCredentialsRecoveryActionLabel"
  | "devCredentialsRecoveryLoadingLabel"
  | "onDevCredentialsRecoveryAction"
  | "isDevCredentialsRecoveryInFlight"
> {
  return {
    devCredentialsRecoveryActionLabel: canShow ? t("account.dev_credentials_recovery_action") : undefined,
    devCredentialsRecoveryLoadingLabel: canShow ? t("account.dev_credentials_recovery_loading") : undefined,
    onDevCredentialsRecoveryAction: canShow ? controller.handleResetDevCredentials : undefined,
    isDevCredentialsRecoveryInFlight: controller.devCredentialsRecoveryInFlight,
  };
}

function resolveSyncNote(
  phase: SyncPhase,
  accountSetupErrorMessage: string | null | undefined,
  t: TFunction<"settings">,
): SyncSectionProps["note"] {
  if (phase === "setup-failed" && accountSetupErrorMessage != null) return accountSetupErrorMessage;
  const noteKey = SYNC_NOTE_KEYS[phase];
  return noteKey && t(noteKey);
}

function resolveSetupProgressNote(account: AccountDetailAccount, phase: SyncPhase, t: TFunction<"settings">) {
  if (!isFreshRssAccount(account)) return undefined;
  if (phase === "setup-syncing") return t("account.setup_freshrss_fetching");
  if (phase === "setup-failed") return t("account.setup_freshrss_saved_after_failure");
  return undefined;
}

export function buildSyncSection({
  account,
  controller,
  t,
  syncStatusRows,
  accountSetupErrorMessage,
  isSyncing,
  syncStatus,
  canRecoverDevCredentialsStore,
  isSetupSyncing,
  isSetupFailed,
  isSetupActive,
  isQuarantined,
}: BuildSyncSectionParams): SyncSectionProps {
  const syncBusy = isSyncing || controller.syncActionInFlight;
  const canShowDevCredentialsRecovery =
    canRecoverDevCredentialsStore && !isQuarantined && hasOversizedDevCredentialsStoreError(syncStatus);
  const phase = resolveSyncPhase({ isQuarantined, isSetupSyncing, isSetupFailed });
  const isWaitingForCredentialAccess = syncStatus?.waiting_for_credential_access === true;

  return {
    heading: t(SYNC_HEADING_KEYS[phase]),
    note: resolveSyncNote(phase, accountSetupErrorMessage, t),
    setupProgressNote: resolveSetupProgressNote(account, phase, t),
    saveNote: t("account.sync_settings_auto_save"),
    ...buildSyncSettingControls(
      account,
      controller,
      t,
      isSetupActive ||
        isQuarantined ||
        controller.savingName ||
        controller.testingConnection ||
        controller.credentialSavePending ||
        controller.syncSavePending,
    ),
    statusRows: syncStatusRows,
    syncNowLabel: isSetupFailed ? t("account.setup_retry") : t("account.sync_now"),
    syncNowSuccessLabel: t("account.sync_now_succeeded"),
    syncNowSucceeded: !isSetupActive && controller.syncNowSucceeded,
    syncingLabel: isSetupSyncing ? t("account.setup_syncing_action") : t("account.syncing_now"),
    onSyncNow: resolveSyncNowHandler(controller, isQuarantined, isSetupActive),
    isSyncing: syncBusy,
    actionsDisabled:
      controller.savingName ||
      controller.testingConnection ||
      controller.credentialSavePending ||
      controller.syncSavePending,
    ...buildSecondaryAction(
      controller,
      t,
      isSetupFailed && !isQuarantined,
      isWaitingForCredentialAccess && !isQuarantined && !isSetupActive,
    ),
    ...buildDevCredentialsRecovery(controller, t, canShowDevCredentialsRecovery),
    errorMessage: syncBusy ? null : controller.syncSectionErrorMessage,
  };
}
