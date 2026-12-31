import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import type { AccountCloudflareAccessSection } from "@/components/settings/account-detail/cloudflare-access-credential-fields";
import type { CredentialFailureNoticeViewModel } from "@/components/settings/account-detail/credential-failure-notice-view";
import { AccountCredentialsSectionView } from "@/components/settings/account-detail/credentials-section-view";
import type { AccountDetailAccount } from "@/components/settings/account-detail/types";
import { ChangedFieldIndicator } from "@/components/settings/shared/changed-field-indicator";
import type { CredentialFailureNotice, CredentialStoreKind } from "@/lib/account/credential-failure";
import { isFreshRssAccount } from "./account-kind";
import { buildCredentialFailureNotice } from "./build-credential-failure-notice";
import type { AccountDetailControllerResult } from "./use-account-detail-controller";

type BuildCredentialsSectionParams = {
  account: AccountDetailAccount;
  controller: AccountDetailControllerResult;
  t: TFunction<"settings">;
  isSetupSyncing: boolean;
  isSetupFailed: boolean;
  isSetupActive: boolean;
  isQuarantined: boolean;
  credentialStoreKind: CredentialStoreKind;
  onOpenCredentialStorage?: () => void;
};

type NoticeBuilderArgs = {
  credentialStoreKind: CredentialStoreKind;
  t: TFunction<"settings">;
  controller: AccountDetailControllerResult;
  onOpenCredentialStorage?: () => void;
};

function isRetryDisabled(controller: AccountDetailControllerResult): boolean {
  return (
    controller.testingConnection ||
    controller.credentialSavePending ||
    controller.savingName ||
    controller.syncSavePending
  );
}

function resolveCloudflareAccessFailure(controller: AccountDetailControllerResult): CredentialFailureNotice | null {
  if (controller.credentialFailure?.target === "cloudflare_access") {
    return controller.credentialFailure;
  }
  if (controller.cloudflareAccessLoadFailure !== null) {
    return controller.cloudflareAccessLoadFailure;
  }
  return controller.cloudflareAccessStatus === "error"
    ? { target: "cloudflare_access", cause: "read_failed", operation: "load" }
    : null;
}

function buildPersistedAuthFailureNotice(
  account: AccountDetailAccount,
  controller: AccountDetailControllerResult,
  t: TFunction<"settings">,
): CredentialFailureNoticeViewModel | undefined {
  if (account.connection_verification_status !== "error") {
    return undefined;
  }
  return {
    lines: [t("account.connection_auth_failed_summary")],
    retryLabel: t("account.credential_retry.check"),
    onRetry: () => void controller.handleTestConnection(),
    retryDisabled: isRetryDisabled(controller),
  };
}

function resolvePasswordFailureNotice(
  account: AccountDetailAccount,
  args: NoticeBuilderArgs,
  hasCloudflareAccessFailure: boolean,
): CredentialFailureNoticeViewModel | undefined {
  const failure = args.controller.credentialFailure;
  if (failure?.target === "password") {
    return buildCredentialFailureNotice(
      failure,
      args.credentialStoreKind,
      args.t,
      args.controller,
      args.onOpenCredentialStorage,
    );
  }
  return hasCloudflareAccessFailure ? undefined : buildPersistedAuthFailureNotice(account, args.controller, args.t);
}

function resolveCloudflareAccessFailureNotice(
  failure: CredentialFailureNotice | null,
  args: NoticeBuilderArgs,
): CredentialFailureNoticeViewModel | undefined {
  if (failure === null) {
    return undefined;
  }
  return buildCredentialFailureNotice(
    failure,
    args.credentialStoreKind,
    args.t,
    args.controller,
    args.onOpenCredentialStorage,
  );
}

function resolveSectionNote(
  isQuarantined: boolean,
  isSetupFailed: boolean,
  t: TFunction<"settings">,
): string | undefined {
  if (isQuarantined) {
    return t("account.quarantine_readonly_note");
  }
  return isSetupFailed ? t("account.setup_failed_credentials_note") : undefined;
}

function isSectionDisabled(
  isSetupSyncing: boolean,
  isQuarantined: boolean,
  controller: AccountDetailControllerResult,
): boolean {
  return isSetupSyncing || isQuarantined || isRetryDisabled(controller);
}

function buildCloudflareAccessSection(
  controller: AccountDetailControllerResult,
  t: TFunction<"settings">,
  failureNotice: CredentialFailureNoticeViewModel | undefined,
): AccountCloudflareAccessSection {
  const changedFieldLabel = t("dirty_state.field_changed");
  return {
    status: controller.cloudflareAccessStatus,
    changedIndicator: controller.changedFields.cloudflareAccess ? (
      <ChangedFieldIndicator label={changedFieldLabel} />
    ) : undefined,
    hasSavedSecret: controller.cloudflareAccessHasSavedSecret,
    secretEditing: controller.cloudflareAccessSecretEditing,
    secretVisible: controller.cloudflareAccessSecretVisible,
    secretDescription: t("account.cloudflare_access_secret_description"),
    secretSavedLabel: t("account.cloudflare_access_secret_saved"),
    secretChangeLabel: t("account.cloudflare_access_secret_change"),
    secretChangeAriaLabel: t("account.cloudflare_access_secret_change_aria"),
    secretCancelLabel: t("account.cloudflare_access_secret_cancel"),
    secretShowLabel: t("account.cloudflare_access_secret_show"),
    secretHideLabel: t("account.cloudflare_access_secret_hide"),
    onSecretEditingChange: controller.setCloudflareAccessSecretEditing,
    onSecretVisibilityChange: controller.setCloudflareAccessSecretVisible,
    recoveryAction: controller.cloudflareAccessRecoveryAction,
    onRecoveryActionChange: controller.setCloudflareAccessRecoveryAction,
    loadingMessage: t("account.cloudflare_access_loading"),
    failureNotice,
    unavailableMessage: t("account.cloudflare_access_unavailable"),
    authorizationRequiredMessage: t("account.cloudflare_access_authorization_required"),
    label: t("account.cloudflare_access"),
    description: t("account.cloudflare_access_description"),
    enabled: controller.cloudflareAccessEnabled,
    onEnabledChange: controller.setCloudflareAccessEnabled,
    changedFieldLabel,
    clientId: {
      label: t("account.cloudflare_access_client_id"),
      value: controller.cloudflareAccessClientId,
      placeholder: t("account.cloudflare_access_client_id_placeholder"),
      onChange: controller.setCloudflareAccessClientId,
      changed: controller.changedFields.cloudflareAccessClientId,
    },
    clientSecret: {
      label: t("account.cloudflare_access_secret"),
      value: controller.cloudflareAccessSecret,
      placeholder: t("account.cloudflare_access_secret_placeholder"),
      onChange: controller.setCloudflareAccessSecret,
      changed: controller.changedFields.cloudflareAccessSecret,
    },
    clientIdError: t("account.error_cloudflare_access_client_id_required"),
    clientSecretError: t("account.error_cloudflare_access_secret_required"),
    validationError: controller.cloudflareAccessValidationError,
  };
}

export function buildCredentialsSection({
  account,
  controller,
  t,
  isSetupSyncing,
  isSetupFailed,
  isQuarantined,
  credentialStoreKind,
  onOpenCredentialStorage,
}: BuildCredentialsSectionParams): ReactNode {
  if (!isFreshRssAccount(account)) {
    return undefined;
  }

  const cloudflareAccessError = controller.cloudflareAccessValidationError;
  const noticeArgs: NoticeBuilderArgs = { credentialStoreKind, t, controller, onOpenCredentialStorage };
  const cloudflareAccessFailure = resolveCloudflareAccessFailure(controller);

  return (
    <AccountCredentialsSectionView
      heading={t("account.server")}
      note={resolveSectionNote(isQuarantined, isSetupFailed, t)}
      disabled={isSectionDisabled(isSetupSyncing, isQuarantined, controller)}
      serverUrlLabel={t("account.server_url")}
      serverUrlValue={controller.credServerUrl ?? account.server_url ?? ""}
      serverUrlPlaceholder={t("account.server_url_placeholder")}
      serverUrlErrorText={
        cloudflareAccessError === "https_required" ? t("account.error_cloudflare_access_https_required") : undefined
      }
      serverUrlInputRef={controller.serverUrlInputRef}
      serverUrlCopyLabel={t("account.copy_server_url")}
      onServerUrlChange={controller.setCredServerUrl}
      onServerUrlCopy={() => void controller.handleCopyServerUrl()}
      usernameLabel={t("account.username")}
      usernameValue={controller.credUsername ?? account.username ?? ""}
      usernameInputRef={controller.usernameInputRef}
      onUsernameChange={controller.setCredUsername}
      passwordLabel={t("account.api_password")}
      passwordValue={controller.passwordDisplayValue}
      passwordPlaceholder={t("account.password_placeholder")}
      passwordFailureNotice={resolvePasswordFailureNotice(account, noticeArgs, cloudflareAccessFailure !== null)}
      onPasswordChange={controller.setCredPassword}
      onPasswordFocus={controller.onPasswordFocus}
      onPasswordBlur={controller.onPasswordBlur}
      changedFields={controller.changedFields}
      changedFieldLabel={t("dirty_state.field_changed")}
      sectionErrorMessage={controller.credentialsSectionErrorMessage}
      credentialFailure={controller.credentialFailure}
      failureRevealRequest={controller.failureRevealRequest}
      storageSettingsLabel={t("account.open_credential_storage")}
      storageSettingsDescription={t("account.credential_storage_shared")}
      onOpenCredentialStorage={onOpenCredentialStorage}
      cloudflareAccess={buildCloudflareAccessSection(
        controller,
        t,
        resolveCloudflareAccessFailureNotice(cloudflareAccessFailure, noticeArgs),
      )}
    />
  );
}
