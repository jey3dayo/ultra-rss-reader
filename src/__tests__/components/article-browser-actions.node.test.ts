import { Result } from "@praha/byethrow";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import type { MockTauriCommandCall } from "@tests/helpers/tauri-types";
import { parse } from "valibot";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  copyToClipboardArgs,
  SHARE_COMMAND_TEXT_MAX_BYTES,
  SHARE_COMMAND_TEXT_MAX_CHARS,
} from "@/api/schemas/commands";
import * as tauriCommands from "@/api/tauri-commands";
import {
  addArticleToReadingList,
  copyArticleLink,
  openArticleInExternalBrowser,
  openUrlInExternalBrowser,
} from "@/components/reader/article-browser-actions";
import {
  type ArticleActionError,
  categorizeArticleActionError,
  normalizeArticleExternalBrowserUrl,
  resolveArticleActionErrorCategory,
} from "@/lib/articles/article-actions";
import i18n from "@/lib/i18n";
import { resolveClipboardErrorCategory } from "@/lib/runtime/clipboard";
import { createSchemaParseAppError } from "@/lib/ui-errors";
import { usePreferencesStore } from "@/stores/preferences-store";

describe("article-browser-actions", () => {
  const showToast = vi.fn();
  let calls: MockTauriCommandCall[] = [];

  beforeEach(async () => {
    await i18n.changeLanguage("en");
    calls = [];
    showToast.mockReset();
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows a success toast after copying a link", async () => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "copy_to_clipboard":
          return null;
        default:
          return undefined;
      }
    });

    await copyArticleLink("https://example.com/article", {
      showToast,
      successMessage: "Link copied",
    });

    expect(calls).toContainEqual({
      cmd: "copy_to_clipboard",
      args: { text: "https://example.com/article" },
    });
    expect(showToast).toHaveBeenCalledWith("Link copied");
  });

  it.each([
    ["title", " First\nArticle ", "First Article — https://example.com/a(b)"],
    ["title", " ", "https://example.com/a(b)"],
    ["markdown", "A [B] \\ C", "[A \\[B\\] \\\\ C](https://example.com/a\\(b\\))"],
    ["markdown", null, "[https://example.com/a(b)](https://example.com/a\\(b\\))"],
  ] as const)("copies %s using title %s and the normalized URL", async (format, title, text) => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      return null;
    });

    await copyArticleLink(" https://example.com/a(b) ", { format, title, showToast, successMessage: "Link copied" });

    expect(calls).toContainEqual({ cmd: "copy_to_clipboard", args: { text } });
    expect(showToast).toHaveBeenCalledWith("Link copied");
  });

  it("preserves literal character references in Markdown copy", async () => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      return null;
    });

    await copyArticleLink("https://example.com/?q=&copy;", {
      format: "markdown",
      title: "The &copy; example",
      showToast,
      successMessage: "Link copied",
    });

    expect(calls).toContainEqual({
      cmd: "copy_to_clipboard",
      args: { text: "[The \\&copy; example](https://example.com/?q=\\&copy;)" },
    });
  });

  describe("formatted article link clipboard limits", () => {
    const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const utf8Encoder = new TextEncoder();

    function countNativeApproximateGraphemes(value: string): number {
      const isExtendLike = (codePoint: number) =>
        (codePoint >= 0x0300 && codePoint <= 0x036f) ||
        (codePoint >= 0x1ab0 && codePoint <= 0x1aff) ||
        (codePoint >= 0x1dc0 && codePoint <= 0x1dff) ||
        (codePoint >= 0x20d0 && codePoint <= 0x20ff) ||
        (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
        (codePoint >= 0xfe20 && codePoint <= 0xfe2f) ||
        (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff);
      let count = 0;
      let joinsNext = false;
      for (const character of value) {
        const codePoint = character.codePointAt(0) ?? 0;
        if (codePoint === 0x200d) {
          joinsNext = count > 0;
          continue;
        }
        if (joinsNext || isExtendLike(codePoint)) {
          joinsNext = false;
          continue;
        }
        joinsNext = false;
        count += 1;
      }
      return count;
    }

    async function copyFormattedLink(url: string, format: "title" | "markdown", title: string): Promise<string> {
      calls = [];
      showToast.mockReset();
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });
        return null;
      });

      await copyArticleLink(url, { format, title, showToast, successMessage: "Link copied" });

      expect(showToast).toHaveBeenCalledWith("Link copied");
      expect(showToast).not.toHaveBeenCalledWith(expect.objectContaining({ severity: "error" }));
      const copyCall = calls.find((call) => call.cmd === "copy_to_clipboard");
      expect(copyCall).toBeDefined();
      const copiedText = copyCall?.args.text;
      expect(typeof copiedText).toBe("string");
      const text = String(copiedText);
      expect(parse(copyToClipboardArgs, { text }).text).toBe(text);
      expect(Array.from(graphemeSegmenter.segment(text)).length).toBeLessThanOrEqual(SHARE_COMMAND_TEXT_MAX_CHARS);
      expect(countNativeApproximateGraphemes(text)).toBeLessThanOrEqual(SHARE_COMMAND_TEXT_MAX_CHARS);
      expect(utf8Encoder.encode(text).length).toBeLessThanOrEqual(SHARE_COMMAND_TEXT_MAX_BYTES);
      return text;
    }

    it.each(["title", "markdown"] as const)(
      "truncates a >2048 grapheme title for %s copy while keeping the URL intact",
      async (format) => {
        const url = "https://example.com/article?id=42";
        const text = await copyFormattedLink(url, format, "a".repeat(2500));

        if (format === "title") {
          expect(text.endsWith(` — ${url}`)).toBe(true);
          expect(text.slice(0, -` — ${url}`.length).endsWith("…")).toBe(true);
        } else {
          expect(text.endsWith(`](${url})`)).toBe(true);
          expect(text.startsWith("[")).toBe(true);
          expect(text.slice(1, -`](${url})`.length).endsWith("…")).toBe(true);
        }
      },
    );

    it("caps escaped Markdown titles without leaving an orphan backslash", async () => {
      const url = "https://example.com/article?id=42";
      const text = await copyFormattedLink(url, "markdown", "[*]\\&".repeat(600));

      expect(text.startsWith("[")).toBe(true);
      expect(text.endsWith(`](${url})`)).toBe(true);
      const label = text.slice(1, -`](${url})`.length);
      expect(label.endsWith("…")).toBe(true);
      const body = label.slice(0, -1);
      const trailingBackslashes = body.length - body.replace(/\\+$/u, "").length;
      expect(trailingBackslashes % 2).toBe(0);
    });

    it.each(["title", "markdown"] as const)(
      "keeps ZWJ emoji titles within the UTF-8 byte limit for %s copy",
      async (format) => {
        const url = "https://example.com/article?id=42";
        const emoji = "👨‍👩‍👧‍👦";
        const text = await copyFormattedLink(url, format, emoji.repeat(600));

        const label = format === "title" ? text.slice(0, -` — ${url}`.length) : text.slice(1, -`](${url})`.length);
        expect(label.endsWith("…")).toBe(true);
        const body = label.slice(0, -1);
        const segments = Array.from(graphemeSegmenter.segment(body));
        expect(segments.length).toBeGreaterThan(0);
        for (const { segment } of segments) {
          expect(segment).toBe(emoji);
        }
        expect(utf8Encoder.encode(text).length).toBeLessThanOrEqual(SHARE_COMMAND_TEXT_MAX_BYTES);
      },
    );

    it.each(["title", "markdown"] as const)(
      "keeps regional-indicator flags within the native approximate grapheme limit for %s copy",
      async (format) => {
        const url = "https://example.com/article?id=42";
        const flag = "🇯🇵";
        const title = flag.repeat(1200);
        const full = format === "title" ? `${title} — ${url}` : `[${title}](${url})`;
        expect(countNativeApproximateGraphemes(full)).toBeGreaterThan(SHARE_COMMAND_TEXT_MAX_CHARS);
        expect(Array.from(graphemeSegmenter.segment(full)).length).toBeLessThanOrEqual(SHARE_COMMAND_TEXT_MAX_CHARS);

        const text = await copyFormattedLink(url, format, title);

        expect(text).not.toBe(url);
        const fixed = format === "title" ? ` — ${url}` : `[](${url})`;
        const maxFlags = Math.floor((SHARE_COMMAND_TEXT_MAX_CHARS - countNativeApproximateGraphemes(fixed) - 1) / 2);
        const label = format === "title" ? text.slice(0, -` — ${url}`.length) : text.slice(1, -`](${url})`.length);
        expect(label).toBe(`${flag.repeat(maxFlags)}…`);
      },
    );

    it.each(["title", "markdown"] as const)(
      "keeps flag, keycap, and ZWJ emoji sequences within every clipboard limit for %s copy",
      async (format) => {
        const url = "https://example.com/article?id=42";
        const title = `🇯🇵1️⃣👨‍👩‍👧‍👦`.repeat(600);

        const text = await copyFormattedLink(url, format, title);

        expect(text).not.toBe(url);
        expect(countNativeApproximateGraphemes(text)).toBeLessThanOrEqual(SHARE_COMMAND_TEXT_MAX_CHARS);
      },
    );

    it("keeps the first escaped segment when only the non-ellipsis budget fits it", async () => {
      const url = `https://example.com/${"a".repeat(2022)}`;
      expect(url).toHaveLength(2042);

      const text = await copyFormattedLink(url, "markdown", "[abcdef");

      expect(text).toBe(`[\\[](${url})`);
    });

    it.each(["title", "markdown"] as const)(
      "falls back to the bare URL when the URL leaves no label budget for %s copy",
      async (format) => {
        const url = `https://example.com/${"a".repeat(2025)}`;
        expect(url).toHaveLength(2045);

        const text = await copyFormattedLink(url, format, "Article title");

        expect(text).toBe(url);
      },
    );

    it("strips control characters from copied titles", async () => {
      const url = "https://example.com/article";
      const text = await copyFormattedLink(url, "title", " First\u0000\nArticle\u007f ");

      expect(text).toBe(`First Article — ${url}`);
    });

    it("keeps short titles and Markdown labels unchanged", async () => {
      const url = "https://example.com/article";
      expect(await copyFormattedLink(url, "title", " Short Title ")).toBe(`Short Title — ${url}`);
      expect(await copyFormattedLink(url, "markdown", "A [B] \\ C")).toBe(`[A \\[B\\] \\\\ C](${url})`);
    });
  });

  it("normalizes article links before copying", async () => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "copy_to_clipboard":
          return null;
        default:
          return undefined;
      }
    });

    await copyArticleLink(" https://example.com/article ", {
      showToast,
      successMessage: "Link copied",
    });

    expect(calls).toContainEqual({
      cmd: "copy_to_clipboard",
      args: { text: "https://example.com/article" },
    });
    expect(showToast).toHaveBeenCalledWith("Link copied");
  });

  it("shows the command error when copying fails", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "copy_to_clipboard") {
        throw { type: "UserVisible", message: "Clipboard unavailable" };
      }
      return undefined;
    });

    await copyArticleLink("https://example.com/article", {
      showToast,
      successMessage: "Link copied",
    });

    expect(showToast).toHaveBeenCalledWith({ message: "Clipboard unavailable", severity: "error" });
  });

  it("logs categorized clipboard runtime failures when copying fails", async () => {
    const consoleError = vi.mocked(console.error);
    setupTauriMocks((cmd) => {
      if (cmd === "copy_to_clipboard") {
        throw { type: "UserVisible", message: "Clipboard unavailable" };
      }
      return undefined;
    });

    await copyArticleLink("https://example.com/article", {
      showToast,
      successMessage: "Link copied",
    });

    expect(consoleError).toHaveBeenCalledWith(
      "Copy failed:",
      expect.objectContaining({
        category: "runtime_unavailable",
        message: "Clipboard unavailable",
      }),
    );
    expect(showToast).toHaveBeenCalledWith({ message: "Clipboard unavailable", severity: "error" });
  });

  it("preserves clipboard categories when copy link reports them", () => {
    const error = {
      type: "UserVisible",
      message: "Clipboard permission denied",
      category: "permission_denied",
    } satisfies ArticleActionError;

    expect(categorizeArticleActionError(error)).toBe(error);
  });

  it("projects blank clipboard text without invoking Tauri", async () => {
    await copyArticleLink("", {
      showToast,
      successMessage: "Link copied",
    });

    expect(calls).toEqual([]);
    expect(showToast).toHaveBeenCalledWith({ message: "Invalid clipboard text", severity: "error" });
  });

  it.each([
    ["mailto:hello@example.com", "Only http:// and https:// URLs are supported"],
    ["file:///tmp/article.html", "Only http:// and https:// URLs are supported"],
    ["javascript:alert('owned')", "Only http:// and https:// URLs are supported"],
    ["https://example.com/article\nnext", "Only http:// and https:// URLs are supported"],
    ["https://user:pass@example.com/article", "Article URLs must not include credentials"],
    ["http://127.0.0.1/private", "Only http:// and https:// URLs are supported"],
  ])("projects invalid article link clipboard text without invoking Tauri: %j", async (url, expectedMessage) => {
    await copyArticleLink(url, {
      showToast,
      successMessage: "Link copied",
    });

    expect(calls).toEqual([]);
    expect(showToast).toHaveBeenCalledWith({ message: expectedMessage, severity: "error" });
  });

  it.each(["openInBrowser", "addToReadingList"] as const)("localizes reworded URL failures for %s", async (command) => {
    const error = createSchemaParseAppError("args", "Changed", "private_or_loopback_url");
    const spy = vi.spyOn(tauriCommands, command).mockResolvedValue(Result.fail(error));
    try {
      const url = "https://example.com/article";
      if (command === "openInBrowser") {
        await openArticleInExternalBrowser(url, showToast);
      } else {
        await addArticleToReadingList(url, { showToast, successMessage: "Added" });
      }
      expect(spy).toHaveBeenCalledOnce();
      expect(showToast).toHaveBeenCalledWith({ message: i18n.t("errors.private_or_loopback_url"), severity: "error" });
    } finally {
      spy.mockRestore();
    }
  });

  it.each(["https://example.com/article", " https://example.com/article "])(
    "normalizes %j and shows a Reading List success toast",
    async (url) => {
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });
        return cmd === "add_to_reading_list" ? null : undefined;
      });

      await addArticleToReadingList(url, {
        showToast,
        successMessage: "Added to reading list",
      });

      expect(calls).toContainEqual({
        cmd: "add_to_reading_list",
        args: { url: "https://example.com/article" },
      });
      expect(showToast).toHaveBeenCalledWith("Added to reading list");
    },
  );

  it.each([
    ["mailto:hello@example.com", "Only http:// and https:// URLs are supported"],
    ["javascript:alert('owned')", "Only http:// and https:// URLs are supported"],
    ["https://user:pass@example.com/article", "Article URLs must not include credentials"],
    ["http://127.0.0.1/private", "Only http:// and https:// URLs are supported"],
  ])("rejects invalid Reading List URLs before invoking Tauri: %j", async (url, expectedMessage) => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      return undefined;
    });

    const result = await addArticleToReadingList(url, {
      showToast,
      successMessage: "Added to reading list",
    });

    expect(result).toSatisfy(Result.isFailure);
    expect(calls).toEqual([]);
    expect(showToast).toHaveBeenCalledWith({ message: expectedMessage, severity: "error" });
  });

  it("shows the command error when adding to the reading list fails", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "add_to_reading_list") {
        throw { type: "UserVisible", message: "Reading list unavailable" };
      }
      return undefined;
    });

    await addArticleToReadingList("https://example.com/article", {
      showToast,
      successMessage: "Added to reading list",
    });

    expect(showToast).toHaveBeenCalledWith({ message: "Reading list unavailable", severity: "error" });
  });

  it("logs and surfaces rejected reading-list commands for fire-and-forget callers", async () => {
    const consoleError = vi.mocked(console.error);
    const addToReadingListSpy = vi
      .spyOn(tauriCommands, "addToReadingList")
      .mockRejectedValue(new Error("Reading list command rejected"));

    await addArticleToReadingList("https://example.com/article", {
      showToast,
      successMessage: "Added to reading list",
    });

    expect(consoleError).toHaveBeenCalledWith(
      "Add to reading list failed:",
      expect.objectContaining({
        category: "unknown",
        message: "Reading list command rejected",
      }),
    );
    expect(showToast).toHaveBeenCalledWith({ message: "Reading list command rejected", severity: "error" });
    addToReadingListSpy.mockRestore();
  });

  it("routes reading-list command diagnostics through URL-token redaction", async () => {
    const consoleError = vi.mocked(console.error);
    const addToReadingListSpy = vi
      .spyOn(tauriCommands, "addToReadingList")
      .mockRejectedValue(new Error("osascript failed for https://user:pass@example.com/private?token=raw#frag"));

    await addArticleToReadingList("https://example.com/article", {
      showToast,
      successMessage: "Added to reading list",
    });

    const serialized = JSON.stringify(consoleError.mock.calls);
    expect(serialized).toContain("https://example.com/private?redacted#redacted");
    expect(serialized).not.toContain("user:pass");
    expect(serialized).not.toContain("token=raw");
    expect(serialized).not.toContain("#frag");
    expect(showToast).toHaveBeenCalledWith({
      message: "osascript failed for https://user:pass@example.com/private?token=raw#frag",
      severity: "error",
    });
    addToReadingListSpy.mockRestore();
  });

  it("opens a URL in the external browser with the requested background mode", async () => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    await openUrlInExternalBrowser("https://example.com/article", {
      background: false,
      showToast,
      errorLabel: "Failed to open preview in external browser",
    });

    expect(calls).toContainEqual({
      cmd: "open_in_browser",
      args: { url: "https://example.com/article", background: false },
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it("dedupes rapid external-browser opens for the same normalized URL and background mode", async () => {
    const openResolvers: Array<(value: null) => void> = [];
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return new Promise<null>((resolve) => {
            openResolvers.push(resolve);
          });
        default:
          return undefined;
      }
    });

    const firstOpen = openUrlInExternalBrowser(" https://example.com/article ", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });
    const secondOpen = openUrlInExternalBrowser("https://example.com/article", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(calls).toEqual([
      {
        cmd: "open_in_browser",
        args: { url: "https://example.com/article", background: false },
      },
    ]);

    const settleOpen = openResolvers[0];
    if (!settleOpen) {
      throw new Error("open_in_browser promise resolver was not captured");
    }
    settleOpen(null);

    const [firstResult, secondResult] = await Promise.all([firstOpen, secondOpen]);
    expect(firstResult).toSatisfy(Result.isSuccess);
    expect(secondResult).toSatisfy(Result.isSuccess);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("allows external-browser retry after a failed in-flight open settles", async () => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          if (calls.filter((call) => call.cmd === "open_in_browser").length === 1) {
            throw { type: "UserVisible", message: "Browser unavailable" };
          }
          return null;
        default:
          return undefined;
      }
    });

    await openUrlInExternalBrowser("https://example.com/article", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });
    await openUrlInExternalBrowser("https://example.com/article", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(calls.filter((call) => call.cmd === "open_in_browser")).toHaveLength(2);
    expect(showToast).toHaveBeenCalledWith({ message: "Browser unavailable", severity: "error" });
  });

  it.each([
    ["https://example.com/article", "https://example.com/article"],
    [" http://example.com/article ", "http://example.com/article"],
  ])("normalizes article external-browser URLs: %j", (input, expected) => {
    const result = normalizeArticleExternalBrowserUrl(input);

    expect(result).toSatisfy(Result.isSuccess);
    expect(Result.unwrap(result)).toBe(expected);
  });

  it.each(["mailto:hello@example.com", "file:///tmp/article.html", "javascript:alert('owned')", "/relative"])(
    "rejects non-http article external-browser URLs before invoking Tauri: %j",
    async (url) => {
      setupTauriMocks((cmd, args) => {
        calls.push({ cmd, args });
        return undefined;
      });

      const result = await openUrlInExternalBrowser(url, {
        background: false,
        showToast,
        errorLabel: "Failed to open in browser",
      });

      expect(result).toSatisfy(Result.isFailure);
      expect(calls).toEqual([]);
      expect(showToast).toHaveBeenCalledWith({
        message: "Only http:// and https:// URLs are supported",
        severity: "error",
      });
    },
  );

  it("shows the Japanese message when a non-http article URL is rejected in the ja locale", async () => {
    await i18n.changeLanguage("ja");

    await openUrlInExternalBrowser("mailto:hello@example.com", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(showToast).toHaveBeenCalledWith({
      message: "http:// または https:// の URL のみ使用できます",
      severity: "error",
    });
  });

  it("rejects article external-browser URLs with credentials before invoking Tauri", async () => {
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });
      return undefined;
    });

    const result = await openUrlInExternalBrowser("https://user:pass@example.com/article", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(result).toSatisfy(Result.isFailure);
    expect(calls).toEqual([]);
    expect(showToast).toHaveBeenCalledWith({ message: "Article URLs must not include credentials", severity: "error" });
  });

  it("opens an article in the background when the background preference is enabled", async () => {
    usePreferencesStore.setState({
      prefs: { open_links_background: "true" },
      loaded: true,
    });
    setupTauriMocks((cmd, args) => {
      calls.push({ cmd, args });

      switch (cmd) {
        case "open_in_browser":
          return null;
        default:
          return undefined;
      }
    });

    await openArticleInExternalBrowser("https://example.com/article", showToast);

    expect(calls).toContainEqual({
      cmd: "open_in_browser",
      args: { url: "https://example.com/article", background: true },
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it("shows the command error when opening a URL in the external browser fails", async () => {
    setupTauriMocks((cmd) => {
      if (cmd === "open_in_browser") {
        throw { type: "UserVisible", message: "Browser unavailable" };
      }
      return undefined;
    });

    await openUrlInExternalBrowser("https://example.com/article", {
      background: true,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(showToast).toHaveBeenCalledWith({ message: "Browser unavailable", severity: "error" });
  });

  it("logs and surfaces rejected external-browser commands for fire-and-forget callers", async () => {
    const consoleError = vi.mocked(console.error);
    const openInBrowserSpy = vi
      .spyOn(tauriCommands, "openInBrowser")
      .mockRejectedValue(new Error("Browser command rejected"));

    await openUrlInExternalBrowser("https://example.com/article", {
      background: true,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(consoleError).toHaveBeenCalledWith(
      "Failed to open in browser:",
      expect.objectContaining({
        category: "unknown",
        message: "Browser command rejected",
      }),
    );
    expect(showToast).toHaveBeenCalledWith({ message: "Browser command rejected", severity: "error" });
    openInBrowserSpy.mockRestore();
  });

  it("classifies invalid URL errors without changing the external-browser toast message", async () => {
    const consoleError = vi.mocked(console.error);
    setupTauriMocks((cmd) => {
      if (cmd === "open_in_browser") {
        throw {
          type: "UserVisible",
          message: "Only http:// and https:// URLs are supported",
        };
      }
      return undefined;
    });

    await openUrlInExternalBrowser("javascript:alert('owned')", {
      background: false,
      showToast,
      errorLabel: "Failed to open in browser",
    });

    expect(consoleError).toHaveBeenLastCalledWith(
      "Failed to open in browser:",
      expect.objectContaining({
        category: "invalid_url",
        message: "Only http:// and https:// URLs are supported",
      }),
    );
    expect(showToast).toHaveBeenCalledWith({
      message: "Only http:// and https:// URLs are supported",
      severity: "error",
    });
  });

  it("classifies action error categories shared by copy and open actions", () => {
    expect(resolveArticleActionErrorCategory("Clipboard unavailable")).toBe("runtime_unavailable");
    expect(resolveArticleActionErrorCategory("unknown command open_in_browser")).toBe("runtime_unavailable");
    expect(resolveArticleActionErrorCategory("browser plugin not available")).toBe("runtime_unavailable");
    expect(resolveArticleActionErrorCategory("Clipboard permission denied")).toBe("permission_denied");
    expect(resolveArticleActionErrorCategory("Clipboard requires a secure context")).toBe("permission_denied");
    expect(resolveArticleActionErrorCategory("Only http:// and https:// URLs are supported")).toBe("invalid_url");
    expect(resolveArticleActionErrorCategory("Only http:// and https:// URLs without newlines are supported")).toBe(
      "invalid_url",
    );
    expect(resolveArticleActionErrorCategory("URL validation failed")).toBe("invalid_text");
    expect(resolveArticleActionErrorCategory("Invalid clipboard text")).toBe("invalid_text");
    expect(resolveArticleActionErrorCategory("Unexpected failure")).toBe("unknown");
  });

  it.each([
    ["unknown command: copy_to_clipboard", "runtime_unavailable"],
    ["clipboard plugin not available", "runtime_unavailable"],
    ["Clipboard write failed in an insecure context", "permission_denied"],
    ["Clipboard permission denied", "permission_denied"],
    ["Only http:// and https:// URLs are supported", "invalid_url"],
    ["Invalid clipboard text", "invalid_text"],
    ["Clipboard text validation failed", "invalid_text"],
    ["Unexpected failure", "unknown"],
  ] as const)("keeps clipboard and article action category parity for %j", (message, category) => {
    expect(resolveArticleActionErrorCategory(message)).toBe(category);
    expect(resolveClipboardErrorCategory(message)).toBe(category);
  });

  it("attaches locale keys to categorized action errors", () => {
    expect(
      categorizeArticleActionError({
        type: "UserVisible",
        message: "Clipboard unavailable",
      }),
    ).toEqual(
      expect.objectContaining({
        category: "runtime_unavailable",
      }),
    );
    expect(
      categorizeArticleActionError({
        type: "UserVisible",
        message: "Unexpected failure",
      }),
    ).toEqual(
      expect.objectContaining({
        category: "unknown",
      }),
    );
  });
});
