import { Result } from "@praha/byethrow";
import type { FeedLandingResult } from "@/hooks/use-feed-landing";
import i18n from "@/lib/i18n";
import enReader from "@/locales/en/reader.json";
import jaReader from "@/locales/ja/reader.json";

const commandPaletteMessages = {
  en: enReader.command_palette,
  ja: jaReader.command_palette,
} as const;

type CommandPaletteMessageKey = keyof (typeof commandPaletteMessages)["en"];

export function translateCommandPaletteFallbackMessage(
  key: CommandPaletteMessageKey,
  language: string,
  values?: Record<string, string>,
) {
  const fallbackLanguage = language === "ja" ? "ja" : "en";
  const template = commandPaletteMessages[fallbackLanguage][key];
  return Object.entries(values ?? {}).reduce(
    (message, [name, value]) => message.replaceAll(`{{${name}}}`, value),
    template,
  );
}

export function translateCommandPaletteMessage(key: CommandPaletteMessageKey, values?: Record<string, string>) {
  const i18nKey = `command_palette.${key}`;
  const translated = Result.try({
    try: () => i18n.t(i18nKey, i18nKey, { ns: "reader", ...values }),
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  });
  if (Result.isFailure(translated)) {
    return translateCommandPaletteFallbackMessage(key, i18n.language, values);
  }

  const translatedValue = Result.unwrap(translated);
  if (translatedValue !== i18nKey) {
    return translatedValue;
  }

  return translateCommandPaletteFallbackMessage(key, i18n.language, values);
}

export function getFeedLandingFailureMessage(result: FeedLandingResult): string | undefined {
  if (Result.isSuccess(result)) return undefined;
  const error = Result.unwrapError(result);
  switch (error.type) {
    case "missing_account":
      return translateCommandPaletteMessage("feed_landing_missing_account");
    case "feed_not_found":
      return translateCommandPaletteMessage("feed_landing_feed_not_found");
    case "landing_fetch_failed":
      return error.message;
  }
}
