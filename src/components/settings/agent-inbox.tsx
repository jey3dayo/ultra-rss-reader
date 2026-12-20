import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { LocalMcpAccessFailure } from "@/components/settings/shared/local-mcp-access-failure";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { LabeledSwitchRow } from "@/design-system";
import { useFeedTagSync, useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { useUiStore } from "@/stores/ui-store";

type McpSupport = "checking" | "supported" | "unsupported";

type Props = Pick<ReturnType<typeof useFeedTagSync>, "status" | "pending" | "failed" | "inboxFailed" | "change"> & {
  mcpSupport?: McpSupport;
  unavailable?: boolean;
  accessFailure?: ReactNode;
  retry: () => void;
  retryInbox?: ReturnType<typeof useFeedTagSync>["retryInbox"];
};

function mcpSupportFor(writeStatus: ReturnType<typeof useLocalMcpAccess>["writeStatus"], failed: boolean): McpSupport {
  if (failed || !writeStatus) return "checking";
  return writeStatus === "unsupported" ? "unsupported" : "supported";
}

export function AgentInboxSection({ accountId }: { accountId: string }) {
  const sync = useFeedTagSync(accountId);
  const access = useLocalMcpAccess(accountId);
  return (
    <AgentInboxView
      {...sync}
      failed={sync.failed || sync.inboxConfigurationFailed}
      mcpSupport={mcpSupportFor(access.writeStatus, access.statusFailed)}
      unavailable={!access.statusFailed && access.writeStatus === "unavailable"}
      accessFailure={
        access.statusFailed ? <LocalMcpAccessFailure retrying={access.statusFetching} retry={access.retry} /> : null
      }
    />
  );
}

export function AgentInboxSummary({ accountId }: { accountId: string }) {
  const { t } = useTranslation("settings");
  const { status } = useFeedTagSync(accountId);
  const state = t(status?.enabled && status.inbox_folder ? "local_mcp.on" : "local_mcp.off");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="status" className="text-sm text-foreground-soft">
        {t("local_mcp.json_intake_status", { state })}
      </p>
      <SettingsActionButton size="compact" onClick={() => useUiStore.getState().openSettings("sync", accountId)}>
        {t("tag_sync.open_settings")}
      </SettingsActionButton>
    </div>
  );
}

export function AgentInboxView({
  status,
  pending,
  change,
  failed,
  inboxFailed,
  retry,
  retryInbox,
  mcpSupport,
  unavailable,
  accessFailure,
}: Props) {
  const { t } = useTranslation("settings");
  const canEnable = Boolean(status?.enabled) && mcpSupport !== "checking";
  return (
    <div className="min-w-0 space-y-3">
      {accessFailure}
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
          <AgentInboxStatus status={status} />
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

function inboxStatusKey(status: NonNullable<Props["status"]>) {
  if ((!status.enabled && status.inbox_folder) || status.inbox_held) return "local_mcp.paused";
  return status.inbox_folder ? "local_mcp.on" : "local_mcp.off";
}

function inboxNoticeKey(status: NonNullable<Props["status"]>) {
  if (status.reconnect_required) return "tag_sync.reconnect_required";
  return status.configured ? "local_mcp.sync_paused" : "local_mcp.sync_required";
}

function AgentInboxStatus({ status }: { status: NonNullable<Props["status"]> }) {
  const { t } = useTranslation("settings");
  return (
    <p className="text-sm font-medium">
      {t("local_mcp.json_intake")} · {t(inboxStatusKey(status))}
    </p>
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
      {!enabled && <p className="text-sm text-foreground-soft">{t(inboxNoticeKey(status))}</p>}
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
