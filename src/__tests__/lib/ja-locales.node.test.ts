import { describe, expect, it } from "vitest";
import jaReader from "@/locales/ja/reader.json";
import jaSettings from "@/locales/ja/settings.json";
import jaSubscriptions from "@/locales/ja/subscriptions.json";

describe("Japanese feed management labels", () => {
  it("keeps the day count interpolation in subscription review reasons", () => {
    expect(jaSubscriptions.reason_attention_30d).toContain("{{count, count}}");
    expect(jaSubscriptions.reason_quiet_no_unread).toContain("{{count, count}}");
  });

  it("keeps the in-reader and standard display labels free of the other browser vocabulary", () => {
    expect(jaReader.back_to_reader).not.toContain("Webプレビュー");
    expect(jaSettings.reading.standard).not.toContain("Webプレビュー");
  });
});
