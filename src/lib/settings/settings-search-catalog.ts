import type { TFunction } from "i18next";
import type { SettingsCategory } from "./settings-category.types";

type SearchableSettingEntry = {
  category: SettingsCategory;
  labelKey: string;
  synonyms: readonly string[];
};

const settingsSearchCatalog = {
  language: {
    category: "general",
    labelKey: "general.language",
    synonyms: ["locale", "UI language", "言語", "日本語", "英語"],
  },
  "unread-badge": {
    category: "general",
    labelKey: "general.unread_count_badge",
    synonyms: ["dock", "badge", "未読バッジ", "ドック"],
  },
  "show-sidebar-unread": {
    category: "general",
    labelKey: "general.show_unread",
    synonyms: ["unread view", "sidebar unread", "未読一覧", "サイドバー"],
  },
  "show-sidebar-starred": {
    category: "general",
    labelKey: "general.show_starred",
    synonyms: ["favorites", "bookmarks", "スター", "お気に入り"],
  },
  "show-sidebar-recent-articles": {
    category: "general",
    labelKey: "general.show_recent_articles",
    synonyms: ["recently viewed", "history", "閲覧履歴"],
  },
  "show-sidebar-tags": {
    category: "general",
    labelKey: "general.show_tags",
    synonyms: ["sidebar tags", "タグ"],
  },
  "hide-empty-feed-tags": {
    category: "general",
    labelKey: "general.hide_empty_feed_tags",
    synonyms: ["hide empty feed tags", "unread", "no unread", "空のフィードタグ", "未読", "未読0件"],
  },
  "hide-empty-article-tags": {
    category: "general",
    labelKey: "general.hide_empty_article_tags",
    synonyms: ["hide empty article tags", "空の記事タグ"],
  },
  "mcp-account": {
    category: "mcp",
    labelKey: "nav.mcp",
    synonyms: ["urr-mcp", "model context protocol", "pairing", "ペアリング", "クライアント設定"],
  },
  "sync-folder": {
    category: "sync",
    labelKey: "sync.sync_heading",
    synonyms: [
      "sync and data",
      "同期とデータ",
      "sync folder",
      "同期フォルダ",
      "フォルダ同期",
      "feed tag sync",
      "フィードタグの同期",
      "label sync",
      "ラベル同期",
      "icloud",
      "dropbox",
      "onedrive",
    ],
  },
  "settings-profile": {
    category: "sync",
    labelKey: "data.settings_profile",
    synonyms: [
      "settings profile",
      "profile export",
      "profile import",
      "設定プロファイル",
      "設定の書き出し",
      "設定の読み込み",
      "移行",
    ],
  },
  "opml-transfer": {
    category: "sync",
    labelKey: "data.opml_target",
    synonyms: [
      "opml",
      "subscription list",
      "opml export",
      "opml import",
      "購読リスト",
      "購読リストの書き出し",
      "購読リストの読み込み",
    ],
  },
  "feed-tag-transfer": {
    category: "sync",
    labelKey: "data.feed_tag_transfer_target",
    synonyms: [
      "feed tag json",
      "feed tag transfer",
      "export feed tags",
      "import feed tags",
      "フィードタグ移行",
      "フィードタグを移す",
      "JSON移行",
    ],
  },
  "manage-labels": {
    category: "labels",
    labelKey: "labels.heading",
    synonyms: ["feed tags", "フィードタグ", "labels", "ラベル"],
  },
  "startup-folder-expansion": {
    category: "general",
    labelKey: "general.startup_folder_expansion",
    synonyms: ["startup folds", "collapsed folders", "起動時", "フォルダを開く"],
  },
  theme: {
    category: "appearance",
    labelKey: "appearance.theme",
    synonyms: ["dark mode", "light mode", "dark", "light", "ダークモード", "ライトモード", "配色"],
  },
  layout: { category: "appearance", labelKey: "appearance.layout", synonyms: ["panes", "columns", "レイアウト", "列"] },
  "font-style": {
    category: "appearance",
    labelKey: "appearance.app_font_style",
    synonyms: ["typeface", "monospace", "フォント", "書体"],
  },
  "font-size": {
    category: "appearance",
    labelKey: "appearance.font_size",
    synonyms: ["text size", "typography", "フォントサイズ", "文字の大きさ"],
  },
  "sidebar-density": {
    category: "appearance",
    labelKey: "appearance.sidebar_density",
    synonyms: ["compact sidebar", "density", "密度", "行間"],
  },
  "opaque-sidebars": {
    category: "appearance",
    labelKey: "appearance.opaque_sidebars",
    synonyms: ["transparency", "blur", "不透明", "透過"],
  },
  "display-favicons": {
    category: "appearance",
    labelKey: "appearance.display_favicons",
    synonyms: ["site icon", "favicon", "ファビコン", "サイトアイコン"],
  },
  "grayscale-favicons": {
    category: "appearance",
    labelKey: "appearance.grayscale_favicons",
    synonyms: ["monochrome", "grayscale", "モノクロ", "白黒"],
  },
  "show-unread-count": {
    category: "appearance",
    labelKey: "appearance.unread_list",
    synonyms: ["unread count", "未読件数"],
  },
  "show-starred-count": {
    category: "appearance",
    labelKey: "appearance.starred_list",
    synonyms: ["star count", "スターの件数"],
  },
  "list-selection-style": {
    category: "appearance",
    labelKey: "appearance.list_selection_style",
    synonyms: ["highlight", "active row", "選択行", "ハイライト"],
  },
  "image-previews": {
    category: "appearance",
    labelKey: "appearance.image_previews",
    synonyms: ["thumbnail", "thumbnails", "サムネイル", "画像プレビュー"],
  },
  "text-preview": {
    category: "appearance",
    labelKey: "appearance.text_preview",
    synonyms: ["summary", "excerpt", "snippet", "スニペット", "抜粋"],
  },
  "dim-archived": {
    category: "appearance",
    labelKey: "appearance.dim_archived_articles",
    synonyms: ["archived contrast", "dim", "薄く表示", "既読", "アーカイブ"],
  },
  "reading-sort": {
    category: "reading",
    labelKey: "reading.sort",
    synonyms: ["sort order", "chronological", "並び順", "新着順", "古い順"],
  },
  "group-by": {
    category: "reading",
    labelKey: "reading.group_by",
    synonyms: ["grouping", "grouping articles", "グループ", "まとめる"],
  },
  "open-first-article-on-feed-selection": {
    category: "reading",
    labelKey: "reading.open_first_article_on_feed_selection",
    synonyms: ["auto-open", "automatically open articles", "自動で開く", "最初の記事"],
  },
  "scroll-to-top-on-change": {
    category: "reading",
    labelKey: "reading.scroll_to_top_on_feed_change",
    synonyms: ["scroll position", "scroll to top", "スクロール位置", "先頭へ"],
  },
  "after-reading": {
    category: "reading",
    labelKey: "reading.after_reading",
    synonyms: ["mark as read", "auto-read", "自動既読", "読了"],
  },
  "ask-before-mark-all": {
    category: "reading",
    labelKey: "reading.ask_before_mark_all",
    synonyms: ["confirm mark all", "一括既読", "確認ダイアログ"],
  },
  "display-preset": {
    category: "reading",
    labelKey: "reading.default_display_mode",
    synonyms: ["reader mode", "reading mode", "リーダーモード", "表示モード"],
  },
  "open-links": {
    category: "reading",
    labelKey: "reading.open_links",
    synonyms: ["browser", "external links", "既定のブラウザ", "外部ブラウザ", "リンクを開く"],
  },
  "web-preview-keep-focus": {
    category: "reading",
    labelKey: "reading.web_preview_keep_focus",
    synonyms: ["web preview focus", "keyboard focus", "フォーカス", "プレビュー"],
  },
  "window-always-on-top": {
    category: "reading",
    labelKey: "reading.window_always_on_top",
    synonyms: ["pin window", "stay above", "常に手前", "最前面"],
  },
} as const satisfies Record<string, SearchableSettingEntry>;

export type SearchableSettingId = keyof typeof settingsSearchCatalog;
export type SettingsSearchActionId = `setting:${SearchableSettingId}`;
export type SettingsSearchTarget = { id: SearchableSettingId; category: SettingsCategory };
export type SettingsControlFocusRequest = SettingsSearchTarget & { initial: boolean };

export function getSettingControlCopy(id: SearchableSettingId, t: TFunction<"settings">) {
  return { id, label: t(settingsSearchCatalog[id].labelKey) };
}

function isSearchableSettingId(id: string): id is SearchableSettingId {
  return Object.hasOwn(settingsSearchCatalog, id);
}

export function getSettingsSearchActionTarget(actionId: string): SettingsSearchTarget | null {
  if (!actionId.startsWith("setting:")) return null;
  const id = actionId.slice("setting:".length);
  return isSearchableSettingId(id) ? { id, category: settingsSearchCatalog[id].category } : null;
}

export function buildSettingsSearchItems(t: TFunction<"settings">) {
  return Object.keys(settingsSearchCatalog)
    .filter(isSearchableSettingId)
    .map((id) => {
      const actionId: SettingsSearchActionId = `setting:${id}`;
      return {
        id: actionId,
        label: getSettingControlCopy(id, t).label,
        keywords: [id, id.replaceAll("-", " "), ...settingsSearchCatalog[id].synonyms],
      };
    });
}
