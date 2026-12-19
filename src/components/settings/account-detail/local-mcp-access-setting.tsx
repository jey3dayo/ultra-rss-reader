import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { LabeledSwitchRow } from "@/design-system";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { AgentInboxSection } from "../agent-inbox";
import { copyMcpClientSettings } from "../lib/mcp-client-settings";
import { McpAccessView } from "../mcp-access-view";

export function LocalMcpAccessSetting({ accountId, canSync = true }: { accountId: string; canSync?: boolean }) {
  const { t } = useTranslation("settings");
  const { status, writeStatus, readGranted, grant, command, retry, statusFetching, statusFailed } =
    useLocalMcpAccess(accountId);
  const supported = status && status !== "unsupported";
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
        {status === "unsupported" && <p>{t("local_mcp.unsupported")}</p>}
        {supported && (
          <>
            {!statusFailed && (
              <p className="font-medium text-foreground">
                {t("local_mcp.read")} · {t(`local_mcp.${status}`)}
              </p>
            )}
            <LabeledSwitchRow
              label={t("local_mcp.standalone")}
              rowClassName="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 lg:grid-cols-[minmax(0,1fr)_auto]"
              checked={readGranted}
              disabled={grant.isPending || (!readGranted && (statusFailed || status === "blocked" || !command))}
              onChange={(enabled) => grant.mutate(enabled)}
            />
            <p>{t("local_mcp.read_tools")}</p>
            {status === "unavailable" && readGranted && writeStatus !== "unavailable" && !statusFailed && (
              <SettingsActionButton disabled={grant.isPending} onClick={() => grant.mutate(true)}>
                {t("local_mcp.retry")}
              </SettingsActionButton>
            )}
            {grant.isError && <SettingsErrorCard message={t("local_mcp.change_failed")} />}
            {!command && <p>{t("local_mcp.missing")}</p>}
            {!statusFailed && status === "enabled" && command && (
              <McpAccessView accountId={accountId} command={command} copy={copyMcpClientSettings} />
            )}
            {!statusFailed && writeStatus === "enabled" && <p>{t("local_mcp.inbox_active")}</p>}
          </>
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
