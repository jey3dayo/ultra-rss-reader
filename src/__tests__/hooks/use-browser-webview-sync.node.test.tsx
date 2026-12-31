import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { suppressConsoleError } from "@tests/helpers/console-spies";
import { createDeferred } from "@tests/helpers/deferred";
import i18n from "@tests/helpers/i18n-setup";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { AppError, BrowserWebviewState } from "@/api/tauri-commands";
import { getActiveBrowserPreviewRequest } from "@/components/reader/hooks/browser/use-browser-url-effect";
import { useBrowserViewActions } from "@/components/reader/hooks/browser/use-browser-view-actions";
import { useBrowserWebviewBoundsSync } from "@/components/reader/hooks/browser/use-browser-webview-bounds-sync";
import { useBrowserWebviewSync } from "@/components/reader/hooks/browser/use-browser-webview-sync";
import { initialBrowserState } from "@/lib/browser/browser-webview-state";
import { openReaderDialog } from "@/lib/reader/open-reader-dialog";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const {
  closeBrowserWebviewMock,
  createOrUpdateBrowserWebviewMock,
  focusBrowserWebviewMock,
  reloadBrowserWebviewMock,
  setBrowserWebviewBoundsMock,
} = vi.hoisted(() => ({
  closeBrowserWebviewMock: vi.fn(),
  createOrUpdateBrowserWebviewMock: vi.fn(),
  focusBrowserWebviewMock: vi.fn(),
  reloadBrowserWebviewMock: vi.fn(),
  setBrowserWebviewBoundsMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
  closeBrowserWebview: closeBrowserWebviewMock,
  createOrUpdateBrowserWebview: createOrUpdateBrowserWebviewMock,
  focusBrowserWebview: focusBrowserWebviewMock,
  reloadBrowserWebview: reloadBrowserWebviewMock,
  setBrowserWebviewBounds: setBrowserWebviewBoundsMock,
}));

const browserUrl = "https://example.com/article";

setupBrowserTestDom();

function createBrowserState(overrides?: Partial<BrowserWebviewState>): BrowserWebviewState {
  return {
    url: browserUrl,
    can_go_back: false,
    can_go_forward: false,
    is_loading: false,
    load_generation: 1,
    ...overrides,
  };
}

function createDomRect({ x, y, width, height }: { x: number; y: number; width: number; height: number }): DOMRect {
  return {
    x,
    y,
    top: y,
    left: x,
    right: x + width,
    bottom: y + height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function createHostElement(initialRect = createDomRect({ x: 12, y: 34, width: 600, height: 400 })) {
  const element = document.createElement("div");
  const getBoundingClientRect = vi.spyOn(element, "getBoundingClientRect").mockReturnValue(initialRect);
  return { element, getBoundingClientRect };
}

function renderBrowserWebviewSync(hostElement: HTMLDivElement, showSurfaceFailure = vi.fn()) {
  return renderHook(() => {
    const hostRef = useRef<HTMLDivElement | null>(hostElement);
    const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(null);
    const browserStateRef = useRef(browserState);
    browserStateRef.current = browserState;

    const webviewSync = useBrowserWebviewSync({
      hostRef,
      platformKind: "windows",
      browserStateRef,
      captureLayoutDiagnostics: vi.fn(),
      setBrowserState,
      onMissingEmbeddedBrowserWebview: vi.fn(),
      showSurfaceFailure,
    });

    const activeUrl = useUiStore((state) => state.browserUrl);
    const actions = useBrowserViewActions({
      browserUrl: activeUrl,
      browserStateRef,
      setBrowserState,
      resetBrowserWebviewSyncState: webviewSync.resetBrowserWebviewSyncState,
      clearSurfaceIssue: vi.fn(),
      showToast: vi.fn(),
      syncBrowserWebview: webviewSync.syncBrowserWebview,
      isWebviewReady: webviewSync.isWebviewReady,
      initialBrowserState,
      fallbackInFlightRef: useRef(false),
    });

    const syncBrowserWebview = (requestedUrl: string, mode: "create" | "resize") => {
      const request = getActiveBrowserPreviewRequest();
      if (!request) {
        throw new Error("Expected an open browser preview for the test");
      }

      return webviewSync.syncBrowserWebview(requestedUrl, mode, request);
    };

    return { ...webviewSync, ...actions, syncBrowserWebview, browserState };
  });
}

describe("useBrowserWebviewSync", () => {
  beforeEach(() => {
    createOrUpdateBrowserWebviewMock.mockReset();
    focusBrowserWebviewMock.mockReset();
    reloadBrowserWebviewMock.mockReset();
    reloadBrowserWebviewMock.mockResolvedValue(
      Result.fail({ type: "UserVisible", kind: "browser_webview_not_open", message: "Preview missing" }),
    );
    setBrowserWebviewBoundsMock.mockReset();
    createOrUpdateBrowserWebviewMock.mockResolvedValue(Result.succeed(createBrowserState({ is_loading: true })));
    focusBrowserWebviewMock.mockResolvedValue(Result.succeed(null));
    setBrowserWebviewBoundsMock.mockResolvedValue(Result.succeed(null));
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    useUiStore.setState({ ...useUiStore.getInitialState(), browserUrl });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("focuses the webview after creating it even when focus retention is disabled", async () => {
    usePreferencesStore.setState({
      prefs: { web_preview_keep_focus: "false" },
      loaded: true,
    });
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
  });

  it("focuses the webview after creating it when focus retention is enabled", async () => {
    usePreferencesStore.setState({
      prefs: { web_preview_keep_focus: "true" },
      loaded: true,
    });
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
  });

  it("focuses the webview after creating it when focus retention is not configured", async () => {
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
  });

  it("surfaces focus failures after creating the webview", async () => {
    const consoleError = suppressConsoleError();
    const error = { type: "UserVisible" as const, message: "focus failed" };
    const showSurfaceFailure = vi.fn();
    const createdState = createBrowserState({ is_loading: true });
    createOrUpdateBrowserWebviewMock.mockResolvedValue(Result.succeed(createdState));
    focusBrowserWebviewMock.mockResolvedValue(Result.fail(error));
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });

    expect(result.current.browserState).toEqual(createdState);
    expect(useUiStore.getState().browserNavigationState).toEqual({
      canGoBack: createdState.can_go_back,
      canGoForward: createdState.can_go_forward,
    });
    expect(showSurfaceFailure).toHaveBeenCalledWith(error);
    expect(consoleError).toHaveBeenCalledWith("Failed to focus embedded browser after create:", error);
  });

  it("keeps applied browser state while surfacing rejected focus-after-create failures", async () => {
    const consoleError = suppressConsoleError();
    const requestedUrl = "https://example.com/private-token";
    const showSurfaceFailure = vi.fn();
    const createdState = createBrowserState({
      url: requestedUrl,
      can_go_back: true,
      is_loading: true,
    });
    createOrUpdateBrowserWebviewMock.mockResolvedValue(Result.succeed(createdState));
    focusBrowserWebviewMock.mockRejectedValue(new Error(`focus failed for ${requestedUrl}`));
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      browserUrl: requestedUrl,
    });
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);

    await act(async () => {
      await result.current.syncBrowserWebview(requestedUrl, "create");
    });

    expect(result.current.browserState).toEqual(createdState);
    expect(useUiStore.getState().browserNavigationState).toEqual({
      canGoBack: true,
      canGoForward: false,
    });
    expect(showSurfaceFailure).toHaveBeenCalledWith({
      type: "UserVisible",
      message: i18n.t("reader:browser_operation_failed"),
    });
    expect(showSurfaceFailure.mock.calls[0]?.[0].message).not.toContain(requestedUrl);
    expect(consoleError).toHaveBeenCalledWith("Failed to focus embedded browser after create:", {
      type: "UserVisible",
      message: i18n.t("reader:browser_operation_failed"),
    });
  });

  it("surfaces rejected native create calls without leaking the requested URL and allows retry", async () => {
    const consoleError = suppressConsoleError();
    const requestedUrl = "https://example.com/private-token";
    const showSurfaceFailure = vi.fn();
    createOrUpdateBrowserWebviewMock.mockRejectedValueOnce(new Error(`failed to open ${requestedUrl}`));
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      browserUrl: requestedUrl,
    });
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);

    await act(async () => {
      await result.current.syncBrowserWebview(requestedUrl, "create");
    });

    expect(showSurfaceFailure).toHaveBeenCalledWith({
      type: "UserVisible",
      message: i18n.t("reader:browser_operation_failed"),
    });
    expect(showSurfaceFailure.mock.calls[0]?.[0].message).not.toContain(requestedUrl);
    expect(consoleError).toHaveBeenCalledWith("Failed to create embedded browser webview:", {
      type: "UserVisible",
      message: i18n.t("reader:browser_operation_failed"),
    });

    createOrUpdateBrowserWebviewMock.mockResolvedValueOnce(Result.succeed(createBrowserState({ url: requestedUrl })));
    showSurfaceFailure.mockClear();

    await act(async () => {
      await result.current.syncBrowserWebview(requestedUrl, "create");
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(2);
    expect(showSurfaceFailure).not.toHaveBeenCalled();
  });

  it.each(["selection", "timeout", "rejection"] as const)(
    "keeps a successor of a pending feed dialog close safe after %s",
    async (outcome) => {
      vi.useFakeTimers();
      const deferredClose = createDeferred<Result.Result<null, AppError>>();
      const commandOrder: string[] = [];
      const dismissWarnings = vi.spyOn(console, "warn").mockImplementation(() => {});
      const dismissErrors = suppressConsoleError();
      const showToast = vi.fn();
      const openDialog = vi.fn();
      const { element } = createHostElement();
      const { result } = renderBrowserWebviewSync(element);
      const store = useUiStore.getState();
      useUiStore.setState({ showToast });
      store.selectArticle("article-a");
      store.openBrowser(browserUrl);
      closeBrowserWebviewMock.mockReturnValue(deferredClose.promise);
      createOrUpdateBrowserWebviewMock.mockImplementation(async () => {
        commandOrder.push("open successor");
        return Result.succeed(createBrowserState());
      });
      try {
        const edit = openReaderDialog(openDialog);
        expect(closeBrowserWebviewMock).toHaveBeenCalledWith(false);
        if (outcome === "timeout") {
          await act(async () => {
            await vi.advanceTimersByTimeAsync(2_000);
            await edit;
          });
          expect(useUiStore.getState().contentMode).toBe("reader");
          expect(showToast).toHaveBeenCalledOnce();
          await openReaderDialog(openDialog);
          expect(showToast).toHaveBeenLastCalledWith(expect.objectContaining({ severity: "warning" }));
          expect(openDialog).not.toHaveBeenCalled();
        }
        let successor: Promise<void> | undefined;
        await act(async () => {
          store.selectArticle("article-b");
          store.openBrowser(browserUrl);
          successor = result.current.syncBrowserWebview(browserUrl, "create");
        });
        expect(commandOrder).toEqual([]);
        await act(async () => {
          commandOrder.push("finish older close");
          if (outcome === "rejection") deferredClose.reject(new Error("close rejected"));
          else deferredClose.resolve(Result.succeed(null));
          await Promise.all([edit, successor]);
        });
        expect(commandOrder).toEqual(["finish older close", "open successor"]);
        expect(openDialog).not.toHaveBeenCalled();
        expect(useUiStore.getState()).toMatchObject({ browserArticleId: "article-b", contentMode: "browser" });
      } finally {
        deferredClose.resolve(Result.succeed(null));
        closeBrowserWebviewMock.mockReset();
        dismissWarnings.mockRestore();
        dismissErrors.mockRestore();
        vi.useRealTimers();
      }
    },
  );

  it("queues resize bounds while create is in flight and flushes only the latest bounds after create succeeds", async () => {
    const createDeferredResult = createDeferred<ReturnType<typeof Result.succeed<BrowserWebviewState>>>();
    createOrUpdateBrowserWebviewMock.mockReturnValue(createDeferredResult.promise);
    const { element, getBoundingClientRect } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      void result.current.syncBrowserWebview(browserUrl, "create");
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 20, y: 40, width: 640, height: 420 }));
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    expect(setBrowserWebviewBoundsMock).not.toHaveBeenCalled();

    await act(async () => {
      createDeferredResult.resolve(Result.succeed(createBrowserState({ is_loading: true })));
      await createDeferredResult.promise;
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(1);
    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledWith({
      x: 30,
      y: 50,
      width: 700,
      height: 460,
      unit: "physical",
    });
  });

  it("drops pending resize bounds when create navigation fails before bounds can be flushed", async () => {
    const createDeferredResult = createDeferred<ReturnType<typeof Result.fail<AppError>>>();
    const showSurfaceFailure = vi.fn();
    createOrUpdateBrowserWebviewMock.mockReturnValue(createDeferredResult.promise);
    const { element, getBoundingClientRect } = createHostElement();
    const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);
    const error = {
      type: "UserVisible" as const,
      message: "navigation failed",
    };

    await act(async () => {
      void result.current.syncBrowserWebview(browserUrl, "create");
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    await act(async () => {
      createDeferredResult.resolve(Result.fail(error));
      await createDeferredResult.promise;
    });

    expect(showSurfaceFailure).toHaveBeenCalledWith(error);
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(setBrowserWebviewBoundsMock).not.toHaveBeenCalled();
  });

  it("surfaces resize bounds failures through the browser surface issue path", async () => {
    const consoleError = suppressConsoleError();
    const error = { type: "UserVisible" as const, message: "resize failed" };
    const showSurfaceFailure = vi.fn();
    setBrowserWebviewBoundsMock.mockResolvedValue(Result.fail(error));
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    expect(showSurfaceFailure).toHaveBeenCalledWith(error);
    expect(consoleError).toHaveBeenCalledWith("Failed to sync embedded browser bounds:", error);
  });

  it.each([
    { trigger: "new preview", outcome: "failure" },
    { trigger: "new preview", outcome: "rejection" },
    { trigger: "retry", outcome: "success" },
  ] as const)(
    "leaves the current preview and queued bounds alone after an old recovery $outcome during $trigger",
    async ({ trigger, outcome }) => {
      const otherUrl = trigger === "retry" ? browserUrl : "https://example.com/new-article";
      const delayedRecovery = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
      const newCreate = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
      const error = { type: "UserVisible" as const, message: "Old recovery failed" };
      createOrUpdateBrowserWebviewMock
        .mockReturnValueOnce(delayedRecovery.promise)
        .mockReturnValueOnce(newCreate.promise);
      useUiStore.getState().openBrowser(browserUrl);
      const { element, getBoundingClientRect } = createHostElement();
      const showSurfaceFailure = vi.fn();
      const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);

      await act(async () => {
        void result.current.handleReload();
        await vi.waitFor(() => expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1));
      });

      await act(async () => {
        if (trigger === "retry") {
          result.current.handleRetry();
        } else {
          useUiStore.getState().openBrowser(otherUrl);
          result.current.resetBrowserWebviewSyncState();
          void result.current.syncBrowserWebview(otherUrl, "create");
        }
        getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
        await result.current.syncBrowserWebview(otherUrl, "resize");
      });

      await act(async () => {
        if (outcome === "success") {
          delayedRecovery.resolve(Result.succeed(createBrowserState({ can_go_back: true })));
        } else if (outcome === "failure") {
          delayedRecovery.resolve(Result.fail(error));
        } else {
          delayedRecovery.reject(error);
        }
      });
      expect(showSurfaceFailure).not.toHaveBeenCalled();
      expect(setBrowserWebviewBoundsMock).not.toHaveBeenCalled();
      expect(focusBrowserWebviewMock).not.toHaveBeenCalled();
      if (trigger === "retry") {
        expect(result.current.browserState).toMatchObject({ is_loading: true, can_go_back: false });
      }

      await act(async () => {
        newCreate.resolve(Result.succeed(createBrowserState({ url: otherUrl })));
      });
      expect(setBrowserWebviewBoundsMock).toHaveBeenCalledExactlyOnceWith({
        x: 30,
        y: 50,
        width: 700,
        height: 460,
        unit: "physical",
      });
      expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["current", "switched"] as const)("only shows a retry failure for its own preview: %s", async (owner) => {
    const delayedRetry = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
    createOrUpdateBrowserWebviewMock.mockReturnValueOnce(delayedRetry.promise);
    const store = useUiStore.getState();
    store.selectArticle("article-a");
    store.openBrowser(browserUrl);
    const { element } = createHostElement();
    const showSurfaceFailure = vi.fn();
    const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);
    const error = { type: "UserVisible" as const, message: "Retry could not recreate the WebView" };

    await act(async () => {
      result.current.handleRetry();
      expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);

      if (owner === "switched") {
        store.selectArticle("article-b");
        store.openBrowser(browserUrl);
      }
      delayedRetry.resolve(Result.fail(error));
    });

    if (owner === "current") {
      expect(showSurfaceFailure).toHaveBeenCalledExactlyOnceWith(error);
    } else {
      expect(showSurfaceFailure).not.toHaveBeenCalled();
      expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
      expect(useUiStore.getState().browserArticleId).toBe("article-b");
    }
  });

  it("keeps resize sync latest-only while a native resize command is in flight", async () => {
    const resizeDeferredResult = createDeferred<ReturnType<typeof Result.succeed<null>>>();
    setBrowserWebviewBoundsMock.mockReturnValueOnce(resizeDeferredResult.promise);
    const { element, getBoundingClientRect } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 20, y: 40, width: 640, height: 420 }));
    await act(async () => {
      void result.current.syncBrowserWebview(browserUrl, "resize");
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 40, y: 60, width: 760, height: 500 }));
    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "resize");
    });

    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(1);
    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledWith({
      x: 20,
      y: 40,
      width: 640,
      height: 420,
      unit: "physical",
    });

    await act(async () => {
      resizeDeferredResult.resolve(Result.succeed(null));
      await resizeDeferredResult.promise;
    });

    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(2);
    expect(setBrowserWebviewBoundsMock).toHaveBeenLastCalledWith({
      x: 40,
      y: 60,
      width: 760,
      height: 500,
      unit: "physical",
    });
  });

  it("starts one webview when the initially empty host gains bounds and then applies the latest resize", async () => {
    let resizeObserverCallback: ResizeObserverCallback | null = null;
    class TestResizeObserver {
      observe = vi.fn();
      disconnect = vi.fn();

      constructor(callback: ResizeObserverCallback) {
        resizeObserverCallback = callback;
      }
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);

    const createDeferredResult = createDeferred<ReturnType<typeof Result.succeed<BrowserWebviewState>>>();
    createOrUpdateBrowserWebviewMock.mockReturnValue(createDeferredResult.promise);
    const { element, getBoundingClientRect } = createHostElement(createDomRect({ x: 12, y: 34, width: 0, height: 0 }));
    const waitForBrowserWebviewListeners = vi.fn(async () => {});

    renderHook(() => {
      const hostRef = useRef<HTMLDivElement | null>(element);
      const [browserState, setBrowserState] = useState<BrowserWebviewState | null>(null);
      const browserStateRef = useRef(browserState);
      browserStateRef.current = browserState;

      const webviewSync = useBrowserWebviewSync({
        hostRef,
        platformKind: "windows",
        browserStateRef,
        captureLayoutDiagnostics: vi.fn(),
        setBrowserState,
        onMissingEmbeddedBrowserWebview: vi.fn(),
        showSurfaceFailure: vi.fn(),
      });

      useBrowserWebviewBoundsSync({
        browserUrl,
        hostRef,
        waitForBrowserWebviewListeners,
        syncBrowserWebview: webviewSync.syncBrowserWebview,
        showSurfaceFailure: vi.fn(),
      });

      return webviewSync;
    });

    await vi.waitFor(() => {
      expect(getBoundingClientRect).toHaveBeenCalled();
    });
    expect(createOrUpdateBrowserWebviewMock).not.toHaveBeenCalled();

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 20, y: 40, width: 640, height: 420 }));
    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledExactlyOnceWith(browserUrl, {
      x: 20,
      y: 40,
      width: 640,
      height: 420,
      unit: "physical",
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
    });

    expect(setBrowserWebviewBoundsMock).not.toHaveBeenCalled();

    await act(async () => {
      createDeferredResult.resolve(Result.succeed(createBrowserState({ is_loading: true })));
      await createDeferredResult.promise;
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(1);
    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledWith({
      x: 30,
      y: 50,
      width: 700,
      height: 460,
      unit: "physical",
    });
  });

  it("surfaces browser listener initialization failures instead of leaving them console-only", async () => {
    const consoleError = suppressConsoleError();
    const error = { type: "UserVisible" as const, message: "listener failed" };
    const showSurfaceFailure = vi.fn();
    const { element } = createHostElement();

    renderHook(() => {
      const hostRef = useRef<HTMLDivElement | null>(element);

      useBrowserWebviewBoundsSync({
        browserUrl,
        hostRef,
        waitForBrowserWebviewListeners: () => Promise.reject(error),
        syncBrowserWebview: vi.fn(),
        showSurfaceFailure,
      });
    });

    await vi.waitFor(() => {
      expect(showSurfaceFailure).toHaveBeenCalledWith(error);
    });
    expect(consoleError).toHaveBeenCalledWith("Failed to sync embedded browser bounds:", error);
  });

  it("surfaces browser listener readiness timeouts instead of waiting forever", async () => {
    const consoleError = suppressConsoleError();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const showSurfaceFailure = vi.fn();
    const syncBrowserWebview = vi.fn();
    const { element } = createHostElement();

    renderHook(() => {
      const hostRef = useRef<HTMLDivElement | null>(element);

      useBrowserWebviewBoundsSync({
        browserUrl,
        hostRef,
        waitForBrowserWebviewListeners: () => new Promise(() => {}),
        syncBrowserWebview,
        showSurfaceFailure,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(1_500);
    });

    await vi.waitFor(() => {
      expect(showSurfaceFailure).toHaveBeenCalledWith({
        type: "Retryable",
        message: i18n.t("reader:browser_init_slow"),
      });
    });
    expect(consoleError).toHaveBeenCalledWith("Failed to sync embedded browser bounds:", {
      type: "Retryable",
      message: i18n.t("reader:browser_init_slow"),
    });
    expect(syncBrowserWebview).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("keeps ResizeObserver listener-ready waits latest-only while preserving the create sync", async () => {
    let resizeObserverCallback: ResizeObserverCallback | null = null;
    class TestResizeObserver {
      observe = vi.fn();
      disconnect = vi.fn();

      constructor(callback: ResizeObserverCallback) {
        resizeObserverCallback = callback;
      }
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);
    const listenerReady = createDeferred<void>();
    const syncBrowserWebview = vi.fn().mockResolvedValue(undefined);
    const showSurfaceFailure = vi.fn();
    const { element } = createHostElement();

    renderHook(() => {
      const hostRef = useRef<HTMLDivElement | null>(element);

      useBrowserWebviewBoundsSync({
        browserUrl,
        hostRef,
        waitForBrowserWebviewListeners: () => listenerReady.promise,
        syncBrowserWebview,
        showSurfaceFailure,
      });
    });

    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
      resizeObserverCallback?.([], {} as ResizeObserver);
      resizeObserverCallback?.([], {} as ResizeObserver);
    });

    expect(syncBrowserWebview).not.toHaveBeenCalled();

    await act(async () => {
      listenerReady.resolve(undefined);
      await listenerReady.promise;
    });

    await vi.waitFor(() => {
      expect(syncBrowserWebview).toHaveBeenCalledTimes(2);
    });
    expect(syncBrowserWebview.mock.calls).toEqual([
      [browserUrl, "create-if-not-started", expect.objectContaining({ url: browserUrl })],
      [browserUrl, "resize", expect.objectContaining({ url: browserUrl })],
    ]);
    expect(showSurfaceFailure).not.toHaveBeenCalled();
  });

  it("surfaces rejected browser sync calls from layout observers", async () => {
    const consoleError = suppressConsoleError();
    const requestedUrl = "https://example.com/private-token";
    const showSurfaceFailure = vi.fn();
    const { element } = createHostElement();

    renderHook(() => {
      const hostRef = useRef<HTMLDivElement | null>(element);

      useBrowserWebviewBoundsSync({
        browserUrl,
        hostRef,
        waitForBrowserWebviewListeners: async () => {},
        syncBrowserWebview: () => Promise.reject(new Error(`sync failed for ${requestedUrl}`)),
        showSurfaceFailure,
      });
    });

    await vi.waitFor(() => {
      expect(showSurfaceFailure).toHaveBeenCalledWith({
        type: "UserVisible",
        message: i18n.t("reader:browser_bounds_update_failed"),
      });
    });
    expect(showSurfaceFailure.mock.calls[0]?.[0].message).not.toContain(requestedUrl);
    expect(consoleError).toHaveBeenCalledWith("Failed to sync embedded browser bounds:", {
      type: "UserVisible",
      message: i18n.t("reader:browser_bounds_update_failed"),
    });
  });

  it("cleans up bounds observers and window resize listeners on unmount", async () => {
    const disconnect = vi.fn();
    class TestResizeObserver {
      observe = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal("ResizeObserver", TestResizeObserver);
    const removeEventListener = vi.spyOn(window, "removeEventListener");
    const { element } = createHostElement();

    const { unmount } = renderHook(() => {
      const hostRef = useRef<HTMLDivElement | null>(element);

      useBrowserWebviewBoundsSync({
        browserUrl,
        hostRef,
        waitForBrowserWebviewListeners: async () => {},
        syncBrowserWebview: vi.fn(),
        showSurfaceFailure: vi.fn(),
      });
    });

    unmount();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(removeEventListener).toHaveBeenCalledWith("resize", expect.any(Function), undefined);

    removeEventListener.mockRestore();
  });
});
