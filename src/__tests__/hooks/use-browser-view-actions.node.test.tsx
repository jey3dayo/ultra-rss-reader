import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppError, BrowserWebviewState } from "@/api/tauri-commands";
import { useBrowserViewActions } from "@/components/reader/hooks/browser/use-browser-view-actions";
import { enqueueBrowserWebviewOperation } from "@/lib/browser/browser-webview-operation-queue";
import i18n from "@/lib/i18n";
import { createSchemaParseAppError } from "@/lib/ui-errors";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const {
  focusBrowserWebviewMock,
  getBrowserWebviewCurrentUrlMock,
  goBackBrowserWebviewMock,
  goForwardBrowserWebviewMock,
  openUrlInExternalBrowserMock,
  reloadBrowserWebviewMock,
} = vi.hoisted(() => ({
  focusBrowserWebviewMock: vi.fn(),
  getBrowserWebviewCurrentUrlMock: vi.fn(),
  goBackBrowserWebviewMock: vi.fn(),
  goForwardBrowserWebviewMock: vi.fn(),
  openUrlInExternalBrowserMock: vi.fn(),
  reloadBrowserWebviewMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  focusBrowserWebview: focusBrowserWebviewMock,
  getBrowserWebviewCurrentUrl: getBrowserWebviewCurrentUrlMock,
  goBackBrowserWebview: goBackBrowserWebviewMock,
  goForwardBrowserWebview: goForwardBrowserWebviewMock,
  reloadBrowserWebview: reloadBrowserWebviewMock,
}));

vi.mock("@/components/reader/article-browser-actions", () => ({
  openUrlInExternalBrowser: openUrlInExternalBrowserMock,
}));

setupBrowserTestDom();

function createBrowserState(overrides?: Partial<BrowserWebviewState>): BrowserWebviewState {
  return {
    url: "https://example.com/article",
    can_go_back: true,
    can_go_forward: false,
    is_loading: false,
    load_generation: 1,
    ...overrides,
  };
}

function createInitialBrowserState(url: string): BrowserWebviewState {
  return {
    url,
    can_go_back: false,
    can_go_forward: false,
    is_loading: true,
    load_generation: 0,
  };
}

describe("useBrowserViewActions", () => {
  beforeEach(() => {
    focusBrowserWebviewMock.mockReset();
    getBrowserWebviewCurrentUrlMock.mockReset();
    goBackBrowserWebviewMock.mockReset();
    goForwardBrowserWebviewMock.mockReset();
    openUrlInExternalBrowserMock.mockReset();
    reloadBrowserWebviewMock.mockReset();
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState(useUiStore.getInitialState());
    useUiStore.getState().openBrowser("https://example.com/article");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useUiStore.setState(useUiStore.getInitialState());
  });

  it("recreates the embedded webview for the missing kind even when the message changes", async () => {
    goBackBrowserWebviewMock.mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "埋め込みプレビューが開いていません",
        kind: "browser_webview_not_open",
      }),
    );

    const resetBrowserWebviewSyncState = vi.fn();
    const clearSurfaceIssue = vi.fn();
    const showToast = vi.fn();
    const syncBrowserWebview = vi.fn(async () => {});

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(false);

      const actions = useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState,
        clearSurfaceIssue,
        showToast,
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, browserState, fallbackInFlightRef };
    });

    await act(async () => {
      await result.current.handleGoBack();
    });

    expect(resetBrowserWebviewSyncState).toHaveBeenCalledTimes(1);
    expect(clearSurfaceIssue).toHaveBeenCalledTimes(1);
    expect(syncBrowserWebview).toHaveBeenCalledWith("https://example.com/article", "create", {
      url: "https://example.com/article",
      id: useUiStore.getState().browserRequestId,
    });
    expect(result.current.browserState).toEqual(
      createBrowserState({
        can_go_back: false,
        can_go_forward: false,
        is_loading: true,
        load_generation: 0,
      }),
    );
    expect(showToast).not.toHaveBeenCalled();
  });

  it("recreates the embedded webview from the fallback browser URL when reload reports that it is missing", async () => {
    useUiStore.getState().openBrowser("https://example.com/fallback");
    reloadBrowserWebviewMock.mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "Embedded browser webview is not open",
      }),
    );

    const resetBrowserWebviewSyncState = vi.fn();
    const clearSurfaceIssue = vi.fn();
    const showToast = vi.fn();
    const syncBrowserWebview = vi.fn(async () => {});

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(null);
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(true);

      const actions = useBrowserViewActions({
        browserUrl: "https://example.com/fallback",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState,
        clearSurfaceIssue,
        showToast,
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, browserState, fallbackInFlightRef };
    });

    await act(async () => {
      await result.current.handleReload();
    });

    expect(result.current.fallbackInFlightRef.current).toBe(false);
    expect(resetBrowserWebviewSyncState).toHaveBeenCalledTimes(1);
    expect(clearSurfaceIssue).toHaveBeenCalledTimes(1);
    expect(syncBrowserWebview).toHaveBeenCalledWith("https://example.com/fallback", "create", {
      url: "https://example.com/fallback",
      id: useUiStore.getState().browserRequestId,
    });
    expect(result.current.browserState).toEqual(createInitialBrowserState("https://example.com/fallback"));
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    [{ type: "UserVisible", message: "Reload failed" }, "Reload failed"],
    [{ ...createSchemaParseAppError("response", ""), message: "Changed" }, i18n.t("errors.response_validation")],
  ] as const)("shows a toast for non-recoverable reload failures: %s", async (error, expected) => {
    reloadBrowserWebviewMock.mockResolvedValue(Result.fail(error));

    const showToast = vi.fn();

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(false);

      return useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast,
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });
    });

    await act(async () => {
      await result.current.handleReload();
    });

    expect(showToast).toHaveBeenCalledWith({ message: expected, severity: "error" });
  });

  it("restores webview focus after toolbar navigation when focus retention is enabled", async () => {
    usePreferencesStore.setState({ prefs: { web_preview_keep_focus: "true" }, loaded: true });
    reloadBrowserWebviewMock.mockResolvedValue(
      Result.succeed(
        createBrowserState({
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
        }),
      ),
    );
    focusBrowserWebviewMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(false);

      return useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast: vi.fn(),
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });
    });

    await act(async () => {
      await result.current.handleReload();
    });

    expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
  });

  it("keeps successful browser state when focus restoration fails after toolbar navigation", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    usePreferencesStore.setState({ prefs: { web_preview_keep_focus: "true" }, loaded: true });
    const nextState = createBrowserState({
      url: "https://example.com/reloaded",
      can_go_back: false,
      can_go_forward: true,
      is_loading: false,
    });
    reloadBrowserWebviewMock.mockResolvedValue(Result.succeed(nextState));
    focusBrowserWebviewMock.mockResolvedValue(
      Result.fail({
        type: "UserVisible",
        message: "Focus failed",
      }),
    );
    const showToast = vi.fn();

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(true);

      const actions = useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast,
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, browserState, fallbackInFlightRef };
    });

    await act(async () => {
      await result.current.handleReload();
    });

    expect(result.current.browserState).toEqual(nextState);
    expect(result.current.fallbackInFlightRef.current).toBe(false);
    expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith("Failed to restore embedded browser focus:", {
      type: "UserVisible",
      message: "Focus failed",
    });
  });

  it("does not restore webview focus after toolbar navigation when focus retention is disabled", async () => {
    reloadBrowserWebviewMock.mockResolvedValue(
      Result.succeed(
        createBrowserState({
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
        }),
      ),
    );
    focusBrowserWebviewMock.mockResolvedValue(Result.succeed(null));

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(false);

      return useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast: vi.fn(),
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });
    });

    await act(async () => {
      await result.current.handleReload();
    });

    expect(focusBrowserWebviewMock).not.toHaveBeenCalled();
  });

  it("keeps native back and forward commands gated by current availability", async () => {
    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() =>
        createBrowserState({
          can_go_back: false,
          can_go_forward: false,
        }),
      );
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(false);

      return useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast: vi.fn(),
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });
    });

    await act(async () => {
      await result.current.handleGoBack();
      await result.current.handleGoForward();
    });

    expect(goBackBrowserWebviewMock).not.toHaveBeenCalled();
    expect(goForwardBrowserWebviewMock).not.toHaveBeenCalled();
  });

  it("queues navigation in order and only applies the newest command result", async () => {
    const slowBack = createDeferred<Awaited<ReturnType<typeof goBackBrowserWebviewMock>>>();
    const fastBackState = createBrowserState({
      url: "https://example.com/fast-back",
      can_go_back: true,
      can_go_forward: true,
      load_generation: 2,
    });
    const slowBackState = createBrowserState({
      url: "https://example.com/slow-back",
      can_go_back: false,
      can_go_forward: true,
      load_generation: 3,
    });
    goBackBrowserWebviewMock.mockReturnValueOnce(slowBack.promise).mockResolvedValueOnce(Result.succeed(fastBackState));

    const clearSurfaceIssue = vi.fn();
    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(true);

      const actions = useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue,
        showToast: vi.fn(),
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, browserState, fallbackInFlightRef };
    });

    await act(async () => {
      const firstBack = result.current.handleGoBack();
      const secondBack = result.current.handleGoBack();
      expect(goBackBrowserWebviewMock).toHaveBeenCalledOnce();
      slowBack.resolve(Result.succeed(slowBackState));
      await Promise.all([firstBack, secondBack]);
    });

    expect(goBackBrowserWebviewMock).toHaveBeenCalledTimes(2);
    expect(result.current.fallbackInFlightRef.current).toBe(false);
    expect(result.current.browserState).toEqual(fastBackState);
    expect(clearSurfaceIssue).toHaveBeenCalledTimes(1);
  });

  it.each([
    { handler: "handleGoBack", command: goBackBrowserWebviewMock, transition: "different URL", missing: false },
    { handler: "handleGoForward", command: goForwardBrowserWebviewMock, transition: "A→B→A", missing: false },
    { handler: "handleReload", command: reloadBrowserWebviewMock, transition: "close and reopen", missing: false },
    {
      handler: "handleReload",
      command: reloadBrowserWebviewMock,
      transition: "same URL in another article",
      missing: true,
    },
  ] as const)("ignores a late $handler result after $transition", async ({ handler, command, transition, missing }) => {
    const original = "https://example.com/article";
    const other = "https://example.com/other";
    const currentState = createBrowserState({ can_go_forward: true });
    const pending = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
    command.mockReturnValueOnce(pending.promise);
    focusBrowserWebviewMock.mockResolvedValue(Result.succeed(null));
    usePreferencesStore.setState({ prefs: { web_preview_keep_focus: "true" }, loaded: true });
    useUiStore.getState().selectArticle("article-a");
    useUiStore.getState().openBrowser(original);

    const resetBrowserWebviewSyncState = vi.fn();
    const clearSurfaceIssue = vi.fn();
    const showToast = vi.fn();
    const syncBrowserWebview = vi.fn(async () => {});
    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(currentState);
      const browserStateRef = useRef(browserState);
      const fallbackInFlightRef = useRef(false);
      const actions = useBrowserViewActions({
        browserUrl: original,
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState,
        clearSurfaceIssue,
        showToast,
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });
      return { ...actions, browserState };
    });

    await act(async () => {
      const navigation = result.current[handler]();
      expect(command).toHaveBeenCalledOnce();
      const store = useUiStore.getState();
      switch (transition) {
        case "different URL":
          store.openBrowser(other);
          break;
        case "A→B→A":
          store.openBrowser(other);
          store.openBrowser(original);
          break;
        case "close and reopen":
          store.closeBrowser();
          store.openBrowser(original);
          break;
        case "same URL in another article":
          store.selectArticle("article-b");
          store.openBrowser(original);
      }
      pending.resolve(
        missing
          ? Result.fail({
              type: "UserVisible",
              kind: "browser_webview_not_open",
              message: "Embedded browser webview is not open",
            })
          : Result.succeed(createBrowserState({ url: "https://example.com/old-result", load_generation: 7 })),
      );
      await navigation;
    });

    expect(result.current.browserState).toEqual(currentState);
    expect(clearSurfaceIssue).not.toHaveBeenCalled();
    expect(resetBrowserWebviewSyncState).not.toHaveBeenCalled();
    expect(syncBrowserWebview).not.toHaveBeenCalled();
    expect(focusBrowserWebviewMock).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    { handler: "handleGoBack", command: goBackBrowserWebviewMock, outcome: "success" },
    { handler: "handleGoForward", command: goForwardBrowserWebviewMock, outcome: "failure" },
    { handler: "handleReload", command: reloadBrowserWebviewMock, outcome: "missing" },
  ] as const)(
    "handles $outcome from $handler when only the selected article changes",
    async ({ handler, command, outcome }) => {
      const original = "https://example.com/article";
      const initialState = createBrowserState({ can_go_forward: true });
      const navigated = createBrowserState({ url: "https://example.com/after-back" });
      const pending = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
      command.mockReturnValueOnce(pending.promise);
      const showToast = vi.fn();
      const syncBrowserWebview = vi.fn(async () => {});
      const store = useUiStore.getState();
      store.selectArticle("article-a");
      store.openBrowser(original);
      const preview = { url: original, id: useUiStore.getState().browserRequestId };
      const { result } = renderHook(() => {
        const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(initialState);
        const actions = useBrowserViewActions({
          browserUrl: original,
          browserStateRef: useRef(browserState),
          setBrowserState,
          resetBrowserWebviewSyncState: vi.fn(),
          clearSurfaceIssue: vi.fn(),
          showToast,
          syncBrowserWebview,
          isWebviewReady: () => true,
          initialBrowserState: createInitialBrowserState,
          fallbackInFlightRef: useRef(false),
        });
        return { ...actions, browserState };
      });
      const error = { type: "UserVisible" as const, message: "Navigation failed" };

      await act(async () => {
        const navigation = result.current[handler]();
        expect(command).toHaveBeenCalledOnce();
        store.selectArticle("article-b");
        pending.resolve(
          outcome === "success"
            ? Result.succeed(navigated)
            : Result.fail(outcome === "missing" ? { ...error, kind: "browser_webview_not_open" } : error),
        );
        await navigation;
      });

      expect(useUiStore.getState()).toMatchObject({
        browserRequestId: preview.id,
        browserUrl: original,
        selectedArticleId: "article-b",
      });
      if (outcome === "success") {
        expect(result.current.browserState).toEqual(navigated);
      } else if (outcome === "failure") {
        expect(showToast).toHaveBeenCalledExactlyOnceWith({ message: error.message, severity: "error" });
      } else {
        expect(syncBrowserWebview).toHaveBeenCalledExactlyOnceWith(original, "create", preview);
      }
    },
  );

  it("keeps reload and open-external availability gated by the overlay browser URL", async () => {
    const showToast = vi.fn();
    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(() => createBrowserState());
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(false);

      return useBrowserViewActions({
        browserUrl: null,
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast,
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });
    });

    await act(async () => {
      await result.current.handleReload();
      await result.current.handleOpenExternal();
    });

    expect(reloadBrowserWebviewMock).not.toHaveBeenCalled();
    expect(openUrlInExternalBrowserMock).not.toHaveBeenCalled();
  });

  function renderPreviewLinkActions({ browserUrl = "https://example.com/article", ready = true } = {}) {
    useUiStore.getState().openBrowser(browserUrl);
    const showToast = vi.fn();
    const { result, unmount } = renderHook(() =>
      useBrowserViewActions({
        browserUrl,
        browserStateRef: useRef(createBrowserState({ url: "https://frame.example.org/checkout" })),
        setBrowserState: vi.fn(),
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast,
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => ready,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef: useRef(false),
      }),
    );
    return { result, showToast, unmount };
  }

  it("reads the native page for both opening and copying, even when an iframe polluted the tracker", async () => {
    const topLevelUrl = "https://example.com/navigated?utm_source=rss";
    getBrowserWebviewCurrentUrlMock.mockResolvedValue(Result.succeed(topLevelUrl));
    const { result, showToast } = renderPreviewLinkActions();
    const copy = vi.fn();

    await result.current.handleOpenExternal();
    await result.current.handleCurrentPageLink(copy);

    expect(getBrowserWebviewCurrentUrlMock).toHaveBeenCalledTimes(2);
    expect(openUrlInExternalBrowserMock).toHaveBeenCalledExactlyOnceWith(topLevelUrl, {
      background: false,
      errorLabel: "Failed to open preview in external browser",
      showToast,
    });
    expect(copy).toHaveBeenCalledExactlyOnceWith(topLevelUrl);
  });

  it.each(["copy first", "navigate first"])("reads the current page in native operation order: %s", async (order) => {
    const beforeUrl = "https://example.com/before-back";
    const afterUrl = "https://example.com/after-back";
    let topLevelUrl = beforeUrl;
    const pending = createDeferred<void>();
    getBrowserWebviewCurrentUrlMock.mockImplementationOnce(async () => {
      if (order === "copy first") await pending.promise;
      return Result.succeed(topLevelUrl);
    });
    goBackBrowserWebviewMock.mockImplementationOnce(async () => {
      if (order === "navigate first") await pending.promise;
      topLevelUrl = afterUrl;
      return Result.succeed(createBrowserState({ url: afterUrl }));
    });
    const { result, showToast } = renderPreviewLinkActions();
    const copy = vi.fn();

    await act(async () => {
      const actions =
        order === "copy first"
          ? [result.current.handleCurrentPageLink(copy), result.current.handleGoBack()]
          : [result.current.handleGoBack(), result.current.handleCurrentPageLink(copy)];
      if (order === "copy first") {
        expect(goBackBrowserWebviewMock).not.toHaveBeenCalled();
      } else {
        expect(getBrowserWebviewCurrentUrlMock).not.toHaveBeenCalled();
      }
      pending.resolve();
      await Promise.all(actions);
    });

    expect(copy).toHaveBeenCalledExactlyOnceWith(order === "copy first" ? beforeUrl : afterUrl);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("does not use a stale tracker or original URL when the current page cannot be read", async () => {
    getBrowserWebviewCurrentUrlMock.mockResolvedValue(Result.fail({ type: "UserVisible", message: "not ready" }));
    const { result, showToast } = renderPreviewLinkActions();
    const copy = vi.fn();

    await result.current.handleOpenExternal();
    await result.current.handleCurrentPageLink(copy);

    expect(openUrlInExternalBrowserMock).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledTimes(2);
  });

  it("does not read a leftover native child before the current request is ready", async () => {
    const { result } = renderPreviewLinkActions({ ready: false });

    await result.current.handleOpenExternal();

    expect(getBrowserWebviewCurrentUrlMock).not.toHaveBeenCalled();
    expect(openUrlInExternalBrowserMock).not.toHaveBeenCalled();
  });

  it("cancels a link read and back navigation still queued when the preview is recreated", async () => {
    const gate = createDeferred<void>();
    const blocked = enqueueBrowserWebviewOperation(() => gate.promise);
    const { result, showToast } = renderPreviewLinkActions();
    const copy = vi.fn();
    getBrowserWebviewCurrentUrlMock.mockResolvedValue(Result.succeed("https://example.com/replaced"));
    goBackBrowserWebviewMock.mockResolvedValue(Result.succeed(createBrowserState()));

    await act(async () => {
      const link = result.current.handleCurrentPageLink(copy);
      const back = result.current.handleGoBack();
      result.current.handleRetry();
      gate.resolve();
      await Promise.all([blocked, link, back]);
    });

    expect(getBrowserWebviewCurrentUrlMock).not.toHaveBeenCalled();
    expect(goBackBrowserWebviewMock).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each(["close", "reopen", "replace", "retry", "unmount"])(
    "ignores a late link read after %s",
    async (transition) => {
      const pending = createDeferred<ReturnType<typeof Result.succeed<string>>>();
      getBrowserWebviewCurrentUrlMock.mockReturnValue(pending.promise);
      const { result, showToast, unmount } = renderPreviewLinkActions();
      const copy = vi.fn();
      const completed = result.current.handleCurrentPageLink(copy);

      await act(async () => {
        if (transition === "unmount") unmount();
        else if (transition === "close") useUiStore.getState().closeBrowser();
        else if (transition === "retry") result.current.handleRetry();
        else
          useUiStore
            .getState()
            .openBrowser(transition === "reopen" ? "https://example.com/article" : "https://example.com/other");
        pending.resolve(Result.succeed("https://example.com/navigated"));
        await completed;
      });

      expect(copy).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  it("ignores original-page recovery from a stale or closing overlay", async () => {
    const original = "https://example.com/article";
    useUiStore.getState().openBrowser(original);
    const { result } = renderHook(() =>
      useBrowserViewActions({
        browserUrl: original,
        browserStateRef: useRef<BrowserWebviewState | null>(null),
        setBrowserState: vi.fn(),
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast: vi.fn(),
        syncBrowserWebview: vi.fn(async () => {}),
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef: useRef(false),
      }),
    );

    const openOriginal = result.current.handleOpenOriginal;
    await act(async () => {
      useUiStore.getState().setBrowserCloseInFlight(true);
      await openOriginal();
      useUiStore.getState().openBrowser("https://example.com/next");
      await openOriginal();
      useUiStore.getState().openBrowser(original);
      await openOriginal();
    });

    expect(openUrlInExternalBrowserMock).not.toHaveBeenCalled();
  });

  it("keeps controls usable for the displayed preview while article selection differs", async () => {
    const original = "https://example.com/article";
    const currentState = createBrowserState({ can_go_forward: true });
    goBackBrowserWebviewMock.mockResolvedValue(Result.succeed(currentState));
    goForwardBrowserWebviewMock.mockResolvedValue(Result.succeed(currentState));
    reloadBrowserWebviewMock.mockResolvedValue(Result.succeed(currentState));
    const store = useUiStore.getState();
    store.selectArticle("displayed");
    store.openBrowser(original);
    store.selectArticle("selected-but-not-opened");

    const syncBrowserWebview = vi.fn(async () => {});
    const { result } = renderHook(() =>
      useBrowserViewActions({
        browserUrl: original,
        browserStateRef: useRef<BrowserWebviewState | null>(currentState),
        setBrowserState: vi.fn(),
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast: vi.fn(),
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef: useRef(false),
      }),
    );

    await act(async () => {
      await result.current.handleGoBack();
      await result.current.handleGoForward();
      await result.current.handleReload();
      await result.current.handleOpenOriginal();
      result.current.handleRetry();
    });

    expect(goBackBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(goForwardBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(reloadBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(openUrlInExternalBrowserMock).toHaveBeenCalledWith(original, expect.anything());
    expect(syncBrowserWebview).toHaveBeenCalledWith(original, "create", expect.objectContaining({ url: original }));
    expect(useUiStore.getState().browserArticleId).toBe("displayed");
  });

  it("does not retry the embedded webview without a browser URL", () => {
    const resetBrowserWebviewSyncState = vi.fn();
    const clearSurfaceIssue = vi.fn();
    const syncBrowserWebview = vi.fn(async () => {});

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(null);
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(true);

      const actions = useBrowserViewActions({
        browserUrl: null,
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState,
        clearSurfaceIssue,
        showToast: vi.fn(),
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, fallbackInFlightRef, browserState };
    });

    act(() => {
      result.current.handleRetry();
    });

    expect(result.current.fallbackInFlightRef.current).toBe(true);
    expect(result.current.browserState).toBeNull();
    expect(resetBrowserWebviewSyncState).not.toHaveBeenCalled();
    expect(clearSurfaceIssue).not.toHaveBeenCalled();
    expect(syncBrowserWebview).not.toHaveBeenCalled();
  });

  it("surfaces rejected retry sync failures from the native webview boundary", async () => {
    const error = new Error("retry rejected");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const resetBrowserWebviewSyncState = vi.fn();
    const clearSurfaceIssue = vi.fn();
    const showToast = vi.fn();
    const syncBrowserWebview = vi.fn(async () => {
      throw error;
    });
    useUiStore.getState().openBrowser("https://example.com/article");

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(null);
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(true);

      const actions = useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState,
        clearSurfaceIssue,
        showToast,
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, fallbackInFlightRef, browserState };
    });

    act(() => {
      result.current.handleRetry();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current.fallbackInFlightRef.current).toBe(false);
    expect(result.current.browserState).toEqual(createInitialBrowserState("https://example.com/article"));
    expect(resetBrowserWebviewSyncState).toHaveBeenCalledTimes(1);
    expect(clearSurfaceIssue).toHaveBeenCalledTimes(1);
    expect(syncBrowserWebview).toHaveBeenCalledWith(
      "https://example.com/article",
      "create",
      expect.objectContaining({ url: "https://example.com/article" }),
    );
    expect(consoleError).toHaveBeenCalledWith("Failed to retry embedded browser webview:", error);
    expect(showToast).toHaveBeenCalledWith({ message: "retry rejected", severity: "error" });
  });

  it("ignores late retry rejections after the overlay URL changes", async () => {
    const error = new Error("late retry rejected");
    const retrySync = createDeferred<void>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const showToast = vi.fn();
    const syncBrowserWebview = vi.fn(() => retrySync.promise);
    useUiStore.getState().openBrowser("https://example.com/article");

    const { result } = renderHook(() => {
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(null);
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;
      const fallbackInFlightRef = useRef(true);

      const actions = useBrowserViewActions({
        browserUrl: "https://example.com/article",
        browserStateRef,
        setBrowserState,
        resetBrowserWebviewSyncState: vi.fn(),
        clearSurfaceIssue: vi.fn(),
        showToast,
        syncBrowserWebview,
        isWebviewReady: () => true,
        initialBrowserState: createInitialBrowserState,
        fallbackInFlightRef,
      });

      return { ...actions, browserState };
    });

    act(() => {
      result.current.handleRetry();
      useUiStore.getState().openBrowser("https://example.com/next");
    });

    await act(async () => {
      retrySync.reject(error);
      await retrySync.promise.catch(() => undefined);
    });

    expect(result.current.browserState).toEqual(createInitialBrowserState("https://example.com/article"));
    expect(syncBrowserWebview).toHaveBeenCalledWith(
      "https://example.com/article",
      "create",
      expect.objectContaining({ url: "https://example.com/article" }),
    );
    expect(consoleError).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});
