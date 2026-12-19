import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";

type Props = {
  accountId: string;
  command: string;
  clientArgs?: readonly string[] | undefined;
  copy: (text: string) => Promise<boolean>;
};

export function McpAccessView({ accountId, command, clientArgs = [], copy }: Props) {
  const { t } = useTranslation("settings");
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const config = { mcpServers: { urr: { command, args: ["--account", accountId, ...clientArgs] } } };
  const handleCopy = async () => {
    setState("copying");
    setState((await copy(JSON.stringify(config))) ? "copied" : "failed");
  };
  return (
    <div className="min-w-0 space-y-2">
      <SettingsActionButton disabled={state === "copying"} onClick={() => void handleCopy()}>
        {t("local_mcp.copy")}
      </SettingsActionButton>
      <span role="status" className="ms-2 text-sm text-foreground-soft">
        {state === "copied" && t("local_mcp.copied")}
        {state === "failed" && t("local_mcp.copy_failed")}
      </span>
      {state === "failed" && (
        <pre className="select-text rounded-md bg-surface-2 p-3 text-sm whitespace-pre-wrap wrap-anywhere">
          {JSON.stringify(config, null, 2)}
        </pre>
      )}
    </div>
  );
}
