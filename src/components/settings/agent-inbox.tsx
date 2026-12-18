import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSwitchRow } from "@/design-system";
import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";

type Props = Pick<ReturnType<typeof useFeedTagSync>, "status" | "pending" | "failed" | "inboxFailed" | "change"> & {
  retry: () => void;
  retryInbox?: ReturnType<typeof useFeedTagSync>["retryInbox"];
};

export function AgentInboxSection({ accountId }: { accountId: string }) {
  const sync = useFeedTagSync(accountId);
  return <AgentInboxView {...sync} failed={sync.failed || sync.inboxConfigurationFailed} />;
}

export function AgentInboxView({ status, pending, change, failed, inboxFailed, retry, retryInbox }: Props) {
  const { t } = useTranslation("settings");
  return (
    <SettingsSection heading={t("tag_sync.inbox_heading")} surface="flat" contentClassName="space-y-2">
      {inboxFailed && <SettingsErrorCard message={t("tag_sync.inbox_failed")} />}
      {failed && (
        <>
          <SettingsErrorCard message={t("tag_sync.failed")} />
          <SettingsActionButton disabled={pending} onClick={() => void (retryInbox ? retryInbox.run() : retry())}>
            {t(retryInbox ? `local_mcp.retry_${retryInbox.action}` : "tag_sync.retry_status")}
          </SettingsActionButton>
        </>
      )}
      {!status && pending && (
        <p role="status" className="text-sm text-foreground-soft">
          {t("local_mcp.checking")}
        </p>
      )}
      {status && (
        <>
          <p className="text-sm text-foreground-soft">
            {t(status.enabled ? "local_mcp.intake_scope" : "local_mcp.sync_required")}
          </p>
          <AgentInboxControls status={status} pending={pending} change={change} />
        </>
      )}
    </SettingsSection>
  );
}

type AgentInboxProps = Pick<Props, "pending" | "change"> & {
  status: NonNullable<Props["status"]>;
};

function AgentInboxControls({ status, pending, change }: AgentInboxProps) {
  const { t } = useTranslation("settings");
  const { enabled, inbox_folder, inbox_held } = status;

  return (
    <>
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
    </>
  );
}
