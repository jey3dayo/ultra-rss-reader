import { Result } from "@praha/byethrow";
import { act, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { closeBrowserWebview } from "@/api/tauri-commands";
import { useArticleBrowserOverlayClose } from "@/components/reader/hooks/article/use-article-browser-overlay-close";
import { APP_EVENTS } from "@/constants/events";
import { useUiStore } from "@/stores/ui-store";

vi.mock("@/api/tauri-commands", () => ({
  closeBrowserWebview: vi.fn(),
}));

const closeBrowserWebviewMock = vi.mocked(closeBrowserWebview);

setupBrowserTestDom();

describe("useArticleBrowserOverlayClose", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      window.setTimeout(() => callback(performance.now()), 0);
      return 0;
    });
    useUiStore.setState(useUiStore.getInitialState());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.clearAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("does not execute closeBrowserWebview twice while close is in flight", async () => {
    let resolveClose: (value: Result.Result<null, { type: "UserVisible"; message: string }>) => void = () => {};
    closeBrowserWebviewMock.mockReturnValue(
      new Promise((resolve) => {
        resolveClose = resolve;
      }),
    );
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      setFocusedPane,
    });
    const closeBrowser = vi.fn(() => useUiStore.getState().closeBrowser());
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    act(() => {
      result.current.closeBrowserOverlay();
      result.current.closeBrowserOverlay();
    });

    expect(closeBrowserWebviewMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveClose(Result.succeed(null));
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(setFocusedPane).toHaveBeenCalledTimes(1);
    expect(setFocusedPane).toHaveBeenCalledWith("list");
    expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
    expect(closeBrowser).toHaveBeenCalledTimes(1);
  });

  it("logs Result.fail and still returns to reader mode", async () => {
    const closeError = {
      type: "UserVisible" as const,
      message: "close failed",
    };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    closeBrowserWebviewMock.mockResolvedValue(Result.fail(closeError));
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      setFocusedPane,
    });
    const closeBrowser = vi.fn(() => useUiStore.getState().setBrowserCloseInFlight(false));
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    act(() => {
      result.current.closeBrowserOverlay();
    });

    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(consoleError).toHaveBeenCalledWith(
      "Failed to close embedded browser webview before returning to reader mode:",
      closeError,
    );
    expect(setFocusedPane).toHaveBeenCalledWith("list");
    expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
    expect(closeBrowser).toHaveBeenCalledTimes(1);
  });

  it("logs rejected close commands and still returns to reader mode", async () => {
    const error = new Error("runtime rejected");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    closeBrowserWebviewMock.mockRejectedValue(error);
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      setFocusedPane,
    });
    const closeBrowser = vi.fn(() => useUiStore.getState().setBrowserCloseInFlight(false));
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    act(() => {
      result.current.closeBrowserOverlay();
    });

    await act(async () => {
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(consoleError).toHaveBeenCalledWith(
      "Embedded browser webview close command rejected before returning to reader mode:",
      error,
    );
    expect(setFocusedPane).toHaveBeenCalledWith("list");
    expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
    expect(closeBrowser).toHaveBeenCalledTimes(1);
  });

  it("flushes pending close actions when article row focus restore fails", async () => {
    const focusError = new Error("focus failed");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    closeBrowserWebviewMock.mockResolvedValue(Result.succeed(null));
    const navigateArticleSpy = vi.fn();
    window.addEventListener(APP_EVENTS.navigateArticle, navigateArticleSpy);
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      setFocusedPane,
    });
    const closeBrowser = vi.fn();
    const focusSelectedArticleRow = vi.fn(() => {
      throw focusError;
    });
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    try {
      act(() => {
        result.current.closeBrowserOverlay();
      });

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await vi.runOnlyPendingTimersAsync();
      });

      expect(setFocusedPane).toHaveBeenCalledWith("list");
      expect(focusSelectedArticleRow).toHaveBeenCalledTimes(2);
      expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
      expect(closeBrowser).toHaveBeenCalledTimes(1);
      expect(navigateArticleSpy).toHaveBeenCalledOnce();
      expect(navigateArticleSpy.mock.calls[0]?.[0]).toMatchObject({
        detail: 1,
      });
      expect(useUiStore.getState().browserCloseInFlight).toBe(false);
      expect(useUiStore.getState().pendingBrowserCloseAction).toBeNull();
      expect(warn).toHaveBeenCalledWith(
        "Failed to restore article row focus after closing browser overlay.",
        focusError,
      );
    } finally {
      window.removeEventListener(APP_EVENTS.navigateArticle, navigateArticleSpy);
    }
  });

  it("finalizes a native-closed webview without running the native close command again", async () => {
    const navigateArticleSpy = vi.fn();
    window.addEventListener(APP_EVENTS.navigateArticle, navigateArticleSpy);
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
      browserCloseInFlight: true,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      setFocusedPane,
    });
    const closeBrowser = vi.fn(() => useUiStore.getState().closeBrowser());
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    try {
      act(() => {
        result.current.finalizeClosedBrowserOverlay();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
        await vi.runOnlyPendingTimersAsync();
      });

      expect(closeBrowserWebviewMock).not.toHaveBeenCalled();
      expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
      expect(closeBrowser).toHaveBeenCalledTimes(1);
      expect(setFocusedPane).toHaveBeenCalledWith("list");
      expect(focusSelectedArticleRow).toHaveBeenCalledTimes(2);
      expect(navigateArticleSpy).toHaveBeenCalledOnce();
      expect(navigateArticleSpy.mock.calls[0]?.[0]).toMatchObject({
        detail: 1,
      });
      expect(useUiStore.getState()).toMatchObject({
        contentMode: "reader",
        focusedPane: "list",
        browserCloseInFlight: false,
        pendingBrowserCloseAction: null,
        pendingBrowserCloseActionQueue: [],
      });
    } finally {
      window.removeEventListener(APP_EVENTS.navigateArticle, navigateArticleSpy);
    }
  });

  it("does not return focus to the list when another preview opens before the close frame", async () => {
    const store = useUiStore.getState();
    store.selectArticle("art-1");
    store.openBrowser("https://example.com/article");
    const focusSelectedArticleRow = vi.fn();
    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser: store.closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: store.setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference: vi.fn(),
      }),
    );

    act(() => result.current.finalizeClosedBrowserOverlay());
    expect(useUiStore.getState().focusedPane).toBe("list");
    act(() => store.openBrowser("https://example.com/next"));
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });

    expect(useUiStore.getState().focusedPane).toBe("content");
    expect(focusSelectedArticleRow).toHaveBeenCalledOnce();
  });

  it.each<{
    action: "closeBrowserOverlay" | "finalizeClosedBrowserOverlay";
    contentMode: "reader" | "browser";
    browserUrl: string | null;
  }>([
    { action: "closeBrowserOverlay", contentMode: "reader", browserUrl: "https://example.com/article" },
    { action: "finalizeClosedBrowserOverlay", contentMode: "browser", browserUrl: null },
  ])("ignores $action in $contentMode mode with URL $browserUrl", ({ action, contentMode, browserUrl }) => {
    useUiStore.setState({ contentMode, browserUrl });
    const closeBrowser = vi.fn();
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();
    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    act(() => result.current[action]());

    expect(closeBrowserWebviewMock).not.toHaveBeenCalled();
    expect(closeBrowser).not.toHaveBeenCalled();
    expect(setBrowserOverlayClosedPreference).not.toHaveBeenCalled();
    expect(focusSelectedArticleRow).not.toHaveBeenCalled();
    expect(useUiStore.getState().browserCloseInFlight).toBe(false);
  });

  it("does not return focus to the reader after an editor opens before the native close focus frame", async () => {
    const row = document.createElement("button");
    const dialog = document.createElement("div");
    const editor = document.createElement("input");
    dialog.dataset.slot = "dialog-content";
    dialog.dataset.open = "";
    dialog.append(editor);
    document.body.append(row);
    const store = useUiStore.getState();
    store.selectArticle("art-1");
    store.openBrowser("https://example.com/article");
    const focusSelectedArticleRow = vi.fn(() => row.focus());
    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser: store.closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: store.setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference: vi.fn(),
      }),
    );

    try {
      act(() => result.current.finalizeClosedBrowserOverlay());
      expect(document.activeElement).toBe(row);
      document.body.append(dialog);
      editor.focus();
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
      });
      expect(document.activeElement).toBe(editor);
      expect(focusSelectedArticleRow).toHaveBeenCalledOnce();
    } finally {
      row.remove();
      dialog.remove();
    }
  });

  it("finalizes the overlay close immediately when the native close command stalls", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const delayedClose = createDeferred<ReturnType<typeof Result.succeed<null>>>();
    closeBrowserWebviewMock.mockReturnValue(delayedClose.promise);
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      setFocusedPane,
    });
    const closeBrowser = vi.fn(() => useUiStore.getState().closeBrowser());
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    act(() => {
      result.current.closeBrowserOverlay();
    });

    expect(setFocusedPane).toHaveBeenCalledWith("list");
    expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
    expect(closeBrowser).toHaveBeenCalledTimes(1);
    expect(useUiStore.getState().browserCloseInFlight).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
      await Promise.resolve();
      await Promise.resolve();
      await vi.runOnlyPendingTimersAsync();
    });

    delayedClose.resolve(Result.succeed(null));
    await delayedClose.promise;
    expect(warn).toHaveBeenCalledWith("Timed out closing embedded browser webview before returning to reader mode.");
  });

  it("finalizes the overlay close when the native timeout timer is unavailable", async () => {
    const error = new Error("timer unavailable");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(window, "setTimeout").mockImplementation(() => {
      throw error;
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(performance.now());
      return 0;
    });
    closeBrowserWebviewMock.mockResolvedValue(Result.succeed(null));
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      setFocusedPane,
    });
    const closeBrowser = vi.fn(() => useUiStore.getState().setBrowserCloseInFlight(false));
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    act(() => {
      result.current.closeBrowserOverlay();
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(warn).toHaveBeenCalledWith("Failed to schedule embedded browser webview close timeout.", error);
    expect(setFocusedPane).toHaveBeenCalledWith("list");
    expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
    expect(closeBrowser).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["unavailable", () => undefined],
    [
      "throwing",
      () => {
        const error = new Error("frame unavailable");
        vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => {
          throw error;
        });
        return error;
      },
    ],
  ])("finalizes pending close actions when requestAnimationFrame is %s", async (_label, setupFrameFailure) => {
    const frameError = setupFrameFailure();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    if (!frameError) {
      Object.defineProperty(window, "requestAnimationFrame", {
        configurable: true,
        value: undefined,
      });
    }
    closeBrowserWebviewMock.mockResolvedValue(Result.succeed(null));
    const navigateArticleSpy = vi.fn();
    window.addEventListener(APP_EVENTS.navigateArticle, navigateArticleSpy);
    const originalSetFocusedPane = useUiStore.getState().setFocusedPane;
    const setFocusedPane = vi.fn((pane: "sidebar" | "list" | "content") => originalSetFocusedPane(pane));
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserCloseInFlight: false,
      pendingBrowserCloseAction: "next-article",
      pendingBrowserCloseActionQueue: ["next-article"],
      setFocusedPane,
    });
    const closeBrowser = vi.fn();
    const focusSelectedArticleRow = vi.fn();
    const setBrowserOverlayClosedPreference = vi.fn();

    const { result } = renderHook(() =>
      useArticleBrowserOverlayClose({
        closeBrowser,
        focusSelectedArticleRow,
        setBrowserCloseInFlight: useUiStore.getState().setBrowserCloseInFlight,
        setBrowserOverlayClosedPreference,
      }),
    );

    try {
      act(() => {
        result.current.closeBrowserOverlay();
      });

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
        await vi.runOnlyPendingTimersAsync();
      });

      expect(setFocusedPane).toHaveBeenCalledWith("list");
      expect(focusSelectedArticleRow).toHaveBeenCalledTimes(2);
      expect(setBrowserOverlayClosedPreference).toHaveBeenCalledTimes(1);
      expect(closeBrowser).toHaveBeenCalledTimes(1);
      expect(navigateArticleSpy).toHaveBeenCalledOnce();
      expect(navigateArticleSpy.mock.calls[0]?.[0]).toMatchObject({
        detail: 1,
      });
      expect(useUiStore.getState().browserCloseInFlight).toBe(false);
      if (frameError) {
        expect(warn).toHaveBeenCalledWith("Failed to schedule reader focus frame.", frameError);
      }
    } finally {
      window.removeEventListener(APP_EVENTS.navigateArticle, navigateArticleSpy);
    }
  });
});
