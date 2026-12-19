import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSwitchRow } from "@/design-system";
import type { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";

type Access = ReturnType<typeof useLocalMcpAccess>;
type Props = Pick<Access, "paired" | "command" | "pending" | "failed" | "change"> & {
  status: Exclude<Access["status"], undefined | "unsupported">;
  copy: (text: string) => Promise<boolean>;
  recheck?: { pending: boolean; run: () => void };
};

export function McpAccessView({ status, paired, command, pending, failed, change, copy, recheck }: Props) {
  const { t } = useTranslation("settings");
  const connected = status === "enabled" || status === "write_enabled";
  const readEnabled = connected || status === "read_unavailable";
  return (
    <>
      <SettingsSection heading={t("local_mcp.heading")} note={t("local_mcp.note")} surface="flat">
        {failed && <SettingsErrorCard message={t("local_mcp.error")} />}
        <McpStatus status={status} paired={paired} recheck={recheck} />
        {status === "read_unavailable" && !recheck && (
          <SettingsActionButton disabled={pending} onClick={() => change({ enabled: true })}>
            {t("local_mcp.retry")}
          </SettingsActionButton>
        )}
        <LabeledSwitchRow
          label={t("local_mcp.access")}
          descriptionPlacement="below"
          description={t("local_mcp.read_tools")}
          checked={readEnabled}
          disabled={pending || status === "blocked" || status === "other_account" || (Boolean(recheck) && !readEnabled)}
          onChange={(enabled) => change({ enabled })}
        />
        <LabeledSwitchRow
          label={t("local_mcp.write_access")}
          descriptionPlacement="below"
          description={t("local_mcp.write_tools")}
          checked={status === "write_enabled"}
          disabled={pending || !connected || Boolean(recheck)}
          onChange={(writeAccess) => change({ enabled: true, writeAccess })}
        />
        <p className="text-sm text-foreground-soft">{t("local_mcp.excluded")}</p>
        {readEnabled && <p className="mt-2 text-sm text-foreground-soft">{t("local_mcp.write_note")}</p>}
      </SettingsSection>
      <SettingsSection heading={t("local_mcp.client")} surface="flat" contentClassName="min-w-0 space-y-3">
        {command ? (
          <ClientSettings key={command} command={command} copy={copy} />
        ) : (
          <p className="text-sm text-foreground-soft">{t("local_mcp.missing")}</p>
        )}
      </SettingsSection>
    </>
  );
}

function McpStatus({ status, paired, recheck }: Pick<Props, "status" | "paired" | "recheck">) {
  const { t } = useTranslation("settings");
  if (recheck) {
    return (
      <div className="space-y-2 pb-2">
        <SettingsErrorCard message={t("local_mcp.stale_access")} />
        <SettingsActionButton disabled={recheck.pending} onClick={recheck.run}>
          {t("local_mcp.retry")}
        </SettingsActionButton>
      </div>
    );
  }
  return (
    <p role="status" className="pb-2 text-sm text-foreground-soft">
      {t(`local_mcp.${status}`)}
      {status === "write_enabled" && <> · {t(paired ? "local_mcp.paired" : "local_mcp.waiting")}</>}
    </p>
  );
}

function ClientSettings({ command, copy }: { command: string; copy: Props["copy"] }) {
  const { t } = useTranslation("settings");
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const config = { mcpServers: { urr: { command, args: [] } } };
  const handleCopy = async () => {
    setState("copying");
    const result = await copy(JSON.stringify(config));
    setState(result ? "copied" : "failed");
  };
  return (
    <>
      <pre className="select-text rounded-md bg-surface-2 p-3 text-sm whitespace-pre-wrap wrap-anywhere">
        <code>{JSON.stringify(config, null, 2)}</code>
      </pre>
      <div className="flex flex-wrap items-center gap-2">
        <SettingsActionButton disabled={state === "copying"} onClick={() => void handleCopy()}>
          {t("local_mcp.copy")}
        </SettingsActionButton>
        <span role="status" className="text-sm text-foreground-soft">
          {state === "copied" && t("local_mcp.copied")}
          {state === "failed" && t("local_mcp.copy_failed")}
        </span>
      </div>
    </>
  );
}
