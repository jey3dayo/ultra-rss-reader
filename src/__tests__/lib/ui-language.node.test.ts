import { describe, expect, it } from "vite-plus/test";
import { resolveUiLanguage } from "@/lib/ui/ui-language";

describe("resolveUiLanguage", () => {
  it.each([
    ["system", "ja-JP", "ja"],
    ["system", "JA", "ja"],
    ["system", "fr-FR", "en"],
    ["system", "", "en"],
    ["ja", "en-US", "ja"],
    ["en", "ja-JP", "en"],
  ] as const)("matches the native menu resolver fixture %#", (preference, locale, expected) => {
    expect(resolveUiLanguage(preference, locale)).toBe(expected);
  });

  it.each([
    ["ja-JP", "ja"],
    ["en-US", "en"],
    [undefined, "en"],
    ["unknown", "en"],
  ] as const)("resolves system preference from locale prefix %#", (locale, expected) => {
    expect(resolveUiLanguage("system", locale)).toBe(expected);
  });
});
