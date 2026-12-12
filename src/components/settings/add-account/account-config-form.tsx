import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import { runAccountSetupSync } from "@/components/settings/hooks/account-detail/use-account-detail-sync-controls";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import {
  type AddAccountPayload,
  type AddAccountProviderKind,
  type AddAccountValidationError,
  addAccountFormInitialState,
  addAccountFormReducer,
  formatAddAccountValidationError,
  getAddAccountFormConfig,
  isAddAccountFormDirty,
  isAddAccountFormSubmittable,
  matchAddAccountPayload,
} from "@/lib/account/add-account-form";
import { matchCloudflareAccessUpdate } from "@/lib/account/cloudflare-access";
import { isCloudflareAccessRecoveryRequired } from "@/lib/account/cloudflare-access-error";
import { invalidateQueryKeysLogOnly, queryKeys } from "@/lib/query/query-invalidation";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";
import { upsertCachedAccount } from "../account-detail/query-cache";
import { matchAddAccountCommand } from "./account-config-actions";
import { AccountConfigFormView } from "./account-config-form-view";
import { findServiceDefinition } from "./services";

export type AccountConfigFormProps = {
  kind: AddAccountProviderKind;
  onBack: () => void;
  debugState?: {
    name?: string;
    serverUrl?: string;
    username?: string;
    password?: string;
    cloudflareAccessEnabled?: boolean;
    cloudflareAccessClientId?: string;
    submitting?: boolean;
    errorMessage?: string | null;
    submitMessage?: string | null;
  };
};

type AccountConfigUiState = {
  submitting: boolean;
  errorMessage: string | null;
  validationError: AddAccountValidationError | null;
};

type AccountConfigUiAction =
  | { type: "set-submitting"; value: boolean }
  | { type: "set-error-message"; value: string | null }
  | { type: "set-validation-error"; value: AddAccountValidationError | null };

type AddAccountRequestSnapshot = AddAccountPayload & { requestId: number };

const initialAccountConfigUiState: AccountConfigUiState = {
  submitting: false,
  errorMessage: null,
  validationError: null,
};

const ACCOUNT_KIND_TITLE_KEY: Record<AddAccountProviderKind, "account.local" | "account.freshrss"> = {
  Local: "account.local",
  FreshRss: "account.freshrss",
};

function accountConfigUiReducer(state: AccountConfigUiState, action: AccountConfigUiAction): AccountConfigUiState {
  switch (action.type) {
    case "set-submitting":
      return { ...state, submitting: action.value };
    case "set-error-message":
      return { ...state, errorMessage: action.value };
    case "set-validation-error":
      return { ...state, validationError: action.value };
    default:
      return state;
  }
}

function getAddAccountValidationErrorField(
  error: AddAccountValidationError,
): "serverUrl" | "username" | "password" | "cloudflareAccessClientId" | "cloudflareAccessClientSecret" {
  switch (error) {
    case "missing_server_url":
    case "invalid_server_url":
    case "server_url_credentials":
      return "serverUrl";
    case "missing_username":
      return "username";
    case "missing_password":
      return "password";
    case "missing_cloudflare_access_client_id":
      return "cloudflareAccessClientId";
    case "missing_cloudflare_access_client_secret":
      return "cloudflareAccessClientSecret";
    case "cloudflare_access_https_required":
      return "serverUrl";
  }
}

function getFreshRssLiveValidationError(form: {
  kind: AddAccountProviderKind;
  serverUrl: string;
  username: string;
  password: string;
  cloudflareAccessEnabled: boolean;
  cloudflareAccessClientId: string;
  cloudflareAccessClientSecret: string;
}): AddAccountValidationError | null {
  if (form.kind !== "FreshRss") {
    return null;
  }

  const serverUrl = form.serverUrl.trim();
  if (serverUrl.length === 0) {
    return null;
  }

  const serverUrlOnlyPayload = matchAddAccountPayload(
    {
      kind: form.kind,
      name: "",
      serverUrl,
      username: "validation-placeholder",
      password: "validation-placeholder",
    },
    {
      success: () => null,
      failure: (error) => error,
    },
  );
  if (serverUrlOnlyPayload === "invalid_server_url" || serverUrlOnlyPayload === "server_url_credentials") {
    return serverUrlOnlyPayload;
  }

  if (!form.username.trim()) {
    return "missing_username";
  }

  if (!form.password.trim()) {
    return "missing_password";
  }

  return matchCloudflareAccessUpdate<AddAccountValidationError | null>(
    {
      draft: {
        enabled: form.cloudflareAccessEnabled,
        clientId: form.cloudflareAccessClientId,
        clientSecret: form.cloudflareAccessClientSecret,
      },
      serverUrl,
      savedClientId: null,
      savedOrigin: null,
    },
    {
      success: () => null,
      failure: (error) => {
        switch (error) {
          case "client_id_required":
            return "missing_cloudflare_access_client_id";
          case "client_secret_required":
            return "missing_cloudflare_access_client_secret";
          case "https_required":
            return "cloudflare_access_https_required";
        }
      },
    },
  );
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- accepted-risk, docs/react-doctor-complexity-classification.md#AccountConfigForm
export function AccountConfigForm({ kind, onBack, debugState }: AccountConfigFormProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const setSettingsAddAccount = useUiStore((s) => s.setSettingsAddAccount);
  const setSettingsAccountId = useUiStore((s) => s.setSettingsAccountId);
  const qc = useQueryClient();
  const [form, dispatch] = useReducer(addAccountFormReducer, {
    ...addAccountFormInitialState,
    kind,
    name: debugState?.name ?? addAccountFormInitialState.name,
    serverUrl: debugState?.serverUrl ?? addAccountFormInitialState.serverUrl,
    username: debugState?.username ?? addAccountFormInitialState.username,
    password: debugState?.password ?? addAccountFormInitialState.password,
    cloudflareAccessEnabled: debugState?.cloudflareAccessEnabled ?? addAccountFormInitialState.cloudflareAccessEnabled,
    cloudflareAccessClientId:
      debugState?.cloudflareAccessClientId ?? addAccountFormInitialState.cloudflareAccessClientId,
  });
  const [uiState, dispatchUi] = useReducer(accountConfigUiReducer, {
    ...initialAccountConfigUiState,
    submitting: debugState?.submitting ?? initialAccountConfigUiState.submitting,
    errorMessage: debugState?.errorMessage ?? initialAccountConfigUiState.errorMessage,
  });
  const { submitting, errorMessage, validationError } = uiState;
  const submittingRef = useRef(submitting);
  const submittedSuccessfullyRef = useRef(false);
  const mountedRef = useRef(false);
  const submitRequestIdRef = useRef(0);
  const formRef = useRef(form);
  const formConfig = useMemo(() => getAddAccountFormConfig(form.kind), [form.kind]);

  useRegisterSettingsDirtyState({
    owner: "add-account",
    dirty: isAddAccountFormDirty(form),
    pending: false,
    blockingReason: isAddAccountFormDirty(form) ? "add-account-form-dirty" : null,
  });

  const serviceDef = findServiceDefinition(kind);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const isCurrentSubmitSnapshot = (snapshot: AddAccountRequestSnapshot) => {
    const current = formRef.current;
    return (
      mountedRef.current &&
      snapshot.requestId === submitRequestIdRef.current &&
      current.kind === snapshot.kind &&
      current.name === snapshot.name &&
      current.serverUrl === (snapshot.serverUrl ?? "") &&
      current.username === (snapshot.username ?? "") &&
      current.password === (snapshot.password ?? "")
    );
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submittedSuccessfullyRef.current) {
      return;
    }

    dispatchUi({ type: "set-error-message", value: null });
    dispatchUi({ type: "set-validation-error", value: null });
    if (debugState?.submitMessage) {
      dispatchUi({
        type: "set-error-message",
        value: debugState.submitMessage,
      });
      return;
    }

    const payload = matchAddAccountPayload(form, {
      success: (value) => value,
      failure: (error) => {
        const message = t(formatAddAccountValidationError(form.kind, error));
        dispatchUi({ type: "set-error-message", value: message });
        dispatchUi({ type: "set-validation-error", value: error });
        useUiStore.getState().showToast({ message, severity: "error" });
        return null;
      },
    });
    if (payload === null) {
      return;
    }
    const requestSnapshot: AddAccountRequestSnapshot = {
      requestId: submitRequestIdRef.current + 1,
      kind: payload.kind,
      name: form.name,
      serverUrl: form.serverUrl,
      username: form.username,
      password: form.password,
    };
    submitRequestIdRef.current = requestSnapshot.requestId;
    submittingRef.current = true;
    dispatchUi({ type: "set-submitting", value: true });
    useUiStore.getState().startAccountSetupVerification();
    try {
      await matchAddAccountCommand(payload, {
        onFailure: (e) => {
          if (!isCurrentSubmitSnapshot(requestSnapshot)) {
            useUiStore.getState().clearAccountSetup();
            return;
          }

          let message: string;
          if (isCloudflareAccessRecoveryRequired(e)) {
            message = t("account.cloudflare_access_recovery_required");
          } else if (e.type === "Retryable") {
            message = t("account.error_network");
          } else if (e.message.toLowerCase().includes("auth")) {
            message = t("account.error_auth");
          } else if (payload.cloudflareAccess?.action === "replace") {
            message = t("account.cloudflare_access_save_failed");
          } else {
            message = t("account.failed_to_add", {
              message: localizeUserVisibleAppErrorMessage(e.message),
            });
          }
          dispatchUi({ type: "set-error-message", value: message });
          useUiStore.getState().showToast({ message, severity: "error" });
          useUiStore.getState().clearAccountSetup();
        },
        onSuccess: (account) => {
          if (!isCurrentSubmitSnapshot(requestSnapshot)) {
            useUiStore.getState().clearAccountSetup();
            return;
          }

          submittedSuccessfullyRef.current = true;
          dispatch({ type: "setField", field: "cloudflareAccessClientSecret", value: "" });
          upsertCachedAccount(qc, account);
          invalidateQueryKeysLogOnly(qc, [queryKeys.accounts.root, queryKeys.feeds.root]);
          const { selectAccount } = useUiStore.getState();
          selectAccount(account.id);
          setSettingsAccountId(account.id);
          void runAccountSetupSync({
            accountId: account.id,
            queryClient: qc,
            t,
            owner: "add-account",
            shouldApplyFinalUiAction: () => {
              if (!isCurrentSubmitSnapshot(requestSnapshot)) {
                return false;
              }

              const state = useUiStore.getState();
              return (
                state.accountSetupSession?.owner === "add-account" &&
                state.accountSetupSession.state !== "verifying" &&
                state.accountSetupSession.accountId === account.id &&
                state.settingsAccountId === account.id &&
                !state.settingsAddAccount
              );
            },
          });
        },
      });
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        dispatchUi({ type: "set-submitting", value: false });
      }
    }
  };

  const handleFieldChange = (
    field: "name" | "serverUrl" | "username" | "password" | "cloudflareAccessClientId" | "cloudflareAccessClientSecret",
    value: string,
  ) => {
    dispatch({ type: "setField", field, value });
    if (validationError != null && getAddAccountValidationErrorField(validationError) === field) {
      dispatchUi({ type: "set-validation-error", value: null });
    }
  };

  const validationErrorField = validationError != null ? getAddAccountValidationErrorField(validationError) : null;
  const liveValidationError = getFreshRssLiveValidationError(form);
  const resolvedValidationError = validationError ?? liveValidationError;
  const resolvedValidationErrorField =
    resolvedValidationError != null ? getAddAccountValidationErrorField(resolvedValidationError) : validationErrorField;
  const validationErrorMessage =
    resolvedValidationError != null
      ? t(formatAddAccountValidationError(form.kind, resolvedValidationError))
      : undefined;
  const validationErrorFor = (
    field: "serverUrl" | "username" | "password" | "cloudflareAccessClientId" | "cloudflareAccessClientSecret",
  ) => (resolvedValidationErrorField === field ? validationErrorMessage : undefined);
  const handleCloudflareAccessEnabledChange = (value: boolean) => {
    dispatch({ type: "setCloudflareAccessEnabled", value });
    if (
      !value &&
      (validationError === "missing_cloudflare_access_client_id" ||
        validationError === "missing_cloudflare_access_client_secret" ||
        validationError === "cloudflare_access_https_required")
    ) {
      dispatchUi({ type: "set-validation-error", value: null });
    }
  };
  const submitDisabled = !isAddAccountFormSubmittable(form);

  return (
    <AccountConfigFormView
      title={t(ACCOUNT_KIND_TITLE_KEY[kind])}
      backLabel={tc("back")}
      backAriaLabel={t("account.back_to_services")}
      serviceSummary={
        serviceDef
          ? {
              name: t(serviceDef.nameKey),
              description: t(serviceDef.descKey),
              icon: serviceDef.icon,
              iconBg: serviceDef.iconBg,
            }
          : undefined
      }
      accountHeading={t("account.account")}
      accountName={{
        label: t("account.name"),
        name: "account-name",
        value: form.name,
        onChange: (value) => handleFieldChange("name", value),
        placeholder: form.kind,
        disabled: submitting,
      }}
      credentialsSection={
        formConfig.requiresCredentials
          ? {
              heading: t(formConfig.sectionHeadingKey),
              serverUrl: formConfig.showServerUrl
                ? {
                    label: t("account.server_url"),
                    name: "server-url",
                    autoComplete: "url",
                    value: form.serverUrl,
                    onChange: (value) => handleFieldChange("serverUrl", value),
                    placeholder: t("account.server_url_placeholder"),
                    disabled: submitting,
                    errorText: validationErrorFor("serverUrl"),
                  }
                : undefined,
              credential: {
                label: formConfig.credentialLabelKey ? t(formConfig.credentialLabelKey) : "",
                name: formConfig.credentialName ?? "",
                autoComplete: "username",
                value: form.username,
                onChange: (value) => handleFieldChange("username", value),
                disabled: submitting,
                errorText: validationErrorFor("username"),
              },
              password: {
                label: t("account.api_password"),
                name: "password",
                type: "password",
                autoComplete: "current-password",
                value: form.password,
                onChange: (value) => handleFieldChange("password", value),
                disabled: submitting,
                errorText: validationErrorFor("password"),
              },
              cloudflareAccess: {
                label: t("account.cloudflare_access"),
                description: t("account.cloudflare_access_description"),
                enabled: form.cloudflareAccessEnabled,
                onChange: handleCloudflareAccessEnabledChange,
                disabled: submitting,
                clientId: {
                  label: t("account.cloudflare_access_client_id"),
                  name: "cloudflare-access-client-id",
                  autoComplete: "off",
                  value: form.cloudflareAccessClientId,
                  onChange: (value) => handleFieldChange("cloudflareAccessClientId", value),
                  disabled: submitting,
                  errorText: validationErrorFor("cloudflareAccessClientId"),
                },
                clientSecret: {
                  label: t("account.cloudflare_access_secret"),
                  name: "cloudflare-access-client-secret",
                  type: "password",
                  autoComplete: "off",
                  value: form.cloudflareAccessClientSecret,
                  onChange: (value) => handleFieldChange("cloudflareAccessClientSecret", value),
                  disabled: submitting,
                  errorText: validationErrorFor("cloudflareAccessClientSecret"),
                },
              },
            }
          : undefined
      }
      errorMessage={errorMessage}
      cancelLabel={tc("cancel")}
      submitLabel={tc("add")}
      submittingLabel={formConfig.requiresCredentials ? tc("connection_testing") : tc("adding")}
      submitting={submitting}
      submitDisabled={submitDisabled}
      onBack={onBack}
      onCancel={() => setSettingsAddAccount(false)}
      onSubmit={() => void handleSubmit()}
    />
  );
}
