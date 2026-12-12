import { describe, expect, it } from "vitest";
import dataSettingsViewMeta from "@/components/settings/data-settings-view.stories";
import { ACCOUNT_SYNC_ERROR_KINDS } from "@/lib/account/account-sync-status-format";
import enReader from "@/locales/en/reader.json";
import enSettings from "@/locales/en/settings.json";
import enSidebar from "@/locales/en/sidebar.json";
import jaReader from "@/locales/ja/reader.json";
import jaSettings from "@/locales/ja/settings.json";
import jaSidebar from "@/locales/ja/sidebar.json";
import syncLocalImportExportSource from "../../../src-tauri/src/commands/sync_commands/local_import_export.rs?raw";
import menuI18nSource from "../../../src-tauri/src/menu_i18n.rs?raw";
import pendingMutationSource from "../../../src-tauri/src/repository/pending_mutation.rs?raw";
import syncWarningsSource from "../../../src-tauri/src/service/sync/warnings.rs?raw";

type LocaleLeaf = string | readonly string[];
type LocaleNode = LocaleLeaf | { readonly [key: string]: LocaleNode };

function isLocaleObject(value: LocaleNode | undefined): value is { readonly [key: string]: LocaleNode } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getLocaleValue(resource: LocaleNode, keyPath: string): LocaleNode | undefined {
  return keyPath.split(".").reduce<LocaleNode | undefined>((current, segment) => {
    if (!isLocaleObject(current)) {
      return undefined;
    }
    return current[segment];
  }, resource);
}

function hasLocaleKeyInBothLocales(namespace: "settings" | "sidebar", key: string): boolean {
  return (["en", "ja"] as const).every(
    (locale) =>
      getLocaleValue(meaningLocaleResources[locale][namespace], key) !== undefined ||
      (getLocaleValue(meaningLocaleResources[locale][namespace], `${key}_one`) !== undefined &&
        getLocaleValue(meaningLocaleResources[locale][namespace], `${key}_other`) !== undefined),
  );
}

function pascalToSnakeCase(name: string): string {
  return name.replaceAll(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function extractAccountSyncWarningDetailVariants(source: string): {
  hasSerdeTagAttributeDirectlyAbove: boolean;
  variantNames: string[];
} {
  const enumMarker = "pub enum AccountSyncWarningDetail";
  const enumIndex = source.indexOf(enumMarker);
  expect(enumIndex, "AccountSyncWarningDetail enum not found in service/sync/warnings.rs").toBeGreaterThanOrEqual(0);

  const linesBeforeEnum = source.slice(0, enumIndex).split("\n");
  let cursor = linesBeforeEnum.length - 1;
  while (cursor >= 0 && linesBeforeEnum[cursor]?.trim() === "") {
    cursor -= 1;
  }
  const attributeLine = linesBeforeEnum[cursor]?.trim() ?? "";
  const hasSerdeTagAttributeDirectlyAbove = attributeLine === '#[serde(tag = "type", rename_all = "snake_case")]';

  const braceOpenIndex = source.indexOf("{", enumIndex);
  expect(braceOpenIndex, "AccountSyncWarningDetail enum body opening brace not found").toBeGreaterThanOrEqual(0);

  let depth = 0;
  let braceCloseIndex = -1;
  for (let index = braceOpenIndex; index < source.length; index += 1) {
    if (source[index] === "{") {
      depth += 1;
    } else if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        braceCloseIndex = index;
        break;
      }
    }
  }
  expect(braceCloseIndex, "AccountSyncWarningDetail enum body closing brace not found").toBeGreaterThan(braceOpenIndex);

  const body = source.slice(braceOpenIndex + 1, braceCloseIndex);
  const variantNames: string[] = [];
  const identifierPattern = /[A-Za-z_][A-Za-z0-9_]*/y;
  let localDepth = 0;

  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (character === "{") {
      localDepth += 1;
      continue;
    }
    if (character === "}") {
      localDepth -= 1;
      continue;
    }
    if (localDepth === 0 && /[A-Z]/.test(character ?? "")) {
      identifierPattern.lastIndex = index;
      const match = identifierPattern.exec(body);
      if (match) {
        variantNames.push(match[0]);
        index += match[0].length - 1;
      }
    }
  }

  return { hasSerdeTagAttributeDirectlyAbove, variantNames };
}

const meaningLocaleResources = {
  en: {
    reader: enReader,
    settings: enSettings,
    sidebar: enSidebar,
  },
  ja: {
    reader: jaReader,
    settings: jaSettings,
    sidebar: jaSidebar,
  },
} as const;

type NativeMenuLocale = "en" | "ja";
type NativeMenuLabelKey =
  | "settings"
  | "unread"
  | "all"
  | "starred"
  | "sync_all"
  | "add_account"
  | "add_subscription"
  | "open_web_preview"
  | "open_external_browser"
  | "toggle_star"
  | "mark_as_read_unread"
  | "mark_all_as_read"
  | "copy_link"
  | "add_to_reading_list";

const nativeMenuLanguageVariant = {
  en: "En",
  ja: "Ja",
} as const satisfies Record<NativeMenuLocale, string>;

const nativeMenuMeaningCopy = {
  en: {
    settings: "Settings...",
    unread: "Unread",
    all: "All",
    starred: "Starred",
    sync_all: "Sync All",
    add_account: "Add Account...",
    add_subscription: "Add Subscription...",
    open_web_preview: "Open Web Preview",
    open_external_browser: "Open in External Browser",
    toggle_star: "Toggle Star",
    mark_as_read_unread: "Mark as Read/Unread",
    mark_all_as_read: "Mark All as Read",
    copy_link: "Copy Link",
    add_to_reading_list: "Add to Reading List",
  },
  ja: {
    settings: "設定...",
    unread: "未読",
    all: "すべて",
    starred: "スター",
    sync_all: "すべて同期",
    add_account: "アカウントを追加...",
    add_subscription: "購読を追加...",
    open_web_preview: "Webプレビューを開く",
    open_external_browser: "外部ブラウザで開く",
    toggle_star: "スターを切り替え",
    mark_as_read_unread: "既読/未読を切り替え",
    mark_all_as_read: "すべて既読にする",
    copy_link: "リンクをコピー",
    add_to_reading_list: "リーディングリストに追加",
  },
} as const satisfies Record<NativeMenuLocale, Record<NativeMenuLabelKey, string>>;

function extractNativeMenuLabels(locale: NativeMenuLocale): Record<string, string> {
  const variant = nativeMenuLanguageVariant[locale];
  const blockPattern = new RegExp(`ResolvedMenuLanguage::${variant} => MenuLabels \\{(?<body>[\\s\\S]*?)\\n\\s*\\},`);
  const block = blockPattern.exec(menuI18nSource)?.groups?.body;
  expect(block, `missing Rust native menu label block for ${locale}`).toBeDefined();

  const labels = new Map<string, string>();
  for (const match of block?.matchAll(/(?<key>[a-z_]+): "(?<value>(?:\\"|[^"])*)"/g) ?? []) {
    const key = match.groups?.key;
    const value = match.groups?.value;
    if (key !== undefined && value !== undefined) {
      labels.set(key, value.replaceAll('\\"', '"'));
    }
  }

  return Object.fromEntries(labels);
}

function withoutAsciiTrailingEllipsis(value: string): string {
  if (value.endsWith("...")) {
    return value.slice(0, -3);
  }
  if (value.endsWith("…")) {
    return value.slice(0, -1);
  }
  return value;
}

const readerBrowserMeaningCopy = {
  en: {
    previewAction: "Open Web Preview",
    externalBrowserAction: "Open in external browser",
    readerDisplayMode: "Article text only",
    previewDisplayMode: "Article text + Web Preview",
    inAppBrowserTarget: "Web Preview",
    externalBrowserTarget: "Default browser",
    cmdClickPreviewAction: "{{modifier}}-click opens Web Preview",
  },
  ja: {
    previewAction: "Webプレビューを開く",
    externalBrowserAction: "外部ブラウザで開く",
    readerDisplayMode: "本文のみ",
    previewDisplayMode: "本文 + Webプレビュー",
    inAppBrowserTarget: "Webプレビュー",
    externalBrowserTarget: "既定のブラウザ",
    cmdClickPreviewAction: "{{modifier}}クリックでWebプレビューを開く",
  },
} as const;

function extractPendingMutationTypeValues(source: string): string[] {
  const blockPattern = /fn as_str\(self\) -> &'static str \{\s*match self \{(?<body>[\s\S]*?)\n\s*\}\s*\n\s*\}/;
  const block = blockPattern.exec(source)?.groups?.body;
  expect(block, "PendingMutationType::as_str() match body not found").toBeDefined();

  const values: string[] = [];
  for (const match of block?.matchAll(/=>\s*"(?<value>[a-z_]+)"/g) ?? []) {
    const value = match.groups?.value;
    if (value !== undefined) {
      values.push(value);
    }
  }
  return values;
}

function extractLocalAccountSyncOperationValues(source: string): string[] {
  const values = new Set<string>();
  for (const match of source.matchAll(/local_account_sync_error_warning\(\s*"(?<value>[a-z_]+)"/g)) {
    const value = match.groups?.value;
    if (value !== undefined) {
      values.add(value);
    }
  }
  return [...values].toSorted();
}

describe("i18next locale contract", () => {
  it("keeps reader, web preview, and external browser meaning copy aligned by locale", () => {
    for (const locale of ["en", "ja"] as const) {
      const { reader, settings } = meaningLocaleResources[locale];
      const expected = readerBrowserMeaningCopy[locale];

      expect({
        previewAction: reader.view_in_browser,
        externalBrowserAction: reader.open_in_external_browser,
        readerDisplayMode: settings.reading.standard,
        previewDisplayMode: settings.reading.preview,
        inAppBrowserTarget: settings.reading.in_app_browser,
        externalBrowserTarget: settings.reading.default_browser,
        cmdClickPreviewAction: settings.reading.cmd_click_browser,
      }).toEqual(expected);
      expect(reader.browser_view).toBe(settings.reading.in_app_browser);
      expect(reader.display_mode_preview).toBe(settings.reading.preview);
      expect(reader.open_in_browser).toBe(reader.view_in_browser);
      expect(reader.shortcuts.view_in_browser).toBe(reader.view_in_browser);
      expect(reader.shortcuts.open_external_browser.toLowerCase()).toBe(reader.open_in_external_browser.toLowerCase());
      expect(settings.debug.browser).toBe(settings.reading.in_app_browser);
    }
  });

  it("keeps native menu action copy aligned with frontend locale vocabulary", () => {
    for (const locale of ["en", "ja"] as const) {
      const nativeMenuLabels = extractNativeMenuLabels(locale);
      const expectedNativeMenuLabels = nativeMenuMeaningCopy[locale];
      const { reader, settings, sidebar } = meaningLocaleResources[locale];

      expect(nativeMenuLabels).toMatchObject(expectedNativeMenuLabels);
      expect(nativeMenuLabels.open_web_preview).toBe(reader.view_in_browser);
      expect(nativeMenuLabels.open_external_browser.toLowerCase()).toBe(reader.open_in_external_browser.toLowerCase());
      expect(nativeMenuLabels.copy_link.toLowerCase()).toBe(settings.actions.copy_link.toLowerCase());
      expect(nativeMenuLabels.copy_link.toLowerCase()).toBe(reader.copy_link.toLowerCase());
      expect(nativeMenuLabels.add_to_reading_list).toBe(reader.add_to_reading_list);
      expect(nativeMenuLabels.mark_all_as_read.toLowerCase()).toBe(reader.mark_all_as_read.toLowerCase());
      expect(nativeMenuLabels.toggle_star.toLowerCase()).toBe(reader.toggle_star.toLowerCase());
      expect(withoutAsciiTrailingEllipsis(nativeMenuLabels.settings)).toBe(sidebar.settings);
      expect(withoutAsciiTrailingEllipsis(nativeMenuLabels.add_account).toLowerCase()).toBe(
        withoutAsciiTrailingEllipsis(settings.add_account_ellipsis).toLowerCase(),
      );
    }
  });

  it("keeps planned account provider status localized", () => {
    expect(enSettings.account.coming_soon).toBe("Coming soon");
    expect(jaSettings.account.coming_soon).toBe("準備中");
  });

  it("keeps the settings profile export disclosing private identifiers and its restore limits", () => {
    // The exported profile is plaintext and carries each account's server URL and username.
    // Those are not secrets, but they are private identifiers, and the file restores neither
    // the article library nor credentials. Pin the substantive tokens rather than whole
    // sentences so the copy can be reworded without churning this contract.
    const enDescription = enSettings.data.settings_profile_description;
    const jaDescription = jaSettings.data.settings_profile_description;

    // Both restore limits have to survive independently: a reword that keeps only the library
    // limit would still be a privacy regression for credentials, so each locale asserts the
    // library token and the sign-in token, not just the "cannot restore" verb.
    expect(enDescription).toContain("server URL and username");
    expect(enDescription).toMatch(/restores neither your library nor your sign-ins/);
    expect(jaDescription).toContain("サーバー URL とユーザー名");
    expect(jaDescription).toMatch(/記事ライブラリ.*ログイン.*復元できません/);
  });

  it("keeps the data settings story profile copy aligned with the shipped English tokens", () => {
    const localeDescription = enSettings.data.settings_profile_description;
    const storyDescription = dataSettingsViewMeta.args?.settingsProfileDescription ?? "";
    const substantiveDisclosurePhrases = [
      "server URL and username",
      "keep the file private",
      /restores neither your library nor your sign-ins/,
    ] as const;

    expect(storyDescription).not.toBe("");
    for (const phrase of substantiveDisclosurePhrases) {
      expect(localeDescription).toEqual(expect.stringMatching(phrase));
      expect(storyDescription).toEqual(expect.stringMatching(phrase));
    }
  });

  it("pins the AccountSyncWarningDetail Rust enum to exactly 14 variants under the serde tag attribute", () => {
    const { hasSerdeTagAttributeDirectlyAbove, variantNames } =
      extractAccountSyncWarningDetailVariants(syncWarningsSource);

    expect(hasSerdeTagAttributeDirectlyAbove).toBe(true);
    // Hardcoded so an extractor bug (missing/extra names) fails visibly
    // instead of silently passing on a partial variant list.
    expect(variantNames).toEqual([
      "PendingMutationRetry",
      "DroppedPendingMutation",
      "DeletedGreaderFolders",
      "FeedSkippedEntries",
      "FeedArticlesVanished",
      "AccountSkippedEntries",
      "LocalFeedSyncFailed",
      "LocalAccountSyncOperationFailed",
      "LocalImportResult",
      "StartupRepairMarkerFailed",
      "SchedulerLoadFailed",
      "BackoffPersistFailed",
      "CredentialAccessRequired",
      "BackgroundSyncRetryScheduled",
    ]);
  });

  it("keeps a sync_warning_detail.<type> locale key in both en and ja for every AccountSyncWarningDetail variant", () => {
    const { variantNames } = extractAccountSyncWarningDetailVariants(syncWarningsSource);
    const missing: string[] = [];

    for (const variantName of variantNames) {
      const snakeCaseType = pascalToSnakeCase(variantName);
      for (const namespace of ["sidebar", "settings"] as const) {
        if (!hasLocaleKeyInBothLocales(namespace, `sync_warning_detail.${snakeCaseType}`)) {
          missing.push(`${namespace}:sync_warning_detail.${snakeCaseType}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it("keeps a sync_error_detail.<kind> locale key in both en and ja for every persisted last_error kind", () => {
    const missing: string[] = [];

    for (const kind of ACCOUNT_SYNC_ERROR_KINDS) {
      if (!hasLocaleKeyInBothLocales("settings", `account.sync_error_detail.${kind}`)) {
        missing.push(`settings:account.sync_error_detail.${kind}`);
      }
    }

    expect(missing).toEqual([]);
  });

  it("keeps a sync_warning_detail.mutation_labels.<value> locale key for every PendingMutationType::as_str() value", () => {
    const mutationValues = extractPendingMutationTypeValues(pendingMutationSource);
    expect(mutationValues).toEqual(["mark_read", "mark_unread", "star", "unstar"]);

    const missing: string[] = [];
    for (const value of mutationValues) {
      for (const namespace of ["sidebar", "settings"] as const) {
        if (!hasLocaleKeyInBothLocales(namespace, `sync_warning_detail.mutation_labels.${value}`)) {
          missing.push(`${namespace}:sync_warning_detail.mutation_labels.${value}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it("keeps a sync_warning_detail.operation_labels.<value> locale key for every local_account_sync_error_warning operation literal", () => {
    const operationValues = extractLocalAccountSyncOperationValues(syncLocalImportExportSource);
    expect(operationValues).toEqual(["export", "import"]);

    const missing: string[] = [];
    for (const value of operationValues) {
      for (const namespace of ["sidebar", "settings"] as const) {
        if (!hasLocaleKeyInBothLocales(namespace, `sync_warning_detail.operation_labels.${value}`)) {
          missing.push(`${namespace}:sync_warning_detail.operation_labels.${value}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
