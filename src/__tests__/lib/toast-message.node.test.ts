import { afterEach, describe, expect, it, vi } from "vite-plus/test";

describe("segmentToastMessage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("segments Japanese toast copy with Japanese word boundaries regardless of app locale", async () => {
    const message = "アップデートを適用して再起動しています…";
    const NativeSegmenter = Intl.Segmenter;
    const Segmenter = vi.fn(class extends NativeSegmenter {});
    vi.stubGlobal("Intl", { Segmenter });
    vi.resetModules();

    const { segmentToastMessage } = await import("@/lib/ui/toast-message");
    const constructedAtLoad = Segmenter.mock.calls.length;

    const sentences = segmentToastMessage(message, "en");
    segmentToastMessage(message, "en");

    expect(sentences).not.toBeNull();
    expect(sentences?.flatMap((sentence) => sentence.segments).length).toBeGreaterThan(1);
    expect(sentences?.map((sentence) => sentence.segments.join("") + sentence.trailingWhitespace).join("")).toBe(
      message,
    );
    expect(Segmenter).toHaveBeenCalledTimes(constructedAtLoad);
    expect(Segmenter).toHaveBeenCalledWith("ja", { granularity: "word" });
    expect(Segmenter).toHaveBeenCalledWith("ja", { granularity: "sentence" });
  });

  it("splits sentences after 。 so callers can prefer that break over one inside the next sentence", async () => {
    vi.resetModules();
    const { segmentToastMessage } = await import("@/lib/ui/toast-message");

    const sentences = segmentToastMessage("同期が完了しました。一部のフィードを更新できませんでした");

    expect(sentences?.map((sentence) => sentence.segments.join(""))).toEqual([
      "同期が完了しました。",
      "一部のフィードを更新できませんでした",
    ]);
  });

  it("keeps Japanese inflections and particles attached so a line never starts mid-phrase", async () => {
    vi.resetModules();
    const { segmentToastMessage } = await import("@/lib/ui/toast-message");

    const segments = segmentToastMessage("「テクノロジーニュース」を更新できませんでした")?.flatMap(
      (sentence) => sentence.segments,
    );

    expect(segments).toContain("更新できませんでした");
    expect(segments?.some((segment) => /^[\p{Script=Hiragana}」]/u.test(segment))).toBe(false);
    expect(segments?.some((segment) => segment.endsWith("「"))).toBe(false);
  });

  it("moves trailing whitespace out of a sentence so the gap survives between inline-block sentences", async () => {
    vi.resetModules();
    const { segmentToastMessage } = await import("@/lib/ui/toast-message");

    const sentences = segmentToastMessage("Sync completed. Some feeds could not be updated.");

    expect(sentences?.[0]).toEqual({ segments: ["Sync", " ", "completed."], trailingWhitespace: " " });
    expect(sentences?.[1]?.trailingWhitespace).toBe("");
  });

  it("returns null when Intl.Segmenter is unavailable so callers can render plain text", async () => {
    vi.stubGlobal("Intl", { Segmenter: undefined });
    vi.resetModules();

    const { segmentToastMessage } = await import("@/lib/ui/toast-message");

    expect(segmentToastMessage("アップデートを適用", "ja")).toBeNull();
  });
});
