import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LogDirectorySection } from "@/components/settings/shared/log-directory-section";
import { useClearNotificationHistory, useNotificationHistory } from "@/hooks/use-notification-history";
import { formatShortDateTime } from "@/lib/datetime";
import { useUiStore } from "@/stores/ui-store";
import {
  type HistoryAndLogsEntryViewModel,
  HistoryAndLogsSettingsView,
  type HistoryAndLogsStatus,
} from "./history-and-logs-settings-view";

export function HistoryAndLogsSettings() {
  const { t, i18n } = useTranslation("settings");
  const query = useNotificationHistory();
  const showConfirm = useUiStore((state) => state.showConfirm);
  const clearHistory = useClearNotificationHistory();
  const [clearSuccessCount, setClearSuccessCount] = useState(0);
  const status: HistoryAndLogsStatus = query.isPending ? "loading" : query.isError ? "error" : "ready";

  const handleClear = () => {
    showConfirm(
      t("history_and_logs.clear_confirm"),
      () => clearHistory.mutate(undefined, { onSuccess: () => setClearSuccessCount((count) => count + 1) }),
      {
        actionLabel: t("history_and_logs.clear"),
        actionAccessibleLabel: t("history_and_logs.clear_aria_label"),
        variant: "destructive",
      },
    );
  };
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
      clearLabel={t("history_and_logs.clear")}
      clearingLabel={t("history_and_logs.clearing")}
      clearing={clearHistory.isPending}
      clearSuccessCount={clearSuccessCount}
      onClear={handleClear}
      warningLabel={t("history_and_logs.severity_warning")}
      errorSeverityLabel={t("history_and_logs.severity_error")}
      accountLabel={t("history_and_logs.account")}
      feedLabel={t("history_and_logs.feed")}
      onReload={() => void query.refetch()}
      logDirectorySection={<LogDirectorySection />}
    />
  );
}
