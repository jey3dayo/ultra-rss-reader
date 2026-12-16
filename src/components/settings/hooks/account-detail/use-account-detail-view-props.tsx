import type { TFunction } from "i18next";
import type { AccountSyncStatusDto } from "@/api/tauri-commands";
import { FeedTagSyncSection } from "@/components/settings/account-detail/feed-tag-sync-section";
import { FeedTagTransferView } from "@/components/settings/account-detail/feed-tag-transfer-view";
import type { AccountSyncStatusRow } from "@/components/settings/account-detail/sync-section-view";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
import type { AccountDetailViewProps } from "@/components/settings/account-detail/view";
import type { AccountSetupSessionState } from "@/lib/account/account-setup-session.types";
import { isValidOptionalHttpServerUrl } from "@/lib/account/server-url";
import { useCredentialStoreInfo } from "../use-credential-store-kind";
import { isFreshRssAccount, isLocalAccount } from "./account-kind";
import { buildAccountActionBar } from "./build-account-action-bar";
import { buildCredentialsSection } from "./build-credentials-section";
import { buildDangerZoneSection } from "./build-danger-zone-section";
import { buildGeneralSection } from "./build-general-section";
import { buildSyncSection } from "./build-sync-section";
import type { AccountDetailControllerResult } from "./use-account-detail-controller";
import { useFeedTagTransfer } from "./use-feed-tag-transfer";

type AccountDetailViewPropsParams = {
  account: AccountDetailAccount;
  controller: AccountDetailControllerResult;
  isSyncing: boolean;
  syncStatus: AccountSyncStatusDto | undefined;
  syncStatusRows: AccountSyncStatusRow[];
  t: TFunction<"settings">;
  canRecoverDevCredentialsStore: boolean;
  accountSetupState?: AccountSetupSessionState | null;
  accountSetupErrorMessage?: string | null;
  onOpenCredentialStorage?: () => void;
};

type AccountDetailViewPropsResult = Pick<
  AccountDetailViewProps,
  | "title"
  | "subtitle"
  | "generalSection"
  | "credentialsSection"
  | "syncSection"
  | "feedTagTransferSection"
  | "dangerZone"
  | "footer"
>;

function resolveAccountQuarantineReason(account: AccountDetailAccount, t: TFunction<"settings">): string | null {
  if (!isFreshRssAccount(account) && !isLocalAccount(account)) {
    return t("account.quarantine_invalid_provider_kind", {
      kind: account.kind,
    });
  }

  if (isFreshRssAccount(account) && !isValidOptionalHttpServerUrl(account.server_url)) {
    return t("account.quarantine_invalid_server_url");
  }

  return null;
}

export function useAccountDetailViewProps({
  account,
  controller,
  isSyncing,
  syncStatus,
  syncStatusRows,
  t,
  canRecoverDevCredentialsStore,
  accountSetupState,
  accountSetupErrorMessage,
  onOpenCredentialStorage,
}: AccountDetailViewPropsParams): AccountDetailViewPropsResult {
  const { kind: credentialStoreKind, configurable: storageConfigurable } = useCredentialStoreInfo();
  const isSetupSyncing = accountSetupState === "syncing";
  const isSetupFailed = accountSetupState === "failed";
  const isSetupActive = isSetupSyncing || isSetupFailed;
  const quarantineReason = resolveAccountQuarantineReason(account, t);
  const isQuarantined = quarantineReason !== null;
  const transfer = useFeedTagTransfer(account.id, isQuarantined || isSyncing || isSetupActive);

  return {
    title: account.name,
    subtitle: quarantineReason ?? undefined,
    generalSection: buildGeneralSection({
      account,
      controller,
      t,
      quarantineReason,
      isSetupFailed,
      isSetupActive,
      isQuarantined,
    }),
    credentialsSection: buildCredentialsSection({
      account,
      controller,
      t,
      isSetupSyncing,
      isSetupFailed,
      isSetupActive,
      isQuarantined,
      credentialStoreKind,
      onOpenCredentialStorage: storageConfigurable ? onOpenCredentialStorage : undefined,
    }),
    syncSection: buildSyncSection({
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
    }),
    feedTagTransferSection: isQuarantined ? undefined : (
      <>
        {isFreshRssAccount(account) && <FeedTagSyncSection accountId={account.id} />}
        <FeedTagTransferView {...transfer} />
      </>
    ),
    dangerZone: buildDangerZoneSection({
      account,
      controller,
      t,
      isSetupActive,
    }),
    footer: buildAccountActionBar({ account, controller, t, isSetupSyncing, isQuarantined }),
  };
}
