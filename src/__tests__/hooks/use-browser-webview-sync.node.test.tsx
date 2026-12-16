import { Result } from "@praha/byethrow";
import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { suppressConsoleError } from "@tests/helpers/console-spies";
import { createDeferred } from "@tests/helpers/deferred";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppError, BrowserWebviewState } from "@/api/tauri-commands";
import { useBrowserViewActions } from "@/components/reader/hooks/browser/use-browser-view-actions";
import { useBrowserWebviewBoundsSync } from "@/components/reader/hooks/browser/use-browser-webview-bounds-sync";
import { useBrowserWebviewSync } from "@/components/reader/hooks/browser/use-browser-webview-sync";
import { initialBrowserState } from "@/lib/browser/browser-webview-state";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const {
  createOrUpdateBrowserWebviewMock,
  focusBrowserWebviewMock,
  reloadBrowserWebviewMock,
  setBrowserWebviewBoundsMock,
} = vi.hoisted(() => ({
  createOrUpdateBrowserWebviewMock: vi.fn(),
  focusBrowserWebviewMock: vi.fn(),
  reloadBrowserWebviewMock: vi.fn(),
  setBrowserWebviewBoundsMock: vi.fn(),
}));

vi.mock("@/api/tauri-commands", () => ({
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

function renderBrowserWebviewSync(
  hostElement: HTMLDivElement,
  showSurfaceFailure = vi.fn(),
  onMissingEmbeddedBrowserWebview = vi.fn<(error: AppError) => void>(),
) {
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
      onMissingEmbeddedBrowserWebview,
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
      initialBrowserState,
      fallbackInFlightRef: useRef(false),
    });

    return { ...webviewSync, ...actions, browserState };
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
      message: "Webプレビューの操作に失敗しました。再試行してください。",
    });
    expect(showSurfaceFailure.mock.calls[0]?.[0].message).not.toContain(requestedUrl);
    expect(consoleError).toHaveBeenCalledWith("Failed to focus embedded browser after create:", {
      type: "UserVisible",
      message: "Webプレビューの操作に失敗しました。再試行してください。",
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
      message: "Webプレビューの操作に失敗しました。再試行してください。",
    });
    expect(showSurfaceFailure.mock.calls[0]?.[0].message).not.toContain(requestedUrl);
    expect(consoleError).toHaveBeenCalledWith("Failed to create embedded browser webview:", {
      type: "UserVisible",
      message: "Webプレビューの操作に失敗しました。再試行してください。",
    });

    createOrUpdateBrowserWebviewMock.mockResolvedValueOnce(Result.succeed(createBrowserState({ url: requestedUrl })));
    showSurfaceFailure.mockClear();

    await act(async () => {
      await result.current.syncBrowserWebview(requestedUrl, "create");
    });

    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(2);
    expect(showSurfaceFailure).not.toHaveBeenCalled();
  });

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

  it("keeps a pending create for the same preview URL when the article changes", async () => {
    const pendingCreate = createDeferred<ReturnType<typeof Result.succeed<BrowserWebviewState>>>();
    const readyState = createBrowserState();
    createOrUpdateBrowserWebviewMock.mockReturnValueOnce(pendingCreate.promise);
    useUiStore.setState({ selectedArticleId: "article-a" });
    useUiStore.getState().openBrowser(browserUrl);
    const { element } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      const create = result.current.syncBrowserWebview(browserUrl, "create");
      useUiStore.setState({ selectedArticleId: "article-b" });
      useUiStore.getState().openBrowser(browserUrl);
      pendingCreate.resolve(Result.succeed(readyState));
      await create;
    });

    expect(useUiStore.getState().browserArticleId).toBe("article-b");
    expect(result.current.browserState).toEqual(readyState);
    expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
  });

  it.each(["result", "rejection"])(
    "leaves the new URL and queued bounds alone after an old recovery %s",
    async (failure) => {
      const otherUrl = "https://example.com/new-article";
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
        useUiStore.getState().openBrowser(otherUrl);
        result.current.resetBrowserWebviewSyncState();
        void result.current.syncBrowserWebview(otherUrl, "create");
        getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
        await result.current.syncBrowserWebview(otherUrl, "resize");
      });

      await act(async () => {
        if (failure === "result") {
          delayedRecovery.resolve(Result.fail(error));
        } else {
          delayedRecovery.reject(error);
        }
      });
      expect(showSurfaceFailure).not.toHaveBeenCalled();
      expect(setBrowserWebviewBoundsMock).not.toHaveBeenCalled();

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

  it.each(["ready", "failed", "redirected", "left", "between selection and open"])(
    "hands off an in-flight same-URL recovery without old side effects: %s",
    async (outcome) => {
      const delayedRecovery = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
      createOrUpdateBrowserWebviewMock.mockReturnValueOnce(delayedRecovery.promise);
      const store = useUiStore.getState();
      store.selectArticle("article-a");
      store.openBrowser(browserUrl);
      const { element, getBoundingClientRect } = createHostElement();
      const showSurfaceFailure = vi.fn();
      const { result } = renderBrowserWebviewSync(element, showSurfaceFailure);

      await act(async () => {
        void result.current.handleReload();
        await vi.waitFor(() => expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1));
      });
      await act(async () => {
        store.selectArticle("article-b");
        if (outcome !== "between selection and open") {
          store.openBrowser(browserUrl);
        }
        getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 50, width: 700, height: 460 }));
        await result.current.syncBrowserWebview(browserUrl, "resize");
        if (outcome === "left") {
          store.closeBrowser();
        }
      });

      await act(async () => {
        if (outcome === "failed" || outcome === "left" || outcome === "between selection and open") {
          delayedRecovery.resolve(Result.fail({ type: "UserVisible", message: "Old recovery failed" }));
        } else {
          const url = outcome === "ready" ? browserUrl : "https://example.org/redirected";
          delayedRecovery.resolve(Result.succeed(createBrowserState({ url, can_go_back: true })));
        }
      });

      expect(showSurfaceFailure).not.toHaveBeenCalled();
      if (outcome === "between selection and open") {
        expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
        await act(async () => {
          store.openBrowser(browserUrl);
        });
      }
      expect(result.current.browserState?.can_go_back).toBe(false);
      if (outcome === "ready") {
        expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
        expect(focusBrowserWebviewMock).not.toHaveBeenCalled();
        expect(setBrowserWebviewBoundsMock).toHaveBeenCalledExactlyOnceWith({
          x: 30,
          y: 50,
          width: 700,
          height: 460,
          unit: "physical",
        });
      } else if (outcome === "left") {
        expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
        expect(setBrowserWebviewBoundsMock).not.toHaveBeenCalled();
        expect(focusBrowserWebviewMock).not.toHaveBeenCalled();
      } else {
        expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(2);
        expect(createOrUpdateBrowserWebviewMock).toHaveBeenLastCalledWith(browserUrl, {
          x: 30,
          y: 50,
          width: 700,
          height: 460,
          unit: "physical",
        });
        expect(focusBrowserWebviewMock).toHaveBeenCalledTimes(1);
      }
    },
  );

  it.each(["current-missing", "stale-missing", "stale-rejection", "stale-success"] as const)(
    "only applies a handoff bounds result to its owner: %s",
    async (outcome) => {
      const delayedRecovery = createDeferred<Result.Result<BrowserWebviewState, AppError>>();
      const handoffBounds = createDeferred<Result.Result<null, AppError>>();
      const newBounds = createDeferred<Result.Result<null, AppError>>();
      createOrUpdateBrowserWebviewMock.mockReturnValueOnce(delayedRecovery.promise);
      setBrowserWebviewBoundsMock.mockReturnValueOnce(handoffBounds.promise).mockReturnValueOnce(newBounds.promise);
      const store = useUiStore.getState();
      store.selectArticle("article-a");
      store.openBrowser(browserUrl);
      const { element, getBoundingClientRect } = createHostElement();
      const showSurfaceFailure = vi.fn();
      const onMissing = vi.fn(() => useUiStore.getState().closeBrowser());
      const { result } = renderBrowserWebviewSync(element, showSurfaceFailure, onMissing);

      await act(async () => {
        void result.current.handleReload();
        await vi.waitFor(() => expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1));
      });

      await act(async () => {
        store.selectArticle("article-b");
        store.openBrowser(browserUrl);
        getBoundingClientRect.mockReturnValue(createDomRect({ x: 21, y: 31, width: 620, height: 410 }));
        await result.current.syncBrowserWebview(browserUrl, "resize");
        delayedRecovery.resolve(Result.succeed(createBrowserState()));
      });
      expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(1);

      if (outcome !== "current-missing") {
        await act(async () => {
          store.selectArticle("article-c");
          store.openBrowser(browserUrl);
          getBoundingClientRect.mockReturnValue(createDomRect({ x: 30, y: 40, width: 700, height: 430 }));
          void result.current.syncBrowserWebview(browserUrl, "resize");
          getBoundingClientRect.mockReturnValue(createDomRect({ x: 40, y: 50, width: 800, height: 500 }));
          void result.current.syncBrowserWebview(browserUrl, "resize");
        });
      }

      await act(async () => {
        if (outcome === "stale-rejection") {
          handoffBounds.reject({ type: "UserVisible", message: "Old bounds failure" });
        } else if (outcome === "stale-success") {
          handoffBounds.resolve(Result.succeed(null));
        } else {
          handoffBounds.resolve(
            Result.fail({
              type: "UserVisible",
              kind: "browser_webview_not_open",
              message: "Preview missing",
            }),
          );
        }
      });

      expect(showSurfaceFailure).not.toHaveBeenCalled();
      if (outcome === "current-missing") {
        expect(onMissing).toHaveBeenCalledTimes(1);
        expect(useUiStore.getState().browserUrl).toBeNull();
        return;
      }

      expect(onMissing).not.toHaveBeenCalled();
      expect(useUiStore.getState().browserArticleId).toBe("article-c");
      expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(2);
      expect(setBrowserWebviewBoundsMock).toHaveBeenLastCalledWith({
        x: 30,
        y: 40,
        width: 700,
        height: 430,
        unit: "physical",
      });

      await act(async () => {
        newBounds.resolve(Result.succeed(null));
      });
      expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(3);
      expect(setBrowserWebviewBoundsMock).toHaveBeenLastCalledWith({
        x: 40,
        y: 50,
        width: 800,
        height: 500,
        unit: "physical",
      });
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
      expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(2);
      expect(useUiStore.getState().browserArticleId).toBe("article-b");
    }
  });

  it("applies queued bounds after switching articles that use the same preview URL", async () => {
    const pendingResize = createDeferred<ReturnType<typeof Result.succeed<null>>>();
    setBrowserWebviewBoundsMock.mockReturnValueOnce(pendingResize.promise);
    useUiStore.setState({ selectedArticleId: "article-a" });
    useUiStore.getState().openBrowser(browserUrl);
    const { element, getBoundingClientRect } = createHostElement();
    const { result } = renderBrowserWebviewSync(element);

    await act(async () => {
      await result.current.syncBrowserWebview(browserUrl, "create");
    });
    const resize = result.current.syncBrowserWebview(browserUrl, "resize");

    await act(async () => {
      useUiStore.setState({ selectedArticleId: "article-b" });
      useUiStore.getState().openBrowser(browserUrl);
      getBoundingClientRect.mockReturnValue(createDomRect({ x: 25, y: 40, width: 640, height: 420 }));
      await result.current.syncBrowserWebview(browserUrl, "resize");
      pendingResize.resolve(Result.succeed(null));
      await resize;
    });

    expect(useUiStore.getState().browserArticleId).toBe("article-b");
    expect(setBrowserWebviewBoundsMock).toHaveBeenCalledTimes(2);
    expect(setBrowserWebviewBoundsMock).toHaveBeenLastCalledWith({
      x: 25,
      y: 40,
      width: 640,
      height: 420,
      unit: "physical",
    });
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

  it("queues ResizeObserver bounds while create is in flight and flushes only the latest bounds after create succeeds", async () => {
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
    const { element, getBoundingClientRect } = createHostElement();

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
        waitForBrowserWebviewListeners: async () => {},
        syncBrowserWebview: webviewSync.syncBrowserWebview,
        showSurfaceFailure: vi.fn(),
      });

      return webviewSync;
    });

    await vi.waitFor(() => {
      expect(createOrUpdateBrowserWebviewMock).toHaveBeenCalledTimes(1);
    });

    getBoundingClientRect.mockReturnValue(createDomRect({ x: 20, y: 40, width: 640, height: 420 }));
    await act(async () => {
      resizeObserverCallback?.([], {} as ResizeObserver);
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
        message: "Webプレビューの初期化に時間がかかっています。再試行してください。",
      });
    });
    expect(consoleError).toHaveBeenCalledWith("Failed to sync embedded browser bounds:", {
      type: "Retryable",
      message: "Webプレビューの初期化に時間がかかっています。再試行してください。",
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
      [browserUrl, "create"],
      [browserUrl, "resize"],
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
        message: "Webプレビューの表示位置を更新できませんでした。再試行してください。",
      });
    });
    expect(showSurfaceFailure.mock.calls[0]?.[0].message).not.toContain(requestedUrl);
    expect(consoleError).toHaveBeenCalledWith("Failed to sync embedded browser bounds:", {
      type: "UserVisible",
      message: "Webプレビューの表示位置を更新できませんでした。再試行してください。",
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
