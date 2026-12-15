import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import i18n, { supportedLanguages } from "@/lib/i18n";
import i18nSource from "@/lib/i18n.ts?raw";
import { formatDisplayCount, normalizeDisplayCount, resolveCountLocale } from "@/lib/i18n-count";
import {
  i18nDeferredResourceNamespaces,
  i18nInitialResourceNamespaces,
  i18nResourceFiles,
  i18nResourceLocales,
  i18nResourceNamespaces,
  i18nResources,
  loadI18nResourceNamespace,
} from "@/lib/i18n-resources";
import type { ShortcutCategoryKey, ShortcutLabelKey } from "@/lib/keyboard/keyboard-shortcuts";
import { shortcutDefinitions } from "@/lib/keyboard/keyboard-shortcuts";
import { uiLanguagePreferences } from "@/lib/ui/ui-language";
import enCommon from "@/locales/en/common.json";
import enReader from "@/locales/en/reader.json";
import enSettings from "@/locales/en/settings.json";
import enSidebar from "@/locales/en/sidebar.json";
import enSubscriptions from "@/locales/en/subscriptions.json";
import jaCommon from "@/locales/ja/common.json";
import jaReader from "@/locales/ja/reader.json";
import jaSettings from "@/locales/ja/settings.json";
import jaSidebar from "@/locales/ja/sidebar.json";
import jaSubscriptions from "@/locales/ja/subscriptions.json";
import i18nextTypesSource from "@/types/i18next.d.ts?raw";
import testI18n from "../../../tests/helpers/i18n-setup";

type LocaleLeaf = string | readonly string[];
type LocaleNode = LocaleLeaf | { readonly [key: string]: LocaleNode };
type ShortcutLocaleKey = ShortcutLabelKey | ShortcutCategoryKey;

const componentAndLibSourceFiles = import.meta.glob<string>("/src/{components,hooks,lib}/**/*.{ts,tsx}", {
  eager: true,
  import: "default",
  query: "?raw",
});

const contractLocaleResources = {
  en: {
    common: enCommon,
    settings: enSettings,
    reader: enReader,
    sidebar: enSidebar,
    subscriptions: enSubscriptions,
  },
  ja: {
    common: jaCommon,
    settings: jaSettings,
    reader: jaReader,
    sidebar: jaSidebar,
    subscriptions: jaSubscriptions,
  },
} as const;

function isLocaleObject(value: LocaleNode | undefined): value is { readonly [key: string]: LocaleNode } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flattenLocaleKeys(value: LocaleNode, prefix = ""): string[] {
  if (typeof value === "string") {
    return [prefix];
  }

  if (Array.isArray(value)) {
    return value.map((_, index) => `${prefix}.${index}`);
  }

  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return isLocaleObject(child) || Array.isArray(child) || typeof child === "string"
      ? flattenLocaleKeys(child, path)
      : [];
  });
}

function missingKeys(referenceKeys: readonly string[], candidateKeys: readonly string[]) {
  const candidateKeySet = new Set(candidateKeys);
  return referenceKeys.filter((key) => !candidateKeySet.has(key));
}

const interpolationTokenPattern = /{{\s*([^{}]*?)\s*}}/g;
const interpolationNamePattern = /^[a-zA-Z0-9_]+$/;

function extractInterpolationVariables(value: string): string[] {
  const variables = new Set<string>();

  for (const match of value.matchAll(interpolationTokenPattern)) {
    const name = ((match[1] ?? "").trim().split(",", 1)[0] ?? "").trim();
    if (interpolationNamePattern.test(name)) {
      variables.add(name);
    }
  }

  return [...variables].toSorted();
}

function getLocaleValue(resource: LocaleNode, keyPath: string): LocaleNode | undefined {
  return keyPath.split(".").reduce<LocaleNode | undefined>((current, segment) => {
    if (!isLocaleObject(current)) {
      return undefined;
    }
    return current[segment];
  }, resource);
}

function hasLocaleKey(namespace: (typeof i18nResourceNamespaces)[number], key: string): boolean {
  return (
    getLocaleValue(contractLocaleResources.en[namespace], key) !== undefined ||
    getLocaleValue(contractLocaleResources.en[namespace], `${key}_one`) !== undefined ||
    getLocaleValue(contractLocaleResources.en[namespace], `${key}_other`) !== undefined
  );
}

const namespaceAliasPattern =
  /const\s*\{\s*t(?:\s*:\s*(?<alias>[A-Za-z_$][\w$]*))?\s*(?:,[^}]*)?\}\s*=\s*useTranslation\(\s*(?:"(?<double>[^"]+)"|'(?<single>[^']+)')?\s*\)/g;
const staticTranslationCallPattern =
  /\b(?<callee>[A-Za-z_$][\w$]*(?:\.t)?)\(\s*(?:"(?<double>[^"]+)"|'(?<single>[^']+)')/g;
const staticTranslationArrayCallPattern =
  /\b(?<callee>[A-Za-z_$][\w$]*(?:\.t)?)\(\s*\[\s*(?:"(?<double>[^"]+)"|'(?<single>[^']+)')/g;

function collectStaticTranslationKeyProblems(filePath: string, source: string): string[] {
  const namespacesByCallee = new Map<string, string>([["i18n.t", "common"]]);
  const problems: string[] = [];

  for (const match of source.matchAll(namespaceAliasPattern)) {
    const alias = match.groups?.alias ?? "t";
    const namespace = match.groups?.double ?? match.groups?.single ?? "common";
    namespacesByCallee.set(alias, namespace);
  }

  for (const pattern of [staticTranslationCallPattern, staticTranslationArrayCallPattern]) {
    for (const match of source.matchAll(pattern)) {
      const callee = match.groups?.callee;
      const rawKey = match.groups?.double ?? match.groups?.single;
      if (callee === undefined || rawKey === undefined) {
        continue;
      }

      const defaultNamespace = namespacesByCallee.get(callee);
      if (defaultNamespace === undefined) {
        continue;
      }

      const [namespace, key] = rawKey.includes(":") ? rawKey.split(":", 2) : [defaultNamespace, rawKey];
      const knownNamespace = i18nResourceNamespaces.find((candidate) => candidate === namespace);
      if (knownNamespace === undefined) {
        problems.push(`${filePath}: unknown namespace ${namespace} for ${rawKey}`);
        continue;
      }

      if (!hasLocaleKey(knownNamespace, key)) {
        problems.push(`${filePath}: missing ${namespace}.${key}`);
      }
    }
  }

  return problems.toSorted();
}

const readerBrowserMeaningKeys = [
  ["reader", "view_in_browser"],
  ["reader", "open_in_external_browser"],
  ["reader", "browser_view"],
  ["reader", "back_to_reader"],
  ["reader", "display_mode_standard"],
  ["reader", "display_mode_preview"],
  ["reader", "shortcuts.view_in_browser"],
  ["reader", "shortcuts.open_external_browser"],
  ["settings", "reading.standard"],
  ["settings", "reading.preview"],
  ["settings", "reading.in_app_browser"],
  ["settings", "reading.default_browser"],
  ["settings", "reading.cmd_click_browser"],
] as const;

const localeResourceFilePaths = Object.keys(
  import.meta.glob<LocaleNode>("/src/locales/{en,ja}/*.json", { eager: true }),
);

function localeResourceBasenamesByLocale() {
  const basenamesByLocale = new Map<string, string[]>();

  for (const path of localeResourceFilePaths) {
    const match = /^\/src\/locales\/(?<locale>en|ja)\/(?<basename>[^/]+)\.json$/.exec(path);

    if (!match?.groups) {
      continue;
    }

    const basenames = basenamesByLocale.get(match.groups.locale) ?? [];
    basenames.push(match.groups.basename);
    basenamesByLocale.set(match.groups.locale, basenames);
  }

  return Object.fromEntries([...basenamesByLocale].map(([locale, basenames]) => [locale, basenames.toSorted()]));
}

describe("i18next locale contract", () => {
  it("keeps supported runtime languages aligned with locale resources and UI preferences", () => {
    const explicitUiLanguagePreferences = uiLanguagePreferences.filter((preference) => preference !== "system");

    expect([...supportedLanguages]).toEqual([...i18nResourceLocales]);
    expect(explicitUiLanguagePreferences).toEqual([...supportedLanguages]);
  });

  it("keeps runtime and type namespace sources aligned", () => {
    const initialNamespaces = [...i18nInitialResourceNamespaces];

    expect(Object.keys(i18nResources)).toEqual([...i18nResourceLocales]);
    expect(Object.keys(i18nResources.en)).toEqual(initialNamespaces);
    expect(Object.keys(i18nResources.ja)).toEqual(initialNamespaces);
    expect([...i18nDeferredResourceNamespaces]).toEqual(["settings", "subscriptions"]);
    expect(i18nResourceFiles.map((file) => `${file.locale}/${file.namespace}`)).toEqual(
      i18nResourceLocales.flatMap((locale) => i18nResourceNamespaces.map((namespace) => `${locale}/${namespace}`)),
    );
    expect(i18nResourceFiles.map((file) => file.resourcePath)).toEqual(
      i18nResourceLocales.flatMap((locale) =>
        i18nResourceNamespaces.map((namespace) => `@/locales/${locale}/${namespace}.json`),
      ),
    );
    expect(i18nSource).toContain("ns: i18nResourceNamespaces");
    expect(i18nSource).toContain("resources: structuredClone(i18nResources)");
    expect(i18nextTypesSource).toContain('import type { I18nDefaultResources } from "@/lib/i18n-resources"');
    expect(i18nextTypesSource).toContain("resources: I18nDefaultResources");
  });

  it("keeps resource namespace maps aligned with locale JSON file inventory", () => {
    const namespaces = [...i18nResourceNamespaces].toSorted();
    const initialNamespaces = [...i18nInitialResourceNamespaces].toSorted();
    const basenamesByLocale = localeResourceBasenamesByLocale();

    expect(Object.keys(basenamesByLocale).toSorted()).toEqual([...i18nResourceLocales].toSorted());

    for (const locale of i18nResourceLocales) {
      expect(Object.keys(i18nResources[locale]).toSorted()).toEqual(initialNamespaces);
      expect(basenamesByLocale[locale]).toEqual(namespaces);
    }
  });

  it("loads deferred namespaces into an i18next instance on demand", async () => {
    const isolatedI18n = createInstance();
    await isolatedI18n.init({
      resources: structuredClone(i18nResources),
      lng: "en",
      fallbackLng: "en",
      defaultNS: "common",
      ns: i18nResourceNamespaces,
      interpolation: { escapeValue: false },
    });

    expect(isolatedI18n.hasResourceBundle("en", "settings")).toBe(false);
    expect(isolatedI18n.hasResourceBundle("ja", "settings")).toBe(false);

    await loadI18nResourceNamespace(isolatedI18n, "settings");

    expect(isolatedI18n.hasResourceBundle("en", "settings")).toBe(true);
    expect(isolatedI18n.hasResourceBundle("ja", "settings")).toBe(true);
    expect(isolatedI18n.t("settings:add_account_ellipsis", { lng: "en" })).toBe(enSettings.add_account_ellipsis);
    expect(isolatedI18n.t("settings:add_account_ellipsis", { lng: "ja" })).toBe(jaSettings.add_account_ellipsis);
  });

  it("keeps locale keys aligned across supported locales", () => {
    const missingByLocale: string[] = [];

    for (const namespace of i18nResourceNamespaces) {
      const enKeys = flattenLocaleKeys(contractLocaleResources.en[namespace]);
      const jaKeys = flattenLocaleKeys(contractLocaleResources.ja[namespace]);

      missingByLocale.push(...missingKeys(enKeys, jaKeys).map((key) => `ja:${namespace}.${key}`));
      missingByLocale.push(...missingKeys(jaKeys, enKeys).map((key) => `en:${namespace}.${key}`));
    }

    expect(missingByLocale).toEqual([]);
  });

  it("keeps interpolation variable names aligned across supported locales", () => {
    const mismatches: string[] = [];

    for (const namespace of i18nResourceNamespaces) {
      const enKeys = flattenLocaleKeys(contractLocaleResources.en[namespace]);
      const jaKeys = flattenLocaleKeys(contractLocaleResources.ja[namespace]);
      const localeKeys = new Set([...enKeys, ...jaKeys]);

      for (const key of [...localeKeys].toSorted()) {
        const enValue = getLocaleValue(contractLocaleResources.en[namespace], key);
        const jaValue = getLocaleValue(contractLocaleResources.ja[namespace], key);
        if (typeof enValue !== "string" || typeof jaValue !== "string") {
          continue;
        }

        const enVariables = extractInterpolationVariables(enValue);
        const jaVariables = extractInterpolationVariables(jaValue);
        if (enVariables.join("|") !== jaVariables.join("|")) {
          mismatches.push(`${namespace}.${key}: en=${enVariables.join("|")} ja=${jaVariables.join("|")}`);
        }
      }
    }

    expect(mismatches).toEqual([]);
  });

  it("keeps static component translation calls backed by locale resource keys", () => {
    const problems = Object.entries(componentAndLibSourceFiles).flatMap(([filePath, source]) =>
      collectStaticTranslationKeyProblems(filePath, source),
    );

    expect(problems).toEqual([]);
  });

  it("fails fast for missing keys in the shared component test i18n runtime", () => {
    expect(() => testI18n.options.parseMissingKeyHandler?.("__test_missing_key")).toThrowError(
      "Missing i18n key in test runtime: __test_missing_key",
    );
  });

  it("keeps shortcut definition locale keys covered without orphan reader shortcut labels", () => {
    const expectedShortcutKeys: ReadonlySet<string> = new Set<ShortcutLocaleKey>(
      shortcutDefinitions.flatMap((definition): ShortcutLocaleKey[] => [definition.labelKey, definition.categoryKey]),
    );
    const failures: string[] = [];

    for (const locale of ["en", "ja"] as const) {
      const readerKeys = flattenLocaleKeys(contractLocaleResources[locale].reader);
      const readerKeySet = new Set(readerKeys);
      const readerShortcutKeys = readerKeys.filter((key) => key.startsWith("shortcuts."));

      for (const key of expectedShortcutKeys) {
        if (!readerKeySet.has(key)) {
          failures.push(`${locale}:missing:${key}`);
        }
      }

      for (const key of readerShortcutKeys) {
        if (key === "shortcuts.open_shortcuts_help") {
          continue;
        }
        if (!expectedShortcutKeys.has(key)) {
          failures.push(`${locale}:orphan:${key}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it("keeps reader, web preview, and external browser meaning keys available", () => {
    const missingMeaningKeys: string[] = [];

    for (const locale of ["en", "ja"] as const) {
      const keysByNamespace = new Map(
        (["reader", "settings"] as const).map((namespace) => [
          namespace,
          new Set(flattenLocaleKeys(contractLocaleResources[locale][namespace])),
        ]),
      );

      for (const [namespace, key] of readerBrowserMeaningKeys) {
        if (!keysByNamespace.get(namespace)?.has(key)) {
          missingMeaningKeys.push(`${locale}:${namespace}.${key}`);
        }
      }
    }

    expect(missingMeaningKeys).toEqual([]);
  });

  it("keeps plural count display keys resolving instead of falling back to locale keys", async () => {
    const pluralCountCases = [
      {
        key: "subscriptions:kept_banner_summary",
        en: { one: "1 feed excluded across this account", other: "2 feeds excluded across this account" },
        ja: { one: "このアカウント全体で見直し対象外：1件", other: "このアカウント全体で見直し対象外：2件" },
      },
    ] as const;

    for (const locale of ["en", "ja"] as const) {
      await i18n.changeLanguage(locale);

      for (const { key, en, ja } of pluralCountCases) {
        const expected = locale === "en" ? en : ja;

        expect(i18n.t(key, { count: 1 })).toBe(expected.one);
        expect(i18n.t(key, { count: 2 })).toBe(expected.other);
        expect(i18n.t(key, { count: 2 })).not.toBe(key);
      }
    }
  });

  it("formats unread, feed, and article counts with locale-aware display fallbacks", async () => {
    expect(normalizeDisplayCount(-1)).toBe(0);
    expect(resolveCountLocale("not a locale")).toBe("en");
    expect(formatDisplayCount(1234.8, "en")).toBe("1,234");

    const countCases = [
      {
        key: "reader:unread_items",
        count: 0,
        en: "0 unread items",
        ja: "未読 0 件",
      },
      {
        key: "reader:unread_items",
        count: 1,
        en: "1 unread item",
        ja: "未読 1 件",
      },
      {
        key: "reader:unread_items",
        count: 1234,
        en: "1,234 unread items",
        ja: "未読 1,234 件",
      },
      {
        key: "reader:feeds_found",
        count: 1234,
        en: "1,234 feeds found:",
        ja: "1,234 件のフィードが見つかりました:",
      },
      {
        key: "reader:confirm_mark_read",
        count: 1234,
        en: "Mark 1,234 articles as read?",
        ja: "1,234件の記事を既読にしますか？",
      },
      {
        key: "subscriptions:meta_unread_count",
        count: -1,
        en: "Unread 0",
        ja: "未読 0件",
      },
    ] as const;

    for (const locale of ["en", "ja"] as const) {
      await i18n.changeLanguage(locale);

      for (const countCase of countCases) {
        expect(i18n.t(countCase.key, { count: countCase.count })).toBe(countCase[locale]);
      }
    }
  });
});
