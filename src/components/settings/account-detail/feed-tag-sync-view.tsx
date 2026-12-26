import { cva } from "class-variance-authority";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagSyncSetting, FeedTagSyncStatus } from "@/api/schemas";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SyncFolderLocation } from "@/components/settings/shared/sync-folder-location";
import { SyncStatusSummary } from "@/components/settings/shared/sync-status-summary";
import { LabeledControlRow, LabeledSwitchRow } from "@/design-system";
import type { useFeedTagSync } from "@/hooks/use-feed-tag-sync";

import { feedTagSyncSummary } from "./feed-tag-sync-summary";

type ResumeProps = {
  changes: FeedTagSyncStatus["changes"];
  disabled: boolean;
  change: (setting: FeedTagSyncSetting) => void;
};

function Resume({ changes, disabled, change }: ResumeProps) {
  const { t } = useTranslation("settings");
  const [selection, setSelection] = useState<string[]>([]);
  const reviewed = changes.map((item) => item.id);
  const chosen = new Set(selection);
  const selected = changes
    .filter((item) => chosen.has(item.id) && (item.requires === null || chosen.has(item.requires)))
    .map((item) => item.id);
  const selectedIds = new Set(selected);
  const choose = (id: string, on: boolean) => {
    setSelection((current) => {
      if (on) return [...current, id];
      const linked = new Set(changes.filter((item) => item.requires === id).map((item) => item.id));
      return current.filter((value) => value !== id && !linked.has(value));
    });
  };
  return (
    <>
      {changes.length > 0 && (
        <>
          <p className="text-sm text-foreground-soft">{t("tag_sync.review")}</p>
          {changes.map((item) => (
            <LabeledSwitchRow
              key={item.id}
              label={t(`tag_sync.edit_${item.action}`, {
                name: item.name,
                feed: item.feed ?? t("tag_sync.unknown"),
              })}
              disabled={disabled || (item.requires !== null && !selectedIds.has(item.requires))}
              checked={selectedIds.has(item.id)}
              onChange={(on) => choose(item.id, on)}
            />
          ))}
        </>
      )}
      <SettingsActionButton disabled={disabled} onClick={() => change({ action: "resume", reviewed, selected })}>
        {selected.length ? t("tag_sync.resume_send", { total: selected.length }) : t("tag_sync.resume")}
      </SettingsActionButton>
    </>
  );
}

type Props = {
  accountId: string;
  status?: FeedTagSyncStatus;
  pending: boolean;
  failed: boolean;
  reason?: ReturnType<typeof useFeedTagSync>["reason"];
  change: (setting: FeedTagSyncSetting) => void;
  retry: ReturnType<typeof useFeedTagSync>["retry"];
};

function FolderActions({ pending, change, status }: Pick<Props, "pending" | "change" | "status">) {
  const { t } = useTranslation("settings");
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm text-foreground-soft">{t("tag_sync.actions_impact")}</p>
      {confirming ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground-soft" role="alert">
            {t("tag_sync.disconnect_note")}
          </p>
          <div className="flex flex-wrap gap-2">
            <SettingsActionButton disabled={pending} onClick={() => setConfirming(false)}>
              {t("tag_sync.cancel")}
            </SettingsActionButton>
            <SettingsActionButton tone="danger" disabled={pending} onClick={() => change({ action: "disconnect" })}>
              {t("tag_sync.disconnect_confirm")}
            </SettingsActionButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!status?.reconnect_required && (
            <SettingsActionButton disabled={pending} onClick={() => change({ action: "change_folder" })}>
              {t("tag_sync.change_folder")}
            </SettingsActionButton>
          )}
          <SettingsActionButton tone="danger" disabled={pending} onClick={() => setConfirming(true)}>
            {t("tag_sync.disconnect")}
          </SettingsActionButton>
        </div>
      )}
    </div>
  );
}

function SyncErrors({ failed, reason }: Pick<Props, "failed" | "reason">) {
  const { t } = useTranslation("settings");
  return (
    <>
      {failed && (
        <SettingsErrorCard message={t(reason && reason !== "unavailable" ? `tag_sync.${reason}` : "tag_sync.failed")} />
      )}
    </>
  );
}

function useSyncFeedback({ pending: configuring, failed, retry }: Pick<Props, "pending" | "failed" | "retry">) {
  const [feedback, setFeedback] = useState<"idle" | "syncing" | "success" | "failed">("idle");
  const retrying = feedback === "syncing";
  const pending = configuring || retrying;
  const handleRetry = async () => {
    if (pending) return;
    setFeedback("syncing");
    try {
      setFeedback((await retry()) ? "success" : "idle");
    } catch {
      setFeedback("failed");
    }
  };
  return {
    pending,
    retrying,
    succeeded: feedback === "success" && !failed,
    hasError: failed || feedback === "failed",
    handleRetry,
    clearFeedback: () => setFeedback("idle"),
  };
}

const summaryStatusVariants = cva("text-sm", {
  variants: {
    attention: {
      true: "text-state-danger-foreground",
      false: "text-foreground-soft",
    },
  },
});

function FolderDetails({ defaultOpen, children }: { defaultOpen: boolean; children: ReactNode }) {
  const { t } = useTranslation("settings");
  const [open, setOpen] = useState(defaultOpen);
  const [prevDefaultOpen, setPrevDefaultOpen] = useState(defaultOpen);
  // Re-open the details when the folder needs reconnecting, without overriding a later manual toggle.
  if (prevDefaultOpen !== defaultOpen) {
    setPrevDefaultOpen(defaultOpen);
    if (defaultOpen) setOpen(true);
  }
  return (
    <details
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) setOpen(event.currentTarget.open);
      }}
      className="group rounded-md border border-border bg-surface-1/60"
    >
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 font-medium">{t("tag_sync.folder_details")}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-foreground-soft group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-border p-3">{children}</div>
    </details>
  );
}

type SyncActionSectionProps = {
  status?: FeedTagSyncStatus;
  pending: boolean;
  retrying: boolean;
  succeeded: boolean;
  handleRetry: () => Promise<void>;
  change: (setting: FeedTagSyncSetting) => void;
};

function SyncConflictReports({
  status,
  pending,
  change,
}: Pick<SyncActionSectionProps, "status" | "pending" | "change">) {
  const { t } = useTranslation("settings");
  if (!status?.enabled) return null;
  return (
    <>
      {status.report.unmatched > 0 && (
        <p role="status" className="text-sm text-foreground-soft">
          {t("tag_sync.unmatched", { total: status.report.unmatched })}
        </p>
      )}
      {status.report.local_conflicts.length > 0 && (
        <p role="status" className="break-words text-sm text-foreground-soft">
          {t("tag_sync.local_conflicts", {
            names: status.report.local_conflicts.join(t("tag_sync.local_conflicts_separator")),
          })}
        </p>
      )}
      {status.report.conflicts.map((pair) => (
        <div key={`${pair.first}:${pair.second}`} className="space-y-2">
          <p className="break-words text-sm">{t("tag_sync.conflict", { name: pair.name })}</p>
          <SettingsActionButton disabled={pending} onClick={() => change({ action: "merge", ...pair })}>
            {t("tag_sync.merge", { name: pair.name })}
          </SettingsActionButton>
        </div>
      ))}
    </>
  );
}

function SyncActionSection({ status, pending, retrying, succeeded, handleRetry, change }: SyncActionSectionProps) {
  const { t } = useTranslation("settings");
  if (status?.reconnect_required) {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("tag_sync.reconnect_required")}
      </p>
    );
  }
  if (status?.configured && !status.enabled) {
    return <Resume changes={status.changes} disabled={pending} change={change} />;
  }
  if (!status?.enabled) return null;
  return (
    <>
      <p className="text-sm text-foreground-soft">{t("tag_sync.auto_sync")}</p>
      <div className="flex flex-wrap gap-2">
        <SettingsLoadingActionButton
          disabled={pending}
          loading={retrying}
          loadingLabel={t("account.syncing_now")}
          success={succeeded}
          successLabel={t("account.sync_now_succeeded")}
          onClick={() => void handleRetry()}
        >
          {t("tag_sync.sync_now")}
        </SettingsLoadingActionButton>
        <SettingsActionButton disabled={pending} onClick={() => change({ action: "pause" })}>
          {t("tag_sync.pause")}
        </SettingsActionButton>
      </div>
      <SyncConflictReports status={status} pending={pending} change={change} />
    </>
  );
}

function SyncStatusRows({
  accountId,
  status,
  pending,
  state,
  change,
}: {
  accountId: string;
  status?: FeedTagSyncStatus;
  pending: boolean;
  state: ReturnType<typeof feedTagSyncSummary>;
  change: (setting: FeedTagSyncSetting) => void;
}) {
  const { t } = useTranslation("settings");
  return (
    <>
      {status && !status.configured && (
        <LabeledControlRow label={t("sync.folder_location")}>
          <SettingsActionButton disabled={pending} onClick={() => change({ action: "choose" })}>
            {t("tag_sync.choose")}
          </SettingsActionButton>
        </LabeledControlRow>
      )}
      {status?.configured && (
        <SyncFolderLocation
          key={status.sync_folder_path ?? status.sync_folder_name ?? "sync-folder"}
          accountId={accountId}
          folderName={status.sync_folder_name}
          folderPath={status.sync_folder_path}
          disabled={pending}
        />
      )}
      <p className="text-sm text-foreground-soft">{t("tag_sync.privacy")}</p>
      <LabeledControlRow label={t("tag_sync.status_label")}>
        <span role="status" className={summaryStatusVariants({ attention: state === "attention" })}>
          {t(`tag_sync.summary_${state}`)}
        </span>
      </LabeledControlRow>
      {status?.configured && <SyncStatusSummary lastSyncAt={status.last_sync_at} outboxCount={status.outbox_count} />}
    </>
  );
}

export function FeedTagSyncView({
  accountId,
  status,
  failed,
  reason,
  pending: configuring,
  change: configure,
  retry,
}: Props) {
  const { t } = useTranslation("settings");
  const { pending, retrying, succeeded, hasError, handleRetry, clearFeedback } = useSyncFeedback({
    pending: configuring,
    failed,
    retry,
  });
  const change = (setting: FeedTagSyncSetting) => {
    clearFeedback();
    configure(setting);
  };
  const state = feedTagSyncSummary({ status, failed: hasError, pending, retrying });

  return (
    <div className="space-y-3">
      <SyncErrors failed={hasError} reason={reason} />
      {failed && !status && (
        <SettingsActionButton disabled={pending} onClick={() => void handleRetry()}>
          {t("tag_sync.retry_status")}
        </SettingsActionButton>
      )}
      <SyncStatusRows accountId={accountId} status={status} pending={pending} state={state} change={change} />
      <SyncActionSection
        status={status}
        pending={pending}
        retrying={retrying}
        succeeded={succeeded}
        handleRetry={handleRetry}
        change={change}
      />
      {status?.other_group_history_only && (
        <p role="status" className="break-words text-sm text-foreground-soft">
          {t("tag_sync.other_group_history_present")}
        </p>
      )}
      {status?.configured && (
        <FolderDetails defaultOpen={Boolean(status.reconnect_required)}>
          <FolderActions status={status} pending={pending} change={change} />
        </FolderDetails>
      )}
    </div>
  );
}
