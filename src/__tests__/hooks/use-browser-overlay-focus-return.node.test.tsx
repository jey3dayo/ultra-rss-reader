import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBrowserOverlayFocusReturn } from "@/components/reader/hooks/browser/use-browser-overlay-focus-return";
import { READING_POSITION_VERSION } from "@/constants/storage";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

describe("useBrowserOverlayFocusReturn", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      callback(0);
      return 0;
    });
  });

  afterEach(() => {
    cleanup();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("returns focus to the selected article row when the overlay closes", () => {
    const articleButton = document.createElement("button");
    articleButton.dataset.articleId = "article-1";
    document.body.append(articleButton);

    const { rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "article-1",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    rerender({ isBrowserOpen: false });

    expect(document.activeElement).toBe(articleButton);
    expect(useUiStore.getState().focusedPane).toBe("list");
  });

  it("returns focus to the remembered open-in-browser control before the selected article row", () => {
    const openInBrowserButton = document.createElement("button");
    openInBrowserButton.dataset.browserOverlayReturnFocus = "open-in-browser";
    document.body.append(openInBrowserButton);
    openInBrowserButton.focus();

    const articleButton = document.createElement("button");
    articleButton.dataset.articleId = "article-1";
    document.body.append(articleButton);

    const { result, rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "article-1",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    act(() => {
      result.current.rememberOverlayFocusReturnTarget();
    });
    rerender({ isBrowserOpen: false });

    expect(document.activeElement).toBe(openInBrowserButton);
    expect(useUiStore.getState().focusedPane).not.toBe("list");
  });

  it("falls back to the previous return key when the selected article row is missing", () => {
    const previousButton = document.createElement("button");
    previousButton.dataset.browserOverlayReturnFocus = "toolbar-action";
    document.body.append(previousButton);
    previousButton.focus();

    const { result, rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "missing-article",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    act(() => {
      result.current.rememberOverlayFocusReturnTarget();
    });
    previousButton.remove();

    const replacementButton = document.createElement("button");
    replacementButton.dataset.browserOverlayReturnFocus = "toolbar-action";
    document.body.append(replacementButton);

    rerender({ isBrowserOpen: false });

    expect(document.activeElement).toBe(replacementButton);
  });

  it.each(["aria-disabled", "disabled"])(
    "focuses open-in-browser when the selected row is %s and no target was remembered",
    (attribute) => {
      const row = document.createElement("button");
      row.dataset.articleId = "article-1";
      row.setAttribute(attribute, "true");
      const openInBrowser = document.createElement("button");
      openInBrowser.dataset.browserOverlayReturnFocus = "open-in-browser";
      document.body.append(row, openInBrowser);

      const { rerender } = renderHook(
        ({ isBrowserOpen }) => useBrowserOverlayFocusReturn({ articleId: "article-1", isBrowserOpen }),
        { initialProps: { isBrowserOpen: true } },
      );

      rerender({ isBrowserOpen: false });

      expect(document.activeElement).toBe(openInBrowser);
      expect(useUiStore.getState().focusedPane).not.toBe("list");
    },
  );

  it("keeps focus in the reader when resuming reading closes the overlay", () => {
    const row = document.createElement("button");
    row.dataset.articleId = "article-1";
    const reader = document.createElement("button");
    document.body.append(row, reader);
    reader.focus();
    useUiStore.setState({ selectedAccountId: "acc-1" });
    useUiStore.getState().openBrowser("https://example.com/article");
    renderHook(() => {
      const isBrowserOpen = useUiStore((state) => state.contentMode === "browser");
      return useBrowserOverlayFocusReturn({ articleId: "article-1", isBrowserOpen });
    });

    act(() => {
      useUiStore.getState().resumeReading(
        {
          version: READING_POSITION_VERSION,
          accountId: "acc-1",
          articleId: "article-1",
          selection: { type: "all" },
          viewMode: "all",
          retained: false,
          anchor: { block: 0, fingerprint: 1, fraction: 0, gap: 0 },
        },
        null,
      );
    });

    expect(useUiStore.getState()).toMatchObject({ contentMode: "reader", focusedPane: "content" });
    expect(document.activeElement).toBe(reader);
  });

  it("falls back to the open-in-browser control when the remembered target disappeared", () => {
    const previousButton = document.createElement("button");
    previousButton.dataset.browserOverlayReturnFocus = "missing-action";
    document.body.append(previousButton);
    previousButton.focus();

    const openInBrowserButton = document.createElement("button");
    openInBrowserButton.dataset.browserOverlayReturnFocus = "open-in-browser";
    document.body.append(openInBrowserButton);

    const { result, rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "missing-article",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    act(() => {
      result.current.rememberOverlayFocusReturnTarget();
    });
    previousButton.remove();

    rerender({ isBrowserOpen: false });

    expect(document.activeElement).toBe(openInBrowserButton);
  });

  it("falls back to the article list root when all return targets disappeared", () => {
    const previousButton = document.createElement("button");
    previousButton.dataset.browserOverlayReturnFocus = "missing-action";
    document.body.append(previousButton);
    previousButton.focus();

    const articleListRoot = document.createElement("div");
    articleListRoot.dataset.articleListRoot = "true";
    articleListRoot.tabIndex = -1;
    document.body.append(articleListRoot);

    const { result, rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "missing-article",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    act(() => {
      result.current.rememberOverlayFocusReturnTarget();
    });
    previousButton.remove();

    rerender({ isBrowserOpen: false });

    expect(document.activeElement).toBe(articleListRoot);
    expect(useUiStore.getState().focusedPane).toBe("list");
  });

  it("does not refocus a disconnected previous target when the fallback root is missing", () => {
    const previousButton = document.createElement("button");
    document.body.append(previousButton);
    previousButton.focus();

    const { result, rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "missing-article",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    act(() => {
      result.current.rememberOverlayFocusReturnTarget();
    });
    previousButton.remove();

    expect(() => rerender({ isBrowserOpen: false })).not.toThrow();
    expect(document.activeElement).toBe(document.body);
    expect(useUiStore.getState().focusedPane).not.toBe("list");
  });

  it("does not steal focus from a newly opened modal top layer after the overlay closes", () => {
    const articleButton = document.createElement("button");
    articleButton.dataset.articleId = "article-1";
    document.body.append(articleButton);

    const modal = document.createElement("div");
    modal.dataset.stackLayer = "dialog";
    modal.setAttribute("role", "dialog");
    const modalButton = document.createElement("button");
    modal.append(modalButton);
    document.body.append(modal);

    const { rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "article-1",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    modalButton.focus();
    rerender({ isBrowserOpen: false });

    expect(document.activeElement).toBe(modalButton);
    expect(useUiStore.getState().focusedPane).not.toBe("list");
  });

  it("skips focus return when requestAnimationFrame is unavailable", () => {
    Object.defineProperty(window, "requestAnimationFrame", {
      configurable: true,
      value: undefined,
    });

    const articleButton = document.createElement("button");
    articleButton.dataset.articleId = "article-1";
    document.body.append(articleButton);

    const { rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "article-1",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    expect(() => rerender({ isBrowserOpen: false })).not.toThrow();
    expect(document.activeElement).not.toBe(articleButton);
    expect(useUiStore.getState().focusedPane).not.toBe("list");
  });

  it("warns and skips focus return when requestAnimationFrame throws", () => {
    const requestError = new Error("requestAnimationFrame unavailable");
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => {
      throw requestError;
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const articleButton = document.createElement("button");
    articleButton.dataset.articleId = "article-1";
    document.body.append(articleButton);

    const { rerender } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "article-1",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    expect(() => rerender({ isBrowserOpen: false })).not.toThrow();
    expect(warnSpy).toHaveBeenCalledWith("Failed to schedule browser overlay focus return.", requestError);
    expect(document.activeElement).not.toBe(articleButton);
    expect(useUiStore.getState().focusedPane).not.toBe("list");
  });

  it("cancels the scheduled focus return when unmounted before the animation frame runs", () => {
    const scheduledCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      scheduledCallbacks.push(callback);
      return 42;
    });
    const cancelAnimationFrameSpy = vi.spyOn(window, "cancelAnimationFrame");

    const articleButton = document.createElement("button");
    articleButton.dataset.articleId = "article-1";
    document.body.append(articleButton);

    const { rerender, unmount } = renderHook(
      ({ isBrowserOpen }) =>
        useBrowserOverlayFocusReturn({
          articleId: "article-1",
          isBrowserOpen,
        }),
      { initialProps: { isBrowserOpen: true } },
    );

    rerender({ isBrowserOpen: false });
    unmount();
    const scheduledFrame = scheduledCallbacks[0];
    if (!scheduledFrame) {
      throw new Error("expected requestAnimationFrame callback to be scheduled");
    }
    scheduledFrame(0);

    expect(cancelAnimationFrameSpy).toHaveBeenCalledWith(42);
    expect(document.activeElement).not.toBe(articleButton);
    expect(useUiStore.getState().focusedPane).not.toBe("list");
  });
});
