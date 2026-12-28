import {
  getDefaultShortcutPreferenceValue,
  isLockedShortcutPreferenceKey,
  isShortcutPreferenceKey,
  type ShortcutPreferenceKey,
  shortcutDefaults,
} from "@/lib/keyboard/keyboard-shortcuts";
import { getEditDistanceWithinLimit } from "@/lib/settings/preference-key-edit-distance";
import { type LanguagePreference, type Theme, themePreferenceValues } from "@/lib/settings/preference-value-options";
import {
  hasControlCharacter,
  isUtf8ByteLimitedString,
  parseKnownPreferenceValue,
  resolveLegacyPreferenceValue,
  textEncoder,
} from "@/lib/settings/preference-value-parsing";
import type {
  KnownPreferenceKey,
  PreferenceRecord,
  PreferenceValue,
  PreferenceValueMap,
} from "@/lib/settings/preference-value-types";

export { isShortcutPreferenceKey } from "@/lib/keyboard/keyboard-shortcuts";
export * from "@/lib/settings/preference-value-options";
export { preferenceValueMaxUtf8Bytes } from "@/lib/settings/preference-value-parsing";
export type {
  KnownPreferenceKey,
  PreferenceRecord,
  PreferenceWritableKey,
} from "@/lib/settings/preference-value-types";

export const preferenceKeyMaxLength = 128;
const reservedUnknownPreferenceKeyPrefixes = ["shortcut_"] as const;
const objectHasOwnProperty = Object.prototype.hasOwnProperty;

export const backendOwnedPreferenceKeys = ["selected_account_id", "startup_remote_state_repair_v1"] as const;
const retiredBackendPassthroughPreferenceKeys = [] as const;
const retiredBackendPassthroughPreferenceKeySet: ReadonlySet<string> = new Set(retiredBackendPassthroughPreferenceKeys);
const preferenceTypoDetectionDistance = 2;

const knownPreferenceKeys = [
  "language",
  "unread_badge",
  "open_links",
  "open_links_background",
  "sort_unread",
  "group_by",
  "cmd_click_browser",
  "ask_before_mark_all",
  "list_selection_style",
  "sidebar_density",
  "layout",
  "theme",
  "opaque_sidebars",
  "grayscale_favicons",
  "font_style",
  "font_size",
  "show_starred_count",
  "show_unread_count",
  "show_sidebar_unread",
  "show_sidebar_starred",
  "show_sidebar_recent_articles",
  "show_sidebar_tags",
  "hide_empty_feed_tags",
  "hide_empty_article_tags",
  "startup_folder_expansion",
  "image_previews",
  "display_favicons",
  "text_preview",
  "dim_archived",
  "reader_mode_default",
  "web_preview_mode_default",
  "web_preview_keep_focus",
  "window_always_on_top",
  "reading_sort",
  "after_reading",
  "scroll_to_top_on_change",
  "open_first_article_on_feed_selection",
  "recent_articles_history_enabled",
  "sort_subscriptions",
  "developer_mode",
  "action_copy_link",
  "action_open_external_browser",
  "action_open_browser",
  "debug_browser_hud",
  "debug_web_preview_url",
  "debug_agentation_visibility",
  "mute_auto_mark_read",
] as const satisfies readonly KnownPreferenceKey[];
const knownPreferenceKeySet: ReadonlySet<string> = new Set(knownPreferenceKeys);

const hiddenPreferenceDefaultKeys = [
  "recent_articles_history_enabled",
  "sort_subscriptions",
  "action_open_browser",
] as const satisfies readonly KnownPreferenceKey[];
type HiddenPreferenceKey = (typeof hiddenPreferenceDefaultKeys)[number];
export type VisiblePreferenceDefaultKey = Exclude<KnownPreferenceKey, HiddenPreferenceKey> | ShortcutPreferenceKey;
type PreferenceDefaultsRecord = Partial<Record<VisiblePreferenceDefaultKey, string>>;

const hiddenPreferenceDefaultKeySet = new Set<string>(hiddenPreferenceDefaultKeys);

function isHiddenPreferenceKey(key: string): key is HiddenPreferenceKey {
  return hiddenPreferenceDefaultKeySet.has(key);
}

function isVisiblePreferenceDefaultKey(key: string): key is VisiblePreferenceDefaultKey {
  return (isKnownPreferenceKey(key) && !isHiddenPreferenceKey(key)) || isShortcutPreferenceKey(key);
}

function resolveVisiblePreferenceDefault(key: string): string | undefined {
  return isVisiblePreferenceDefaultKey(key) ? preferenceDefaults[key] : undefined;
}

const corePreferenceDefaults = {
  language: "system",
  unread_badge: "dont_display",
  open_links: "in_app",
  open_links_background: "false",
  sort_unread: "newest_first",
  group_by: "date",
  cmd_click_browser: "false",
  ask_before_mark_all: "true",
  list_selection_style: "modern",
  sidebar_density: "normal",
  layout: "automatic",
  theme: "light",
  opaque_sidebars: "false",
  grayscale_favicons: "false",
  font_style: "sans_serif",
  font_size: "medium",
  show_starred_count: "true",
  show_unread_count: "true",
  show_sidebar_unread: "true",
  show_sidebar_starred: "true",
  show_sidebar_recent_articles: "true",
  show_sidebar_tags: "true",
  hide_empty_feed_tags: "false",
  hide_empty_article_tags: "false",
  startup_folder_expansion: "all_collapsed",
  image_previews: "medium",
  display_favicons: "true",
  text_preview: "true",
  dim_archived: "true",
  reader_mode_default: "true",
  web_preview_mode_default: "false",
  web_preview_keep_focus: "false",
  window_always_on_top: "false",
  reading_sort: "newest_first",
  after_reading: "after_0_3s",
  scroll_to_top_on_change: "true",
  open_first_article_on_feed_selection: "false",
  recent_articles_history_enabled: "true",
  sort_subscriptions: "folders_first",
  developer_mode: "false",
  action_copy_link: "true",
  action_open_external_browser: "true",
  action_open_browser: "true",
  debug_browser_hud: "false",
  debug_web_preview_url: "https://news.yahoo.co.jp/",
  debug_agentation_visibility: "always",
  mute_auto_mark_read: "false",
} as const satisfies {
  [K in KnownPreferenceKey]: PreferenceValueMap[K];
};

const hiddenPreferenceDefaults: Record<HiddenPreferenceKey, string> = {
  action_open_browser: corePreferenceDefaults.action_open_browser,
  recent_articles_history_enabled: corePreferenceDefaults.recent_articles_history_enabled,
  sort_subscriptions: corePreferenceDefaults.sort_subscriptions,
};

export function isKnownPreferenceKey(key: string): key is KnownPreferenceKey {
  return knownPreferenceKeySet.has(key);
}

export function isBackendOwnedPreferenceKey(key: string): key is (typeof backendOwnedPreferenceKeys)[number] {
  return backendOwnedPreferenceKeys.some((backendOwnedKey) => backendOwnedKey === key);
}

const preferenceTypoDetectionCandidateKeys = [
  ...knownPreferenceKeys,
  ...Object.keys(shortcutDefaults),
  ...backendOwnedPreferenceKeys,
] as const;

export function getLikelyPreferenceKeyTypo(key: string): string | null {
  if (isKnownPreferenceKey(key) || isShortcutPreferenceKey(key) || isBackendOwnedPreferenceKey(key)) {
    return null;
  }
  if (key.length > preferenceKeyMaxLength) {
    return null;
  }

  let likelyCandidate: string | null = null;
  let likelyCandidateDistance = preferenceTypoDetectionDistance + 1;
  for (const candidate of preferenceTypoDetectionCandidateKeys) {
    const distance = getEditDistanceWithinLimit(key, candidate, preferenceTypoDetectionDistance);
    if (distance < likelyCandidateDistance) {
      likelyCandidate = candidate;
      likelyCandidateDistance = distance;
    }
  }

  return likelyCandidateDistance <= preferenceTypoDetectionDistance ? likelyCandidate : null;
}

export function isRetiredBackendPassthroughPreferenceKey(key: string): boolean {
  return retiredBackendPassthroughPreferenceKeySet.has(key);
}

export function isReservedUnknownPreferenceKey(key: string): boolean {
  if (isKnownPreferenceKey(key) || isShortcutPreferenceKey(key) || isBackendOwnedPreferenceKey(key)) {
    return false;
  }

  return reservedUnknownPreferenceKeyPrefixes.some((prefix) => key.startsWith(prefix));
}

function buildVisibleCorePreferenceDefaults(): Partial<Record<VisiblePreferenceDefaultKey, string>> {
  const defaults: Partial<Record<VisiblePreferenceDefaultKey, string>> = {};
  for (const [key, value] of Object.entries(corePreferenceDefaults)) {
    if (isKnownPreferenceKey(key) && !isHiddenPreferenceKey(key)) {
      defaults[key] = value;
    }
  }
  return defaults;
}

export const preferenceDefaults: PreferenceDefaultsRecord = {
  ...buildVisibleCorePreferenceDefaults(),
  ...shortcutDefaults,
};

function normalizeShortcutPreferenceValue(key: ShortcutPreferenceKey, value: string): string {
  if (isLockedShortcutPreferenceKey(key)) {
    return getDefaultShortcutPreferenceValue(key);
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 && isUtf8ByteLimitedString(trimmedValue, 128)
    ? trimmedValue
    : (preferenceDefaults[key] ?? "");
}

function normalizeBackendOwnedPreferenceValue(value: string): string {
  const trimmedValue = value.trim();
  return trimmedValue.length > 0 && trimmedValue.length <= 256 && !hasControlCharacter(trimmedValue)
    ? trimmedValue
    : "";
}

export function normalizePreferenceValue<K extends KnownPreferenceKey>(key: K, value: string): PreferenceValue<K>;
export function normalizePreferenceValue(key: string, value: string): string;
export function normalizePreferenceValue(key: string, value: string): string {
  if (isShortcutPreferenceKey(key)) {
    return normalizeShortcutPreferenceValue(key, value);
  }

  if (isBackendOwnedPreferenceKey(key)) {
    return normalizeBackendOwnedPreferenceValue(value);
  }

  if (!isKnownPreferenceKey(key)) {
    return value;
  }

  const resolvedValue = resolveLegacyPreferenceValue(key, value);

  const parsedValue = parseKnownPreferenceValue(key, resolvedValue);
  if (parsedValue !== null) {
    return parsedValue;
  }

  const parsedDefault = parseKnownPreferenceValue(key, corePreferenceDefaults[key]);
  return parsedDefault ?? "";
}

export function isValidPreferenceValue(key: string, value: string): boolean {
  if (isShortcutPreferenceKey(key)) {
    const trimmedValue = value.trim();
    return !hasControlCharacter(value) && trimmedValue.length > 0 && textEncoder.encode(trimmedValue).length <= 128;
  }

  if (isBackendOwnedPreferenceKey(key)) {
    const trimmedValue = value.trim();
    return trimmedValue.length > 0 && trimmedValue.length <= 256 && !hasControlCharacter(value);
  }

  if (!isKnownPreferenceKey(key)) {
    return true;
  }

  const resolvedValue = key === "font_style" ? resolveLegacyPreferenceValue(key, value) : value;
  return parseKnownPreferenceValue(key, resolvedValue) !== null;
}

export function normalizePreferenceRecord(prefs: PreferenceRecord): PreferenceRecord {
  const normalizedPrefs: Record<string, string> = Object.create(null);
  for (const [key, value] of Object.entries(prefs)) {
    Object.defineProperty(normalizedPrefs, key, {
      configurable: true,
      enumerable: true,
      value: normalizePreferenceValue(key, value),
      writable: true,
    });
  }
  return normalizedPrefs;
}

export function parseThemePreference(value: string): Theme | null {
  return themePreferenceValues.includes(value as Theme) ? (value as Theme) : null;
}

export function parseLanguagePreference(value: string): LanguagePreference {
  return normalizePreferenceValue("language", value);
}

export function resolvePreferenceValue<K extends KnownPreferenceKey>(
  prefs: PreferenceRecord,
  key: K,
): PreferenceValue<K>;
export function resolvePreferenceValue(prefs: PreferenceRecord, key: string): string;
export function resolvePreferenceValue(prefs: PreferenceRecord, key: string): string {
  let fallbackValue: string | undefined;
  if (isHiddenPreferenceKey(key)) {
    fallbackValue = hiddenPreferenceDefaults[key];
  } else {
    fallbackValue = resolveVisiblePreferenceDefault(key);
  }
  const rawValue: string =
    key === "reading_sort" && objectHasOwnProperty.call(prefs, "reading_sort")
      ? (prefs.reading_sort ?? "")
      : key === "reading_sort"
        ? (prefs.sort_unread ?? fallbackValue ?? "")
        : (prefs[key] ?? fallbackValue ?? "");
  return normalizePreferenceValue(key, rawValue);
}
