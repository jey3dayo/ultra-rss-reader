import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAccountDetailController } from "@/components/settings/hooks/account-detail/use-account-detail-controller";
import { useAccountDetailSyncStatusRows } from "@/components/settings/hooks/account-detail/use-account-detail-sync-status-rows";
import { useAccountDetailViewProps } from "@/components/settings/hooks/account-detail/use-account-detail-view-props";
import { useAccountSyncStatus } from "@/hooks/use-account-sync-status";
import { useAccounts } from "@/hooks/use-accounts";
import type { AccountSetupSessionState } from "@/lib/account/account-setup-session.types";
import { usePlatformStore } from "@/stores/platform-store";
import { useUiStore } from "@/stores/ui-store";
import { refetchAccountSyncStatusWithErrorSurface } from "./sync-status-refetch";
import type { AccountDetailAccount } from "./types";
import { AccountDetailView } from "./view";

type AccountDetailContentProps = {
  account: AccountDetailAccount;
  isSyncing: boolean;
  accountSetupState: AccountSetupSessionState | null;
  accountSetupErrorMessage?: string | null;
};

function AccountDetailContent({
  account,
  isSyncing,
  accountSetupState,
  accountSetupErrorMessage,
}: AccountDetailContentProps) {
  const { t, i18n } = useTranslation("settings");
  const syncStatusQuery = useAccountSyncStatus(account.id);
  const setSettingsAccountId = useUiStore((s) => s.setSettingsAccountId);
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
    onAccountDeleted: () => setSettingsAccountId(null),
    onSyncStatusChanged: () => {
      refetchAccountSyncStatusWithErrorSurface(syncStatusQuery.refetch);
    },
    accountSetupState,
  });

  const syncStatusRows = useAccountDetailSyncStatusRows({
    syncStatus: syncStatusQuery.data,
    language: i18n.language,
    t,
  });

  const viewProps = useAccountDetailViewProps({
    account,
    controller,
    isSyncing,
    syncStatus: syncStatusQuery.data,
    syncStatusRows,
    t,
    canRecoverDevCredentialsStore: platformLoaded && !platformLoadError && usesDevFileCredentials,
    accountSetupState,
    accountSetupErrorMessage,
    onOpenSync: () => {
      const ui = useUiStore.getState();
      const intent = ui.settingsFirstRunIntent;
      ui.openSettings("sync", account.id);
      if (intent?.phase === "focus-opml" && intent.accountId === account.id) {
        useUiStore.setState({ settingsFirstRunIntent: intent });
      }
    },
  });

  return <AccountDetailView {...viewProps} />;
}

export function AccountDetail() {
  const settingsAccountId = useUiStore((s) => s.settingsAccountId);
  const syncProgress = useUiStore((s) => s.syncProgress);
  const accountSetupSession = useUiStore((s) => s.accountSetupSession);
  const { data: accounts } = useAccounts();

  const account = accounts?.find((a) => a.id === settingsAccountId);

  if (!account) return null;

  const isSyncing =
    syncProgress.active && (syncProgress.kind !== "manual_account" || syncProgress.activeAccountIds.has(account.id));
  const accountSetupState =
    accountSetupSession && accountSetupSession.state !== "verifying" && accountSetupSession.accountId === account.id
      ? accountSetupSession.state
      : null;
  const accountSetupErrorMessage =
    accountSetupSession?.state === "failed" && accountSetupSession.accountId === account.id
      ? accountSetupSession.errorMessage
      : null;

  return (
    <AccountDetailContent
      key={account.id}
      account={account}
      isSyncing={isSyncing || accountSetupState === "syncing"}
      accountSetupState={accountSetupState}
      accountSetupErrorMessage={accountSetupErrorMessage}
    />
  );
}
