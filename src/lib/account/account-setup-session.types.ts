export type AccountSetupSessionOwner = "add-account" | "account-detail";

type AccountSetupVerificationSessionState = "verifying";
type AccountSetupTrackedAccountSessionState = "syncing" | "failed" | "succeeded";
export type AccountSetupSessionState = AccountSetupVerificationSessionState | AccountSetupTrackedAccountSessionState;

type AccountSetupAddAccountVerificationSession = {
  attemptId: number;
  owner: "add-account";
  state: AccountSetupVerificationSessionState;
};

// Add-account verification happens before an account id exists. Account ids are
// introduced only after native account creation and credential persistence both
// succeed, so a failed create cannot resume as a tracked setup session.
type AccountSetupTrackedAccountSessionBase<State extends AccountSetupTrackedAccountSessionState> = {
  attemptId: number;
  accountId: string;
  owner: AccountSetupSessionOwner;
  state: State;
};

type AccountSetupTrackedAccountSyncingSession = AccountSetupTrackedAccountSessionBase<"syncing">;

type AccountSetupTrackedAccountFailedSession = AccountSetupTrackedAccountSessionBase<"failed"> & {
  errorMessage?: string;
};

type AccountSetupTrackedAccountSucceededSession = AccountSetupTrackedAccountSessionBase<"succeeded">;

type AccountSetupTrackedAccountSession =
  | AccountSetupTrackedAccountSyncingSession
  | AccountSetupTrackedAccountFailedSession
  | AccountSetupTrackedAccountSucceededSession;

export type AccountSetupSession = AccountSetupAddAccountVerificationSession | AccountSetupTrackedAccountSession;
