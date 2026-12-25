import { cva } from "class-variance-authority";
import { ChevronDown } from "lucide-react";
import { type ReactNode, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagSyncSetting, FeedTagSyncStatus } from "@/api/schemas";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { SyncFolderLocation } from "@/components/settings/shared/sync-folder-location";
import { SyncStatusSummary } from "@/components/settings/shared/sync-status-summary";
import { LabeledSwitchRow } from "@/design-system";
import type { useFeedTagSync } from "@/hooks/use-feed-tag-sync";

import { FeedTagSyncDisclosureContext } from "./feed-tag-sync-disclosure-context";
import { feedTagSyncSummary } from "./feed-tag-sync-summary";

type ResumeProps = {
  changes: FeedTagSyncStatus["changes"];
  disabled: boolean;
  change: (setting: FeedTagSyncSetting) => void;
};

function Resume({ changes, disabled, change }: ResumeProps) {
  const { t } = useTranslation("settings");
  const [selection, setSelected] = useState<string[]>([]);
  const reviewed = changes.map((item) => item.id);
  const chosen = new Set(selection);
  const selected = changes
    .filter((item) => chosen.has(item.id) && (item.requires === null || chosen.has(item.requires)))
    .map((item) => item.id);
  const selectedIds = new Set(selected);
  const choose = (id: string, on: boolean) => {
    setSelected((current) => {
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
  inboxFailed?: boolean;
  reason?: ReturnType<typeof useFeedTagSync>["reason"];
  change: (setting: FeedTagSyncSetting) => void;
  retry: ReturnType<typeof useFeedTagSync>["retry"];
};

function FolderActions({
  accountId,
  pending,
  change,
  status,
}: Pick<Props, "accountId" | "pending" | "change" | "status">) {
  const { t } = useTranslation("settings");
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="space-y-3">
      <SyncFolderLocation
        key={status?.sync_folder_name ?? "sync-folder"}
        accountId={accountId}
        folderName={status?.sync_folder_name}
        disabled={pending}
      />
      <SyncStatusSummary lastSyncAt={status?.last_sync_at} outboxCount={status?.outbox_count} />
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

function SyncErrors({ failed, inboxFailed, reason }: Pick<Props, "failed" | "inboxFailed" | "reason">) {
  const { t } = useTranslation("settings");
  return (
    <>
      {inboxFailed && <SettingsErrorCard message={t("tag_sync.inbox_failed")} />}
      {failed && (
        <SettingsErrorCard message={t(reason && reason !== "unavailable" ? `tag_sync.${reason}` : "tag_sync.failed")} />
      )}
    </>
  );
}

function useSyncFeedback({
  pending: configuring,
  failed,
  inboxFailed,
  retry,
}: Pick<Props, "pending" | "failed" | "inboxFailed" | "retry">) {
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
    succeeded: feedback === "success" && !failed && !inboxFailed,
    hasError: failed || feedback === "failed",
    handleRetry,
    clearFeedback: () => setFeedback("idle"),
  };
}

const summaryStatusVariants = cva("text-xs", {
  variants: {
    attention: {
      true: "text-state-danger-foreground",
      false: "text-foreground-soft",
    },
  },
});

function FeedTagSyncDisclosure({
  state,
  children,
}: {
  state: ReturnType<typeof feedTagSyncSummary>;
  children: ReactNode;
}) {
  const { t } = useTranslation("settings");
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const [prevAttention, setPrevAttention] = useState(state === "attention");
  const attention = state === "attention";
  // Reset the manual override when attention-ness changes: entering attention
  // re-opens by default, leaving it collapses, and neither persists as a
  // manual choice. Render-phase update, so the reset lands before commit.
  if (prevAttention !== attention) {
    setPrevAttention(attention);
    setManualOpen(null);
  }
  const open = manualOpen ?? attention;
  return (
    <details
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) setManualOpen(event.currentTarget.open);
      }}
      className="group rounded-md border border-border bg-surface-1/60"
    >
      <summary className="flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 font-medium">{t("tag_sync.heading")}</span>
        <span role="status" className={summaryStatusVariants({ attention: state === "attention" })}>
          {t(`tag_sync.summary_${state}`)}
        </span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-foreground-soft group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-border p-3">
        <p className="text-sm text-foreground-soft">{t("tag_sync.privacy")}</p>
        {children}
      </div>
    </details>
  );
}

export function FeedTagSyncView({
  accountId,
  status,
  failed,
  inboxFailed,
  reason,
  pending: configuring,
  change: configure,
  retry,
}: Props) {
  const { t } = useTranslation("settings");
  const disclosure = useContext(FeedTagSyncDisclosureContext);
  const { pending, retrying, succeeded, hasError, handleRetry, clearFeedback } = useSyncFeedback({
    pending: configuring,
    failed,
    inboxFailed,
    retry,
  });
  const change = (setting: FeedTagSyncSetting) => {
    clearFeedback();
    configure(setting);
  };
  const state = feedTagSyncSummary({ status, failed: hasError, inboxFailed, pending, retrying });
  const controls = (
    <>
      <SyncErrors failed={hasError} inboxFailed={inboxFailed} reason={reason} />
      {failed && !status && (
        <SettingsActionButton disabled={pending} onClick={() => void handleRetry()}>
          {t("tag_sync.retry_status")}
        </SettingsActionButton>
      )}
      {status && !status.configured && (
        <SettingsActionButton disabled={pending} onClick={() => change({ action: "choose" })}>
          {t("tag_sync.choose")}
        </SettingsActionButton>
      )}
      {status?.reconnect_required ? (
        <p role="status" className="text-sm text-foreground-soft">
          {t("tag_sync.reconnect_required")}
        </p>
      ) : (
        status?.configured && !status.enabled && <Resume changes={status.changes} disabled={pending} change={change} />
      )}
      {status?.other_group_history_only && (
        <p role="status" className="break-words text-sm text-foreground-soft">
          {t("tag_sync.other_group_history_present")}
        </p>
      )}
      {status?.enabled && (
        <>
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
          {status.inbox_held && (
            <p role="status" className="text-sm text-foreground-soft">
              {t("tag_sync.inbox_held")}
            </p>
          )}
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
      )}
      {status?.configured && <FolderActions accountId={accountId} status={status} pending={pending} change={change} />}
    </>
  );

  if (disclosure) {
    return <FeedTagSyncDisclosure state={state}>{controls}</FeedTagSyncDisclosure>;
  }

  return (
    <SettingsSection
      heading={t("tag_sync.heading")}
      note={t("tag_sync.privacy")}
      surface="flat"
      className="mb-6 sm:mb-7"
    >
      {controls}
    </SettingsSection>
  );
}
