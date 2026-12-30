import { useTranslation } from "react-i18next";
import { formatShortDateTime } from "@/lib/datetime";

type SyncStatusSummaryProps = {
  state: "attention" | "syncing" | "working" | "checking" | "off" | "on" | "paused";
  activity?: SyncActivity | null;
};

type SyncActivity = {
  lastSyncAt?: string | null;
  outboxCount?: number | null;
};

export function SyncStatusSummary({ state, activity }: SyncStatusSummaryProps) {
  const { t } = useTranslation("settings");
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span
        role="status"
        aria-label={t("tag_sync.status_label")}
        className={state === "attention" ? "text-sm text-state-danger-foreground" : "text-sm text-foreground-soft"}
      >
        {t(`tag_sync.summary_${state}`)}
      </span>
      {activity && <SyncActivitySummary {...activity} />}
    </div>
  );
}

function SyncActivitySummary({ lastSyncAt, outboxCount }: SyncActivity) {
  const { t, i18n } = useTranslation("settings");
  const formattedLastSync = formatShortDateTime(lastSyncAt, i18n.language);
  const outboxLabel = outboxCount == null ? t("sync.outbox_unknown") : t("sync.outbox_count", { count: outboxCount });

  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <div className="flex gap-1.5">
        <dt className="text-foreground-soft">{t("sync.last_sync")}</dt>
        <dd className="font-medium text-foreground">{formattedLastSync ?? t("sync.last_sync_never")}</dd>
      </div>
      {outboxCount !== 0 && (
        <div className="flex gap-1.5">
          <dt className="text-foreground-soft">{t("sync.outbox")}</dt>
          <dd className="font-medium text-foreground">{outboxLabel}</dd>
        </div>
      )}
    </dl>
  );
}
