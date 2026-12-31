import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { type ReactNode, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useBrowserLoadingFeedback } from "@/components/reader/hooks/browser/use-browser-loading-feedback";
import { BROWSER_LOADING_PROGRESS_DELAY_MS } from "@/constants/browser";

setupBrowserTestDom();

type FeedbackProps = {
  browserUrl: string | null;
  browserRequestId: number;
  isLoading: boolean;
  hasDisplayedPage: boolean;
};

const baseProps: FeedbackProps = {
  browserUrl: "https://example.com/first",
  browserRequestId: 1,
  isLoading: true,
  hasDisplayedPage: true,
};

function renderFeedback(initialProps: FeedbackProps = baseProps, options?: { strict?: boolean }) {
  return renderHook((props: FeedbackProps) => useBrowserLoadingFeedback(props), {
    initialProps,
    ...(options?.strict
      ? {
          wrapper: ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>,
        }
      : {}),
  });
}

describe("useBrowserLoadingFeedback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("waits for the delay before showing progress", () => {
    const { result } = renderFeedback();

    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS - 1);
    });
    expect(result.current).toBe(false);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(true);
  });

  it("never shows progress for the initial load before a page has been displayed", () => {
    const { result } = renderFeedback({ ...baseProps, hasDisplayedPage: false });

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS * 4);
    });
    expect(result.current).toBe(false);
  });

  it("clears pending progress when a fast request completes before the delay", () => {
    const { result, rerender } = renderFeedback();

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS - 10);
    });
    rerender({ ...baseProps, isLoading: false });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS * 2);
    });
    expect(result.current).toBe(false);
  });

  it("restarts the delay for a newer request before the bar is visible", () => {
    const { result, rerender } = renderFeedback();

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS - 1);
    });
    rerender({ ...baseProps, browserUrl: "https://example.com/second", browserRequestId: 2 });
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(false);

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS - 2);
    });
    expect(result.current).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(true);
  });

  it("keeps the bar visible across a newer request once it is shown", () => {
    const { result, rerender } = renderFeedback();

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(result.current).toBe(true);

    rerender({ ...baseProps, browserUrl: "https://example.com/second", browserRequestId: 2 });
    expect(result.current).toBe(true);
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS * 2);
    });
    expect(result.current).toBe(true);
  });

  it("clears progress when loading finishes or the preview closes", () => {
    const { result, rerender } = renderFeedback();
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(result.current).toBe(true);

    rerender({ ...baseProps, isLoading: false });
    expect(result.current).toBe(false);

    rerender({ ...baseProps, isLoading: true });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(result.current).toBe(true);

    rerender({ ...baseProps, browserUrl: null });
    expect(result.current).toBe(false);
  });

  it("does not leave a pending timer after unmount or StrictMode double effects", () => {
    const { result, unmount } = renderFeedback(baseProps, { strict: true });

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS - 1);
    });
    expect(result.current).toBe(false);
    unmount();

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS * 2);
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
