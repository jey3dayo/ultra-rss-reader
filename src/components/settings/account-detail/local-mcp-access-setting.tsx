import { useTranslation } from "react-i18next";
import { SettingsErrorCard } from "@/components/settings/shared/settings-error-card";
import { SettingsSection } from "@/components/settings/shared/settings-section";
import { LabeledSwitchRow } from "@/design-system";

import { useLocalMcpAccess } from "@/hooks/use-feed-tag-sync";

export function LocalMcpAccessSetting({ accountId }: { accountId: string }) {
  const { t } = useTranslation("settings");
  const { status, change, pending, failed } = useLocalMcpAccess(accountId);
  if (!status || status === "unsupported") return null;
  const readEnabled = status === "enabled" || status === "write_enabled";
  return (
    <SettingsSection
      heading={t("local_mcp.heading")}
      note={t("local_mcp.note")}
      surface="flat"
      className="mb-6 sm:mb-7"
    >
      {failed && <SettingsErrorCard message={t("local_mcp.error")} />}
      {status === "other_account" && <p className="text-sm text-foreground-soft">{t("local_mcp.other_account")}</p>}
      <LabeledSwitchRow
        label={t("local_mcp.access")}
        checked={readEnabled}
        disabled={pending || status === "blocked" || status === "other_account"}
        onChange={(enabled) => change({ enabled })}
      />
      <LabeledSwitchRow
        label={t("local_mcp.write_access")}
        checked={status === "write_enabled"}
        disabled={pending || !readEnabled}
        onChange={(writeAccess) => change({ enabled: true, writeAccess })}
      />
      {readEnabled && <p className="text-sm text-foreground-soft">{t("local_mcp.write_note")}</p>}
    </SettingsSection>
  );
}
