import type { TFunction } from "i18next";
import { supportedLanguages } from "@/lib/i18n";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { version as appVersion } from "../../../../package.json";
import type { GeneralSettingsViewProps } from "../general-settings-view";
import type { SettingsPreferenceViewPropsParams } from "../settings-preference";

const languageSelfLabels: Partial<Record<(typeof supportedLanguages)[number], string>> = {
  en: "English",
  ja: "日本語",
};

type GeneralSettingsViewPropsParams = SettingsPreferenceViewPropsParams & {
  commonT: TFunction<"common">;
  manualUpdateCheckAvailable: boolean | undefined;
  manualUpdateCheckInFlight?: boolean;
  onCheckForUpdates: () => void;
  onOpenReleaseNotes: () => void;
};

export function useGeneralSettingsViewProps({
  t,
  commonT,
  prefs,
  setPref,
  manualUpdateCheckAvailable,
  manualUpdateCheckInFlight = false,
  onCheckForUpdates,
  onOpenReleaseNotes,
}: GeneralSettingsViewPropsParams): GeneralSettingsViewProps {
  const aboutSection: GeneralSettingsViewProps["sections"][number] = {
    id: "about",
    heading: commonT("updater.about"),
    controls: [
      {
        id: "app-version",
        type: "info",
        label: commonT("updater.version"),
        value: appVersion,
      },
      ...(manualUpdateCheckAvailable === true
        ? [
            {
              id: "check-for-updates",
              type: "action" as const,
              label: commonT("updater.updates"),
              actionLabel: commonT("updater.check_for_updates"),
              onAction: onCheckForUpdates,
              actionLoading: manualUpdateCheckInFlight,
            },
          ]
        : []),
      {
        id: "release-notes",
        type: "action",
        label: commonT("updater.release_notes"),
        actionLabel: commonT("updater.open_release_notes"),
        onAction: onOpenReleaseNotes,
      },
    ],
  };

  return {
    title: t("general.heading"),
    sections: [
      {
        id: "app",
        heading: t("general.app"),
        controls: [
          {
            id: "language",
            type: "select",
            name: "language",
            label: t("general.language"),
            value: resolvePreferenceValue(prefs, "language"),
            options: [
              { value: "system", label: t("general.system_default") },
              ...supportedLanguages.map((language) => ({
                value: language,
                label: languageSelfLabels[language] ?? language,
              })),
            ],
            onChange: (value) => setPref("language", value),
          },
          {
            id: "unread-badge",
            type: "select",
            name: "unread_badge",
            label: t("general.unread_count_badge"),
            value: resolvePreferenceValue(prefs, "unread_badge"),
            options: [
              { value: "dont_display", label: t("general.dont_display") },
              { value: "all_unread", label: t("general.all_unread") },
              { value: "only_inbox", label: t("general.only_inbox") },
            ],
            onChange: (value) => setPref("unread_badge", value),
          },
        ],
      },
      {
        id: "navigation",
        heading: t("general.navigation"),
        controls: [
          {
            id: "show-sidebar-unread",
            type: "switch",
            label: t("general.show_unread"),
            checked: resolvePreferenceValue(prefs, "show_sidebar_unread") === "true",
            onChange: (checked) => setPref("show_sidebar_unread", String(checked)),
          },
          {
            id: "show-sidebar-starred",
            type: "switch",
            label: t("general.show_starred"),
            checked: resolvePreferenceValue(prefs, "show_sidebar_starred") === "true",
            onChange: (checked) => setPref("show_sidebar_starred", String(checked)),
          },
          {
            id: "show-sidebar-recent-articles",
            type: "switch",
            label: t("general.show_recent_articles"),
            checked: resolvePreferenceValue(prefs, "show_sidebar_recent_articles") === "true",
            onChange: (checked) => setPref("show_sidebar_recent_articles", String(checked)),
          },
          {
            id: "show-sidebar-tags",
            type: "switch",
            label: t("general.show_tags"),
            checked: resolvePreferenceValue(prefs, "show_sidebar_tags") === "true",
            onChange: (checked) => setPref("show_sidebar_tags", String(checked)),
          },
          {
            id: "startup-folder-expansion",
            type: "select",
            name: "startup_folder_expansion",
            label: t("general.startup_folder_expansion"),
            value: resolvePreferenceValue(prefs, "startup_folder_expansion"),
            options: [
              { value: "all_collapsed", label: t("general.all_collapsed") },
              { value: "unread_folders", label: t("general.unread_folders") },
              { value: "restore_previous", label: t("general.restore_previous") },
            ],
            onChange: (value) => setPref("startup_folder_expansion", value),
          },
        ],
      },
      aboutSection,
    ],
  };
}
