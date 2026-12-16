import { getSettingControlCopy } from "@/lib/settings/settings-search-catalog";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import type { AppearanceSettingsViewProps } from "../appearance-settings-view";
import type { SettingsPreferenceViewPropsParams } from "../settings-preference";

export function useAppearanceSettingsViewProps({
  t,
  prefs,
  setPref,
}: SettingsPreferenceViewPropsParams): AppearanceSettingsViewProps {
  return {
    title: t("appearance.heading"),
    sections: [
      {
        id: "theme",
        heading: t("appearance.theme"),
        controls: [
          {
            ...getSettingControlCopy("theme", t),
            type: "select",
            name: "theme",
            value: resolvePreferenceValue(prefs, "theme"),
            options: [
              { value: "light", label: t("appearance.light") },
              { value: "dark", label: t("appearance.dark") },
              { value: "system", label: t("appearance.automatic") },
            ],
            onChange: (value) => setPref("theme", value),
          },
        ],
      },
      {
        id: "layout",
        heading: t("appearance.layout"),
        controls: [
          {
            ...getSettingControlCopy("layout", t),
            type: "select",
            name: "layout",
            value: resolvePreferenceValue(prefs, "layout"),
            options: [
              { value: "automatic", label: t("appearance.automatic") },
              { value: "wide", label: t("appearance.wide") },
              { value: "compact", label: t("appearance.compact") },
            ],
            onChange: (value) => setPref("layout", value),
          },
        ],
      },
      {
        id: "text",
        heading: t("appearance.text"),
        controls: [
          {
            ...getSettingControlCopy("font-style", t),
            type: "select",
            name: "font_style",
            value: resolvePreferenceValue(prefs, "font_style"),
            options: [
              { value: "sans_serif", label: t("appearance.sans_serif") },
              { value: "monospace", label: t("appearance.monospace") },
            ],
            onChange: (value) => setPref("font_style", value),
          },
          {
            ...getSettingControlCopy("font-size", t),
            type: "select",
            name: "font_size",
            value: resolvePreferenceValue(prefs, "font_size"),
            options: [
              { value: "small", label: t("appearance.size_s") },
              { value: "medium", label: t("appearance.size_m") },
              { value: "large", label: t("appearance.size_l") },
            ],
            onChange: (value) => setPref("font_size", value),
          },
        ],
      },
      {
        id: "sidebar",
        heading: t("appearance.sidebar"),
        controls: [
          {
            ...getSettingControlCopy("sidebar-density", t),
            type: "select",
            name: "sidebar_density",
            value: resolvePreferenceValue(prefs, "sidebar_density"),
            options: [
              { value: "compact", label: t("appearance.compact_density") },
              { value: "normal", label: t("appearance.normal_density") },
              { value: "spacious", label: t("appearance.spacious_density") },
            ],
            onChange: (value) => setPref("sidebar_density", value),
          },
          {
            ...getSettingControlCopy("opaque-sidebars", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "opaque_sidebars") === "true",
            onChange: (checked) => setPref("opaque_sidebars", String(checked)),
          },
          {
            ...getSettingControlCopy("display-favicons", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "display_favicons") === "true",
            onChange: (checked) => setPref("display_favicons", String(checked)),
          },
          {
            ...getSettingControlCopy("grayscale-favicons", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "grayscale_favicons") === "true",
            onChange: (checked) => setPref("grayscale_favicons", String(checked)),
          },
          {
            ...getSettingControlCopy("show-unread-count", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "show_unread_count") === "true",
            onChange: (checked) => setPref("show_unread_count", String(checked)),
          },
          {
            ...getSettingControlCopy("show-starred-count", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "show_starred_count") === "true",
            onChange: (checked) => setPref("show_starred_count", String(checked)),
          },
        ],
      },
      {
        id: "article-list",
        heading: t("appearance.article_list"),
        controls: [
          {
            ...getSettingControlCopy("list-selection-style", t),
            type: "select",
            name: "list_selection_style",
            value: resolvePreferenceValue(prefs, "list_selection_style"),
            options: [
              { value: "modern", label: t("appearance.modern") },
              { value: "classic", label: t("appearance.classic") },
            ],
            onChange: (value) => setPref("list_selection_style", value),
          },
          {
            ...getSettingControlCopy("image-previews", t),
            type: "select",
            name: "image_previews",
            value: resolvePreferenceValue(prefs, "image_previews"),
            options: [
              { value: "off", label: t("appearance.off") },
              { value: "small", label: t("appearance.small") },
              { value: "medium", label: t("appearance.medium") },
              { value: "large", label: t("appearance.large") },
            ],
            onChange: (value) => setPref("image_previews", value),
          },
          {
            ...getSettingControlCopy("text-preview", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "text_preview") === "true",
            onChange: (checked) => setPref("text_preview", String(checked)),
          },
          {
            ...getSettingControlCopy("dim-archived", t),
            type: "switch",
            checked: resolvePreferenceValue(prefs, "dim_archived") === "true",
            onChange: (checked) => setPref("dim_archived", String(checked)),
          },
        ],
      },
    ],
  };
}
