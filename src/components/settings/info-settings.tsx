import { useTranslation } from "react-i18next";
import type { SettingsPageViewProps } from "@/components/settings/settings-page.types";
import { SettingsPageView } from "@/components/settings/settings-page-view";
import { useManualUpdateCheckStore } from "@/hooks/updater/updater-state";
import { executeAction, openReleaseNotes } from "@/lib/actions";
import { usePlatformStore } from "@/stores/platform-store";
import { version as appVersion } from "../../../package.json";

export function InfoSettings() {
  const { t } = useTranslation("settings");
  const { t: commonT } = useTranslation("common");
  const manualUpdateCheckAvailable = usePlatformStore((s) => s.platform.manual_update_check_available);
  const manualUpdateCheckInFlight = useManualUpdateCheckStore((s) => s.checking);
  const aboutSection: SettingsPageViewProps["sections"][number] = {
    id: "about",
    heading: commonT("updater.about"),
    controls: [
      {
        id: "app-version",
        type: "info",
        label: commonT("updater.version"),
        value: appVersion,
        valueClassName: "text-(length:--font-size-xl) font-bold tabular-nums",
      },
      ...(manualUpdateCheckAvailable === true
        ? [
            {
              id: "check-for-updates",
              type: "action" as const,
              label: commonT("updater.updates"),
              actionLabel: commonT("updater.check_for_updates"),
              onAction: () => executeAction("check-for-updates"),
              actionLoading: manualUpdateCheckInFlight,
            },
          ]
        : []),
      {
        id: "release-notes",
        type: "action",
        label: commonT("updater.release_notes"),
        actionLabel: commonT("updater.open_release_notes"),
        onAction: () => openReleaseNotes(appVersion, "history"),
      },
    ],
  };

  return <SettingsPageView title={t("nav.info")} sections={[aboutSection]} />;
}
