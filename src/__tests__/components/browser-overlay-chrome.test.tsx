import { act, fireEvent, render as renderTestingLibrary, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "@tests/helpers/i18n-setup";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserOverlayChrome } from "@/components/reader/browser-overlay-chrome";
import type {
  BrowserOverlayChromeController,
  BrowserOverlayToolbarAction,
} from "@/components/reader/browser-view.types";
import { getBrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import {
  createController,
  createControllerWithBackHistory,
  createSurfacePresentation,
} from "./browser-overlay-chrome.fixtures";

const shareToolbarActions: BrowserOverlayToolbarAction[] = [
  {
    key: "share",
    label: "Share",
    onClick: vi.fn(),
    icon: <span aria-hidden="true">S</span>,
  },
];

function render(ui: ReactElement) {
  return renderTestingLibrary(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

function renderWebPreview(controller: BrowserOverlayChromeController, presentation = createSurfacePresentation()) {
  return render(
    <BrowserOverlayChrome
      controller={controller}
      presentation={presentation}
      closeWebPreviewLabel="Close Web Preview"
    />,
  );
}

function getButtonLabels(testId: string): string[] {
  return within(screen.getByTestId(testId))
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"))
    .filter((label) => label !== null);
}

describe("BrowserOverlayChrome", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("publishes the rail's free span for the app toast while mounted and clears it on unmount", () => {
    const rectByTestId: Record<string, Pick<DOMRect, "left" | "right" | "width">> = {
      "browser-overlay-chrome": { left: 672, right: 848, width: 176 },
      "browser-overlay-trailing-actions": { left: 1172, right: 1268, width: 96 },
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const rect = rectByTestId[this.getAttribute("data-testid") ?? ""] ?? { left: 0, right: 0, width: 0 };
      return DOMRect.fromRect({ x: rect.left, y: 0, width: rect.width, height: 44 });
    });
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1280);

    const { unmount } = renderWebPreview(createController());

    expect(getBrowserRailToastBounds()).toEqual({ rightInsetPx: 116, maxWidthPx: 308 });
    unmount();
    expect(getBrowserRailToastBounds()).toBeNull();
    vi.restoreAllMocks();
  });

  it("republishes the rail's free span when the overlay host widens without a window resize", () => {
    const observedElements: Element[] = [];
    const resizeCallbacks: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback);
        }
        observe(element: Element) {
          observedElements.push(element);
        }
        unobserve() {}
        disconnect() {}
      },
    );
    const rectByTestId: Record<string, Pick<DOMRect, "left" | "right" | "width">> = {
      "browser-overlay-chrome": { left: 672, right: 848, width: 176 },
      "browser-overlay-trailing-actions": { left: 1172, right: 1268, width: 96 },
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const rect = rectByTestId[this.getAttribute("data-testid") ?? ""] ?? { left: 0, right: 0, width: 0 };
      return DOMRect.fromRect({ x: rect.left, y: 0, width: rect.width, height: 44 });
    });
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1280);

    const { unmount } = render(
      <div data-testid="overlay-host">
        <BrowserOverlayChrome
          controller={createController()}
          presentation={createSurfacePresentation()}
          closeWebPreviewLabel="Close Web Preview"
        />
      </div>,
    );

    expect(observedElements).toContain(screen.getByTestId("overlay-host"));

    rectByTestId["browser-overlay-chrome"] = { left: 12, right: 188, width: 176 };
    act(() => {
      for (const callback of resizeCallbacks) callback();
    });

    expect(getBrowserRailToastBounds()).toEqual({ rightInsetPx: 116, maxWidthPx: 968 });
    unmount();
    vi.restoreAllMocks();
  });

  it("renders only the close action for the image-viewer overlay chrome", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<BrowserOverlayChrome closeLabel="Close browser overlay" onClose={onClose} />);

    expect(screen.getAllByRole("button")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Close browser overlay" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the close control as a chrome shell affordance with keyboard-visible focus and tactile active feedback", () => {
    render(<BrowserOverlayChrome closeLabel="Close browser overlay" onClose={() => {}} />);

    const closeButton = screen.getByRole("button", {
      name: "Close browser overlay",
    });
    const closeSurface = closeButton.closest("[data-overlay-shell='action']");

    expect(closeSurface).not.toBeNull();
    expect(closeSurface).toHaveAttribute("data-overlay-shell", "action");
    expect(closeSurface).toHaveClass("rounded-lg");
    expect(closeSurface).toHaveClass("bg-transparent");
    expect(closeSurface).toHaveClass("text-foreground-soft");
    expect(closeSurface).toHaveClass("shadow-none");
    expect(closeSurface).toHaveClass("hover:bg-transparent");
    expect(closeSurface).toHaveClass("has-[:focus-visible]:bg-transparent");
    expect(closeSurface).toHaveClass("has-[:focus-visible]:ring-2", "has-[:focus-visible]:ring-focus-ring");
    expect(closeSurface).toHaveClass("has-[:active]:bg-transparent");
    expect(closeSurface).not.toHaveClass("border");
    expect(closeSurface).not.toHaveClass("border-transparent");
  });

  it("renders close and browser navigation controls on the leading side", async () => {
    const user = userEvent.setup();
    const controller = createControllerWithBackHistory();
    renderWebPreview(controller);

    const leadingChrome = within(screen.getByTestId("browser-overlay-chrome"));
    expect(screen.getByTestId("browser-overlay-chrome")).toHaveClass("gap-0");
    expect(screen.getByTestId("browser-overlay-trailing-actions")).toHaveClass("gap-0");
    for (const testId of ["browser-overlay-leading-action", "browser-overlay-actions"]) {
      const wrapper = screen.getByTestId(testId);
      expect(wrapper).toHaveClass("pointer-events-none", "flex", "items-center");
      expect(wrapper).toHaveStyle({ height: `${controller.geometry.chrome.action.size}px` });
    }
    const closeButton = leadingChrome.getByRole("button", {
      name: "Close Web Preview",
    });
    const backButton = leadingChrome.getByRole("button", { name: "Previous page" });
    const forwardButton = leadingChrome.getByRole("button", {
      name: "Web forward",
    });
    const reloadButton = leadingChrome.getByRole("button", {
      name: "Reload page",
    });

    expect(getButtonLabels("browser-overlay-chrome")).toEqual([
      "Close Web Preview",
      "Previous page",
      "Web forward",
      "Reload page",
    ]);
    expect(closeButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
    expect(closeButton.closest("[data-overlay-shell='action']")).not.toHaveClass("md:size-10");
    expect(closeButton.querySelector(".lucide-x")).toHaveClass("size-5");
    expect(backButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
    expect(backButton.closest("[data-overlay-shell='action']")).not.toHaveClass("md:size-10");
    expect(backButton.querySelector(".lucide-chevron-left")).toHaveClass("size-5");
    expect(forwardButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
    expect(forwardButton.closest("[data-overlay-shell='action']")).not.toHaveClass("md:size-10");
    expect(forwardButton.querySelector(".lucide-chevron-right")).toHaveClass("size-5");
    expect(reloadButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
    expect(reloadButton.closest("[data-overlay-shell='action']")).not.toHaveClass("md:size-10");
    expect(reloadButton.querySelector(".lucide-rotate-cw")).toHaveClass("size-5");
    expect(backButton.querySelector(".lucide-chevron-left")).not.toBeNull();
    expect(closeButton.querySelector(".lucide-x")).not.toBeNull();
    expect(reloadButton.querySelector(".lucide-rotate-cw")).not.toBeNull();
    expect(backButton).toBeEnabled();
    expect(forwardButton).toBeDisabled();
    expect(reloadButton).toBeEnabled();
    expect(forwardButton).not.toHaveAttribute("aria-disabled");

    await user.click(closeButton);
    await user.click(backButton);
    await user.click(reloadButton);
    expect(controller.handleCloseOverlay).toHaveBeenCalledTimes(1);
    expect(controller.handleGoBack).toHaveBeenCalledTimes(1);
    expect(controller.handleGoForward).not.toHaveBeenCalled();
    expect(controller.handleReload).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    "keeps history and article return separate without known history (loading: %s)",
    async (loading) => {
      const user = userEvent.setup();
      const controller = loading ? createController({ browserState: null }) : createController();

      render(
        <BrowserOverlayChrome
          controller={controller}
          presentation={createSurfacePresentation()}
          closeWebPreviewLabel="Close Web Preview"
          returnToReaderLabel="Back to Reader"
        />,
      );

      const chrome = within(screen.getByTestId("browser-overlay-chrome"));
      const previousPage = chrome.getByRole("button", { name: "Previous page" });
      const returnToReader = chrome.getByRole("button", { name: "Back to Reader" });
      expect(previousPage).toBeDisabled();
      expect(returnToReader.querySelector(".lucide-book-open")).not.toBeNull();
      expect(chrome.queryByRole("button", { name: "Close Web Preview" })).not.toBeInTheDocument();
      await user.click(previousPage);
      expect(controller.handleGoBack).not.toHaveBeenCalled();
      expect(controller.handleCloseOverlay).not.toHaveBeenCalled();

      await user.tab();
      expect(returnToReader).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(controller.handleCloseOverlay).toHaveBeenCalledOnce();
    },
  );

  it("keeps browser overlay toolbar controls in deterministic tab order with text labels", () => {
    const controller = createControllerWithBackHistory(true);

    render(
      <BrowserOverlayChrome
        controller={controller}
        presentation={createSurfacePresentation()}
        closeWebPreviewLabel="Close Web Preview"
        toolbarActions={shareToolbarActions}
      />,
    );

    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Close Web Preview",
      "Previous page",
      "Web forward",
      "Reload page",
      "Open in external browser",
      "Share",
    ]);
  });

  it("keeps the macOS overlay leading action outside the traffic-light safe gutter", () => {
    const controller = createController({
      geometry: {
        ...createController().geometry,
        chrome: {
          ...createController().geometry.chrome,
          leadingSafeInset: 72,
          leading: {
            left: 72,
            top: 12,
          },
        },
      },
    });
    renderWebPreview(controller);

    expect(screen.getByTestId("browser-overlay-leading-action")).toHaveStyle({
      left: "72px",
      top: "12px",
    });
  });

  it("renders compact semantic action surfaces for narrow browser chrome", () => {
    const controller = createController({
      geometry: {
        ...createController().geometry,
        compact: true,
      },
    });
    const presentation = createSurfacePresentation({
      leadingActionSurface: { compact: true, tone: "default" },
      actionButtonSurface: { compact: true, tone: "default" },
    });

    renderWebPreview(controller, presentation);

    const closeButton = within(screen.getByTestId("browser-overlay-chrome")).getByRole("button", {
      name: "Close Web Preview",
    });
    const externalButton = screen.getByRole("button", {
      name: /open in external browser/i,
    });

    expect(closeButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
    expect(externalButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
  });

  it("keeps custom toolbar actions inside the shared chrome shell action lane", async () => {
    const user = userEvent.setup();
    const controller = createController();
    const presentation = createSurfacePresentation();
    const onCustomAction = vi.fn();

    render(
      <BrowserOverlayChrome
        controller={controller}
        presentation={presentation}
        closeWebPreviewLabel="Close Web Preview"
        toolbarActions={[
          {
            key: "a",
            label: "Custom Action A",
            onClick: onCustomAction,
            icon: <span>A</span>,
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Custom Action A" })).toBeInTheDocument();
    const firstSurface = screen
      .getByRole("button", { name: "Custom Action A" })
      .closest("[data-overlay-shell='action']");

    expect(firstSurface).toHaveAttribute("data-overlay-shell", "action");
    expect(firstSurface).toHaveClass("bg-transparent");
    expect(firstSurface).toHaveClass("shadow-none");
    expect(screen.getByRole("button", { name: "Custom Action A" }).querySelector("span")).toHaveClass("size-5");

    await user.click(screen.getByRole("button", { name: "Custom Action A" }));

    expect(onCustomAction).toHaveBeenCalledTimes(1);
  });

  it("hides custom trailing toolbar actions in ultra compact chrome to avoid overlap", () => {
    const controller = createController({
      geometry: {
        ...createController().geometry,
        ultraCompact: true,
      },
    });

    render(
      <BrowserOverlayChrome
        controller={controller}
        presentation={createSurfacePresentation()}
        closeWebPreviewLabel="Close Web Preview"
        toolbarActions={[
          {
            key: "a",
            label: "Custom Action A",
            onClick: vi.fn(),
            icon: <span>A</span>,
          },
          {
            key: "b",
            label: "Custom Action B",
            onClick: vi.fn(),
            icon: <span>B</span>,
          },
        ]}
      />,
    );

    expect(screen.getByRole("button", { name: "Open in external browser" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Custom Action A" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Custom Action B" })).not.toBeInTheDocument();
  });

  it("keeps only page actions and custom trailing actions on the right side", () => {
    const controller = createController();
    const presentation = createSurfacePresentation();

    render(
      <BrowserOverlayChrome
        controller={controller}
        presentation={presentation}
        closeWebPreviewLabel="Close Web Preview"
        toolbarActions={shareToolbarActions}
      />,
    );

    expect(getButtonLabels("browser-overlay-actions")).toEqual(["Open in external browser", "Share"]);
  });

  it("keeps trailing chrome tooltips out of the native webview area", async () => {
    const user = userEvent.setup();

    render(
      <BrowserOverlayChrome
        controller={createController()}
        presentation={createSurfacePresentation()}
        closeWebPreviewLabel="Close Web Preview"
        toolbarActions={shareToolbarActions}
      />,
    );

    await user.hover(screen.getByRole("button", { name: "Open in external browser" }));

    expect(await screen.findByText("Open in external browser")).toHaveAttribute("data-app-tooltip-side", "left");
  });

  it("keeps leading chrome tooltips out of the native webview area", async () => {
    const user = userEvent.setup();

    renderWebPreview(createControllerWithBackHistory(true));

    for (const label of ["Close Web Preview", "Previous page", "Web forward", "Reload page"]) {
      const button = screen.getByRole("button", { name: label });

      await user.hover(button);
      expect(await screen.findByText(label)).toHaveAttribute("data-app-tooltip-side", "right");
      await user.unhover(button);
    }
  });

  it("spins the back icon briefly after an accepted click", async () => {
    vi.useFakeTimers();
    const controller = createControllerWithBackHistory();

    renderWebPreview(controller);

    const backButton = screen.getByRole("button", { name: "Previous page" });
    const icon = backButton.querySelector("svg");

    expect(icon).not.toHaveClass("animate-spin");

    fireEvent.click(backButton);

    expect(controller.handleGoBack).toHaveBeenCalledTimes(1);
    expect(icon).toHaveClass("animate-spin");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(icon).toHaveClass("animate-spin");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(icon).not.toHaveClass("animate-spin");
  });

  it("does not start reload feedback when the action is disabled", () => {
    vi.useFakeTimers();
    const controller = createController({ browserState: null });

    renderWebPreview(controller);

    const reloadButton = screen.getByRole("button", { name: "Reload page" });
    const icon = reloadButton.querySelector("svg");

    fireEvent.click(reloadButton);

    expect(controller.handleReload).not.toHaveBeenCalled();
    expect(icon).not.toHaveClass("animate-spin");
  });

  it("clears active feedback when the timer cannot be scheduled", () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(window, "setTimeout").mockImplementation(() => {
      throw new Error("timer unavailable");
    });
    const controller = createControllerWithBackHistory();

    renderWebPreview(controller);

    const backButton = screen.getByRole("button", { name: "Previous page" });
    const icon = backButton.querySelector("svg");

    fireEvent.click(backButton);

    expect(controller.handleGoBack).toHaveBeenCalledTimes(1);
    expect(icon).not.toHaveClass("animate-spin");

    setTimeoutSpy.mockRestore();
  });

  it("keeps unmount cleanup quiet when clearing the feedback timer fails", () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout").mockImplementation(() => {
      throw new Error("clear unavailable");
    });
    const controller = createControllerWithBackHistory();

    const { unmount } = renderWebPreview(controller);

    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));

    expect(() => unmount()).not.toThrow();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    clearTimeoutSpy.mockRestore();
  });
});
