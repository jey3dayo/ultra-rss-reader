import { useTranslation } from "react-i18next";
import { SettingsActionButton } from "./settings-action-button";
import { SettingsErrorCard } from "./settings-error-card";

export function LocalMcpAccessFailure({ retrying, retry }: { retrying: boolean; retry: () => Promise<unknown> }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <SettingsErrorCard message={t("local_mcp.check_failed")} />
      <SettingsActionButton disabled={retrying} onClick={() => void retry()}>
        {t("local_mcp.retry")}
      </SettingsActionButton>
    </>
  );
}
