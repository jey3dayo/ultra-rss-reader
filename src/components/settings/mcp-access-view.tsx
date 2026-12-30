import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "@/components/settings/shared/settings-action-button";

const COPIED_FEEDBACK_MS = 1_500;

type Props = {
  accountId: string;
  command: string;
  clientArgs?: readonly string[] | undefined;
  copy: (text: string) => Promise<boolean>;
};

export function McpAccessView({ accountId, command, clientArgs = [], copy }: Props) {
  const { t } = useTranslation("settings");
  const [state, setState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const copiedResetTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const config = { mcpServers: { urr: { command, args: ["--account", accountId, ...clientArgs] } } };

  const clearCopiedResetTimer = () => {
    if (copiedResetTimerRef.current === null) return;
    window.clearTimeout(copiedResetTimerRef.current);
    copiedResetTimerRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copiedResetTimerRef.current !== null) {
        window.clearTimeout(copiedResetTimerRef.current);
        copiedResetTimerRef.current = null;
      }
    };
  }, []);

  const handleCopy = async () => {
    clearCopiedResetTimer();
    setState("copying");
    const copied = await copy(JSON.stringify(config));
    if (!mountedRef.current) return;
    setState(copied ? "copied" : "failed");
    if (!copied) return;
    copiedResetTimerRef.current = window.setTimeout(() => {
      copiedResetTimerRef.current = null;
      setState((current) => (current === "copied" ? "idle" : current));
    }, COPIED_FEEDBACK_MS);
  };

  const isCopied = state === "copied";

  return (
    <div className="min-w-0 space-y-2">
      <SettingsActionButton disabled={state === "copying"} onClick={() => void handleCopy()} data-copy-state={state}>
        {isCopied ? (
          <Check aria-hidden="true" className="size-4 text-state-success-foreground" />
        ) : (
          <Copy aria-hidden="true" className="size-4" />
        )}
        {t("local_mcp.copy")}
      </SettingsActionButton>
      <p role="status" className="min-h-5 text-sm leading-[1.5] text-foreground-soft">
        {isCopied && t("local_mcp.copied")}
        {state === "failed" && t("local_mcp.copy_failed")}
      </p>
      {state === "failed" && (
        <pre className="max-w-full overflow-x-auto rounded-md border border-border bg-surface-2 p-3 text-sm whitespace-pre">
          {JSON.stringify(config, null, 2)}
        </pre>
      )}
    </div>
  );
}
