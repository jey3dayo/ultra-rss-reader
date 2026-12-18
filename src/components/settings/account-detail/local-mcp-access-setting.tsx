import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";
import { copyMcpClientSettings } from "../lib/mcp-client-settings";
import { McpAccessView } from "../mcp-access-view";

export function LocalMcpAccessSetting({ accountId }: { accountId: string }) {
  const { t } = useTranslation("settings");
  const { status, change, pending, failed, paired, command, retry, statusFetching, statusFailed } =
    useLocalMcpAccess(accountId);
  if (!status) {
    return statusFailed ? (
      <div className="space-y-2">
        <SettingsErrorCard message={t("local_mcp.check_failed")} />
        <SettingsActionButton disabled={statusFetching} onClick={() => void retry()}>
          {t("local_mcp.retry")}
        </SettingsActionButton>
      </div>
    ) : (
      <p role="status" className="text-sm text-foreground-soft">
        {t("local_mcp.checking")}
      </p>
    );
  }
  if (status === "unsupported") {
    return (
      <p role="status" className="text-sm text-foreground-soft">
        {t("local_mcp.unsupported")}
      </p>
    );
  }
  return (
    <McpAccessView
      status={status}
      paired={paired}
      command={command}
      pending={pending}
      failed={failed}
      recheck={statusFailed ? { pending: statusFetching, run: retry } : undefined}
      change={change}
      copy={copyMcpClientSettings}
    />
  );
}
