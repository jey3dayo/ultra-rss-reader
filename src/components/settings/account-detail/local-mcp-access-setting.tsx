import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { LabeledSwitchRow } from "@/design-system";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { AgentInboxSection } from "../agent-inbox";
import { copyMcpClientSettings } from "../lib/mcp-client-settings";
import { McpAccessView } from "../mcp-access-view";

type Access = ReturnType<typeof useLocalMcpAccess>;

export function LocalMcpAccessSetting({ accountId, canSync = true }: { accountId: string; canSync?: boolean }) {
  const { t } = useTranslation("settings");
  const access = useLocalMcpAccess(accountId);
  const { status, writeStatus, statusFailed, statusFetching, retry } = access;
  return (
    <>
      <div className="min-w-0 space-y-2 text-sm text-foreground-soft">
        {!status && !statusFailed && <p role="status">{t("local_mcp.checking")}</p>}
        {statusFailed && (
          <>
            <SettingsErrorCard message={t("local_mcp.check_failed")} />
            <SettingsActionButton disabled={statusFetching} onClick={() => void retry()}>
              {t("local_mcp.retry")}
            </SettingsActionButton>
          </>
        )}
        {status === "unsupported" ? (
          <p>{t("local_mcp.unsupported")}</p>
        ) : (
          status && <ReadPermission accountId={accountId} access={access} />
        )}
      </div>
      {canSync && (
        <AgentInboxSection
          accountId={accountId}
          mcpSupport={
            statusFailed || !writeStatus ? "checking" : writeStatus === "unsupported" ? "unsupported" : "supported"
          }
          unavailable={!statusFailed && writeStatus === "unavailable"}
        />
      )}
    </>
  );
}

function ReadPermission({ accountId, access }: { accountId: string; access: Access }) {
  const { t } = useTranslation("settings");
  const { status, writeStatus, command, readGranted, grant, statusFailed } = access;
  const sharedScope = writeStatus === "enabled" || writeStatus === "unavailable";
  return (
    <>
      <LabeledSwitchRow
        label={t("local_mcp.standalone")}
        rowClassName="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 lg:grid-cols-[minmax(0,1fr)_auto]"
        checked={readGranted}
        disabled={grant.isPending || (!readGranted && (statusFailed || status === "blocked" || !command))}
        onChange={(enabled) => grant.mutate(enabled)}
      />
      <ul className="list-disc space-y-1 ps-5">
        <li>{t(sharedScope ? "local_mcp.read_shared_tools" : "local_mcp.read_tools")}</li>
        <li>{t(sharedScope ? "local_mcp.read_shared_labels" : "local_mcp.read_labels")}</li>
      </ul>
      {grant.isError && <SettingsErrorCard message={t("local_mcp.change_failed")} />}
      {!statusFailed && <McpConnection accountId={accountId} access={access} />}
    </>
  );
}

function McpConnection({ accountId, access }: { accountId: string; access: Access }) {
  const { t } = useTranslation("settings");
  const { status, writeStatus, command, readGranted, grant } = access;
  if (status === "blocked") return <p>{t("local_mcp.blocked")}</p>;
  return (
    <>
      {writeStatus === "enabled" && !readGranted && <p>{t("local_mcp.inbox_active")}</p>}
      {!command && <p>{t("local_mcp.missing")}</p>}
      {status === "unavailable" && (
        <>
          <SettingsErrorCard message={t("local_mcp.unavailable")} />
          {readGranted && writeStatus !== "unavailable" && (
            <SettingsActionButton disabled={grant.isPending} onClick={() => grant.mutate(true)}>
              {t("local_mcp.retry")}
            </SettingsActionButton>
          )}
        </>
      )}
      {status === "enabled" && command && (
        <McpAccessView accountId={accountId} command={command} copy={copyMcpClientSettings} />
      )}
    </>
  );
}
