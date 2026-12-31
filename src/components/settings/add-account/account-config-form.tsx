import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { type Dispatch, useEffect, useMemo, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { AccountDto, AppError } from "@/api/tauri-commands";
import { runAccountSetupSync } from "@/components/settings/hooks/account-detail/use-account-detail-sync-controls";
import { useRegisterSettingsDirtyState } from "@/components/settings/hooks/use-settings-dirty-state-registry";
import {
  type AddAccountFormAction,
  type AddAccountFormState,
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
import {
  credentialRecoveryMessageKey,
  isCloudflareAccessRecoveryRequired,
} from "@/lib/account/cloudflare-access-error";
import { invalidateQueryKeysLogOnly, queryKeys } from "@/lib/query/query-invalidation";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";
import { upsertCachedAccount } from "../account-detail/query-cache";
import { matchAddAccountCommand } from "./account-config-actions";
import { AccountConfigFormView } from "./account-config-form-view";
import type { AddAccountCredentialsSection } from "./form-view";
import { findServiceDefinition } from "./services";

type AccountConfigDebugState = {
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

export type AccountConfigFormProps = {
  kind: AddAccountProviderKind;
  onBack: () => void;
  debugState?: AccountConfigDebugState;
  guardLeave?: (leave: () => void) => void;
};

const leaveImmediately = (leave: () => void) => leave();

type AccountConfigField =
  "name" | "serverUrl" | "username" | "password" | "cloudflareAccessClientId" | "cloudflareAccessClientSecret";

type AccountConfigCredentialField = Exclude<AccountConfigField, "name">;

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

type AccountConfigValidationDisplay = {
  persistedField: AccountConfigCredentialField | null;
  field: AccountConfigCredentialField | null;
  message: string | undefined;
};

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

function buildInitialAccountFormState(
  kind: AddAccountProviderKind,
  debugState: AccountConfigDebugState | undefined,
): AddAccountFormState {
  return {
    ...addAccountFormInitialState,
    kind,
    name: debugState?.name ?? addAccountFormInitialState.name,
    serverUrl: debugState?.serverUrl ?? addAccountFormInitialState.serverUrl,
    username: debugState?.username ?? addAccountFormInitialState.username,
    password: debugState?.password ?? addAccountFormInitialState.password,
    cloudflareAccessEnabled: debugState?.cloudflareAccessEnabled ?? addAccountFormInitialState.cloudflareAccessEnabled,
    cloudflareAccessClientId:
      debugState?.cloudflareAccessClientId ?? addAccountFormInitialState.cloudflareAccessClientId,
  };
}

function buildInitialAccountConfigUiState(debugState: AccountConfigDebugState | undefined): AccountConfigUiState {
  return {
    ...initialAccountConfigUiState,
    submitting: debugState?.submitting ?? initialAccountConfigUiState.submitting,
    errorMessage: debugState?.errorMessage ?? initialAccountConfigUiState.errorMessage,
  };
}

function getAddAccountValidationErrorField(error: AddAccountValidationError): AccountConfigCredentialField {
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

function getFreshRssLiveValidationError(form: AddAccountFormState): AddAccountValidationError | null {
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

function resolveAccountConfigValidation(
  form: AddAccountFormState,
  validationError: AddAccountValidationError | null,
  t: TFunction<"settings">,
): AccountConfigValidationDisplay {
  const persistedField = validationError === null ? null : getAddAccountValidationErrorField(validationError);
  const resolvedError = validationError ?? getFreshRssLiveValidationError(form);
  if (resolvedError === null) {
    return { persistedField, field: null, message: undefined };
  }
  return {
    persistedField,
    field: getAddAccountValidationErrorField(resolvedError),
    message: t(formatAddAccountValidationError(form.kind, resolvedError)),
  };
}

function errorTextFor(
  validation: AccountConfigValidationDisplay,
  field: AccountConfigCredentialField,
): string | undefined {
  return validation.field === field ? validation.message : undefined;
}

function isCloudflareAccessValidationError(error: AddAccountValidationError | null): boolean {
  return (
    error === "missing_cloudflare_access_client_id" ||
    error === "missing_cloudflare_access_client_secret" ||
    error === "cloudflare_access_https_required"
  );
}

function isCurrentSubmitSnapshot(
  snapshot: AddAccountRequestSnapshot,
  current: AddAccountFormState,
  currentRequestId: number,
  mounted: boolean,
): boolean {
  return (
    mounted &&
    snapshot.requestId === currentRequestId &&
    current.kind === snapshot.kind &&
    current.name === snapshot.name &&
    current.serverUrl === (snapshot.serverUrl ?? "") &&
    current.username === (snapshot.username ?? "") &&
    current.password === (snapshot.password ?? "")
  );
}

function createSubmitRequestSnapshot(
  payload: AddAccountPayload,
  form: AddAccountFormState,
  requestId: number,
): AddAccountRequestSnapshot {
  return {
    requestId,
    kind: payload.kind,
    name: form.name,
    serverUrl: form.serverUrl,
    username: form.username,
    password: form.password,
  };
}

function resolveSubmitFailureMessage(error: AppError, payload: AddAccountPayload, t: TFunction<"settings">): string {
  if (isCloudflareAccessRecoveryRequired(error)) {
    return t(credentialRecoveryMessageKey(error) ?? "account.cloudflare_access_recovery_required");
  }
  if (error.type === "Retryable") {
    return t("account.error_network");
  }
  if (error.message.toLowerCase().includes("auth")) {
    return t("account.error_auth");
  }
  if (payload.cloudflareAccess?.action === "replace") {
    return t("account.cloudflare_access_save_failed");
  }
  return t("account.failed_to_add", {
    message: localizeUserVisibleAppErrorMessage(error.message),
  });
}

function applyAccountSetupSuccess({
  account,
  payload,
  dispatch,
  qc,
  t,
}: {
  account: AccountDto;
  payload: AddAccountPayload;
  dispatch: Dispatch<AddAccountFormAction>;
  qc: QueryClient;
  t: TFunction<"settings">;
}) {
  dispatch({ type: "setField", field: "cloudflareAccessClientSecret", value: "" });
  upsertCachedAccount(qc, account);
  invalidateQueryKeysLogOnly(qc, [queryKeys.accounts.root, queryKeys.feeds.root]);
  const ui = useUiStore.getState();
  if (
    payload.kind === "Local" &&
    account.kind === "Local" &&
    ui.settingsOpen &&
    ui.settingsCategory === "accounts" &&
    ui.settingsAddAccount &&
    ui.settingsFirstRunIntent?.phase === "create"
  ) {
    useUiStore.setState({
      settingsFirstRunIntent: {
        phase: "sync",
        destination: ui.settingsFirstRunIntent.destination,
        accountId: account.id,
      },
    });
  }
  ui.selectAccount(account.id);
  void runAccountSetupSync({
    accountId: account.id,
    queryClient: qc,
    t,
    owner: "add-account",
  });
}

function useAccountConfigSubmit({
  form,
  debugState,
  dispatch,
  dispatchUi,
  initialSubmitting,
  qc,
  t,
}: {
  form: AddAccountFormState;
  debugState: AccountConfigDebugState | undefined;
  dispatch: Dispatch<AddAccountFormAction>;
  dispatchUi: Dispatch<AccountConfigUiAction>;
  initialSubmitting: boolean;
  qc: QueryClient;
  t: TFunction<"settings">;
}) {
  const submittingRef = useRef(initialSubmitting);
  const submittedSuccessfullyRef = useRef(false);
  const mountedRef = useRef(false);
  const submitRequestIdRef = useRef(0);
  const formRef = useRef(form);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const isCurrentSnapshot = (snapshot: AddAccountRequestSnapshot) =>
    isCurrentSubmitSnapshot(snapshot, formRef.current, submitRequestIdRef.current, mountedRef.current);

  return async () => {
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
    const requestSnapshot = createSubmitRequestSnapshot(payload, form, submitRequestIdRef.current + 1);
    submitRequestIdRef.current = requestSnapshot.requestId;
    submittingRef.current = true;
    dispatchUi({ type: "set-submitting", value: true });
    useUiStore.getState().startAccountSetupVerification();
    try {
      await matchAddAccountCommand(payload, {
        onFailure: (e) => {
          if (!isCurrentSnapshot(requestSnapshot)) {
            useUiStore.getState().clearAccountSetup();
            return;
          }

          const message = resolveSubmitFailureMessage(e, payload, t);
          dispatchUi({ type: "set-error-message", value: message });
          useUiStore.getState().showToast({ message, severity: "error" });
          useUiStore.getState().clearAccountSetup();
        },
        onSuccess: (account) => {
          if (!isCurrentSnapshot(requestSnapshot)) {
            useUiStore.getState().clearAccountSetup();
            return;
          }

          submittedSuccessfullyRef.current = true;
          applyAccountSetupSuccess({ account, payload, dispatch, qc, t });
        },
      });
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        dispatchUi({ type: "set-submitting", value: false });
      }
    }
  };
}

function buildServiceSummary(serviceDef: ReturnType<typeof findServiceDefinition>, t: TFunction<"settings">) {
  if (!serviceDef) {
    return undefined;
  }
  return {
    name: t(serviceDef.nameKey),
    description: t(serviceDef.descKey),
    icon: serviceDef.icon,
    iconBg: serviceDef.iconBg,
  };
}

function buildCredentialsSection({
  form,
  formConfig,
  submitting,
  validation,
  onFieldChange,
  onCloudflareAccessEnabledChange,
  t,
}: {
  form: AddAccountFormState;
  formConfig: ReturnType<typeof getAddAccountFormConfig>;
  submitting: boolean;
  validation: AccountConfigValidationDisplay;
  onFieldChange: (field: AccountConfigField, value: string) => void;
  onCloudflareAccessEnabledChange: (value: boolean) => void;
  t: TFunction<"settings">;
}): AddAccountCredentialsSection | undefined {
  if (!formConfig.requiresCredentials) {
    return undefined;
  }
  return {
    heading: t(formConfig.sectionHeadingKey),
    serverUrl: formConfig.showServerUrl
      ? {
          label: t("account.server_url"),
          name: "server-url",
          autoComplete: "url",
          value: form.serverUrl,
          onChange: (value) => onFieldChange("serverUrl", value),
          placeholder: t("account.server_url_placeholder"),
          disabled: submitting,
          errorText: errorTextFor(validation, "serverUrl"),
        }
      : undefined,
    credential: {
      label: formConfig.credentialLabelKey ? t(formConfig.credentialLabelKey) : "",
      name: formConfig.credentialName ?? "",
      autoComplete: "username",
      value: form.username,
      onChange: (value) => onFieldChange("username", value),
      disabled: submitting,
      errorText: errorTextFor(validation, "username"),
    },
    password: {
      label: t("account.api_password"),
      name: "password",
      type: "password",
      autoComplete: "current-password",
      value: form.password,
      onChange: (value) => onFieldChange("password", value),
      disabled: submitting,
      errorText: errorTextFor(validation, "password"),
    },
    cloudflareAccess: {
      label: t("account.cloudflare_access"),
      description: t("account.cloudflare_access_description"),
      enabled: form.cloudflareAccessEnabled,
      onChange: onCloudflareAccessEnabledChange,
      disabled: submitting,
      clientId: {
        label: t("account.cloudflare_access_client_id"),
        name: "cloudflare-access-client-id",
        autoComplete: "off",
        value: form.cloudflareAccessClientId,
        onChange: (value) => onFieldChange("cloudflareAccessClientId", value),
        disabled: submitting,
        errorText: errorTextFor(validation, "cloudflareAccessClientId"),
      },
      clientSecret: {
        label: t("account.cloudflare_access_secret"),
        name: "cloudflare-access-client-secret",
        type: "password",
        autoComplete: "off",
        value: form.cloudflareAccessClientSecret,
        onChange: (value) => onFieldChange("cloudflareAccessClientSecret", value),
        disabled: submitting,
        errorText: errorTextFor(validation, "cloudflareAccessClientSecret"),
      },
    },
  };
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- accepted-risk, docs/react-doctor-complexity-classification.md#AccountConfigForm
export function AccountConfigForm({ kind, onBack, debugState, guardLeave }: AccountConfigFormProps) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const setSettingsAddAccount = useUiStore((s) => s.setSettingsAddAccount);
  const qc = useQueryClient();
  const [form, dispatch] = useReducer(addAccountFormReducer, buildInitialAccountFormState(kind, debugState));
  const [uiState, dispatchUi] = useReducer(accountConfigUiReducer, buildInitialAccountConfigUiState(debugState));
  const { submitting, errorMessage, validationError } = uiState;
  const formConfig = useMemo(() => getAddAccountFormConfig(form.kind), [form.kind]);

  useRegisterSettingsDirtyState({
    owner: "add-account",
    dirty: isAddAccountFormDirty(form),
    pending: false,
    blockingReason: isAddAccountFormDirty(form) ? "add-account-form-dirty" : null,
  });

  const handleSubmit = useAccountConfigSubmit({
    form,
    debugState,
    dispatch,
    dispatchUi,
    initialSubmitting: submitting,
    qc,
    t,
  });

  const serviceDef = findServiceDefinition(kind);
  const validation = resolveAccountConfigValidation(form, validationError, t);

  const handleFieldChange = (field: AccountConfigField, value: string) => {
    dispatch({ type: "setField", field, value });
    if (validation.persistedField === field) {
      dispatchUi({ type: "set-validation-error", value: null });
    }
  };

  const handleCloudflareAccessEnabledChange = (value: boolean) => {
    dispatch({ type: "setCloudflareAccessEnabled", value });
    if (!value && isCloudflareAccessValidationError(validationError)) {
      dispatchUi({ type: "set-validation-error", value: null });
    }
  };

  return (
    <AccountConfigFormView
      title={t(ACCOUNT_KIND_TITLE_KEY[kind])}
      backLabel={tc("back")}
      backAriaLabel={t("account.back_to_services")}
      serviceSummary={buildServiceSummary(serviceDef, t)}
      accountHeading={t("account.account")}
      accountName={{
        label: t("account.name"),
        name: "account-name",
        value: form.name,
        onChange: (value) => handleFieldChange("name", value),
        placeholder: form.kind,
        disabled: submitting,
      }}
      credentialsSection={buildCredentialsSection({
        form,
        formConfig,
        submitting,
        validation,
        onFieldChange: handleFieldChange,
        onCloudflareAccessEnabledChange: handleCloudflareAccessEnabledChange,
        t,
      })}
      errorMessage={errorMessage}
      cancelLabel={tc("cancel")}
      submitLabel={tc("add")}
      submittingLabel={tc("adding")}
      setupProgressNote={kind === "FreshRss" && submitting ? t("account.setup_freshrss_saving") : undefined}
      submitting={submitting}
      submitDisabled={!isAddAccountFormSubmittable(form)}
      onBack={() => (guardLeave ?? leaveImmediately)(onBack)}
      onCancel={() => (guardLeave ?? leaveImmediately)(() => setSettingsAddAccount(false))}
      onSubmit={() => void handleSubmit()}
    />
  );
}
