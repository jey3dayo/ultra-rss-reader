import { useTranslation } from "react-i18next";
import { formatShortDateTime } from "@/lib/datetime";

type SyncStatusSummaryProps = {
  lastSyncAt?: string | null;
  outboxCount?: number | null;
};

export function SyncStatusSummary({ lastSyncAt, outboxCount }: SyncStatusSummaryProps) {
  const { t, i18n } = useTranslation("settings");
  const formattedLastSync = formatShortDateTime(lastSyncAt, i18n.language);
  const outboxLabel = outboxCount == null ? t("sync.outbox_unknown") : t("sync.outbox_count", { count: outboxCount });

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md border border-border bg-surface-1/60 px-3 py-2 text-sm">
      <dt className="text-foreground-soft">{t("sync.last_sync")}</dt>
      <dd className="font-medium text-foreground">{formattedLastSync ?? t("sync.last_sync_never")}</dd>
      <dt className="text-foreground-soft">{t("sync.outbox")}</dt>
      <dd className="font-medium text-foreground">{outboxLabel}</dd>
    </dl>
  );
}
