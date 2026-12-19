import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { AgentInboxSection } from "../agent-inbox";
import { copyMcpClientSettings } from "../lib/mcp-client-settings";
import { McpAccessView } from "../mcp-access-view";

export function LocalMcpAccessSetting({ accountId }: { accountId: string }) {
  const { t } = useTranslation("settings");
  const { status, command, retry, statusFetching, statusFailed } = useLocalMcpAccess(accountId);
  return (
    <AgentInboxSection
      accountId={accountId}
      mcpSupport={status === "unsupported" ? "unsupported" : status ? "supported" : "checking"}
      unavailable={status === "unavailable"}
    >
      {!status && !statusFailed && (
        <p role="status" className="text-sm text-foreground-soft">
          {t("local_mcp.checking")}
        </p>
      )}
      {statusFailed && (
        <div className="space-y-2">
          <SettingsErrorCard message={t("local_mcp.check_failed")} />
          <SettingsActionButton disabled={statusFetching} onClick={() => void retry()}>
            {t("local_mcp.retry")}
          </SettingsActionButton>
        </div>
      )}
      {status === "unsupported" && <p className="text-sm text-foreground-soft">{t("local_mcp.unsupported")}</p>}
      {status === "enabled" &&
        (command ? (
          <McpAccessView accountId={accountId} command={command} copy={copyMcpClientSettings} />
        ) : (
          <p className="text-sm text-foreground-soft">{t("local_mcp.missing")}</p>
        ))}
    </AgentInboxSection>
  );
}
