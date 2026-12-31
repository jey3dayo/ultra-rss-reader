import { createAccountDetailControllerStub } from "@tests/helpers/account-detail-controller-stub";
import { sampleAccounts } from "@tests/helpers/fixtures";
import i18n from "@tests/helpers/i18n-setup";
import { describe, expect, it } from "vite-plus/test";
import type { AccountSyncStatusDto } from "@/api/tauri-commands";
import { buildSyncSection } from "@/components/settings/hooks/account-detail/build-sync-section";

function createSyncStatus(overrides: Partial<AccountSyncStatusDto>): AccountSyncStatusDto {
  return {
    last_success_at: null,
    next_retry_at: null,
    error_count: 0,
    last_error: null,
    waiting_for_credential_access: false,
    ...overrides,
  };
}

describe("buildSyncSection", () => {
  const account = { ...sampleAccounts[1], kind: "FreshRss" };
  const language = "ja";
  const t = i18n.getFixedT(language, "settings");

  const oversizedStore = {
    account: { ...account, sync_enabled: true },
    controller: createAccountDetailControllerStub(),
    t,
    syncStatusRows: [],
    isSyncing: false,
    syncStatus: createSyncStatus({ waiting_for_credential_access: true, last_error: "Dev store exceeds maximum size" }),
    canRecoverDevCredentialsStore: true,
    isSetupSyncing: false,
    isSetupFailed: false,
    isSetupActive: false,
    isQuarantined: false,
  };

  it("disables sync settings and hides all actions during quarantine", () => {
    const props = buildSyncSection({ ...oversizedStore, isQuarantined: true });

    expect(props.syncInterval.disabled).toBe(true);
    expect(props.syncOnStartup.disabled).toBe(true);
    expect(props.syncOnWake.disabled).toBe(true);
    expect(props.keepReadItems.disabled).toBe(true);
    expect(props.onSyncNow).toBeUndefined();
    expect(props.onSecondaryAction).toBeUndefined();
    expect(props.secondaryActionLabel).toBeUndefined();
    expect(props.onDevCredentialsRecoveryAction).toBeUndefined();
    expect(props.devCredentialsRecoveryActionLabel).toBeUndefined();
  });

  it("offers dev store recovery only for oversized stores with recovery enabled", () => {
    const props = buildSyncSection(oversizedStore);
    expect(props.onDevCredentialsRecoveryAction).toBe(oversizedStore.controller.handleResetDevCredentials);
    expect(props.devCredentialsRecoveryActionLabel).toBe(t("account.dev_credentials_recovery_action"));

    const disabled = buildSyncSection({ ...oversizedStore, canRecoverDevCredentialsStore: false });
    expect(disabled.onDevCredentialsRecoveryAction).toBeUndefined();
    expect(disabled.devCredentialsRecoveryActionLabel).toBeUndefined();

    const unrelated = buildSyncSection({ ...oversizedStore, syncStatus: createSyncStatus({ last_error: "Timeout" }) });
    expect(unrelated.onDevCredentialsRecoveryAction).toBeUndefined();
  });

  it.each([
    { isSyncing: true, syncActionInFlight: false, busy: true },
    { isSyncing: false, syncActionInFlight: true, busy: true },
    { isSyncing: false, syncActionInFlight: false, busy: false },
  ])(
    "shows the previous failure only when idle ($isSyncing, $syncActionInFlight)",
    ({ isSyncing, syncActionInFlight, busy }) => {
      const syncSectionErrorMessage = "Sync failed";
      const props = buildSyncSection({
        account,
        controller: { ...createAccountDetailControllerStub(), syncActionInFlight, syncSectionErrorMessage },
        t,
        syncStatusRows: [],
        accountSetupErrorMessage: null,
        isSyncing,
        syncStatus: createSyncStatus({}),
        canRecoverDevCredentialsStore: false,
        isSetupSyncing: false,
        isSetupFailed: false,
        isSetupActive: false,
        isQuarantined: false,
      });

      expect(props.isSyncing).toBe(busy);
      expect(props.errorMessage).toBe(busy ? null : syncSectionErrorMessage);
    },
  );

  it("exposes the test connection secondary action while waiting for credential access", () => {
    const controller = createAccountDetailControllerStub();
    const props = buildSyncSection({
      account,
      controller,
      t,
      syncStatusRows: [],
      accountSetupErrorMessage: null,
      isSyncing: false,
      syncStatus: createSyncStatus({ waiting_for_credential_access: true }),
      canRecoverDevCredentialsStore: false,
      isSetupSyncing: false,
      isSetupFailed: false,
      isSetupActive: false,
      isQuarantined: false,
    });

    expect(props.secondaryActionLabel).toBe(t("account.test_connection"));
    expect(props.onSecondaryAction).toBe(controller.handleTestConnection);
  });

  it("keeps the edit credentials secondary action while waiting during setup failure", () => {
    const controller = createAccountDetailControllerStub();
    const props = buildSyncSection({
      account,
      controller,
      t,
      syncStatusRows: [],
      accountSetupErrorMessage: "setup failed",
      isSyncing: false,
      syncStatus: createSyncStatus({ waiting_for_credential_access: true }),
      canRecoverDevCredentialsStore: false,
      isSetupSyncing: true,
      isSetupFailed: true,
      isSetupActive: true,
      isQuarantined: false,
    });

    expect(props.secondaryActionLabel).toBe(t("account.setup_edit_credentials"));
    expect(props.onSecondaryAction).toBe(controller.focusCredentialsEditor);
  });

  it("does not expose a secondary action otherwise", () => {
    const controller = createAccountDetailControllerStub();
    const props = buildSyncSection({
      account,
      controller,
      t,
      syncStatusRows: [],
      accountSetupErrorMessage: null,
      isSyncing: false,
      syncStatus: createSyncStatus({}),
      canRecoverDevCredentialsStore: false,
      isSetupSyncing: false,
      isSetupFailed: false,
      isSetupActive: false,
      isQuarantined: false,
    });

    expect(props.secondaryActionLabel).toBeUndefined();
    expect(props.onSecondaryAction).toBeUndefined();
  });

  it("disables the subordinate sync controls while sync is off and keeps retention editable", () => {
    const controller = createAccountDetailControllerStub();
    const props = buildSyncSection({
      account: { ...account, sync_enabled: false },
      controller,
      t,
      syncStatusRows: [],
      accountSetupErrorMessage: null,
      isSyncing: false,
      syncStatus: createSyncStatus({}),
      canRecoverDevCredentialsStore: false,
      isSetupSyncing: false,
      isSetupFailed: false,
      isSetupActive: false,
      isQuarantined: false,
    });

    expect(props.syncInterval.disabled).toBe(true);
    expect(props.syncOnStartup.disabled).toBe(true);
    expect(props.syncOnWake.disabled).toBe(true);
    expect(props.keepReadItems.disabled).toBeFalsy();
  });
});
