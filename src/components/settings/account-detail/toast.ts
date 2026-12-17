import type { TFunction } from "i18next";
import type { AppError } from "@/api/schemas";
import i18n from "@/lib/i18n";
import { redactProviderRuntimeDiagnosticText } from "@/lib/runtime/diagnostics";
import type { UiDisplayState } from "@/lib/ui/display-state.types";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";

type AccountDetailError = UiDisplayState & Pick<AppError, "kind">;

type AccountDetailErrorToastKey =
  | "account.failed_to_rename"
  | "account.failed_to_update_sync"
  | "account.credential_save_failed"
  | "account.connection_failed"
  | "account.saved_connection_unconfirmed"
  | "account.copy_server_url_failed"
  | "account.sync_failed"
  | "account.failed_to_import_opml"
  | "account.failed_to_export_opml"
  | "account.local_sync_settings_failed"
  | "account.local_sync_export_failed"
  | "account.local_sync_import_failed"
  | "account.failed_to_delete";

type AccountDetailErrorToastOptions = {
  persistMessage?: (message: string) => void;
};

export function formatAccountDetailErrorMessage(
  t: TFunction<"settings">,
  key: AccountDetailErrorToastKey,
  error: AccountDetailError,
): string {
  const isConnectionCheck = key === "account.connection_failed" || key === "account.saved_connection_unconfirmed";
  const message =
    isConnectionCheck && error.kind === "fresh_rss_api_probe_html_response"
      ? i18n.t("errors.api_html_auth")
      : localizeUserVisibleAppErrorMessage(error);
  return t(key, { message: redactProviderRuntimeDiagnosticText(message) });
}

export function createAccountDetailErrorToast(
  t: TFunction<"settings">,
  key: AccountDetailErrorToastKey,
  options?: AccountDetailErrorToastOptions,
) {
  return (error: AccountDetailError) => {
    const message = formatAccountDetailErrorMessage(t, key, error);
    useUiStore.getState().showToast({
      message,
      severity: key === "account.saved_connection_unconfirmed" ? "warning" : "error",
    });
    options?.persistMessage?.(message);
  };
}
