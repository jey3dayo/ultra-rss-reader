import { useTranslation } from "react-i18next";
import { SettingsContentLayout } from "@/components/settings/shared/settings-content-layout";

export function SyncSettings() {
  const { t } = useTranslation("settings");

  return (
    <SettingsContentLayout
      title={t("sync.heading")}
      subtitle={t("sync.subtitle")}
      titleLayout="stacked-left"
      titleControlId="sync"
      outerTestId="sync-settings-root"
    >
      {null}
    </SettingsContentLayout>
  );
}
