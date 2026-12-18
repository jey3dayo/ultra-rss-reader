import { ChevronDown } from "lucide-react";
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagSyncSetting, FeedTagSyncStatus } from "@/api/schemas";
import { SettingsLoadingActionButton } from "@/components/settings/settings-loading-action-button";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSwitchRow } from "@/design-system";
import type { useFeedTagSync } from "@/hooks/use-feed-tag-sync";

import { FeedTagSyncDisclosureContext } from "./feed-tag-sync-disclosure-context";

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
  status?: FeedTagSyncStatus;
  pending: boolean;
  failed: boolean;
  inboxFailed?: boolean;
  reason?: ReturnType<typeof useFeedTagSync>["reason"];
  change: (setting: FeedTagSyncSetting) => void;
  retry: ReturnType<typeof useFeedTagSync>["retry"];
};

type AgentInboxProps = Pick<Props, "pending" | "change"> & {
  status: FeedTagSyncStatus;
};

function AgentInboxControls({ status, pending, change }: AgentInboxProps) {
  const { t } = useTranslation("settings");
  const { enabled, inbox_folder, inbox_held } = status;
  if (!status.configured) return null;

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <h3 className="text-sm font-medium text-foreground">{t("tag_sync.inbox_heading")}</h3>
      <LabeledSwitchRow
        label={t("tag_sync.inbox_enable")}
        description={t("tag_sync.inbox_note")}
        descriptionPlacement="below"
        rowClassName="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 lg:grid-cols-[minmax(0,1fr)_auto]"
        checked={Boolean(inbox_folder)}
        disabled={pending || (!enabled && !inbox_folder)}
        onChange={(on) => {
          if (!on || enabled) change({ action: on ? "enable_inbox" : "disable_inbox" });
        }}
      />
      {enabled && inbox_held && (
        <p role="status" className="text-sm text-foreground-soft">
          {t("tag_sync.inbox_held")}
        </p>
      )}
      {enabled && inbox_folder && (
        <p className="break-all text-sm">
          {t("tag_sync.inbox_path")} <code>{inbox_folder}</code>
        </p>
      )}
    </div>
  );
}

function FolderActions({ pending, change }: Pick<Props, "pending" | "change">) {
  const { t } = useTranslation("settings");
  const [confirming, setConfirming] = useState(false);
  if (confirming)
    return (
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
    );
  return (
    <div className="flex flex-wrap gap-2">
      <SettingsActionButton disabled={pending} onClick={() => change({ action: "change_folder" })}>
        {t("tag_sync.change_folder")}
      </SettingsActionButton>
      <SettingsActionButton tone="danger" disabled={pending} onClick={() => setConfirming(true)}>
        {t("tag_sync.disconnect")}
      </SettingsActionButton>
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

function feedTagSyncSummary({
  status,
  failed,
  inboxFailed,
  pending,
  retrying,
}: Pick<Props, "status" | "failed" | "inboxFailed" | "pending"> & { retrying: boolean }) {
  if (
    failed ||
    inboxFailed ||
    (status?.enabled &&
      (status.report.unmatched || status.report.local_conflicts || status.report.conflicts.length || status.inbox_held))
  ) {
    return "attention";
  }
  if (retrying && status?.enabled) return "syncing";
  if (pending) return status ? "working" : "checking";
  if (!status?.configured) return "off";
  return status.enabled ? "on" : "paused";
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

export function FeedTagSyncView({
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
      {status?.configured && !status.enabled && <Resume changes={status.changes} disabled={pending} change={change} />}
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
          {status.report.unmatched > 0 && (
            <p role="status" className="text-sm text-foreground-soft">
              {t("tag_sync.unmatched", { total: status.report.unmatched })}
            </p>
          )}
          {status.report.local_conflicts > 0 && (
            <p role="status" className="text-sm text-foreground-soft">
              {t("tag_sync.local_conflicts", { total: status.report.local_conflicts })}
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
      {status?.configured && <FolderActions pending={pending} change={change} />}
      {status && <AgentInboxControls status={status} pending={pending} change={change} />}
    </>
  );

  if (disclosure) {
    return (
      <details className="group rounded-md border border-border bg-surface-1/60">
        <summary className="flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 font-medium">{t("tag_sync.heading")}</span>
          <span
            role="status"
            className={state === "attention" ? "text-xs text-state-danger-foreground" : "text-xs text-foreground-soft"}
          >
            {t(`tag_sync.summary_${state}`)}
          </span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-foreground-soft group-open:rotate-180" />
        </summary>
        <div className="space-y-3 border-t border-border p-3">
          <p className="text-sm text-foreground-soft">{t("tag_sync.privacy")}</p>
          {controls}
        </div>
      </details>
    );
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
