import type {
  AfterReadingPreference,
  DebugAgentationVisibilityPreference,
  FontStylePreference,
} from "@/lib/settings/preference-value-options";
import {
  afterReadingPreferenceValues,
  booleanStringPreferenceValues,
  debugAgentationVisibilityPreferenceValues,
  fontSizePreferenceValues,
  fontStylePreferenceValues,
  groupByPreferenceValues,
  imagePreviewsPreferenceValues,
  languagePreferenceValues,
  layoutPreferenceValues,
  listSelectionStylePreferenceValues,
  openLinksPreferenceValues,
  sidebarDensityPreferenceValues,
  sortOrderPreferenceValues,
  sortSubscriptionsPreferenceValues,
  startupFolderExpansionPreferenceValues,
  themePreferenceValues,
  unreadBadgePreferenceValues,
} from "@/lib/settings/preference-value-options";
import type { KnownPreferenceKey, PreferenceValue } from "@/lib/settings/preference-value-types";

export const preferenceValueMaxUtf8Bytes = 1024;
export const textEncoder = new TextEncoder();
const objectHasOwnProperty = Object.prototype.hasOwnProperty;

const legacyAfterReadingValueMap: Record<string, AfterReadingPreference> = {
  mark_as_read: "immediately",
  do_nothing: "never",
  archive: "never",
};

// Removed font styles stay valid in saved data and load as the default sans stack.
const legacyFontStyleValueMap: Record<string, FontStylePreference> = {
  serif: "sans_serif",
};

export function resolveLegacyPreferenceValue(key: string, value: string): string {
  if (key === "after_reading" && objectHasOwnProperty.call(legacyAfterReadingValueMap, value)) {
    return legacyAfterReadingValueMap[value];
  }
  if (key === "font_style" && objectHasOwnProperty.call(legacyFontStyleValueMap, value)) {
    return legacyFontStyleValueMap[value];
  }
  return value;
}

export function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && ((codePoint >= 0 && codePoint <= 31) || (codePoint >= 127 && codePoint <= 159));
  });
}

export function isUtf8ByteLimitedString(value: string, maxBytes: number): boolean {
  return !hasControlCharacter(value) && textEncoder.encode(value).length <= maxBytes;
}

type PicklistPreferenceKey = Exclude<KnownPreferenceKey, "debug_web_preview_url" | "debug_agentation_visibility">;

const picklistPreferenceValues: Record<PicklistPreferenceKey, readonly string[]> = {
  language: languagePreferenceValues,
  unread_badge: unreadBadgePreferenceValues,
  open_links: openLinksPreferenceValues,
  open_links_background: booleanStringPreferenceValues,
  sort_unread: sortOrderPreferenceValues,
  group_by: groupByPreferenceValues,
  cmd_click_browser: booleanStringPreferenceValues,
  ask_before_mark_all: booleanStringPreferenceValues,
  list_selection_style: listSelectionStylePreferenceValues,
  sidebar_density: sidebarDensityPreferenceValues,
  layout: layoutPreferenceValues,
  theme: themePreferenceValues,
  opaque_sidebars: booleanStringPreferenceValues,
  grayscale_favicons: booleanStringPreferenceValues,
  font_style: fontStylePreferenceValues,
  font_size: fontSizePreferenceValues,
  show_starred_count: booleanStringPreferenceValues,
  show_unread_count: booleanStringPreferenceValues,
  show_sidebar_unread: booleanStringPreferenceValues,
  show_sidebar_starred: booleanStringPreferenceValues,
  show_sidebar_recent_articles: booleanStringPreferenceValues,
  show_sidebar_tags: booleanStringPreferenceValues,
  hide_empty_feed_tags: booleanStringPreferenceValues,
  hide_empty_article_tags: booleanStringPreferenceValues,
  startup_folder_expansion: startupFolderExpansionPreferenceValues,
  image_previews: imagePreviewsPreferenceValues,
  display_favicons: booleanStringPreferenceValues,
  text_preview: booleanStringPreferenceValues,
  dim_archived: booleanStringPreferenceValues,
  reader_mode_default: booleanStringPreferenceValues,
  web_preview_mode_default: booleanStringPreferenceValues,
  web_preview_keep_focus: booleanStringPreferenceValues,
  window_always_on_top: booleanStringPreferenceValues,
  reading_sort: sortOrderPreferenceValues,
  after_reading: afterReadingPreferenceValues,
  scroll_to_top_on_change: booleanStringPreferenceValues,
  open_first_article_on_feed_selection: booleanStringPreferenceValues,
  recent_articles_history_enabled: booleanStringPreferenceValues,
  sort_subscriptions: sortSubscriptionsPreferenceValues,
  developer_mode: booleanStringPreferenceValues,
  action_copy_link: booleanStringPreferenceValues,
  action_open_external_browser: booleanStringPreferenceValues,
  action_open_browser: booleanStringPreferenceValues,
  debug_browser_hud: booleanStringPreferenceValues,
  mute_auto_mark_read: booleanStringPreferenceValues,
};

function pickAllowedValue(allowed: readonly string[], value: string): string | null {
  return allowed.includes(value) ? value : null;
}

export function parseKnownPreferenceValue<K extends KnownPreferenceKey>(
  key: K,
  value: string,
): PreferenceValue<K> | null {
  if (key === "debug_web_preview_url") {
    return isUtf8ByteLimitedString(value, preferenceValueMaxUtf8Bytes) ? (value as PreferenceValue<K>) : null;
  }

  if (key === "debug_agentation_visibility") {
    if (value === "hide_in_settings") {
      return "always" as PreferenceValue<K>;
    }
    return debugAgentationVisibilityPreferenceValues.includes(value as DebugAgentationVisibilityPreference)
      ? (value as PreferenceValue<K>)
      : null;
  }

  return pickAllowedValue(picklistPreferenceValues[key as PicklistPreferenceKey], value) as PreferenceValue<K> | null;
}
