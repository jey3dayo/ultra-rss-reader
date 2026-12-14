import { Result } from "@praha/byethrow";
import { resetTauriRuntimeFlags, setTauriRuntimeMissing, setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIPBOARD_TEXT_MAX_CHARS,
  copyTextToClipboard,
  copyValueToClipboard,
  resolveClipboardErrorCategory,
} from "@/lib/runtime/clipboard";

const { copyToClipboardMock } = vi.hoisted(() => ({
  copyToClipboardMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  copyToClipboard: copyToClipboardMock,
}));

const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const nodeWindow = {};

Object.defineProperty(globalThis, "window", {
  configurable: true,
  writable: true,
  value: nodeWindow,
});

if (typeof globalThis.navigator === "undefined") {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    writable: true,
    value: {},
  });
}

describe("clipboard", () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    setTauriRuntimePresent();
    copyToClipboardMock.mockReset();
  });

  afterEach(() => {
    resetTauriRuntimeFlags();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  afterAll(() => {
    if (originalNavigatorDescriptor) {
      Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "navigator");
    }

    if (originalWindowDescriptor) {
      Object.defineProperty(globalThis, "window", originalWindowDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
  });

  function setFrontendClipboard(writeText: (value: string) => Promise<void>) {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
  }

  it.each(["", "   ", "\n\t"])("does nothing for blank clipboard values: %j", async (value) => {
    const onSuccess = vi.fn();
    const onError = vi.fn();

    await copyValueToClipboard(value, { onSuccess, onError });

    expect(copyToClipboardMock).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("calls the success callback after copying", async () => {
    const onSuccess = vi.fn();
    const onError = vi.fn();
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    await copyValueToClipboard("copy me", { onSuccess, onError });

    expect(copyToClipboardMock).toHaveBeenCalledWith("copy me");
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("copies nonblank readonly-field values without trimming the payload", async () => {
    const onSuccess = vi.fn();
    const onError = vi.fn();
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    await copyValueToClipboard("  https://example.com/feed.xml  ", { onSuccess, onError });

    expect(copyToClipboardMock).toHaveBeenCalledWith("  https://example.com/feed.xml  ");
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("copies multiline plain text values without normalizing newlines", async () => {
    const value = "Title\nhttps://example.com/article\r\nQuoted body";
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    const result = await copyTextToClipboard(value);

    expect(Result.isSuccess(result)).toBe(true);
    expect(copyToClipboardMock).toHaveBeenCalledWith(value);
  });

  it("passes copy errors to the error callback", async () => {
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const error = { type: "UserVisible", message: "copy failed" };
    copyToClipboardMock.mockResolvedValue(Result.fail(error));

    await copyValueToClipboard("copy me", { onSuccess, onError });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("copy failed", {
      ...error,
      category: "unknown",
    });
  });

  it("classifies clipboard runtime unavailable and permission errors", async () => {
    expect(resolveClipboardErrorCategory("Clipboard unavailable")).toBe("runtime_unavailable");
    expect(resolveClipboardErrorCategory("clipboard plugin not available")).toBe("runtime_unavailable");
    expect(resolveClipboardErrorCategory("unknown command copy_to_clipboard")).toBe("runtime_unavailable");
    expect(resolveClipboardErrorCategory("Clipboard permission denied")).toBe("permission_denied");
    expect(resolveClipboardErrorCategory("Clipboard write not allowed")).toBe("permission_denied");
    expect(resolveClipboardErrorCategory("Clipboard write failed in an insecure context")).toBe("permission_denied");
  });

  it.each(["Invalid clipboard text", "Clipboard text validation failed", "clipboard text is empty"])(
    "classifies known invalid text clipboard errors: %j",
    (message) => {
      expect(resolveClipboardErrorCategory(message)).toBe("invalid_text");
    },
  );

  it("classifies known invalid URL clipboard errors", () => {
    expect(resolveClipboardErrorCategory("Only http:// and https:// URLs are supported")).toBe("invalid_url");
  });

  it.each(["clipboard context failed", "clipboard pretext failed", "clipboard textual content failed"])(
    "does not classify incidental text substrings as invalid text: %j",
    (message) => {
      expect(resolveClipboardErrorCategory(message)).toBe("unknown");
    },
  );

  it.each(["", "   ", "\n\t"])(
    "returns invalid text without calling the Tauri clipboard command for blank direct values: %j",
    async (value) => {
      const result = await copyTextToClipboard(value);

      expect(Result.isFailure(result)).toBe(true);
      expect(Result.unwrapError(result)).toMatchObject({
        message: "Invalid clipboard text",
        category: "invalid_text",
      });
      expect(copyToClipboardMock).not.toHaveBeenCalled();
    },
  );

  it("adds a category to native clipboard failures", async () => {
    const error = {
      type: "UserVisible",
      message: "Clipboard permission denied",
    };
    copyToClipboardMock.mockResolvedValue(Result.fail(error));

    const result = await copyTextToClipboard("copy me");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toEqual({
      ...error,
      category: "permission_denied",
    });
  });

  it("passes runtime unavailable clipboard failures to callbacks with a category", async () => {
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const error = {
      type: "UserVisible",
      message: "clipboard plugin not available",
    };
    copyToClipboardMock.mockResolvedValue(Result.fail(error));

    await copyValueToClipboard("copy me", { onSuccess, onError });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("clipboard plugin not available", {
      ...error,
      category: "runtime_unavailable",
    });
  });

  it("uses native clipboard when the Tauri runtime is available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setFrontendClipboard(writeText);
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    const result = await copyTextToClipboard("copy me");

    expect(Result.isSuccess(result)).toBe(true);
    expect(copyToClipboardMock).toHaveBeenCalledWith("copy me");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("rejects clipboard text over the fixed size limit before invoking native or frontend writes", async () => {
    const result = await copyTextToClipboard("x".repeat(CLIPBOARD_TEXT_MAX_CHARS + 1));

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toMatchObject({
      message: "Invalid clipboard text",
      category: "invalid_text",
    });
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });

  it("allows text at the fixed size limit", async () => {
    const value = "x".repeat(CLIPBOARD_TEXT_MAX_CHARS);
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    const result = await copyTextToClipboard(value);

    expect(Result.isSuccess(result)).toBe(true);
    expect(copyToClipboardMock).toHaveBeenCalledWith(value);
  });

  it("counts clipboard size cap by grapheme clusters", async () => {
    const value = "👨‍👩‍👧‍👦".repeat(CLIPBOARD_TEXT_MAX_CHARS);
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    const result = await copyTextToClipboard(value);

    expect(Result.isSuccess(result)).toBe(true);
    expect(copyToClipboardMock).toHaveBeenCalledWith(value);
  });

  it("rejects non-http article link clipboard values before invoking native or frontend writes", async () => {
    await Promise.all(
      ["mailto:hello@example.com", "file:///tmp/article.html"].map(async (value) => {
        const result = await copyTextToClipboard(value, { category: "article_link" });

        expect(Result.isFailure(result)).toBe(true);
        expect(Result.unwrapError(result)).toMatchObject({
          message: "Only http:// and https:// URLs are supported",
          category: "invalid_url",
        });
      }),
    );

    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });

  it("rejects multiline article link clipboard values as invalid URLs", async () => {
    const result = await copyTextToClipboard("https://example.com/article\nnext", { category: "article_link" });

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toMatchObject({
      message: "Only http:// and https:// URLs are supported",
      category: "invalid_url",
    });
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });

  it("passes http article link clipboard values through without trimming", async () => {
    copyToClipboardMock.mockResolvedValue(Result.succeed(null));

    const result = await copyTextToClipboard("https://example.com/article?q=1", { category: "article_link" });

    expect(Result.isSuccess(result)).toBe(true);
    expect(copyToClipboardMock).toHaveBeenCalledWith("https://example.com/article?q=1");
  });

  it("falls back to the frontend clipboard when the Tauri runtime is unavailable", async () => {
    setTauriRuntimeMissing();
    const writeText = vi.fn().mockResolvedValue(undefined);
    setFrontendClipboard(writeText);

    const result = await copyTextToClipboard("copy me");

    expect(Result.isSuccess(result)).toBe(true);
    expect(writeText).toHaveBeenCalledWith("copy me");
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });

  it("returns runtime unavailable when neither Tauri nor frontend clipboard is available", async () => {
    setTauriRuntimeMissing();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });

    const result = await copyTextToClipboard("copy me");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toEqual({
      type: "UserVisible",
      message: "Clipboard unavailable",
      category: "runtime_unavailable",
    });
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });

  it.each([
    new DOMException("操作できません", "NotAllowedError"),
    new DOMException("Clipboard unavailable", "SecurityError"),
    { name: "NotAllowedError", message: "Invalid text" },
    { category: "permission_denied", name: "NotSupportedError", message: "Invalid URL" },
  ])("uses the browser failure identity before the clipboard message (%j)", async (error) => {
    setTauriRuntimeMissing();
    setFrontendClipboard(vi.fn().mockRejectedValue(error));

    const result = await copyTextToClipboard("copy me");

    expect(Result.unwrapError(result)).toMatchObject({ message: error.message, category: "permission_denied" });
  });

  it("classifies frontend clipboard permission failures", async () => {
    setTauriRuntimeMissing();
    const writeText = vi.fn().mockRejectedValue(new DOMException("Write permission denied", "NotAllowedError"));
    setFrontendClipboard(writeText);

    const result = await copyTextToClipboard("copy me");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toMatchObject({
      category: "permission_denied",
    });
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });

  it("classifies frontend clipboard insecure-context failures as permission failures", async () => {
    setTauriRuntimeMissing();
    const writeText = vi
      .fn()
      .mockRejectedValue(new DOMException("Clipboard requires a secure context", "SecurityError"));
    setFrontendClipboard(writeText);

    const result = await copyTextToClipboard("copy me");

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toMatchObject({
      category: "permission_denied",
    });
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });
});
