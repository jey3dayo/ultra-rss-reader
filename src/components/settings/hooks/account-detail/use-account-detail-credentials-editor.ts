import { Result } from "@praha/byethrow";
import { type RefObject, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { copyToClipboard } from "@/api/tauri-commands";
import {
  type CloudflareAccessDraftError,
  type CloudflareAccessStatus,
  deriveCloudflareAccessDraftState,
} from "@/lib/account/cloudflare-access";
import type { CredentialFailureNotice } from "@/lib/account/credential-failure";
import { focusFirstInput } from "@/lib/dom/input-focus";
import { useUiStore } from "@/stores/ui-store";
import { createAccountDetailErrorToast } from "../../account-detail/toast";
import type { SettingsDirtyStateEntry } from "../settings-dirty-state-registry";
import { runAccountConnectionVerification } from "./account-detail-connection-verification";
import { createCredentialDraftCommitter } from "./account-detail-credential-draft-commit";
import { accountDetailCredentialsEditorReducer } from "./account-detail-credentials-editor-reducer";
import {
  type AccountDetailCredentialsEditorParams,
  accountMayHaveSavedPassword,
  type CredentialChangedFields,
  type CredentialCommitOutcome,
  type CredentialFailureRevealRequest,
  createInitialAccountDetailCredentialsEditorState,
  isCurrentSuccessfulConnectionTest,
  MASKED_PASSWORD_VALUE,
  resolveCredentialChangedFields,
  type SuccessfulConnectionTest,
} from "./account-detail-credentials-editor-state";
import { useAccountDetailCloudflareAccessLoader } from "./use-account-detail-cloudflare-access-loader";

export type AccountDetailCredentialsEditorResult = {
  credServerUrl: string | null;
  credUsername: string | null;
  credPassword: string | null;
  passwordDisplayValue: string;
  cloudflareAccessStatus: CloudflareAccessStatus;
  cloudflareAccessRecoveryAction: "replace" | "remove" | null;
  cloudflareAccessEnabled: boolean;
  cloudflareAccessClientId: string;
  cloudflareAccessSecret: string;
  cloudflareAccessHasSavedSecret: boolean;
  cloudflareAccessSecretEditing: boolean;
  cloudflareAccessSecretVisible: boolean;
  cloudflareAccessValidationError: CloudflareAccessDraftError | null;
  credentialFailure: CredentialFailureNotice | null;
  cloudflareAccessLoadFailure: CredentialFailureNotice | null;
  failureRevealRequest: CredentialFailureRevealRequest | null;
  testingConnection: boolean;
  credentialSavePending: boolean;
  connectionTestSucceeded: boolean;
  dirtyState: SettingsDirtyStateEntry;
  changedFields: CredentialChangedFields;
  serverUrlInputRef: RefObject<HTMLInputElement | null>;
  usernameInputRef: RefObject<HTMLInputElement | null>;
  setCredServerUrl: (value: string | null) => void;
  setCredUsername: (value: string | null) => void;
  setCredPassword: (value: string | null) => void;
  setCloudflareAccessRecoveryAction: (action: "replace" | "remove") => void;
  setCloudflareAccessEnabled: (value: boolean) => void;
  setCloudflareAccessClientId: (value: string) => void;
  setCloudflareAccessSecret: (value: string) => void;
  setCloudflareAccessSecretEditing: (value: boolean) => void;
  setCloudflareAccessSecretVisible: (value: boolean) => void;
  retryCloudflareAccessLoad: () => void;
  commitCredentials: () => Promise<boolean>;
  handleTestConnection: () => Promise<boolean>;
  handleSaveAndTestConnection: () => Promise<boolean>;
  discardCredentialDrafts: () => void;
  handleCopyServerUrl: () => Promise<void>;
  onPasswordFocus: () => void;
  onPasswordBlur: () => void;
  focusCredentialsEditor: () => void;
  credentialsSectionErrorMessage: string | null;
};

export function useAccountDetailCredentialsEditor({
  account,
  queryClient,
  t,
}: AccountDetailCredentialsEditorParams): AccountDetailCredentialsEditorResult {
  const [state, dispatch] = useReducer(
    accountDetailCredentialsEditorReducer,
    account,
    createInitialAccountDetailCredentialsEditorState,
  );
  const [successfulConnectionTest, setSuccessfulConnectionTest] = useState<SuccessfulConnectionTest | null>(null);
  const { credServerUrl, credUsername, credPassword, hasSavedPassword, testingConnection, credentialSavePending } =
    state;
  const pendingCredentialSaveRef = useRef<Promise<CredentialCommitOutcome> | null>(null);
  const pendingCredentialSaveRevisionRef = useRef<number | null>(null);
  const pendingConnectionTestRef = useRef(false);
  const cloudflareAccessRequestIdRef = useRef(0);
  const activeAccountIdRef = useRef(account.id);
  const trackedAccountIdRef = useRef(account.id);
  const connectionTestAccountIdRef = useRef(account.id);
  const connectionTestAccountGenerationRef = useRef(0);
  const draftRevisionRef = useRef(state.draftRevision);
  const mountedRef = useRef(true);
  const serverUrlInputRef = useRef<HTMLInputElement>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);
  const [credentialsSectionErrorMessage, setCredentialsSectionErrorMessage] = useState<string | null>(null);
  const [failureRevealRequest, setFailureRevealRequest] = useState<CredentialFailureRevealRequest | null>(null);
  const failureRevealSequenceRef = useRef(0);
  const requestFailureReveal = (failure: CredentialFailureNotice): void => {
    failureRevealSequenceRef.current += 1;
    setFailureRevealRequest({ target: failure.target, sequence: failureRevealSequenceRef.current, failure });
  };
  const requestSectionFailureReveal = (): void => {
    failureRevealSequenceRef.current += 1;
    setFailureRevealRequest({ target: "section", sequence: failureRevealSequenceRef.current, failure: null });
  };
  const persistSectionFailure = (message: string): void => {
    setCredentialsSectionErrorMessage(message);
    requestSectionFailureReveal();
  };
  const showCredentialSaveError = createAccountDetailErrorToast(t, "account.credential_save_failed", {
    persistMessage: persistSectionFailure,
  });
  const showConnectionError = createAccountDetailErrorToast(t, "account.connection_failed", {
    persistMessage: persistSectionFailure,
  });
  const showSavedConnectionError = createAccountDetailErrorToast(t, "account.saved_connection_unconfirmed", {
    persistMessage: persistSectionFailure,
  });
  const showCopyServerUrlError = createAccountDetailErrorToast(t, "account.copy_server_url_failed", {
    persistMessage: setCredentialsSectionErrorMessage,
  });
  const savedPasswordPresence = accountMayHaveSavedPassword(account);
  const passwordDisplayValue = credPassword ?? (hasSavedPassword ? MASKED_PASSWORD_VALUE : "");
  const currentServerUrl = (credServerUrl ?? account.server_url ?? "").trim();
  const {
    validationError: cloudflareAccessValidationError,
    update: cloudflareAccessUpdate,
    dirty: cloudflareAccessDirty,
  } = deriveCloudflareAccessDraftState({
    status: state.cloudflareAccessStatus,
    enabled: state.cloudflareAccessEnabled,
    removalRequested: state.cloudflareAccessRemovalRequested,
    recoveryAction: state.cloudflareAccessRecoveryAction,
    clientId: state.cloudflareAccessClientId,
    clientSecret: state.cloudflareAccessSecret,
    savedClientId: state.savedCloudflareAccessClientId,
    savedOrigin: state.savedCloudflareAccessOrigin,
    serverUrl: currentServerUrl,
  });
  const changedFields = resolveCredentialChangedFields(
    account,
    credServerUrl,
    credUsername,
    credPassword,
    cloudflareAccessDirty,
    {
      clientId: state.cloudflareAccessClientId,
      clientSecret: state.cloudflareAccessSecret,
      savedClientId: state.savedCloudflareAccessClientId,
    },
  );
  const credentialsOrAccessDirty =
    changedFields.serverUrl || changedFields.username || changedFields.password || changedFields.cloudflareAccess;
  const dirtyState: SettingsDirtyStateEntry = {
    owner: "account",
    dirty: credentialsOrAccessDirty,
    pending: credentialSavePending || testingConnection,
    blockingReason:
      credentialSavePending || testingConnection
        ? "account-credentials-pending"
        : credentialsOrAccessDirty
          ? "account-credentials-dirty"
          : null,
  };
  const connectionTestSucceeded = isCurrentSuccessfulConnectionTest(
    successfulConnectionTest,
    account.id,
    connectionTestAccountGenerationRef.current,
    state.draftRevision,
  );
  useLayoutEffect(() => {
    if (connectionTestAccountIdRef.current !== account.id) {
      connectionTestAccountIdRef.current = account.id;
      connectionTestAccountGenerationRef.current += 1;
    }
    activeAccountIdRef.current = account.id;
    draftRevisionRef.current = state.draftRevision;
    if (trackedAccountIdRef.current !== account.id) {
      trackedAccountIdRef.current = account.id;
      setCredentialsSectionErrorMessage(null);
    }
  });

  useEffect(() => {
    dispatch({
      type: "sync-saved-password-presence",
      value: savedPasswordPresence,
    });
  }, [savedPasswordPresence]);

  useEffect(() => {
    if (state.credentialFailure !== null) {
      // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- structured failure replaces generic section copy, docs/react-doctor-warning-classification-249.md#adjust-state-verdict（判定）
      setCredentialsSectionErrorMessage(null);
    }
  }, [state.credentialFailure]);

  const retryCloudflareAccessLoad = useAccountDetailCloudflareAccessLoader({
    account,
    dispatch,
    cloudflareAccessRequestIdRef,
    activeAccountIdRef,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isStaleVerificationRequest = (requestAccountId: string, requestDraftRevision: number): boolean =>
    !mountedRef.current ||
    activeAccountIdRef.current !== requestAccountId ||
    draftRevisionRef.current !== requestDraftRevision;

  const runConnectionVerification = (
    requestAccountId: string,
    requestDraftRevision: number,
    verifiedAccountBase?: AccountDetailCredentialsEditorParams["account"],
  ): Promise<boolean> =>
    runAccountConnectionVerification({
      account,
      queryClient,
      dispatch,
      showConnectionError,
      showSavedConnectionError,
      revealCredentialFailure: requestFailureReveal,
      isStaleVerificationRequest,
      requestAccountId,
      requestDraftRevision,
      verifiedAccountBase,
    });

  const commitCredentialDraft = createCredentialDraftCommitter({
    account,
    queryClient,
    t,
    state,
    dispatch,
    credServerUrl,
    credUsername,
    credPassword,
    cloudflareAccessValidationError,
    cloudflareAccessUpdate,
    cloudflareAccessDirty,
    showCredentialSaveError,
    clearCredentialsSectionError: () => setCredentialsSectionErrorMessage(null),
    revealCredentialFailure: requestFailureReveal,
    pendingCredentialSaveRef,
    pendingCredentialSaveRevisionRef,
    cloudflareAccessRequestIdRef,
    activeAccountIdRef,
    draftRevisionRef,
    mountedRef,
  });

  const discardCredentialDrafts = () => dispatch({ type: "discard-credential-drafts" });

  const commitCredentials = async (): Promise<boolean> => {
    const outcome = await commitCredentialDraft("account.credentials_saved");
    return outcome.saved;
  };

  const verifyConnection = async (saveDraft: boolean): Promise<boolean> => {
    if (pendingConnectionTestRef.current) {
      return false;
    }

    setSuccessfulConnectionTest(null);
    pendingConnectionTestRef.current = true;
    const requestAccountId = account.id;
    const requestAccountGeneration = connectionTestAccountGenerationRef.current;
    const requestDraftRevision = state.draftRevision;
    try {
      const credentialCommit = saveDraft ? await commitCredentialDraft(null) : { saved: true, updatedAccount: null };
      if (!credentialCommit.saved) {
        return false;
      }
      if (
        !mountedRef.current ||
        activeAccountIdRef.current !== requestAccountId ||
        draftRevisionRef.current !== requestDraftRevision
      ) {
        return false;
      }

      dispatch({ type: "set-testing-connection", value: true });
      const verified = await runConnectionVerification(
        requestAccountId,
        requestDraftRevision,
        credentialCommit.updatedAccount ?? undefined,
      );
      if (!verified || connectionTestAccountGenerationRef.current !== requestAccountGeneration) {
        return false;
      }

      setCredentialsSectionErrorMessage(null);
      setSuccessfulConnectionTest({
        accountId: requestAccountId,
        accountGeneration: requestAccountGeneration,
        draftRevision: requestDraftRevision,
      });
      useUiStore.getState().showToast(t("account.connection_success"));
      return true;
    } finally {
      pendingConnectionTestRef.current = false;
      dispatch({ type: "set-testing-connection", value: false });
    }
  };
  const handleTestConnection = () => verifyConnection(false);
  const handleSaveAndTestConnection = () => verifyConnection(true);

  const handleCopyServerUrl = async () => {
    const value = (credServerUrl ?? account.server_url ?? "").trim();
    if (!value) {
      showCopyServerUrlError({
        message: t("account.error_server_url_required"),
      });
      return;
    }

    Result.pipe(
      await copyToClipboard(value),
      Result.inspect(() => {
        setCredentialsSectionErrorMessage(null);
        useUiStore.getState().showToast(t("account.copied_to_clipboard"));
      }),
      Result.inspectError(showCopyServerUrlError),
    );
  };

  const onPasswordFocus = () => {
    if (credPassword === null) {
      dispatch({ type: "set-cred-password", value: "" });
    }
  };

  const onPasswordBlur = () => {
    if (credPassword === "") {
      dispatch({ type: "set-cred-password", value: null });
    }
  };

  const focusCredentialsEditor = () => {
    const requestAccountId = account.id;
    if (!mountedRef.current || activeAccountIdRef.current !== requestAccountId) {
      return;
    }

    focusFirstInput([serverUrlInputRef, usernameInputRef]);
  };

  return {
    credServerUrl,
    credUsername,
    credPassword,
    passwordDisplayValue,
    cloudflareAccessStatus: state.cloudflareAccessStatus,
    cloudflareAccessRecoveryAction: state.cloudflareAccessRecoveryAction,
    cloudflareAccessEnabled: state.cloudflareAccessEnabled,
    cloudflareAccessClientId: state.cloudflareAccessClientId,
    cloudflareAccessSecret: state.cloudflareAccessSecret,
    cloudflareAccessHasSavedSecret: state.savedCloudflareAccessClientId !== null,
    cloudflareAccessSecretEditing: state.cloudflareAccessSecretEditing,
    cloudflareAccessSecretVisible: state.cloudflareAccessSecretVisible,
    cloudflareAccessValidationError,
    credentialFailure: state.credentialFailure,
    cloudflareAccessLoadFailure: state.cloudflareAccessLoadFailure,
    failureRevealRequest,
    testingConnection,
    credentialSavePending,
    connectionTestSucceeded,
    dirtyState,
    changedFields,
    serverUrlInputRef,
    usernameInputRef,
    setCredServerUrl: (value) => {
      setCredentialsSectionErrorMessage(null);
      dispatch({ type: "set-cred-server-url", value });
    },
    setCredUsername: (value) => {
      setCredentialsSectionErrorMessage(null);
      dispatch({ type: "set-cred-username", value });
    },
    setCredPassword: (value) => {
      setCredentialsSectionErrorMessage(null);
      dispatch({ type: "set-cred-password", value });
    },
    setCloudflareAccessRecoveryAction: (value) => dispatch({ type: "set-cloudflare-access-recovery-action", value }),
    setCloudflareAccessEnabled: (value) => dispatch({ type: "set-cloudflare-access-enabled", value }),
    setCloudflareAccessClientId: (value) => dispatch({ type: "set-cloudflare-access-client-id", value }),
    setCloudflareAccessSecret: (value) => dispatch({ type: "set-cloudflare-access-secret", value }),
    setCloudflareAccessSecretEditing: (value) => dispatch({ type: "set-cloudflare-access-secret-editing", value }),
    setCloudflareAccessSecretVisible: (value) => dispatch({ type: "set-cloudflare-access-secret-visible", value }),
    retryCloudflareAccessLoad,
    commitCredentials,
    handleTestConnection,
    handleSaveAndTestConnection,
    discardCredentialDrafts,
    handleCopyServerUrl,
    onPasswordFocus,
    onPasswordBlur,
    focusCredentialsEditor,
    credentialsSectionErrorMessage,
  };
}
