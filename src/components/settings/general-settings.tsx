import { useTranslation } from "react-i18next";
import { GeneralSettingsView } from "@/components/settings/general-settings-view";
import { useManualUpdateCheckStore } from "@/hooks/updater/updater-state";
import { executeAction, openReleaseNotes } from "@/lib/actions";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useGeneralSettingsViewProps } from "./hooks/use-general-settings-view-props";

export function GeneralSettings() {
  const { t } = useTranslation("settings");
  const { t: commonT } = useTranslation("common");
  const prefs = usePreferencesStore((s) => s.prefs);
  const setPref = usePreferencesStore((s) => s.setPref);
  const manualUpdateCheckAvailable = usePlatformStore((s) => s.platform.manual_update_check_available);
  const manualUpdateCheckInFlight = useManualUpdateCheckStore((s) => s.checking);
  const viewProps = useGeneralSettingsViewProps({
    t,
    commonT,
    prefs,
    setPref,
    manualUpdateCheckAvailable,
    manualUpdateCheckInFlight,
    onCheckForUpdates: () => executeAction("check-for-updates"),
    onOpenReleaseNotes: () => openReleaseNotes(),
  });

  return <GeneralSettingsView {...viewProps} />;
}
