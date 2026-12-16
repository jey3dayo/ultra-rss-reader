import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagSyncSetting, FeedTagSyncStatus } from "@/api/schemas";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSwitchRow } from "@/design-system";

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
  reason?: "limit" | "unsupported_folder" | "unavailable" | null;
  change: (setting: FeedTagSyncSetting) => void;
  retry: () => void;
};

type AgentInboxProps = Pick<Props, "pending" | "change"> & {
  status: FeedTagSyncStatus;
};

function AgentInboxControls({ status, pending, change }: AgentInboxProps) {
  const { t } = useTranslation("settings");
  const { enabled, inbox_folder, inbox_held } = status;
  if (!status.configured) return null;

  return (
    <div className="space-y-2">
      <p className="text-sm text-foreground-soft">{t("tag_sync.inbox_note")}</p>
      <LabeledSwitchRow
        label={t("tag_sync.inbox_enable")}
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
  const message =
    reason === "limit"
      ? "tag_sync.limit"
      : reason === "unsupported_folder"
        ? "tag_sync.unsupported_folder"
        : "tag_sync.failed";
  return (
    <>
      {inboxFailed && <SettingsErrorCard message={t("tag_sync.inbox_failed")} />}
      {failed && <SettingsErrorCard message={t(message)} />}
    </>
  );
}

export function FeedTagSyncView({ status, failed, inboxFailed, reason, pending, change, retry }: Props) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection
      heading={t("tag_sync.heading")}
      note={t("tag_sync.privacy")}
      surface="flat"
      className="mb-6 sm:mb-7"
    >
      <SyncErrors failed={failed} inboxFailed={inboxFailed} reason={reason} />
      {failed && !status && (
        <SettingsActionButton disabled={pending} onClick={() => void retry()}>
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
            <SettingsActionButton disabled={pending} onClick={() => void retry()}>
              {t("tag_sync.sync_now")}
            </SettingsActionButton>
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
    </SettingsSection>
  );
}
