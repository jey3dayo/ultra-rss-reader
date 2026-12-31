import { Result } from "@praha/byethrow";
import { createTauriMockCallRecorder, setupTauriMocks, teardownTauriMocks } from "@tests/helpers/tauri-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { executeAction } from "@/lib/actions";
import i18n from "@/lib/i18n";
import { createSchemaParseAppError, RESPONSE_VALIDATION_MESSAGE } from "@/lib/ui-errors";
import { useUiStore } from "@/stores/ui-store";

const { isWindowFullscreenMock, setWindowFullscreenMock } = vi.hoisted(() => ({
  isWindowFullscreenMock: vi.fn(),
  setWindowFullscreenMock: vi.fn(),
}));

vi.mock("@/lib/window/tauri-window", () => ({
  isWindowFullscreen: isWindowFullscreenMock,
  setWindowFullscreen: setWindowFullscreenMock,
}));

describe("global action boundary error locale", () => {
  beforeEach(async () => {
    useUiStore.setState(useUiStore.getInitialState());
    isWindowFullscreenMock.mockReset();
    setWindowFullscreenMock.mockReset();
    setWindowFullscreenMock.mockResolvedValue(Result.succeed(undefined));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await i18n.changeLanguage("ja");
  });

  afterEach(() => {
    teardownTauriMocks();
    vi.restoreAllMocks();
  });

  it.each([
    ["ja-JP", "https://ultra-rss.jey3dayo.net/ja/support/"],
    ["en", "https://ultra-rss.jey3dayo.net/support/"],
  ])("opens the support page in the current UI language (%s)", async (language, url) => {
    await i18n.changeLanguage(language);
    const { calls, handler } = createTauriMockCallRecorder(() => null);
    setupTauriMocks(handler);

    executeAction("open-support");

    await vi.waitFor(() => {
      expect(calls).toEqual([{ cmd: "plugin:opener|open_url", args: { url } }]);
    });
  });

  it("keeps the localized support URL visible when the opener fails", async () => {
    setupTauriMocks(() => {
      throw new Error("Opener unavailable");
    });

    executeAction("open-support");

    await vi.waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message:
          "サポートページを開けませんでした。ブラウザで https://ultra-rss.jey3dayo.net/ja/support/ を開いてください。",
        severity: "error",
        persistent: true,
      });
    });
  });

  it("localizes a global action from the validation identifier", async () => {
    isWindowFullscreenMock.mockRejectedValueOnce(createSchemaParseAppError("args", "denied", "unsupported_http_url"));

    executeAction("toggle-fullscreen");

    await vi.waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe("http:// または https:// の URL のみ使用できます");
    });
  });

  it("shows the Japanese message when a global action fails with invalid clipboard text", async () => {
    isWindowFullscreenMock.mockRejectedValueOnce(new Error("Invalid clipboard text"));

    executeAction("toggle-fullscreen");

    await vi.waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "コピーできないテキストです",
        severity: "error",
        persistent: true,
      });
    });
  });

  it.each([
    ["ja", "応答の形式が想定と異なるため、処理できませんでした。診断ログを確認してください。"],
    ["en", "The response had an unexpected format and could not be processed. Check the diagnostic log."],
  ])("shows the %s message when a global action fails with a response validation error", async (language, message) => {
    await i18n.changeLanguage(language);
    isWindowFullscreenMock.mockRejectedValueOnce(new Error(RESPONSE_VALIDATION_MESSAGE));

    executeAction("toggle-fullscreen");

    await vi.waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({ message, severity: "error", persistent: true });
    });
  });
});
