import { useTranslation } from "react-i18next";
import { useOpenLogDir } from "@/components/settings/hooks/use-open-log-dir";
import { useNotificationHistory } from "@/hooks/use-notification-history";
import { formatShortDateTime } from "@/lib/datetime";
import { useUiStore } from "@/stores/ui-store";
import {
  type HistoryAndLogsEntryViewModel,
  HistoryAndLogsSettingsView,
  type HistoryAndLogsStatus,
} from "./history-and-logs-settings-view";

export function HistoryAndLogsSettings() {
  const { t, i18n } = useTranslation("settings");
  const showToast = useUiStore((s) => s.showToast);
  const setSettingsLoading = useUiStore((s) => s.setSettingsLoading);
  const query = useNotificationHistory();
  const { openingLogDir, openLogDirError, handleOpenLogDir } = useOpenLogDir({ t, showToast, setSettingsLoading });
  const status: HistoryAndLogsStatus = query.isPending ? "loading" : query.isError ? "error" : "ready";
  const entries: HistoryAndLogsEntryViewModel[] = (query.data ?? []).map((entry, index) => ({
    key: `${entry.recorded_at}-${index}`,
    recordedAt: entry.recorded_at,
    recordedAtLabel: formatShortDateTime(entry.recorded_at, i18n.language) ?? entry.recorded_at,
    severity: entry.severity,
    message: entry.message,
    accountName: entry.account_name,
    feedTitle: entry.feed_title,
  }));

  return (
    <HistoryAndLogsSettingsView
      title={t("history_and_logs.heading")}
      failuresHeading={t("history_and_logs.failures_heading")}
      description={t("history_and_logs.description")}
      status={status}
      entries={entries}
      loadingLabel={t("history_and_logs.loading")}
      emptyLabel={t("history_and_logs.empty")}
      errorLabel={t("history_and_logs.error")}
      reloadLabel={t("history_and_logs.reload")}
      reloading={query.isFetching}
      warningLabel={t("history_and_logs.severity_warning")}
      errorSeverityLabel={t("history_and_logs.severity_error")}
      accountLabel={t("history_and_logs.account")}
      feedLabel={t("history_and_logs.feed")}
      onReload={() => void query.refetch()}
      logsHeading={t("history_and_logs.logs")}
      openLogDirDescription={t("history_and_logs.open_log_dir_description")}
      openLogDirLabel={t("history_and_logs.open_log_dir")}
      openLogDirActionLabel={openingLogDir ? t("history_and_logs.opening_log_dir") : t("history_and_logs.open_log_dir")}
      openingLogDir={openingLogDir}
      openLogDirError={openLogDirError}
      onOpenLogDir={() => void handleOpenLogDir()}
    />
  );
}
