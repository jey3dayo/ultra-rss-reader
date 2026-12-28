import type { KeyboardShortcutPrefs, ShortcutPreferenceKey } from "@/lib/keyboard/keyboard-shortcuts";
import type {
  AfterReadingPreference,
  booleanStringPreferenceValues,
  DebugAgentationVisibilityPreference,
  FontSizePreference,
  FontStylePreference,
  groupByPreferenceValues,
  imagePreviewsPreferenceValues,
  LanguagePreference,
  layoutPreferenceValues,
  listSelectionStylePreferenceValues,
  openLinksPreferenceValues,
  SidebarDensityPreference,
  SortSubscriptions,
  StartupFolderExpansionPreference,
  sortOrderPreferenceValues,
  Theme,
  UnreadBadgePreference,
} from "@/lib/settings/preference-value-options";

export type PreferenceValueMap = {
  language: LanguagePreference;
  unread_badge: UnreadBadgePreference;
  open_links: (typeof openLinksPreferenceValues)[number];
  open_links_background: (typeof booleanStringPreferenceValues)[number];
  sort_unread: (typeof sortOrderPreferenceValues)[number];
  group_by: (typeof groupByPreferenceValues)[number];
  cmd_click_browser: (typeof booleanStringPreferenceValues)[number];
  ask_before_mark_all: (typeof booleanStringPreferenceValues)[number];
  list_selection_style: (typeof listSelectionStylePreferenceValues)[number];
  sidebar_density: SidebarDensityPreference;
  layout: (typeof layoutPreferenceValues)[number];
  theme: Theme;
  opaque_sidebars: (typeof booleanStringPreferenceValues)[number];
  grayscale_favicons: (typeof booleanStringPreferenceValues)[number];
  font_style: FontStylePreference;
  font_size: FontSizePreference;
  show_starred_count: (typeof booleanStringPreferenceValues)[number];
  show_unread_count: (typeof booleanStringPreferenceValues)[number];
  show_sidebar_unread: (typeof booleanStringPreferenceValues)[number];
  show_sidebar_starred: (typeof booleanStringPreferenceValues)[number];
  show_sidebar_recent_articles: (typeof booleanStringPreferenceValues)[number];
  show_sidebar_tags: (typeof booleanStringPreferenceValues)[number];
  hide_empty_feed_tags: (typeof booleanStringPreferenceValues)[number];
  hide_empty_article_tags: (typeof booleanStringPreferenceValues)[number];
  startup_folder_expansion: StartupFolderExpansionPreference;
  image_previews: (typeof imagePreviewsPreferenceValues)[number];
  display_favicons: (typeof booleanStringPreferenceValues)[number];
  text_preview: (typeof booleanStringPreferenceValues)[number];
  dim_archived: (typeof booleanStringPreferenceValues)[number];
  reader_mode_default: (typeof booleanStringPreferenceValues)[number];
  web_preview_mode_default: (typeof booleanStringPreferenceValues)[number];
  web_preview_keep_focus: (typeof booleanStringPreferenceValues)[number];
  window_always_on_top: (typeof booleanStringPreferenceValues)[number];
  reading_sort: (typeof sortOrderPreferenceValues)[number];
  after_reading: AfterReadingPreference;
  scroll_to_top_on_change: (typeof booleanStringPreferenceValues)[number];
  open_first_article_on_feed_selection: (typeof booleanStringPreferenceValues)[number];
  recent_articles_history_enabled: (typeof booleanStringPreferenceValues)[number];
  sort_subscriptions: SortSubscriptions;
  developer_mode: (typeof booleanStringPreferenceValues)[number];
  action_copy_link: (typeof booleanStringPreferenceValues)[number];
  action_open_external_browser: (typeof booleanStringPreferenceValues)[number];
  action_open_browser: (typeof booleanStringPreferenceValues)[number];
  debug_browser_hud: (typeof booleanStringPreferenceValues)[number];
  debug_web_preview_url: string;
  debug_agentation_visibility: DebugAgentationVisibilityPreference;
  mute_auto_mark_read: (typeof booleanStringPreferenceValues)[number];
};

export type KnownPreferenceKey = keyof PreferenceValueMap;
export type PreferenceWritableKey = KnownPreferenceKey | ShortcutPreferenceKey | "selected_account_id";
type KnownPreferenceRecord = Partial<{
  [K in KnownPreferenceKey]: string;
}>;
type ShortcutPreferenceRecord = KeyboardShortcutPrefs;
type BackendPassthroughPreferenceRecord = {
  [K in string]: string;
};
export type PreferenceRecord = KnownPreferenceRecord & ShortcutPreferenceRecord & BackendPassthroughPreferenceRecord;
export type PreferenceValue<K extends KnownPreferenceKey> = PreferenceValueMap[K];
