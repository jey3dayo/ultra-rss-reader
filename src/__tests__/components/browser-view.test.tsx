import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createLegacyMatchMedia, createModernMatchMedia } from "@tests/helpers/match-media";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import type { MockTauriCommandCall } from "@tests/helpers/tauri-types";
import { flushTestResizeObservers } from "@tests/setup";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { BrowserView } from "@/components/reader/browser-view";
import type { BrowserOverlayToolbarAction } from "@/components/reader/browser-view.types";
import type { UseBrowserViewControllerParams } from "@/components/reader/hooks/browser/use-browser-view-controller";
import {
  BROWSER_LOADING_PROGRESS_DELAY_MS,
  BROWSER_WINDOW_EVENTS,
  BROWSER_WINDOW_LOAD_TIMEOUT_MS,
} from "@/constants/browser";
import { APP_EVENTS } from "@/constants/events";
import {
  MOTION_BROWSER_LOADING_BAR_CLASS_NAME,
  MOTION_BROWSER_OVERLAY_CLASS_NAME,
  MOTION_BROWSER_THEME_WIPE_OVERLAY_CLASS_NAME,
} from "@/constants/motion";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const { listenMock, registeredHandlers } = vi.hoisted(() => {
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  return {
    listenMock: vi.fn(async (eventName: string, handler: (event: { payload: unknown }) => void) => {
      handlers.set(eventName, handler);
      return () => {
        handlers.delete(eventName);
      };
    }),
    registeredHandlers: handlers,
  };
});

type MockHostRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type BrowserDebugGeometryDetail = {
  layoutDiagnostics: {
    hostLogical: {
      x: number;
      y: number;
      width: number;
      height: number;
    };
  };
};

vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock,
}));

let rootRect: MockHostRect = { left: 0, top: 0, width: 1400, height: 900 };

function mockRootRect(nextRect: MockHostRect) {
  rootRect = nextRect;
}

function createDomRect(rect: MockHostRect): DOMRect {
  return new DOMRect(rect.left, rect.top, rect.width, rect.height);
}

function parsePixelValue(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const match = value.match(/^(-?\d+(?:\.\d+)?)px$/);
  return match ? Number(match[1]) : null;
}

type InlineStyleKey = "bottom" | "height" | "left" | "right" | "top";
const inlineStyleKeys: InlineStyleKey[] = ["bottom", "height", "left", "right", "top"];

function expectInlineStyles(element: HTMLElement, expected: Partial<Record<InlineStyleKey, string>>) {
  for (const property of inlineStyleKeys) {
    const value = expected[property];
    if (value === undefined) {
      continue;
    }

    expect(element.style[property]).toBe(value);
  }
}

function isBrowserDebugGeometryEvent(event: Event): event is CustomEvent<BrowserDebugGeometryDetail> {
  return event instanceof CustomEvent;
}

function resolveMockRect(element: HTMLElement): MockHostRect {
  if (element.hasAttribute("data-browser-overlay-root")) {
    return rootRect;
  }

  const testId = element.dataset.testid;
  if (testId === "browser-overlay-shell") {
    return rootRect;
  }

  const parentElement = element.parentElement;
  const parentRect = parentElement ? resolveMockRect(parentElement) : rootRect;
  const style = element.style;

  if (
    testId === "browser-overlay-stage-shell" ||
    testId === "browser-overlay-stage" ||
    testId === "browser-webview-host"
  ) {
    const left = parsePixelValue(style.left) ?? 0;
    const top = parsePixelValue(style.top) ?? 0;
    const right = parsePixelValue(style.right) ?? 0;
    const bottom = parsePixelValue(style.bottom) ?? 0;

    return {
      left: parentRect.left + left,
      top: parentRect.top + top,
      width: parentRect.width - left - right,
      height: parentRect.height - top - bottom,
    };
  }

  return parentRect;
}

function setWindowSize(width: number, height: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: height,
  });
}

function setReducedMotionPreference(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

type BrowserViewHarnessProps = {
  controllerParams?: Partial<UseBrowserViewControllerParams>;
  loadingTitle?: string;
};

function buildBrowserViewControllerParams({
  scope = "main-stage",
  onCloseOverlay = () => useUiStore.getState().closeBrowser(),
}: Partial<UseBrowserViewControllerParams> = {}): UseBrowserViewControllerParams {
  return {
    scope,
    onCloseOverlay,
  };
}

function BrowserViewHarness({ controllerParams, loadingTitle }: BrowserViewHarnessProps = {}) {
  const contentMode = useUiStore((s) => s.contentMode);
  const { scope, onCloseOverlay } = buildBrowserViewControllerParams(controllerParams);
  return (
    <div data-browser-overlay-root="" className="relative h-[900px] w-[1400px]">
      {contentMode === "browser" ? (
        <BrowserView
          scope={scope}
          onCloseOverlay={onCloseOverlay}
          loadingTitle={loadingTitle}
          labels={{
            closeWebPreview: "Close Web Preview",
          }}
        />
      ) : null}
    </div>
  );
}

function BrowserViewWithoutPortalRootHarness({ controllerParams }: BrowserViewHarnessProps = {}) {
  const contentMode = useUiStore((s) => s.contentMode);
  const { scope, onCloseOverlay } = buildBrowserViewControllerParams(controllerParams);
  return (
    <div className="relative h-[900px] w-[1400px]">
      {contentMode === "browser" ? (
        <BrowserView
          scope={scope}
          onCloseOverlay={onCloseOverlay}
          labels={{
            closeWebPreview: "Close Web Preview",
          }}
        />
      ) : null}
    </div>
  );
}

const browserViewToolbarActions: BrowserOverlayToolbarAction[] = [
  {
    key: "a",
    label: "Toolbar Action A",
    onClick: vi.fn(),
    icon: <span aria-hidden="true">A</span>,
  },
  {
    key: "b",
    label: "Toolbar Action B",
    onClick: vi.fn(),
    icon: <span aria-hidden="true">B</span>,
  },
];

describe("BrowserView", () => {
  let commands: MockTauriCommandCall[];
  let getBoundingClientRectSpy: ReturnType<typeof vi.spyOn>;
  let previousThemeDuration: string;
  let previousThemeWipeDuration: string;

  beforeEach(() => {
    previousThemeDuration = document.documentElement.style.getPropertyValue("--motion-duration-theme");
    previousThemeWipeDuration = document.documentElement.style.getPropertyValue("--motion-duration-theme-wipe");
    document.documentElement.style.setProperty("--motion-duration-theme", "180ms");
    document.documentElement.style.setProperty("--motion-duration-theme-wipe", "500ms");
    commands = [];
    listenMock.mockClear();
    registeredHandlers.clear();
    window.__DEV_BROWSER_MOCKS__ = false;
    window.__ULTRA_RSS_BROWSER_MOCKS__ = false;
    setWindowSize(1400, 900);
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 1,
    });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    getBoundingClientRectSpy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return createDomRect(resolveMockRect(this));
    });
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    usePlatformStore.setState(usePlatformStore.getInitialState());
    setReducedMotionPreference(false);
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: true,
          load_generation: 1,
        };
      }
      if (cmd === "set_browser_webview_bounds") {
        return null;
      }
      if (cmd === "close_browser_webview") {
        return null;
      }
      return null;
    });
  });

  afterEach(() => {
    getBoundingClientRectSpy.mockRestore();
    if (previousThemeDuration === "") {
      document.documentElement.style.removeProperty("--motion-duration-theme");
    } else {
      document.documentElement.style.setProperty("--motion-duration-theme", previousThemeDuration);
    }
    if (previousThemeWipeDuration === "") {
      document.documentElement.style.removeProperty("--motion-duration-theme-wipe");
    } else {
      document.documentElement.style.setProperty("--motion-duration-theme-wipe", previousThemeWipeDuration);
    }
    vi.useRealTimers();
  });

  it("creates the embedded browser webview with fullscreen bounds on first create", async () => {
    mockRootRect({ left: 0, top: 18, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "create_or_update_browser_webview",
        args: {
          url: "https://example.com/article",
          bounds: { x: 0, y: 66, width: 1400, height: 852 },
        },
      });
    });
  });

  it("wires browser navigation controls to the embedded webview commands", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: true,
          can_go_forward: false,
          is_loading: false,
          load_generation: 1,
        };
      }
      if (cmd === "go_back_browser_webview") {
        return {
          url: "https://example.com/home",
          can_go_back: false,
          can_go_forward: true,
          is_loading: false,
          load_generation: 1,
        };
      }
      if (cmd === "reload_browser_webview") {
        return {
          url: "https://example.com/home",
          can_go_back: false,
          can_go_forward: true,
          is_loading: true,
          load_generation: 1,
        };
      }
      if (cmd === "set_browser_webview_bounds" || cmd === "close_browser_webview") {
        return null;
      }
      return null;
    });

    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser("https://example.com/article");

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(
        within(screen.getByTestId("browser-overlay-chrome")).getByRole("button", { name: "Previous page" }),
      ).toBeEnabled();
    });

    await user.click(
      within(screen.getByTestId("browser-overlay-chrome")).getByRole("button", {
        name: "Previous page",
      }),
    );
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    expect(useUiStore.getState().contentMode).toBe("browser");
    expect(commands.filter((call) => call.cmd === "go_back_browser_webview")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Reload page" }));

    expect(commands.some((call) => call.cmd === "reload_browser_webview")).toBe(true);
  });

  it("does not navigate or close from the history button at the first page", async () => {
    const user = userEvent.setup();

    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 1,
        };
      }
      if (cmd === "set_browser_webview_bounds" || cmd === "close_browser_webview") {
        return null;
      }
      return null;
    });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const backButton = await screen.findByRole("button", { name: "Previous page" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Reload page" })).toBeEnabled());
    expect(backButton).toBeDisabled();
    await user.click(backButton);
    expect(useUiStore.getState().contentMode).toBe("browser");
    expect(
      commands.some((call) => call.cmd === "go_back_browser_webview" || call.cmd === "close_browser_webview"),
    ).toBe(false);
    await user.click(screen.getByRole("button", { name: "Close Web Preview" }));
    expect(useUiStore.getState().contentMode).toBe("reader");
  });

  it("uses physical bounds for Windows child webviews", async () => {
    Object.defineProperty(window, "devicePixelRatio", {
      configurable: true,
      value: 1.25,
    });
    usePlatformStore.setState({
      ...usePlatformStore.getInitialState(),
      loaded: true,
      platform: {
        kind: "windows",
        capabilities: {
          supports_reading_list: false,
          supports_background_browser_open: false,
          supports_runtime_window_icon_replacement: false,
          supports_native_browser_navigation: false,
          uses_dev_file_credentials: false,
        },
      },
    });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "create_or_update_browser_webview",
        args: {
          url: "https://example.com/article",
          bounds: { x: 0, y: 60, width: 1750, height: 1065, unit: "physical" },
        },
      });
    });
  });

  it("renders minimal chrome without the legacy preview context", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const shell = screen.getByTestId("browser-overlay-shell");
    const veil = screen.getByTestId("browser-overlay-veil");

    expect(shell).toBeInTheDocument();
    expect(shell).toHaveClass(MOTION_BROWSER_OVERLAY_CLASS_NAME, "bg-browser-overlay-shell", "backdrop-blur-sm");
    await waitFor(() => {
      expect(shell).toHaveAttribute("data-open", "true");
    });
    expect(veil).toHaveAttribute(
      "style",
      expect.stringContaining("background-image: var(--browser-overlay-shell-veil)"),
    );
    expect(screen.getByTestId("browser-overlay-stage-shell")).toBeInTheDocument();
    expect(screen.getByTestId("browser-overlay-stage-shell")).not.toHaveClass(MOTION_BROWSER_OVERLAY_CLASS_NAME);
    expect(screen.getByTestId("browser-overlay-stage")).not.toHaveClass(MOTION_BROWSER_OVERLAY_CLASS_NAME);
    expect(screen.getByTestId("browser-webview-host")).toBeInTheDocument();
    expect(screen.queryByText("Web Preview")).not.toBeInTheDocument();
    const chrome = screen.getByTestId("browser-overlay-chrome");
    expect(chrome).toBeInTheDocument();
    expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
    const closeButton = within(chrome).getByRole("button", {
      name: "Close Web Preview",
    });
    const backButton = within(chrome).getByRole("button", {
      name: "Previous page",
    });
    const forwardButton = within(chrome).getByRole("button", {
      name: "Web forward",
    });
    const reloadButton = screen.getByRole("button", { name: /reload page/i });
    const externalButton = screen.getByRole("button", {
      name: /open in external browser/i,
    });
    const closeSurface = closeButton.closest("[data-overlay-shell='action']");
    const externalSurface = externalButton.closest("[data-overlay-shell='action']");

    expect(closeButton).toBeInTheDocument();
    expect(closeSurface).not.toBeNull();
    expect(closeSurface).toHaveAttribute("data-overlay-shell", "action");
    expect(chrome).not.toHaveClass(MOTION_BROWSER_OVERLAY_CLASS_NAME);
    expect(backButton).toBeDisabled();
    expect(forwardButton).toBeDisabled();
    expect(reloadButton).toBeInTheDocument();
    expect(externalButton).toBeInTheDocument();
    expect(externalSurface).not.toBeNull();
    expect(externalSurface).toHaveAttribute("data-overlay-shell", "action");
    expect(screen.queryByTestId("browser-toolbar")).not.toBeInTheDocument();
    expect(screen.queryByText("https://example.com/article")).not.toBeInTheDocument();
  });

  it("keeps transform motion limited to the overlay shell", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const shell = screen.getByTestId("browser-overlay-shell");
    const stageShell = screen.getByTestId("browser-overlay-stage-shell");
    const stage = screen.getByTestId("browser-overlay-stage");
    const host = screen.getByTestId("browser-webview-host");
    const leadingAction = screen.getByTestId("browser-overlay-leading-action");
    const chrome = screen.getByTestId("browser-overlay-chrome");
    const actions = screen.getByTestId("browser-overlay-actions");

    await waitFor(() => {
      expect(shell).toHaveAttribute("data-open", "true");
    });

    expect(shell).toHaveClass(MOTION_BROWSER_OVERLAY_CLASS_NAME);
    for (const element of [stageShell, stage, host, leadingAction, chrome, actions]) {
      expect(element).not.toHaveClass(MOTION_BROWSER_OVERLAY_CLASS_NAME);
      expect(element.style.transform).toBe("");
      expect(element.style.transition).toBe("");
    }
    expect(host).toHaveStyle({
      left: "0px",
      right: "0px",
      top: "48px",
      bottom: "0px",
    });
  });

  it("creates the embedded browser webview without motion delay when reduced motion is preferred", async () => {
    setReducedMotionPreference(true);
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "create_or_update_browser_webview",
        args: {
          url: "https://example.com/article",
          bounds: { x: 0, y: 48, width: 1400, height: 852 },
        },
      });
    });
  });

  it("cancels the pending open frame when browser close starts", () => {
    const requestAnimationFrameSpy = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(12345);
    const cancelAnimationFrameSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

      useUiStore.setState({
        selectedArticleId: "art-1",
        contentMode: "browser",
        browserUrl: "https://example.com/article",
      });

      render(<BrowserViewHarness />, { wrapper: createWrapper() });

      const shell = screen.getByTestId("browser-overlay-shell");
      expect(shell).toHaveAttribute("data-open", "false");
      expect(shell).not.toHaveClass("pointer-events-auto");
      expect(requestAnimationFrameSpy).toHaveBeenCalled();

      act(() => {
        useUiStore.getState().setBrowserCloseInFlight(true);
      });

      expect(cancelAnimationFrameSpy).toHaveBeenCalledWith(12345);
      expect(shell).toHaveAttribute("data-open", "false");
    } finally {
      requestAnimationFrameSpy.mockRestore();
      cancelAnimationFrameSpy.mockRestore();
    }
  });

  it("masks the browser overlay surface with a vertical wipe when the app theme changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });
    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();

    act(() => {
      usePreferencesStore.getState().setPref("theme", "dark");
    });

    const wipeOverlay = screen.getByTestId("browser-theme-wipe-overlay");
    expect(wipeOverlay).toHaveClass(MOTION_BROWSER_THEME_WIPE_OVERLAY_CLASS_NAME);
    expect(wipeOverlay).toHaveAttribute("aria-hidden", "true");

    act(() => vi.advanceTimersByTime(499));
    expect(screen.getByTestId("browser-theme-wipe-overlay")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(1));

    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();
  });

  it("clears the theme wipe overlay after the timer under StrictMode double effects", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });
    const Wrapper = createWrapper();

    render(
      <StrictMode>
        <Wrapper>
          <BrowserViewHarness />
        </Wrapper>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });

    act(() => {
      usePreferencesStore.getState().setPref("theme", "dark");
    });
    expect(screen.getByTestId("browser-theme-wipe-overlay")).toBeInTheDocument();

    act(() => {
      vi.runOnlyPendingTimers();
    });

    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();
  });

  it("uses legacy system theme listeners for the theme wipe and ignores cleanup failures", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const colorSchemeQuery = createLegacyMatchMedia(false, {
      throwOnRemove: true,
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => {
        if (query === "(prefers-color-scheme: dark)") {
          return colorSchemeQuery;
        }

        return {
          matches: false,
          media: query,
          onchange: null,
        };
      }),
    });
    usePreferencesStore.setState({
      prefs: { theme: "system" },
      loaded: true,
    });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    const view = render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });
    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();

    act(() => {
      colorSchemeQuery.dispatch(true);
    });

    expect(screen.getByTestId("browser-theme-wipe-overlay")).toBeInTheDocument();
    expect(() => view.unmount()).not.toThrow();
  });

  it("clears a pending theme wipe timer on unmount without leaving stale overlay state", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const clearTimeoutSpy = vi.spyOn(window, "clearTimeout");
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    const view = render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });

    act(() => {
      usePreferencesStore.getState().setPref("theme", "dark");
    });

    expect(screen.getByTestId("browser-theme-wipe-overlay")).toBeInTheDocument();

    view.unmount();

    expect(clearTimeoutSpy).toHaveBeenCalled();

    act(() => {
      vi.runOnlyPendingTimers();
    });

    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();
    clearTimeoutSpy.mockRestore();
  });

  it("restarts rapid theme wipes and clears the overlay when reduced motion changes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reducedMotionQuery = createModernMatchMedia(false, "(prefers-reduced-motion: reduce)");
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => {
        if (query === "(prefers-reduced-motion: reduce)") {
          return reducedMotionQuery;
        }

        return {
          matches: false,
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
        };
      }),
    });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });

    act(() => {
      usePreferencesStore.getState().setPref("theme", "dark");
    });
    const firstWipe = screen.getByTestId("browser-theme-wipe-overlay");

    act(() => {
      usePreferencesStore.getState().setPref("theme", "light");
    });

    expect(screen.getByTestId("browser-theme-wipe-overlay")).not.toBe(firstWipe);

    act(() => {
      reducedMotionQuery.dispatch(true);
    });
    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();
  });

  it("keeps the newer wipe overlay until its own timer after a rapid theme switch", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });

    act(() => {
      usePreferencesStore.getState().setPref("theme", "dark");
    });
    act(() => vi.advanceTimersByTime(300));
    act(() => {
      usePreferencesStore.getState().setPref("theme", "light");
    });
    const latestWipe = screen.getByTestId("browser-theme-wipe-overlay");

    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByTestId("browser-theme-wipe-overlay")).toBe(latestWipe);

    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();
  });

  it("leaves no wipe overlay behind when the web preview closes mid-wipe", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByTestId("browser-overlay-shell")).toHaveAttribute("data-open", "true");
    });

    act(() => {
      usePreferencesStore.getState().setPref("theme", "dark");
    });
    expect(screen.getByTestId("browser-theme-wipe-overlay")).toBeInTheDocument();

    act(() => {
      useUiStore.setState({ contentMode: "reader", browserUrl: null });
    });
    expect(screen.queryByTestId("browser-overlay-shell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();

    act(() => {
      useUiStore.setState({
        selectedArticleId: "art-1",
        contentMode: "browser",
        browserUrl: "https://example.com/article",
      });
    });
    expect(screen.queryByTestId("browser-theme-wipe-overlay")).not.toBeInTheDocument();
  });

  it("wraps custom toolbar actions in the shared action shell", () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(
      <BrowserView
        scope="content-pane"
        onCloseOverlay={() => {}}
        labels={{ closeWebPreview: "Close Web Preview" }}
        toolbarActions={browserViewToolbarActions}
      />,
      { wrapper: createWrapper() },
    );

    expect(
      screen.getByRole("button", { name: "Toolbar Action A" }).closest("[data-overlay-shell='action']"),
    ).toHaveAttribute("data-overlay-shell", "action");
    expect(screen.getByRole("button", { name: "Toolbar Action B" })).toBeInTheDocument();
  });

  it("does not close from the scrim in main-stage", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    const onCloseOverlay = vi.fn();

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness controllerParams={{ onCloseOverlay }} />, {
      wrapper: createWrapper(),
    });

    await userEvent.setup().click(screen.getByTestId("browser-overlay-scrim"));
    expect(onCloseOverlay).toHaveBeenCalledTimes(0);

    await userEvent.setup().click(screen.getByTestId("browser-webview-host"));
    expect(onCloseOverlay).toHaveBeenCalledTimes(0);
  });

  it("closes from the close button", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    const onCloseOverlay = vi.fn();

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness controllerParams={{ onCloseOverlay }} />, {
      wrapper: createWrapper(),
    });

    await userEvent.setup().click(
      within(screen.getByTestId("browser-overlay-chrome")).getByRole("button", {
        name: "Close Web Preview",
      }),
    );
    expect(onCloseOverlay).toHaveBeenCalledTimes(1);
  });

  it("keeps the main-stage content full bleed behind the floating chrome", () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const stage = screen.getByTestId("browser-overlay-stage-shell");
    expectInlineStyles(stage, {
      left: "0px",
      right: "0px",
      top: "0px",
      bottom: "0px",
    });
    expect(stage).toHaveClass("rounded-none");
    expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
    expect(screen.getByTestId("browser-webview-host")).toHaveStyle({
      top: "48px",
    });
  });

  it("uses content-pane fallback geometry when the main-stage portal target is missing", () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(
      <BrowserView
        scope="main-stage"
        onCloseOverlay={() => useUiStore.getState().closeBrowser()}
        labels={{
          closeWebPreview: "Close Web Preview",
        }}
      />,
      { wrapper: createWrapper() },
    );

    const shell = screen.getByTestId("browser-overlay-shell");
    const stage = screen.getByTestId("browser-overlay-stage-shell");
    expect(shell.closest("[data-browser-overlay-root]")).toBeNull();
    expectInlineStyles(stage, {
      left: "0px",
      right: "0px",
      top: "0px",
      bottom: "0px",
    });
    expect(screen.getByTestId("browser-overlay-top-rail")).toHaveAttribute("data-tauri-drag-region");
    expect(screen.getByTestId("browser-webview-host")).toHaveStyle({
      left: "0px",
      right: "0px",
      top: "48px",
      bottom: "0px",
    });
  });

  it("uses the fullscreen main-stage geometry with an overlay top rail", () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const stage = screen.getByTestId("browser-overlay-stage-shell");
    const chrome = screen.getByTestId("browser-overlay-chrome");
    const shell = screen.getByTestId("browser-overlay-shell");
    const scrim = screen.getByTestId("browser-overlay-scrim");
    const host = screen.getByTestId("browser-webview-host");

    expect(shell).toHaveClass("pointer-events-none");
    expect(scrim).toHaveClass("pointer-events-none");
    expect(stage).toHaveAttribute("data-overlay-shell", "stage");
    expect(stage).toHaveClass("absolute", "z-10", "overflow-hidden", "bg-background", "pointer-events-auto");
    expect(stage.className).not.toMatch(/\bborder\b/);
    expect(stage.className).not.toMatch(/\bshadow-/);
    expect(stage).toHaveClass("rounded-none");
    expectInlineStyles(stage, {
      left: "0px",
      right: "0px",
      top: "0px",
      bottom: "0px",
    });
    expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
    expect(host).toHaveStyle({
      left: "0px",
      right: "0px",
      top: "48px",
      bottom: "0px",
    });
    expect(
      within(chrome).getByRole("button", { name: "Close Web Preview" }).closest("[data-overlay-shell='action']"),
    ).toHaveClass("size-8", "touch:size-11");
    expect(
      within(chrome).getByRole("button", { name: "Close Web Preview" }).closest("[data-overlay-shell='action']"),
    ).not.toHaveClass("md:size-10");
    expect(
      screen.getByRole("button", { name: /open in external browser/i }).closest("[data-overlay-shell='action']"),
    ).toHaveClass("size-8", "touch:size-11");
    expect(
      screen.getByRole("button", { name: /open in external browser/i }).closest("[data-overlay-shell='action']"),
    ).not.toHaveClass("md:size-10");
    expect(chrome).toBeInTheDocument();
    expect(chrome).toHaveClass("pointer-events-auto");
  });

  it("keeps the visual header height while moving the leading action away from macOS traffic lights", () => {
    const originalTauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__");

    try {
      setTauriRuntimePresent();
      mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
      usePlatformStore.setState({
        platform: {
          kind: "macos",
          capabilities: {
            supports_reading_list: false,
            supports_background_browser_open: false,
            supports_runtime_window_icon_replacement: true,
            supports_native_browser_navigation: true,
            uses_dev_file_credentials: false,
          },
        },
        loaded: true,
        loadError: false,
        inFlightLoad: null,
      });
      useUiStore.setState({
        selectedArticleId: "art-1",
        contentMode: "browser",
        browserUrl: "https://example.com/article",
      });

      render(<BrowserViewHarness />, { wrapper: createWrapper() });

      const stage = screen.getByTestId("browser-overlay-stage-shell");
      const leadingAction = screen.getByTestId("browser-overlay-leading-action");
      const trailingActions = screen.getByTestId("browser-overlay-actions");

      expectInlineStyles(stage, {
        top: "0px",
      });
      expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
      expect(leadingAction).toHaveClass("pointer-events-none");
      expect(screen.getByTestId("browser-overlay-chrome")).toHaveClass("pointer-events-auto");
      expect(trailingActions).toHaveClass("pointer-events-none");
      expect(trailingActions.firstElementChild).toHaveClass("pointer-events-auto");
      expectInlineStyles(leadingAction, {
        left: "72px",
        top: "46px",
      });
      const closeButton = within(screen.getByTestId("browser-overlay-chrome")).getByRole("button", {
        name: "Close Web Preview",
      });
      expect(closeButton.closest("[data-overlay-shell='action']")).toHaveAttribute("data-overlay-shell", "action");
      expect(closeButton.querySelector(".lucide-x")).not.toBeNull();
    } finally {
      if (originalTauriInternalsDescriptor) {
        Object.defineProperty(window, "__TAURI_INTERNALS__", originalTauriInternalsDescriptor);
      } else {
        delete window.__TAURI_INTERNALS__;
      }
    }
  });

  it("shows loading feedback while the embedded preview is still starting", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness loadingTitle="Winter greenhouse" />, { wrapper: createWrapper() });

    const loadingState = screen.getByTestId("browser-loading-state");
    const loadingTitle = screen.getByText("Loading Winter greenhouse");
    const loadingHint = screen.getByText("If this takes too long, open it in your external browser.");
    const loadingHalo = loadingState.querySelector(".blur-2xl");
    const loadingSpinner = loadingState.querySelector(".animate-spin");

    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
    expect(loadingState).toHaveAttribute("role", "status");
    expect(loadingState).toHaveAttribute("aria-live", "polite");
    expect(loadingState).toHaveAttribute("aria-atomic", "true");
    expect(loadingState).toHaveAttribute("aria-label", "Loading Web Preview");
    expect(loadingState.className).not.toMatch(/\bborder\b/);
    expect(loadingState.className).not.toMatch(/\bshadow-/);
    expect(loadingHalo).toHaveClass("bg-browser-overlay-loading-halo");
    expect(loadingSpinner).toHaveClass("text-foreground");
    expect(loadingTitle).toHaveClass("text-foreground");
    expect(loadingHint).toHaveClass("text-foreground-soft");

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.stateChanged)).toBe(true);
    });
    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url: "https://example.com/article",
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 1,
        },
      });
    });

    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
  });

  it("falls back to the generic loading label when the article title is blank", () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness loadingTitle="   " />, { wrapper: createWrapper() });

    const loadingState = screen.getByTestId("browser-loading-state");
    expect(loadingState).toHaveTextContent("Loading");
    expect(loadingState).toHaveAttribute("aria-label", "Loading Web Preview");
  });

  it("keeps the previous page and shows delayed toolbar progress when switching articles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        if (args.url === first) {
          return {
            url: first,
            can_go_back: false,
            can_go_forward: false,
            is_loading: false,
            load_generation: 1,
          };
        }
        return {
          url: second,
          can_go_back: true,
          can_go_forward: false,
          is_loading: true,
          load_generation: 2,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    const { rerender } = render(<BrowserViewHarness loadingTitle="First article" />, {
      wrapper: createWrapper(),
    });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    rerender(<BrowserViewHarness loadingTitle="Second article" />);
    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });

    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS / 2);
    });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS / 2);
    });
    const status = screen.getByTestId("browser-webview-loading-status");
    const bar = screen.getByTestId("browser-webview-loading-bar");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveAttribute("aria-atomic", "true");
    expect(status).toHaveAttribute("aria-label", "Loading Web Preview");
    expect(status).toHaveTextContent("Loading Second article");
    expect(bar).toHaveAttribute("aria-hidden", "true");
    expectInlineStyles(bar, {
      left: "0px",
      top: "46px",
      right: "0px",
    });
    expect(bar.firstElementChild).toHaveClass("animate-indeterminate");
    expect(bar.firstElementChild).toHaveClass("bg-[var(--tone-loading)]");
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url: second,
          can_go_back: true,
          can_go_forward: false,
          is_loading: false,
          load_generation: 2,
        },
      });
    });

    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
  });

  it("keeps loading progress when a reload command returns a stale pre-navigation snapshot", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const url = "https://example.com/article";
    const reloadResult = createDeferred<unknown>();
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 1,
        };
      }
      if (cmd === "reload_browser_webview") {
        return reloadResult.promise;
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(url);

    render(<BrowserViewHarness loadingTitle="First article" />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Reload page" }));
    await waitFor(() => {
      expect(commands.some(({ cmd }) => cmd === "reload_browser_webview")).toBe(true);
    });
    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: true,
          load_generation: 2,
        },
      });
    });
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();

    await act(async () => {
      reloadResult.resolve({
        url,
        can_go_back: false,
        can_go_forward: false,
        is_loading: false,
        load_generation: 1,
      });
      await Promise.resolve();
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();
    expect(screen.getByTestId("browser-webview-loading-status")).toHaveTextContent("Loading First article");

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 2,
        },
      });
    });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
  });

  it("does not flash toolbar progress when a switch finishes before the delay", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: args.url === second,
          can_go_forward: false,
          is_loading: args.url === second,
          load_generation: args.url === second ? 2 : 1,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    render(<BrowserViewHarness loadingTitle="First article" />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });
    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url: second,
          can_go_back: true,
          can_go_forward: false,
          is_loading: false,
          load_generation: 2,
        },
      });
    });

    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS * 2);
    });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
  });

  it("keeps the latest request's progress when earlier requests finish or fail", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    const third = "https://example.com/third";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        if (args.url === first) {
          return {
            url: first,
            can_go_back: false,
            can_go_forward: false,
            is_loading: false,
            load_generation: 1,
          };
        }
        return {
          url: args.url,
          can_go_back: true,
          can_go_forward: false,
          is_loading: true,
          load_generation: args.url === second ? 2 : 3,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    const { rerender } = render(<BrowserViewHarness loadingTitle="First article" />, {
      wrapper: createWrapper(),
    });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    rerender(<BrowserViewHarness loadingTitle="Second article" />);
    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(screen.getByTestId("browser-webview-loading-status")).toHaveTextContent("Loading Second article");

    rerender(<BrowserViewHarness loadingTitle="Third article" />);
    await act(async () => {
      useUiStore.getState().openBrowser(third);
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();
    expect(screen.getByTestId("browser-webview-loading-status")).toHaveTextContent("Loading Third article");

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url: second,
          can_go_back: true,
          can_go_forward: false,
          is_loading: false,
          load_generation: 2,
        },
      });
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();
    expect(screen.getByTestId("browser-webview-loading-status")).toHaveTextContent("Loading Third article");
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: { url: second, opened_external: false, error_message: "Second article failed" },
      });
    });
    expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();
    expect(screen.getByTestId("browser-webview-loading-status")).toHaveTextContent("Loading Third article");

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url: third,
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 3,
        },
      });
    });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
        payload: {
          url: second,
          can_go_back: true,
          can_go_forward: true,
          is_loading: false,
          load_generation: 2,
        },
      });
    });
    expect(useUiStore.getState().browserNavigationState).toEqual({ canGoBack: false, canGoForward: false });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
  });

  it("clears toolbar progress on failure and keeps the retry and external browser recovery actions", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: args.url === second,
          can_go_forward: false,
          is_loading: args.url === second,
          load_generation: args.url === second ? 2 : 1,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    render(<BrowserViewHarness loadingTitle="First article" />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: { url: second, opened_external: false, error_message: "Timed out waiting for the page" },
      });
    });

    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
    const issue = within(await screen.findByTestId("browser-surface-state"));
    expect(issue.getByRole("button", { name: "Retry Web Preview" })).toBeEnabled();
    expect(issue.getByRole("button", { name: "Open original page in external browser" })).toBeEnabled();
  });

  it("clears toolbar progress when the load timeout elapses", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: args.url === second,
          can_go_forward: false,
          is_loading: args.url === second,
          load_generation: args.url === second ? 2 : 1,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    render(<BrowserViewHarness loadingTitle="First article" />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BROWSER_WINDOW_LOAD_TIMEOUT_MS);
    });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
  });

  it("clears toolbar progress when the preview closes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: args.url === second,
          can_go_forward: false,
          is_loading: args.url === second,
          load_generation: args.url === second ? 2 : 1,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    render(<BrowserViewHarness loadingTitle="First article" />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });
    expect(screen.getByTestId("browser-webview-loading-bar")).toBeInTheDocument();

    act(() => {
      useUiStore.getState().closeBrowser();
    });
    expect(screen.queryByTestId("browser-webview-loading-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-webview-loading-status")).not.toBeInTheDocument();
  });

  it("keeps the toolbar progress and accessible label with reduced motion", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setReducedMotionPreference(true);
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const first = "https://example.com/first";
    const second = "https://example.com/second";
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: args.url === second,
          can_go_forward: false,
          is_loading: args.url === second,
          load_generation: args.url === second ? 2 : 1,
        };
      }
      return null;
    });
    useUiStore.getState().selectArticle("art-1");
    useUiStore.getState().openBrowser(first);

    const { rerender } = render(<BrowserViewHarness loadingTitle="First article" />, {
      wrapper: createWrapper(),
    });
    await waitFor(() => {
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    rerender(<BrowserViewHarness loadingTitle="Second article" />);
    await act(async () => {
      useUiStore.getState().openBrowser(second);
    });
    act(() => {
      vi.advanceTimersByTime(BROWSER_LOADING_PROGRESS_DELAY_MS);
    });

    const status = screen.getByTestId("browser-webview-loading-status");
    expect(status).toHaveAttribute("aria-label", "Loading Web Preview");
    expect(status).toHaveTextContent("Loading Second article");
    const bar = screen.getByTestId("browser-webview-loading-bar");
    expect(bar).toHaveClass(MOTION_BROWSER_LOADING_BAR_CLASS_NAME);
    expect(bar.firstElementChild).toHaveClass("animate-indeterminate");
  });

  it("keeps the fullscreen stage unchanged when debug hud is enabled", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    usePreferencesStore.setState({
      prefs: { debug_browser_hud: "true" },
      loaded: true,
    });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const stage = screen.getByTestId("browser-overlay-stage-shell");

    await waitFor(() => {
      expect(screen.queryByTestId("browser-overlay-diagnostics")).not.toBeInTheDocument();
    });
    expect(stage).toHaveStyle({ top: "0px" });
    expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
  });

  it("keeps native bounds tied to the host rect when diagnostics are visible", async () => {
    mockRootRect({ left: 0, top: 18, width: 1400, height: 900 });
    usePreferencesStore.setState({
      prefs: { debug_browser_hud: "true" },
      loaded: true,
    });
    const geometryEvents: CustomEvent<BrowserDebugGeometryDetail>[] = [];
    const handleGeometryEvent = (event: Event) => {
      if (!isBrowserDebugGeometryEvent(event)) {
        throw new Error("Expected browser debug geometry event");
      }

      geometryEvents.push(event);
    };
    window.addEventListener(APP_EVENTS.browserDebugGeometry, handleGeometryEvent);

    try {
      useUiStore.setState({
        selectedArticleId: "art-1",
        contentMode: "browser",
        browserUrl: "https://example.com/article",
      });

      render(<BrowserViewHarness />, { wrapper: createWrapper() });

      expectInlineStyles(screen.getByTestId("browser-overlay-stage-shell"), {
        left: "0px",
        top: "0px",
        right: "0px",
        bottom: "0px",
      });
      expectInlineStyles(screen.getByTestId("browser-webview-host"), {
        left: "0px",
        top: "48px",
        right: "0px",
        bottom: "0px",
      });
      await waitFor(() => {
        expect(commands).toContainEqual({
          cmd: "create_or_update_browser_webview",
          args: {
            url: "https://example.com/article",
            bounds: { x: 0, y: 66, width: 1400, height: 852 },
          },
        });
      });
      await waitFor(() => {
        expect(geometryEvents[geometryEvents.length - 1]?.detail.layoutDiagnostics.hostLogical).toEqual({
          x: 0,
          y: 66,
          width: 1400,
          height: 852,
        });
      });
    } finally {
      window.removeEventListener(APP_EVENTS.browserDebugGeometry, handleGeometryEvent);
    }
  });

  it("falls back to content-pane geometry when the main-stage portal target is missing", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewWithoutPortalRootHarness />, {
      wrapper: createWrapper(),
    });

    const stage = screen.getByTestId("browser-overlay-stage-shell");
    expectInlineStyles(stage, {
      left: "0px",
      top: "0px",
      right: "0px",
      bottom: "0px",
    });
    expect(stage).toHaveClass("rounded-none");
    expect(screen.getByTestId("browser-overlay-top-rail")).toHaveAttribute("data-tauri-drag-region");

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "create_or_update_browser_webview",
        args: {
          url: "https://example.com/article",
          bounds: { x: 0, y: 48, width: 1400, height: 852 },
        },
      });
    });
  });

  it("keeps the fullscreen surface full bleed at narrow widths", async () => {
    setWindowSize(500, 900);
    mockRootRect({ left: 0, top: 0, width: 500, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const stage = screen.getByTestId("browser-overlay-stage-shell");
    const chrome = screen.getByTestId("browser-overlay-chrome");
    const externalButton = screen.getByRole("button", {
      name: /open in external browser/i,
    });
    const closeButton = within(chrome).getByRole("button", {
      name: "Close Web Preview",
    });

    expectInlineStyles(stage, {
      left: "0px",
      right: "0px",
      top: "0px",
      bottom: "0px",
    });
    expect(stage).toHaveClass("rounded-none");
    expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
    expect(closeButton).toBeInTheDocument();
    expect(closeButton.closest("[data-overlay-shell='action']")).toHaveClass("size-8", "touch:size-11");
    expect(externalButton).toBeInTheDocument();
  });

  it("does not render the diagnostics strip at narrow widths", async () => {
    setWindowSize(500, 900);
    mockRootRect({ left: 0, top: 0, width: 500, height: 900 });
    usePreferencesStore.setState({
      prefs: { debug_browser_hud: "true" },
      loaded: true,
    });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const stage = screen.getByTestId("browser-overlay-stage-shell");

    await waitFor(() => {
      expect(screen.queryByTestId("browser-overlay-diagnostics")).not.toBeInTheDocument();
    });
    expect(stage).toHaveStyle({ top: "0px" });
    expect(screen.getByTestId("browser-overlay-top-rail")).toBeInTheDocument();
  });

  it("renders browser overlay tooltips above the chrome layer", async () => {
    setWindowSize(500, 900);
    mockRootRect({ left: 0, top: 0, width: 500, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await userEvent.setup().hover(screen.getByRole("button", { name: "Close Web Preview" }));

    expect(await screen.findByText("Close Web Preview")).toHaveClass("z-[80]");
  });

  it("hides the debug hud when the saved preference is false", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    usePreferencesStore.setState({
      prefs: { debug_browser_hud: "false" },
      loaded: true,
    });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.queryByTestId("browser-overlay-diagnostics")).not.toBeInTheDocument();
    });
  });

  it("shows a browser-mode fallback panel instead of a blank surface when no Tauri runtime is available", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 1,
        };
      }
      if (cmd === "set_browser_webview_bounds" || cmd === "close_browser_webview") {
        return null;
      }
      return null;
    });
    window.__DEV_BROWSER_MOCKS__ = true;

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    expect(await screen.findByText("Web Preview isn't available in this environment.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The embedded preview requires the desktop app. You can still open the original page in your external browser.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open in external browser" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open original page in external browser" })).toBeEnabled();
  });

  it.each(["success", "redirect", "failure"] as const)("recreates the navigated page: %s", async (outcome) => {
    const original = "https://example.com/article";
    const navigated = "https://example.org/navigated";
    const redirected = "https://example.org/redirected";
    const recovery = createDeferred<unknown>();
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.getState().openBrowser(original);
    const readyState = {
      url: original,
      can_go_back: false,
      can_go_forward: false,
      is_loading: false,
      load_generation: 1,
    };
    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        if (args.url === navigated) {
          if (outcome === "failure") {
            throw { type: "UserVisible", message: "Unable to recreate the navigated page" };
          }
          return outcome === "redirect"
            ? recovery.promise
            : { ...readyState, url: navigated, can_go_back: true, load_generation: 2 };
        }
        return readyState;
      }
      if (cmd === "reload_browser_webview") {
        throw { type: "UserVisible", kind: "browser_webview_not_open", message: "Preview closed" };
      }
      return null;
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(commands.some(({ cmd }) => cmd === "create_or_update_browser_webview")).toBe(true);
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    });

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({ payload: { ...readyState, url: navigated } });
    });

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Reload page" }));

    if (outcome === "redirect") {
      await waitFor(() => {
        expect(
          commands.filter(({ cmd }) => cmd === "create_or_update_browser_webview").map(({ args }) => args.url),
        ).toEqual([original, navigated]);
      });

      mockRootRect({ left: 0, top: 0, width: 1200, height: 800 });
      await act(async () => {
        flushTestResizeObservers();
        registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
          payload: { ...readyState, url: redirected, can_go_forward: true, load_generation: 3 },
        });
      });
      expect(commands.filter(({ cmd }) => cmd === "focus_browser_webview")).toHaveLength(1);
      expect(commands.filter(({ cmd }) => cmd === "set_browser_webview_bounds")).toHaveLength(0);

      await act(async () => {
        recovery.resolve({ ...readyState, url: navigated, can_go_back: true, load_generation: 2 });
      });
      mockRootRect({ left: 0, top: 0, width: 1100, height: 750 });
      await act(async () => {
        flushTestResizeObservers();
      });

      expect(commands.filter(({ cmd }) => cmd === "focus_browser_webview")).toHaveLength(2);
      expect(commands.filter(({ cmd }) => cmd === "set_browser_webview_bounds").map(({ args }) => args.bounds)).toEqual(
        [expect.objectContaining({ width: 1200 }), expect.objectContaining({ width: 1100 })],
      );
      expect(useUiStore.getState().browserNavigationState).toEqual({ canGoBack: false, canGoForward: true });
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
      return;
    }

    if (outcome === "success") {
      await waitFor(() => expect(useUiStore.getState().browserNavigationState?.canGoBack).toBe(true));
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
      expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
      expect(useUiStore.getState().browserUrl).toBe(original);
      return;
    }

    const issue = within(await screen.findByTestId("browser-surface-state"));
    expect(issue.getByRole("button", { name: "Retry Web Preview" })).toBeEnabled();
    expect(useUiStore.getState().browserUrl).toBe(original);
    expect(
      commands.filter(({ cmd }) => cmd === "create_or_update_browser_webview").map(({ args }) => args.url),
    ).toEqual([original, navigated]);
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    expect(screen.queryByText("Unable to recreate the navigated page")).not.toBeInTheDocument();

    await user.click(issue.getByRole("button", { name: "Open original page in external browser" }));
    expect(commands.filter(({ cmd }) => cmd === "open_in_browser")).toEqual([
      { cmd: "open_in_browser", args: { url: original, background: false } },
    ]);
  });

  it.each(["same-url", "redirected", "new-url"] as const)(
    "creates the new preview and becomes ready without a native state event: %s",
    async (previousPage) => {
      const original = "https://example.com/article";
      const navigated = previousPage === "redirected" ? "https://example.org/redirected" : original;
      const currentUrl = previousPage === "new-url" ? "https://example.com/next-article" : original;
      const oldRecovery = createDeferred<unknown>();
      const currentCreate = createDeferred<unknown>();
      const ready = {
        url: original,
        can_go_back: true,
        can_go_forward: false,
        is_loading: false,
        load_generation: 3,
      };
      const createdUrls: unknown[] = [];
      const focusRequests = vi.fn();
      setupTauriMocks((cmd, args) => {
        if (cmd === "focus_browser_webview") {
          focusRequests();
        }
        if (cmd === "reload_browser_webview") {
          throw { type: "UserVisible", kind: "browser_webview_not_open", message: "Preview missing" };
        }
        if (cmd === "create_or_update_browser_webview") {
          createdUrls.push(args.url);
          if (createdUrls.length === 2) return oldRecovery.promise;
          if (createdUrls.length === 3) return currentCreate.promise;
          return ready;
        }
        return null;
      });
      const store = useUiStore.getState();
      store.selectArticle("article-a");
      store.openBrowser(original);
      render(<BrowserViewHarness />, { wrapper: createWrapper() });

      await waitFor(() => {
        expect(createdUrls).toEqual([original]);
        expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
      });
      if (navigated !== original) {
        await act(async () => {
          registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged)?.({
            payload: { ...ready, url: navigated },
          });
        });
      }
      await userEvent.setup().click(screen.getByRole("button", { name: "Reload page" }));
      await waitFor(() => expect(createdUrls).toEqual([original, navigated]));

      await act(async () => {
        store.selectArticle("article-b");
        store.openBrowser(currentUrl);
      });
      expect(createdUrls).toEqual([original, navigated]);
      await act(async () => {
        if (previousPage === "redirected") {
          oldRecovery.resolve({ ...ready, url: navigated, can_go_back: false, load_generation: 4 });
        } else {
          oldRecovery.reject({ type: "UserVisible", message: "Old recovery failure" });
        }
      });
      expect(focusRequests).toHaveBeenCalledOnce();
      expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
      await waitFor(() => expect(createdUrls).toEqual([original, navigated, currentUrl]));
      expect(useUiStore.getState().browserNavigationState?.canGoBack).toBe(false);

      await act(async () => currentCreate.resolve({ ...ready, url: currentUrl }));
      expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
      expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
      expect(useUiStore.getState().browserNavigationState?.canGoBack).toBe(true);
      expect(useUiStore.getState().browserArticleId).toBe("article-b");
      expect(createdUrls).toEqual([original, navigated, currentUrl]);
      expect(focusRequests).toHaveBeenCalledTimes(2);
    },
  );

  it("starts the third same-URL preview without another resize when previous bounds were in flight", async () => {
    const original = "https://example.com/article";
    const oldRecovery = createDeferred<unknown>();
    const currentCreate = createDeferred<unknown>();
    const oldBounds = createDeferred<unknown>();
    const ready = {
      url: original,
      can_go_back: true,
      can_go_forward: false,
      is_loading: false,
      load_generation: 3,
    };
    const creates = vi.fn();
    const setBounds = vi.fn();
    setupTauriMocks((cmd, args) => {
      if (cmd === "reload_browser_webview") {
        throw { type: "UserVisible", kind: "browser_webview_not_open", message: "Preview missing" };
      }
      if (cmd === "create_or_update_browser_webview") {
        creates(args.url, args.bounds);
        if (creates.mock.calls.length === 2) return oldRecovery.promise;
        if (creates.mock.calls.length === 3) return currentCreate.promise;
        return ready;
      }
      if (cmd === "set_browser_webview_bounds") {
        setBounds(args.bounds);
        return oldBounds.promise;
      }
      return null;
    });

    const store = useUiStore.getState();
    store.selectArticle("article-a");
    store.openBrowser(original);
    render(<BrowserViewHarness />, { wrapper: createWrapper() });
    await waitFor(() => expect(creates).toHaveBeenCalledTimes(1));

    await userEvent.setup().click(screen.getByRole("button", { name: "Reload page" }));
    await waitFor(() => expect(creates).toHaveBeenCalledTimes(2));
    await act(async () => {
      store.selectArticle("article-b");
      store.openBrowser(original);
    });
    await act(async () => {
      mockRootRect({ left: 0, top: 0, width: 1300, height: 820 });
      fireEvent(window, new Event("resize"));
    });
    await act(async () => {
      oldRecovery.resolve(ready);
      currentCreate.resolve(ready);
    });
    await waitFor(() => expect(setBounds).toHaveBeenCalled());

    const createCountBeforeThird = creates.mock.calls.length;
    await act(async () => {
      mockRootRect({ left: 0, top: 0, width: 1110, height: 780 });
      store.selectArticle("article-c");
      store.openBrowser(original);
      oldBounds.reject({ type: "UserVisible", kind: "browser_webview_not_open", message: "Old bounds missing" });
    });
    await waitFor(() => expect(creates).toHaveBeenCalledTimes(createCountBeforeThird + 1));
    expect(creates.mock.lastCall?.[0]).toBe(original);
    expect(creates.mock.lastCall?.[1]).not.toEqual(setBounds.mock.lastCall?.[0]);
    expect(screen.queryByTestId("browser-loading-state")).not.toBeInTheDocument();
    expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();
    expect(useUiStore.getState().browserArticleId).toBe("article-c");
  });

  it("opens only the original requested page when the user chooses failure recovery", async () => {
    const original = "https://example.com/article";
    const notOriginal = "https://example.org/redirected";
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.getState().openBrowser(original);

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.fallback)).toBe(true);
    });

    await act(async () => {
      const stateListener = registeredHandlers.get(BROWSER_WINDOW_EVENTS.stateChanged);
      const readyState = {
        url: original,
        can_go_back: false,
        can_go_forward: false,
        is_loading: false,
        load_generation: 1,
      };
      stateListener?.({ payload: readyState });
      stateListener?.({ payload: { ...readyState, url: notOriginal } });
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: { url: notOriginal, opened_external: false, error_message: null },
      });
    });

    expect(screen.queryByTestId("browser-surface-state")).not.toBeInTheDocument();

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: { url: original, opened_external: false, error_message: null },
      });
    });

    const issue = within(await screen.findByTestId("browser-surface-state"));
    expect(issue.queryByRole("button", { name: "Retry Web Preview" })).not.toBeInTheDocument();
    expect(commands.filter(({ cmd }) => cmd === "open_in_browser")).toHaveLength(0);

    await userEvent.setup().click(issue.getByRole("button", { name: "Open original page in external browser" }));

    expect(commands.filter(({ cmd }) => cmd === "open_in_browser")).toEqual([
      { cmd: "open_in_browser", args: { url: original, background: false } },
    ]);
  });

  it("does not pass a credential-bearing recovery URL to the external browser command", async () => {
    const original = "https://demo:demo@example.com/article";
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.getState().openBrowser(original);

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.fallback)).toBe(true);
    });

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: { url: original, opened_external: false, error_message: null },
      });
    });

    const issue = within(await screen.findByTestId("browser-surface-state"));
    await userEvent.setup().click(issue.getByRole("button", { name: "Open original page in external browser" }));

    expect(commands.some(({ cmd }) => cmd === "open_in_browser")).toBe(false);
    expect(useUiStore.getState().toastMessage?.severity).toBe("error");
  });

  it("hides technical browser failure details unless debug hud is enabled", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    usePreferencesStore.setState({
      prefs: { debug_browser_hud: "false" },
      loaded: true,
    });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.fallback)).toBe(true);
    });

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: {
          url: "https://example.com/article",
          opened_external: false,
          error_message: "Timed out waiting for the embedded browser to load.",
        },
      });
    });

    expect(await screen.findByText("Web Preview couldn't display this page.")).toBeInTheDocument();
    expect(screen.queryByText("Technical detail")).not.toBeInTheDocument();
    expect(screen.queryByText("Timed out waiting for the embedded browser to load.")).not.toBeInTheDocument();
  });

  it("shows technical browser failure details when debug hud is enabled", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    usePreferencesStore.setState({
      prefs: { debug_browser_hud: "true" },
      loaded: true,
    });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.fallback)).toBe(true);
    });

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.fallback)?.({
        payload: {
          url: "https://example.com/article",
          opened_external: false,
          error_message: "Timed out waiting for the embedded browser to load.",
        },
      });
    });

    expect(await screen.findByText("Technical detail")).toBeInTheDocument();
    expect(screen.getByText("Timed out waiting for the embedded browser to load.")).toBeInTheDocument();
  });

  it("does not close when clicking the overlay lane outside the close button", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    const chrome = screen.getByTestId("browser-overlay-chrome");
    fireEvent.click(chrome);

    expect(useUiStore.getState().contentMode).toBe("browser");
    expect(useUiStore.getState().browserUrl).toBe("https://example.com/article");
  });

  it("sends updated fullscreen browser bounds when the host resizes", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "create_or_update_browser_webview",
        args: {
          url: "https://example.com/article",
          bounds: { x: 0, y: 48, width: 1400, height: 852 },
        },
      });
    });

    commands = [];
    setWindowSize(1200, 800);
    mockRootRect({ left: 0, top: 0, width: 1200, height: 800 });

    await act(async () => {
      flushTestResizeObservers();
    });

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "set_browser_webview_bounds",
        args: {
          bounds: { x: 0, y: 48, width: 1200, height: 752 },
        },
      });
    });
  });

  it("returns to reader mode when the native browser webview disappears during a resize sync", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    setupTauriMocks((cmd, args) => {
      commands.push({ cmd, args });
      if (cmd === "create_or_update_browser_webview") {
        return {
          url: args.url,
          can_go_back: false,
          can_go_forward: false,
          is_loading: false,
          load_generation: 1,
        };
      }
      if (cmd === "set_browser_webview_bounds") {
        throw {
          type: "UserVisible",
          message: "Embedded browser webview is not open",
        };
      }
      if (cmd === "close_browser_webview") {
        return null;
      }
      return null;
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(commands).toContainEqual({
        cmd: "create_or_update_browser_webview",
        args: {
          url: "https://example.com/article",
          bounds: { x: 0, y: 48, width: 1400, height: 852 },
        },
      });
    });

    commands = [];
    setWindowSize(1200, 800);
    mockRootRect({ left: 0, top: 0, width: 1200, height: 800 });

    await act(async () => {
      flushTestResizeObservers();
    });

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
      expect(screen.queryByTestId("browser-overlay-shell")).not.toBeInTheDocument();
    });
  });

  it("closes browser mode when the embedded browser webview closes natively", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.closed)).toBe(true);
    });

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.closed)?.({ payload: null });
    });

    await waitFor(() => {
      expect(useUiStore.getState().contentMode).toBe("reader");
      expect(useUiStore.getState().browserUrl).toBeNull();
    });
  });

  it("routes native browser close events through the shared overlay close handler", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    const onCloseOverlay = vi.fn();

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    render(<BrowserViewHarness controllerParams={{ onCloseOverlay }} />, {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(registeredHandlers.has(BROWSER_WINDOW_EVENTS.closed)).toBe(true);
    });

    await act(async () => {
      registeredHandlers.get(BROWSER_WINDOW_EVENTS.closed)?.({ payload: null });
    });

    await waitFor(() => {
      expect(onCloseOverlay).toHaveBeenCalledTimes(1);
    });
  });

  it("closes the browser webview once on unmount", async () => {
    mockRootRect({ left: 0, top: 0, width: 1400, height: 900 });
    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });

    const view = render(<BrowserViewHarness />, { wrapper: createWrapper() });

    view.unmount();

    await waitFor(() => {
      expect(commands.filter(({ cmd }) => cmd === "close_browser_webview")).toHaveLength(1);
    });
  });
});
