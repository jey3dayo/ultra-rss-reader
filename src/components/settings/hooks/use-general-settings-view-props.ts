import { supportedLanguages } from "@/lib/i18n";
import { getSettingControlCopy } from "@/lib/settings/settings-search-catalog";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import type { GeneralSettingsViewProps } from "../general-settings-view";
import type { SettingsPreferenceViewPropsParams } from "../settings-preference";

const languageSelfLabels: Partial<Record<(typeof supportedLanguages)[number], string>> = {
  en: "English",
  ja: "日本語",
};

function normalizeUnreadBadgeValue(value: string) {
  return value === "only_inbox" ? "all_unread" : value;
}

export function useGeneralSettingsViewProps({
  t,
  prefs,
  setPref,
}: SettingsPreferenceViewPropsParams): GeneralSettingsViewProps {
  return {
    title: t("general.heading"),
    sections: [
      {
        id: "app",
        heading: t("general.app"),
        controls: [
          {
            ...getSettingControlCopy("language", t),
            type: "select",
            name: "language",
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
            ...getSettingControlCopy("unread-badge", t),
            type: "select",
            name: "unread_badge",
            value: normalizeUnreadBadgeValue(resolvePreferenceValue(prefs, "unread_badge")),
            options: [
              { value: "dont_display", label: t("general.dont_display") },
              { value: "all_unread", label: t("general.all_unread") },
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
            ...getSettingControlCopy("show-sidebar-unread", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "show_sidebar_unread") === "true",
            onChange: (checked) => setPref("show_sidebar_unread", String(checked)),
          },
          {
            ...getSettingControlCopy("show-sidebar-starred", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "show_sidebar_starred") === "true",
            onChange: (checked) => setPref("show_sidebar_starred", String(checked)),
          },
          {
            ...getSettingControlCopy("show-sidebar-recent-articles", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "show_sidebar_recent_articles") === "true",
            onChange: (checked) => setPref("show_sidebar_recent_articles", String(checked)),
          },
          {
            ...getSettingControlCopy("show-sidebar-tags", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "show_sidebar_tags") === "true",
            onChange: (checked) => setPref("show_sidebar_tags", String(checked)),
          },
          {
            ...getSettingControlCopy("hide-empty-feed-tags", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "hide_empty_feed_tags") === "true",
            onChange: (checked) => setPref("hide_empty_feed_tags", String(checked)),
          },
          {
            ...getSettingControlCopy("hide-empty-article-tags", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "hide_empty_article_tags") === "true",
            onChange: (checked) => setPref("hide_empty_article_tags", String(checked)),
          },
          {
            ...getSettingControlCopy("startup-folder-expansion", t),
            type: "select",
            name: "startup_folder_expansion",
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
    ],
  };
}
