import i18n from "@/lib/i18n";
import { redactProviderRuntimeDiagnosticText } from "@/lib/runtime/diagnostics";
import { getSettingsDirtyStateSnapshot } from "@/lib/settings/settings-dirty-state-registry";
import type { SyncFeedback } from "@/lib/sync/sync-result-feedback";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import type { ToastAction, ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";
import { createFetchErrorsToastAction } from "./fetch-errors-navigation";

function createAccountSettingsToastAction(label: string, accountId?: string | null): ToastAction {
  return {
    label,
    onClick: () => {
      const store = useUiStore.getState();
      const dirtyState = getSettingsDirtyStateSnapshot();
      if (store.settingsOpen && (dirtyState.dirty || dirtyState.pending)) return;
      if (accountId) store.openSettingsAccount(accountId);
      else store.openSettings("accounts");
    },
  };
}

export function createHistoryAndLogsToastAction(): ToastAction {
  return {
    label: i18n.t("settings:nav.history_and_logs"),
    onClick: () => {
      const store = useUiStore.getState();
      const dirtyState = getSettingsDirtyStateSnapshot();
      if (store.settingsOpen && (dirtyState.dirty || dirtyState.pending)) return;
      store.openSettings("history_and_logs");
    },
  };
}

export function createSyncFeedbackHistoryToastAction(feedback: SyncFeedback): ToastAction | null {
  if (
    feedback.kind === "partial-failure" ||
    feedback.kind === "retry-scheduled" ||
    feedback.kind === "retry-pending" ||
    feedback.kind === "warnings"
  ) {
    return createHistoryAndLogsToastAction();
  }
  return null;
}

export function createSyncFeedbackToastActions(
  feedback: SyncFeedback,
  labels: { accountSettings: string; localFeedErrors: string },
): ToastAction[] {
  const actions: ToastAction[] = [];
  if (feedback.kind === "partial-failure" || feedback.requiresAccountSettings) {
    actions.push(createAccountSettingsToastAction(labels.accountSettings, feedback.accountSettingsAccountId));
  }
  if (feedback.localFeedSyncFailureAccountId) {
    const action = createFetchErrorsToastAction(feedback.localFeedSyncFailureAccountId, labels.localFeedErrors);
    if (action) actions.push(action);
  }
  const historyAction = createSyncFeedbackHistoryToastAction(feedback);
  if (historyAction) actions.push(historyAction);
  return actions;
}

export function buildManualSyncFailureToast(
  error: Parameters<typeof localizeUserVisibleAppErrorMessage>[0],
  accountId?: string | null,
): ToastData {
  return {
    message: i18n.t("sidebar:sync_failed_with_message", {
      message: redactProviderRuntimeDiagnosticText(localizeUserVisibleAppErrorMessage(error)),
    }),
    severity: "error",
    persistent: true,
    variant: "sync-recovery",
    actions: [
      createAccountSettingsToastAction(i18n.t("sidebar:account_settings"), accountId),
      createHistoryAndLogsToastAction(),
    ],
  };
}
