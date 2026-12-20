import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { LabeledSwitchRow } from "@/design-system";
import { useFeedTagSync } from "@/hooks/use-feed-tag-sync";
import { useUiStore } from "@/stores/ui-store";

type Props = Pick<ReturnType<typeof useFeedTagSync>, "status" | "pending" | "failed" | "inboxFailed" | "change"> & {
  accountId?: string;
  mcpSupport?: "checking" | "supported" | "unsupported";
  unavailable?: boolean;
  retry: () => void;
  retryInbox?: ReturnType<typeof useFeedTagSync>["retryInbox"];
};

export function AgentInboxSection({
  accountId,
  ...extra
}: { accountId: string } & Pick<Props, "mcpSupport" | "unavailable">) {
  const sync = useFeedTagSync(accountId);
  return (
    <AgentInboxView accountId={accountId} {...sync} {...extra} failed={sync.failed || sync.inboxConfigurationFailed} />
  );
}

export function AgentInboxView({
  accountId,
  status,
  pending,
  change,
  failed,
  inboxFailed,
  retry,
  retryInbox,
  mcpSupport,
  unavailable,
}: Props) {
  const { t } = useTranslation("settings");
  const canEnable = Boolean(status?.enabled) && mcpSupport !== "checking";
  return (
    <div className="min-w-0 space-y-3">
      {inboxFailed && <SettingsErrorCard message={t("tag_sync.inbox_failed")} />}
      {failed && (
        <>
          <SettingsErrorCard message={t("tag_sync.failed")} />
          <SettingsActionButton
            disabled={pending || (retryInbox?.action === "enable_inbox" && !canEnable)}
            onClick={() => void (retryInbox ? retryInbox.run() : retry())}
          >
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
          <AgentInboxStatus status={status} accountId={accountId} />
          <AgentInboxControls
            canEnable={canEnable}
            status={status}
            pending={pending}
            change={change}
            mcpSupport={mcpSupport}
          />
          {unavailable && status.inbox_folder && (
            <SettingsActionButton disabled={pending} onClick={() => change({ action: "enable_inbox" })}>
              {t("local_mcp.retry")}
            </SettingsActionButton>
          )}
        </>
      )}
    </div>
  );
}

function AgentInboxStatus({ status, accountId }: Pick<Props, "accountId"> & { status: NonNullable<Props["status"]> }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <p className="text-sm font-medium">
        {t("local_mcp.json_intake")} ·{" "}
        {t(
          (!status.enabled && status.inbox_folder) || status.inbox_held
            ? "local_mcp.paused"
            : status.inbox_folder
              ? "local_mcp.on"
              : "local_mcp.off",
        )}
      </p>
      {!status.enabled && (
        <div className="space-y-2">
          <p className="text-sm text-foreground-soft">
            {t(
              status.reconnect_required
                ? "tag_sync.reconnect_required"
                : status.configured
                  ? "local_mcp.sync_paused"
                  : "local_mcp.sync_required",
            )}
          </p>
          <SettingsActionButton onClick={() => useUiStore.getState().openSettings("labels", accountId)}>
            {t("nav.labels")}
          </SettingsActionButton>
        </div>
      )}
    </>
  );
}

type AgentInboxProps = Pick<Props, "pending" | "change" | "mcpSupport"> & {
  status: NonNullable<Props["status"]>;
  canEnable: boolean;
};

function AgentInboxControls({ status, pending, change, mcpSupport, canEnable }: AgentInboxProps) {
  const { t } = useTranslation("settings");
  const { enabled, inbox_folder, inbox_held } = status;

  return (
    <>
      <LabeledSwitchRow
        label={t("tag_sync.inbox_heading")}
        rowClassName="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 lg:grid-cols-[minmax(0,1fr)_auto]"
        checked={Boolean(inbox_folder)}
        disabled={pending || (!canEnable && !inbox_folder)}
        onChange={(on) => {
          if (!on || canEnable) change({ action: on ? "enable_inbox" : "disable_inbox" });
        }}
      />
      <ul className="list-disc space-y-1 ps-5 text-sm text-foreground-soft">
        {mcpSupport === "supported" && (
          <>
            {!(enabled && inbox_folder) && <li>{t("local_mcp.inherited")}</li>}
            <li>{t("local_mcp.create_shared")}</li>
            <li>{t("local_mcp.assign_tag")}</li>
          </>
        )}
        <li>{t("local_mcp.intake_scope")}</li>
      </ul>
      <p className="text-sm text-foreground-soft">{t("tag_sync.inbox_note")}</p>
      {enabled && inbox_held && (
        <p role="status" className="text-sm text-foreground-soft">
          {t("tag_sync.inbox_held")}
        </p>
      )}
      {enabled && inbox_folder && (
        <details className="text-sm text-foreground-soft">
          <summary className="cursor-pointer">{t("tag_sync.inbox_path")}</summary>
          <p className="mt-2">
            <code className="break-all">{inbox_folder}</code>
          </p>
        </details>
      )}
    </>
  );
}
