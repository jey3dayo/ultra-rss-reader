import { listen } from "@tauri-apps/api/event";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { stubNavigatorPlatform } from "@tests/helpers/navigator-platform";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { setTauriRuntimePresent } from "@tests/helpers/tauri-runtime";
import { flushTestResizeObservers } from "@tests/setup";
import { type ReactNode, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AppShell } from "@/components/app-shell";
import {
  getFocusDebugHudActiveElementDescription,
  resolveFocusDebugHudPortalTarget,
} from "@/components/app-shell/focus-debug-hud-dom";
import {
  preloadSettingsModalModuleForDev,
  resetSettingsModalPreloadSession,
} from "@/components/app-shell/settings-modal-preload";
import { shouldStartDesktopTitlebarDrag } from "@/components/app-shell/titlebar-drag";
import { createAddedFeedToast } from "@/components/reader/hooks/feed-dialogs/added-feed-toast";
import { APP_EVENTS } from "@/constants/events";
import { TOAST_AUTO_DISMISS_TIMEOUT_MS, TOAST_EXIT_DURATION_MS } from "@/constants/ui-runtime";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/design-system";
import { setBrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import i18n from "@/lib/i18n";
import { TAURI_EVENT_LISTENER_FAILURE_EVENT } from "@/lib/runtime/tauri-event-listeners";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const SETTINGS_MODAL_PRELOAD_FAILURE_TOAST = "設定画面の読み込みに失敗しました。アプリの再読み込みを試してください。";

const settingsModalState = vi.hoisted(() => ({ shouldThrow: false }));
const commandPaletteState = vi.hoisted(() => ({ shouldThrow: false }));
const { appLayoutRender, startDraggingMock } = vi.hoisted(() => ({
  appLayoutRender: vi.fn(),
  startDraggingMock: vi.fn(() => Promise.resolve()),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    startDragging: startDraggingMock,
  }),
}));

vi.mock("@/hooks/use-app-icon-theme", () => ({ useAppIconTheme: vi.fn() }));
vi.mock("@/hooks/use-badge", () => ({ useBadge: vi.fn() }));
vi.mock("@/hooks/use-breakpoint", () => ({ useBreakpoint: vi.fn() }));
vi.mock("@/hooks/use-keyboard", () => ({ useKeyboard: vi.fn() }));
vi.mock("@/hooks/use-menu-events", () => ({ useMenuEvents: vi.fn() }));
vi.mock("@/hooks/use-updater", () => ({ useUpdater: vi.fn() }));
vi.mock("@/hooks/use-window-always-on-top", () => ({
  useWindowAlwaysOnTop: vi.fn(),
}));

vi.mock("@/components/app-layout", () => ({
  AppLayout: () => {
    appLayoutRender();
    return <div>App Layout</div>;
  },
}));

vi.mock("@/components/app-confirm-dialog", () => ({
  AppConfirmDialog: () => null,
}));

vi.mock("@/components/settings/settings-modal", () => ({
  SettingsModal: ({ notifications }: { notifications?: ReactNode }) => {
    if (settingsModalState.shouldThrow) {
      throw new Error("settings modal render failed");
    }

    return (
      <div>
        Settings Modal
        {notifications}
      </div>
    );
  },
}));

vi.mock("@/components/reader/command-palette", () => ({
  CommandPalette: () => {
    if (commandPaletteState.shouldThrow) {
      throw new Error("command palette render failed");
    }

    return <div>Command Palette</div>;
  },
}));

function enableDebugHud() {
  usePreferencesStore.setState((state) => ({
    ...state,
    prefs: { ...state.prefs, debug_browser_hud: "true" },
  }));
}

function renderAppShellWithDebugHud() {
  enableDebugHud();
  return render(<AppShell />, { wrapper: createWrapper() });
}

function setDebugHudUiState(overrides: Partial<ReturnType<typeof useUiStore.getInitialState>> = {}) {
  useUiStore.setState({
    ...useUiStore.getInitialState(),
    focusedPane: "list",
    contentMode: "reader",
    selectedArticleId: "art-1",
    ...overrides,
  });
}

function preloadSettingsModalModuleForTest(loadModule: () => Promise<unknown>) {
  preloadSettingsModalModuleForDev(loadModule, {
    onInitialFailure: (error) => {
      console.error("Failed to preload settings modal.", error);
      useUiStore.getState().showToast(SETTINGS_MODAL_PRELOAD_FAILURE_TOAST);
    },
    onRetryFailure: (error) => {
      console.error("Failed to retry settings modal preload.", error);
    },
  });
}

describe("AppShell", () => {
  beforeEach(() => {
    vi.mocked(listen).mockClear();
    settingsModalState.shouldThrow = false;
    commandPaletteState.shouldThrow = false;
    useUiStore.setState(useUiStore.getInitialState());
    usePlatformStore.setState(usePlatformStore.getInitialState());
    usePreferencesStore.setState({
      prefs: {},
      loaded: true,
    });
    startDraggingMock.mockClear();
    resetSettingsModalPreloadSession();
    setupTauriMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps the main layout mounted when the store opens subscriptions workspace", () => {
    useUiStore.setState({ subscriptionsWorkspace: { kind: "index", accountId: null } });

    const { container } = render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByText("App Layout")).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass("bg-background", "text-foreground");
  });

  it("does not mount the settings modal until it is opened", () => {
    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.queryByText("Settings Modal")).not.toBeInTheDocument();
  });

  it("shares the startup platform info command across React StrictMode double mount", async () => {
    const recorder = createTauriMockCallRecorder();
    setupTauriMocks(recorder.handler);

    render(
      <StrictMode>
        <AppShell />
      </StrictMode>,
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(usePlatformStore.getState().loaded).toBe(true);
    });

    expect(recorder.calls.filter((call) => call.cmd === "get_platform_info")).toHaveLength(1);
  });

  it("keeps settings modal recovery separate from telemetry when the modal fails to render", async () => {
    settingsModalState.shouldThrow = true;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    useUiStore.setState({ settingsOpen: true });

    try {
      render(<AppShell />, { wrapper: createWrapper() });

      expect(screen.getByText("App Layout")).toBeInTheDocument();
      await waitFor(() => {
        expect(useUiStore.getState().settingsOpen).toBe(false);
      });
      expect(useUiStore.getState().toastMessage).toBeNull();
      expect(consoleError).toHaveBeenCalledWith("Failed to render settings modal.", expect.any(Error));
    } finally {
      consoleError.mockRestore();
    }
  });

  it("keeps lazy chunk telemetry separate from user recovery side effects", async () => {
    commandPaletteState.shouldThrow = true;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    useUiStore.setState({ commandPaletteOpen: true });

    try {
      render(<AppShell />, { wrapper: createWrapper() });

      expect(screen.getByText("App Layout")).toBeInTheDocument();
      await waitFor(() => {
        expect(useUiStore.getState().toastMessage).toEqual({
          message: "画面の読み込みに失敗しました。アプリの再読み込みを試してください。",
          severity: "error",
        });
      });
      expect(useUiStore.getState().commandPaletteOpen).toBe(true);
      expect(consoleError).toHaveBeenCalledWith("Failed to render lazy app shell surface.", expect.any(Error));
    } finally {
      consoleError.mockRestore();
    }
  });

  it("reports repeated lazy boundary failures across separate app shell surfaces", async () => {
    commandPaletteState.shouldThrow = true;
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      useUiStore.setState({ commandPaletteOpen: true });
      const { rerender } = render(<AppShell />, { wrapper: createWrapper() });

      await waitFor(() => {
        expect(consoleError).toHaveBeenCalledWith("Failed to render lazy app shell surface.", expect.any(Error));
      });
      const firstFailureReportCount = consoleError.mock.calls.length;

      useUiStore.setState({ commandPaletteOpen: false });
      rerender(<AppShell />);
      useUiStore.setState({ commandPaletteOpen: true });
      rerender(<AppShell />);

      await waitFor(() => {
        expect(consoleError.mock.calls.length).toBeGreaterThan(firstFailureReportCount);
      });
      expect(consoleError).toHaveBeenCalledWith("Failed to render lazy app shell surface.", expect.any(Error));
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "画面の読み込みに失敗しました。アプリの再読み込みを試してください。",
        severity: "error",
      });
    } finally {
      consoleError.mockRestore();
    }
  });

  it("surfaces Tauri event listener attach failures as a toast", async () => {
    render(<AppShell />, { wrapper: createWrapper() });

    window.dispatchEvent(new CustomEvent(TAURI_EVENT_LISTENER_FAILURE_EVENT));

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "デスクトップ連携の一部を開始できませんでした。",
        severity: "error",
      });
    });
  });

  it("surfaces settings modal preload rejection and retries only once", async () => {
    vi.stubEnv("DEV", true);
    vi.useFakeTimers();
    try {
      const error = new Error("settings modal preload failed");
      const retryError = new Error("settings modal preload retry failed");
      const loadModule = vi.fn().mockRejectedValueOnce(error).mockRejectedValueOnce(retryError);
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

      preloadSettingsModalModuleForTest(loadModule);
      preloadSettingsModalModuleForTest(loadModule);
      await Promise.resolve();
      await Promise.resolve();

      expect(loadModule).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith("Failed to preload settings modal.", error);
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "設定画面の読み込みに失敗しました。アプリの再読み込みを試してください。",
      });

      await vi.advanceTimersByTimeAsync(250);

      expect(loadModule).toHaveBeenCalledTimes(2);
      expect(consoleError).toHaveBeenCalledWith("Failed to retry settings modal preload.", retryError);
      preloadSettingsModalModuleForTest(loadModule);
      expect(loadModule).toHaveBeenCalledTimes(2);
      consoleError.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks settings modal preload retry success as terminal for the current generation", async () => {
    vi.stubEnv("DEV", true);
    vi.useFakeTimers();
    try {
      const error = new Error("settings modal preload failed");
      const loadModule = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ SettingsModal: () => null });
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

      preloadSettingsModalModuleForTest(loadModule);
      await Promise.resolve();
      await Promise.resolve();

      expect(loadModule).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith("Failed to preload settings modal.", error);

      await vi.advanceTimersByTimeAsync(250);

      expect(loadModule).toHaveBeenCalledTimes(2);
      preloadSettingsModalModuleForTest(loadModule);
      expect(loadModule).toHaveBeenCalledTimes(2);
      expect(consoleError).not.toHaveBeenCalledWith("Failed to retry settings modal preload.", expect.any(Error));
      consoleError.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels stale settings modal preload retries after the preload generation resets", async () => {
    vi.stubEnv("DEV", true);
    vi.useFakeTimers();
    try {
      const error = new Error("settings modal preload failed");
      const loadModule = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ SettingsModal: () => null });
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

      preloadSettingsModalModuleForTest(loadModule);
      await Promise.resolve();
      await Promise.resolve();
      resetSettingsModalPreloadSession();
      await vi.advanceTimersByTimeAsync(250);

      expect(loadModule).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith("Failed to preload settings modal.", error);
      consoleError.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels stale settings modal preload retries when the app shell unmounts", async () => {
    vi.stubEnv("DEV", true);
    vi.useFakeTimers();
    try {
      const error = new Error("settings modal preload failed");
      const loadModule = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ SettingsModal: () => null });
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { unmount } = render(<AppShell />, { wrapper: createWrapper() });

      preloadSettingsModalModuleForTest(loadModule);
      await Promise.resolve();
      await Promise.resolve();
      unmount();
      await vi.advanceTimersByTimeAsync(250);

      expect(loadModule).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith("Failed to preload settings modal.", error);
      consoleError.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels stale settings modal preload retries when the settings session closes", async () => {
    vi.stubEnv("DEV", true);
    vi.useFakeTimers();
    try {
      const error = new Error("settings modal preload failed");
      const loadModule = vi
        .fn()
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ SettingsModal: () => null });
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
      useUiStore.setState({ settingsOpen: true });
      const { rerender } = render(<AppShell />, { wrapper: createWrapper() });

      preloadSettingsModalModuleForTest(loadModule);
      await Promise.resolve();
      await Promise.resolve();
      useUiStore.setState({ settingsOpen: false });
      rerender(<AppShell />);
      await vi.advanceTimersByTimeAsync(250);

      expect(loadModule).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith("Failed to preload settings modal.", error);
      consoleError.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("mounts the browser overlay root as a shell child that spans the entire app shell", () => {
    const { container } = render(<AppShell />, { wrapper: createWrapper() });

    const overlayRoot = container.querySelector<HTMLElement>("[data-browser-overlay-root]");
    const appLayout = screen.getByText("App Layout");

    expect(overlayRoot).toBeInTheDocument();
    expect(overlayRoot).toHaveClass("absolute");
    expect(overlayRoot).toHaveClass("inset-0");
    expect(overlayRoot).toHaveClass("z-40");
    expect(appLayout).not.toContainElement(overlayRoot);
    expect(overlayRoot?.parentElement).toBe(container.firstElementChild);
    expect(overlayRoot?.compareDocumentPosition(appLayout)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("keeps the browser overlay root non-interactive so overlay children do not block the reader panes", () => {
    const { container, rerender } = render(<AppShell />, {
      wrapper: createWrapper(),
    });

    const overlayRoot = container.querySelector<HTMLElement>("[data-browser-overlay-root]");
    expect(overlayRoot).toHaveClass("pointer-events-none");
    expect(overlayRoot).not.toHaveClass("pointer-events-auto");

    useUiStore.setState({
      selectedArticleId: "art-1",
      contentMode: "browser",
      browserUrl: "https://example.com/article",
    });
    rerender(<AppShell />);

    expect(overlayRoot).toHaveClass("pointer-events-none");
    expect(overlayRoot).not.toHaveClass("pointer-events-auto");

    useUiStore.setState({
      browserCloseInFlight: true,
    });
    rerender(<AppShell />);

    expect(overlayRoot).toHaveClass("pointer-events-none");
    expect(overlayRoot).not.toHaveClass("pointer-events-auto");

    useUiStore.setState({
      browserCloseInFlight: false,
    });
    rerender(<AppShell />);

    expect(overlayRoot).toHaveClass("pointer-events-none");
    expect(overlayRoot).not.toHaveClass("pointer-events-auto");

    useUiStore.setState({
      contentMode: "reader",
      browserUrl: "https://example.com/stale",
    });
    rerender(<AppShell />);

    expect(overlayRoot).toHaveClass("pointer-events-none");
    expect(overlayRoot).not.toHaveClass("pointer-events-auto");
  });

  it("keeps a shell-owned desktop drag strip behind overlay chrome on macOS tauri", () => {
    const originalTauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__");

    try {
      setTauriRuntimePresent();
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

      const { container } = render(<AppShell />, { wrapper: createWrapper() });

      const overlayRoot = container.querySelector<HTMLElement>("[data-browser-overlay-root]");
      const dragStrip = screen.getByTestId("desktop-titlebar-drag-strip");
      expect(container.firstElementChild).toHaveClass("desktop-overlay-titlebar-shell");
      expect(container.firstElementChild).not.toHaveClass("desktop-overlay-titlebar");
      expect(overlayRoot).not.toHaveClass("desktop-titlebar-offset");
      expect(overlayRoot).toHaveClass("desktop-overlay-titlebar");
      expect(dragStrip).toHaveAttribute("data-tauri-drag-region");
      expect(dragStrip).toHaveClass("desktop-titlebar-drag-strip", "pointer-events-none", "z-[1]");
    } finally {
      if (originalTauriInternalsDescriptor) {
        Object.defineProperty(window, "__TAURI_INTERNALS__", originalTauriInternalsDescriptor);
      } else {
        delete window.__TAURI_INTERNALS__;
      }
    }
  });

  it("does not render the desktop titlebar drag strip outside macOS overlay runtime", () => {
    const originalTauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__");

    try {
      const { container, rerender } = render(<AppShell />, { wrapper: createWrapper() });

      expect(container.querySelector("[data-testid='desktop-titlebar-drag-strip']")).toBeNull();
      expect(container.firstElementChild).not.toHaveClass("desktop-overlay-titlebar-shell");

      setTauriRuntimePresent();
      usePlatformStore.setState({
        platform: {
          kind: "windows",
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

      rerender(<AppShell />);

      expect(container.querySelector("[data-testid='desktop-titlebar-drag-strip']")).toBeNull();
    } finally {
      if (originalTauriInternalsDescriptor) {
        Object.defineProperty(window, "__TAURI_INTERNALS__", originalTauriInternalsDescriptor);
      } else {
        delete window.__TAURI_INTERNALS__;
      }
    }
  });

  it("starts native window dragging from non-interactive macOS titlebar space", async () => {
    const originalTauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__");

    try {
      setTauriRuntimePresent();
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

      const { container } = render(<AppShell />, { wrapper: createWrapper() });
      const shellRoot = container.firstElementChild;
      if (!(shellRoot instanceof HTMLElement)) {
        throw new Error("Expected shell root");
      }

      const dragStrip = screen.getByTestId("desktop-titlebar-drag-strip");
      fireEvent.pointerDown(dragStrip, { button: 0, clientY: 12 });

      await waitFor(() => {
        expect(startDraggingMock).toHaveBeenCalledOnce();
      });
    } finally {
      if (originalTauriInternalsDescriptor) {
        Object.defineProperty(window, "__TAURI_INTERNALS__", originalTauriInternalsDescriptor);
      } else {
        delete window.__TAURI_INTERNALS__;
      }
    }
  });

  it("starts native window dragging from the browser overlay top rail", async () => {
    const originalTauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__");
    const browserOverlayRail = document.createElement("div");
    browserOverlayRail.dataset.tauriDragRegion = "";
    browserOverlayRail.dataset.testid = "browser-overlay-top-rail";

    try {
      setTauriRuntimePresent();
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

      render(<AppShell />, { wrapper: createWrapper() });
      document.body.append(browserOverlayRail);

      fireEvent.pointerDown(browserOverlayRail, { button: 0, clientY: 64 });

      await waitFor(() => {
        expect(startDraggingMock).toHaveBeenCalledOnce();
      });
    } finally {
      browserOverlayRail.remove();
      if (originalTauriInternalsDescriptor) {
        Object.defineProperty(window, "__TAURI_INTERNALS__", originalTauriInternalsDescriptor);
      } else {
        delete window.__TAURI_INTERNALS__;
      }
    }
  });

  it("does not start titlebar dragging from arbitrary top-edge app content", () => {
    const content = document.createElement("div");
    document.body.append(content);

    try {
      const event = new MouseEvent("pointerdown", {
        button: 0,
        clientY: 12,
        bubbles: true,
        composed: true,
      }) as PointerEvent;
      content.dispatchEvent(event);

      expect(shouldStartDesktopTitlebarDrag(event)).toBe(false);
    } finally {
      content.remove();
    }
  });

  it("does not start titlebar dragging from interactive titlebar controls", () => {
    const button = document.createElement("button");
    document.body.append(button);

    try {
      const event = new MouseEvent("pointerdown", {
        button: 0,
        clientY: 12,
        bubbles: true,
        composed: true,
      }) as PointerEvent;
      button.dispatchEvent(event);

      expect(shouldStartDesktopTitlebarDrag(event)).toBe(false);
    } finally {
      button.remove();
    }
  });

  it("does not attach OS file-drop listeners before the OPML import boundary is implemented", () => {
    render(<AppShell />, { wrapper: createWrapper() });

    const tauriEventNames = vi.mocked(listen).mock.calls.map(([eventName]) => eventName);
    expect(tauriEventNames).not.toContain("tauri://drag-enter");
    expect(tauriEventNames).not.toContain("tauri://drag-over");
    expect(tauriEventNames).not.toContain("tauri://drag-drop");
    expect(tauriEventNames).not.toContain("tauri://drag-leave");
  });

  it("surfaces native close blocks as a persistent toast", async () => {
    render(<AppShell />, { wrapper: createWrapper() });

    const closeBlockedCall = vi
      .mocked(listen)
      .mock.calls.find(([eventName]) => eventName === "main-window-close-blocked");
    const closeBlockedListener = closeBlockedCall?.[1];
    if (!closeBlockedListener) {
      throw new Error("Expected main window close blocked listener");
    }

    act(() => {
      closeBlockedListener({
        event: "main-window-close-blocked",
        id: 1,
        payload: undefined,
      });
    });

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "未保存または実行中の処理があるため、終了前に確認してください。",
        persistent: true,
      });
    });
  });

  it("surfaces native close blocks even when only a native update download is in flight", async () => {
    render(<AppShell />, { wrapper: createWrapper() });

    const closeBlockedListener = await waitFor(() => {
      const closeBlockedCall = vi
        .mocked(listen)
        .mock.calls.find(([eventName]) => eventName === "main-window-close-blocked");
      const listener = closeBlockedCall?.[1];
      if (!listener) {
        throw new Error("Expected main window close blocked listener");
      }

      return listener;
    });

    act(() => {
      closeBlockedListener({
        event: "main-window-close-blocked",
        id: 1,
        payload: undefined,
      });
    });

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage).toEqual({
        message: "未保存または実行中の処理があるため、終了前に確認してください。",
        persistent: true,
      });
    });
  });

  it("uses overlay titlebar helper classes on first render when tauri is available and mac platform info is still unknown", () => {
    const originalTauriInternalsDescriptor = Object.getOwnPropertyDescriptor(window, "__TAURI_INTERNALS__");
    const restorePlatform = stubNavigatorPlatform({ platform: "MacIntel" });

    try {
      setTauriRuntimePresent();
      usePlatformStore.setState({
        platform: {
          kind: "unknown",
          capabilities: {
            supports_reading_list: false,
            supports_background_browser_open: false,
            supports_runtime_window_icon_replacement: false,
            supports_native_browser_navigation: false,
            uses_dev_file_credentials: false,
          },
        },
        loaded: false,
        loadError: false,
        inFlightLoad: null,
      });

      const { container } = render(<AppShell />, { wrapper: createWrapper() });

      const overlayRoot = container.querySelector<HTMLElement>("[data-browser-overlay-root]");
      const dragStrip = screen.getByTestId("desktop-titlebar-drag-strip");
      expect(overlayRoot).not.toHaveClass("desktop-titlebar-offset");
      expect(overlayRoot).toHaveClass("desktop-overlay-titlebar");
      expect(dragStrip).toHaveAttribute("data-tauri-drag-region");
    } finally {
      restorePlatform();
      if (originalTauriInternalsDescriptor) {
        Object.defineProperty(window, "__TAURI_INTERNALS__", originalTauriInternalsDescriptor);
      } else {
        delete window.__TAURI_INTERNALS__;
      }
    }
  });

  it("keeps the pending update visible when ordinary notifications change", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    act(() => {
      useUpdaterPendingStore.setState({ pending: { status: "waiting", kind: "restart", version: "1", requestId: 1 } });
      useUiStore.getState().showToast("Other notification");
    });
    render(<AppShell />, { wrapper: createWrapper() });
    expect(screen.getByTestId("updater-pending")).toBeInTheDocument();
    act(() => useUiStore.getState().clearToast());
    expect(screen.getByTestId("updater-pending")).toBeInTheDocument();
    const close = screen.getByTestId("updater-pending").querySelector("button[aria-label]");
    if (!close) throw new Error("Missing pending close button");
    fireEvent.click(close);
    expect(useUpdaterPendingStore.getState().pending.status).toBe("idle");
  });

  it("announces pending update waiting and failure states to screen readers", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    act(() => {
      useUpdaterPendingStore.setState({ pending: { status: "waiting", kind: "restart", version: "1", requestId: 1 } });
    });
    render(<AppShell />, { wrapper: createWrapper() });
    const region = screen.getByTestId("updater-pending-live-region");
    expect(region.textContent).not.toBe("");
    act(() => {
      useUpdaterPendingStore.setState({
        pending: { status: "failed", kind: "restart", version: "1", reason: "boom", requestId: 2 },
      });
    });
    expect(screen.getByTestId("updater-pending-live-region").textContent).toBe(
      screen.getByTestId("updater-pending").querySelector("span")?.textContent,
    );
    act(() => {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    });
  });

  it("keeps the pending live region mounted across download attempts", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    act(() => {
      useUpdaterPendingStore.setState({
        pending: { status: "attempting", kind: "download", version: "1", requestId: 1 },
      });
    });
    try {
      render(<AppShell />, { wrapper: createWrapper() });
      const regionBefore = screen.getByTestId("updater-pending-live-region");
      expect(screen.queryByTestId("updater-pending")).toBeNull();
      act(() => {
        useUpdaterPendingStore.setState({
          pending: { status: "waiting", kind: "download", version: "1", requestId: 1 },
        });
      });
      const regionAfter = screen.getByTestId("updater-pending-live-region");
      expect(regionAfter).toBe(regionBefore);
      expect(regionAfter.textContent).toBe(screen.getByTestId("updater-pending").querySelector("span")?.textContent);
    } finally {
      act(() => {
        useUpdaterPendingStore.setState({ pending: { status: "idle" } });
      });
    }
  });

  it("copies the debug HUD contents when clicked", async () => {
    enableDebugHud();
    setDebugHudUiState();

    render(<AppShell />, { wrapper: createWrapper() });

    const copyButton = await screen.findByRole("button", {
      name: "Copy debug HUD",
    });
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBeTruthy();
    });

    const toastMessage = useUiStore.getState().toastMessage?.message;
    expect(toastMessage).toBeTruthy();
    if (!toastMessage) {
      throw new Error("Expected copy toast message to be set");
    }
    expect(screen.getAllByText(toastMessage).length).toBeGreaterThan(0);
    expect(screen.getByTestId("app-toast")).toHaveClass("motion-popup-surface");
    expect(screen.getByTestId("app-toast")).toHaveAttribute("data-open");
    expect(screen.getByTestId("app-toast")).toHaveAttribute("data-side", "top");
    expect(screen.getByRole("button", { name: "Close" })).toHaveClass("text-foreground-soft");
    expect(screen.getByRole("button", { name: "Close" })).not.toHaveClass("hover:bg-surface-1/72");
  });

  it.each([
    ["Clipboard unavailable", "runtime_unavailable", "Clipboard unavailable", undefined],
    ["Clipboard permission denied", "permission_denied", "Clipboard permission denied", undefined],
    ["Native buffer check failed", "invalid_text", "Invalid clipboard text", "invalid_clipboard_text"],
  ] as const)("reports debug HUD copy failures with clipboard category: %s", async (message, category, toast, kind) => {
    setupTauriMocks((cmd) => {
      if (cmd === "copy_to_clipboard") {
        throw { type: "UserVisible", message, ...(kind && { kind }) };
      }

      return undefined;
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    enableDebugHud();
    setDebugHudUiState();

    try {
      render(<AppShell />, { wrapper: createWrapper() });

      fireEvent.click(await screen.findByRole("button", { name: "Copy debug HUD" }));

      await waitFor(() => {
        expect(useUiStore.getState().toastMessage).toMatchObject({ message: toast, severity: "error" });
      });
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to copy focus debug HUD:",
        expect.objectContaining({
          category,
          message,
        }),
      );
      expect(await screen.findByText(new RegExp(`hud-copy error category=${category}`))).toBeInTheDocument();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("classifies oversized debug HUD copy payloads as invalid clipboard text before invoking Tauri", async () => {
    const copyCalls: string[] = [];
    setupTauriMocks((cmd) => {
      if (cmd === "copy_to_clipboard") {
        copyCalls.push(cmd);
      }

      return undefined;
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    enableDebugHud();
    setDebugHudUiState();

    try {
      render(<AppShell />, { wrapper: createWrapper() });
      window.dispatchEvent(
        new CustomEvent(APP_EVENTS.debugInputTrace, {
          detail: `12:00:00.000 ${"trace ".repeat(900)}`,
        }),
      );

      fireEvent.click(await screen.findByRole("button", { name: "Copy debug HUD" }));

      await waitFor(() => {
        expect(useUiStore.getState().toastMessage?.message).toBe("Invalid clipboard text");
      });
      expect(copyCalls).toHaveLength(0);
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to copy focus debug HUD:",
        expect.objectContaining({
          category: "invalid_text",
          message: "Invalid clipboard text",
        }),
      );
      expect(await screen.findByText(/hud-copy error category=invalid_text/)).toBeInTheDocument();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("redacts sensitive debug HUD targets before copying the payload", async () => {
    let copiedText: string | null = null;
    setupTauriMocks((cmd, args) => {
      if (cmd === "copy_to_clipboard" && "text" in args) {
        copiedText = args.text;
        return null;
      }

      return undefined;
    });
    enableDebugHud();
    setDebugHudUiState({
      selectedArticleId: "article-with-secret-target",
    });

    render(<AppShell />, { wrapper: createWrapper() });
    window.dispatchEvent(
      new CustomEvent(APP_EVENTS.debugInputTrace, {
        detail: "12:00:00.000 raw-key a target=input | label=Server URL",
      }),
    );

    fireEvent.click(await screen.findByRole("button", { name: "Copy debug HUD" }));

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBeTruthy();
    });
    expect(copiedText).toContain("input | sensitive=[redacted]");
    expect(copiedText).not.toContain("Server URL");
  });

  it("copies the debug HUD contents when activated from the keyboard", async () => {
    const user = userEvent.setup();

    enableDebugHud();
    setDebugHudUiState();

    render(<AppShell />, { wrapper: createWrapper() });

    const copyButton = await screen.findByRole("button", {
      name: "Copy debug HUD",
    });
    copyButton.focus();

    expect(copyButton).toHaveFocus();

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBeTruthy();
    });
  });

  it("shows feed-added actions without replacing the sync recovery card", async () => {
    const store = useUiStore.getState();
    const retrySync = vi.fn();
    store.selectAccount("acc-1");
    store.showToast({
      message: "Reconnect this account",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry sync", onClick: retrySync }],
    });
    store.showToast(
      createAddedFeedToast({
        accountId: "acc-1",
        feedId: "feed-new",
        folderWarning: null,
        t: i18n.getFixedT("en", "reader"),
      }),
    );
    render(<AppShell />, { wrapper: createWrapper() });

    const recovery = within(screen.getByTestId("app-toast"));
    expect(recovery.getByText("Reconnect this account")).toBeInTheDocument();
    fireEvent.click(recovery.getByRole("button", { name: "Retry sync" }));
    expect(retrySync).toHaveBeenCalledOnce();

    const followup = within(screen.getByTestId("feed-added-toast"));
    act(() => store.openAddFeedDialog());
    expect(followup.getByRole("button", { name: "Open" })).toBeDisabled();
    expect(followup.getByRole("button", { name: "Add another" })).toBeDisabled();
    act(() => store.closeAddFeedDialog());
    fireEvent.click(followup.getByRole("button", { name: "Open" }));
    expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "feed-new" });
    await waitFor(() => expect(screen.queryByTestId("feed-added-toast")).not.toBeInTheDocument());
    expect(recovery.getByText("Reconnect this account")).toBeInTheDocument();
  });

  it("keeps the previous OPML failure and the new feed actions when recovery returns", () => {
    const store = useUiStore.getState();
    store.selectAccount("acc-1");
    const recovery = { message: "Reconnect", variant: "sync-recovery", persistent: true } as const;
    store.showToast(recovery);
    store.showToast({ message: "Reveal failed", variant: "opml-export", persistent: true, severity: "error" });
    store.clearToast();
    store.showToast(
      createAddedFeedToast({
        accountId: "acc-1",
        feedId: "feed-new",
        folderWarning: null,
        t: i18n.getFixedT("en", "reader"),
      }),
    );
    store.showToast(recovery);
    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByTestId("opml-export-toast")).toHaveTextContent("Reveal failed");
    fireEvent.click(within(screen.getByTestId("feed-added-toast")).getByRole("button", { name: "Open" }));
    expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "feed-new" });
    expect(screen.getByTestId("opml-export-toast")).toHaveTextContent("Reveal failed");
    expect(screen.getByTestId("app-toast")).toHaveTextContent("Reconnect");
  });

  it("keeps recovery and feed-added actions in a shared keyboard-reachable browser rail", async () => {
    const store = useUiStore.getState();
    const retrySync = vi.fn();
    store.selectAccount("acc-1");
    store.showToast({
      message: "Reconnect this account",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry sync", onClick: retrySync }],
    });
    store.showToast(
      createAddedFeedToast({
        accountId: "acc-1",
        feedId: "feed-new",
        folderWarning: null,
        t: i18n.getFixedT("en", "reader"),
      }),
    );
    const followup = useUiStore.getState().operationToast;
    const user = userEvent.setup();
    render(<AppShell />, { wrapper: createWrapper() });

    try {
      const recoveryCard = screen.getByTestId("app-toast");
      const feedCard = screen.getByTestId("feed-added-toast");
      expect(recoveryCard).toHaveAttribute("data-side", "top");
      expect(feedCard).toHaveAttribute("data-side", "top");

      const browserUrl = "https://example.com/article";
      act(() => {
        setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 192 });
        useUiStore.setState({ browserUrl });
      });
      const pair = screen.getByTestId("browser-rail-toasts");
      expect(pair).toHaveClass("fixed", "top-1");
      expect(pair).toHaveStyle({ right: "116px" });
      expect(pair).toContainElement(recoveryCard);
      expect(pair).toContainElement(feedCard);
      expect(recoveryCard).toHaveAttribute("data-side", "bottom");
      expect(feedCard).toHaveAttribute("data-side", "bottom");
      expect(recoveryCard).not.toHaveClass("fixed");
      expect(feedCard).not.toHaveClass("fixed");

      vi.spyOn(pair, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, document.documentElement.clientHeight - 54, 510, 38),
      );
      const inset = () => document.documentElement.style.getPropertyValue("--browser-toast-inset");
      const resize = (maxWidthPx: number) => act(() => setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx }));
      resize(36);
      expect(pair).toHaveAttribute("data-docked");
      expect(inset()).toBe("54px");

      const retry = within(recoveryCard).getByRole("button", { name: "Retry sync" });
      retry.focus();
      await user.tab();
      expect(within(recoveryCard).getByRole("button", { name: "Close" })).toHaveFocus();
      await user.tab();
      expect(within(feedCard).getByRole("button", { name: "Add another" })).toHaveFocus();
      await user.tab();
      expect(within(feedCard).getByRole("button", { name: "Open" })).toHaveFocus();

      resize(968);
      expect(pair).not.toHaveAttribute("data-docked");
      expect(inset()).toBe("");
      resize(192);
      expect(pair).toHaveAttribute("data-docked");
      expect(within(feedCard).getByRole("button", { name: "Open" })).toHaveFocus();

      act(() => useUiStore.setState({ browserUrl: null }));
      expect(inset()).toBe("");
      expect(screen.queryByTestId("browser-rail-toasts")).not.toBeInTheDocument();
      expect(recoveryCard).toHaveAttribute("data-side", "top");
      expect(feedCard).toHaveAttribute("data-side", "top");
      expect(useUiStore.getState().operationToast).toBe(followup);
      act(() => useUiStore.setState({ browserUrl }));

      await user.click(within(feedCard).getByRole("button", { name: "Open" }));
      expect(useUiStore.getState().selection).toEqual({ type: "feed", feedId: "feed-new" });
      await waitFor(() => expect(screen.queryByTestId("feed-added-toast")).not.toBeInTheDocument());
      expect(within(recoveryCard).getByRole("button", { name: "Retry sync" })).toBeEnabled();
    } finally {
      act(() => setBrowserRailToastBounds(null));
    }
  });

  it("keeps browser-rail recovery actionable after the secondary notice's normal timeout", () => {
    vi.useFakeTimers();
    try {
      const store = useUiStore.getState();
      const retrySync = vi.fn();
      useUiStore.setState({ browserUrl: "https://example.com/article" });
      store.showToast({
        message: "Reconnect this account",
        persistent: true,
        variant: "sync-recovery",
        actions: [{ label: "Retry sync", onClick: retrySync }],
      });
      store.showToast({ message: "Feed added", variant: "feed-added" });
      render(<AppShell />, { wrapper: createWrapper() });

      const group = screen.getByTestId("browser-rail-toasts");
      expect(group).toHaveAttribute("data-docked");
      const bounds = vi.spyOn(group, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 510, 38));
      act(() => setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 308 }));
      expect(group).toHaveAttribute("data-docked");
      act(() => vi.advanceTimersByTime(TOAST_AUTO_DISMISS_TIMEOUT_MS));
      expect(screen.getByTestId("feed-added-toast")).toHaveAttribute("data-ending-style");
      act(() => vi.advanceTimersByTime(TOAST_EXIT_DURATION_MS));
      bounds.mockReturnValue(new DOMRect(0, 0, 240, 38));
      act(() => flushTestResizeObservers());
      expect(group).not.toHaveAttribute("data-docked");
      expect(document.documentElement.style.getPropertyValue("--browser-toast-inset")).toBe("");
      expect(screen.queryByTestId("feed-added-toast")).not.toBeInTheDocument();
      const recovery = screen.getByTestId("app-toast");
      expect(group).toContainElement(recovery);
      fireEvent.click(within(recovery).getByRole("button", { name: "Retry sync" }));
      expect(retrySync).toHaveBeenCalledOnce();
    } finally {
      act(() => setBrowserRailToastBounds(null));
      vi.useRealTimers();
    }
  });

  it("shows recovery alongside a stacked ordinary notice and keeps both actions reachable", () => {
    const store = useUiStore.getState();
    const retrySync = vi.fn();
    store.showToast({
      message: "Reconnect this account",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry sync", onClick: retrySync }],
    });
    store.showToast("Saved");
    store.showToast({ message: "Retry failed", severity: "error" });
    render(<AppShell />, { wrapper: createWrapper() });

    const recovery = screen.getByTestId("app-toast");
    const stack = screen.getByTestId("app-toast-stack");
    expect(recovery).toHaveTextContent("Reconnect this account");
    expect(stack).toHaveTextContent("Retry failed");
    expect(stack).toHaveAttribute("data-expanded", "false");

    const frontClose = within(stack).getByRole("button", { name: /close|閉じる/i });
    act(() => frontClose.focus());
    expect(stack).toHaveAttribute("data-expanded", "true");
    expect(within(stack).getByText("Saved")).toBeVisible();
    fireEvent.click(within(recovery).getByRole("button", { name: "Retry sync" }));
    expect(retrySync).toHaveBeenCalledOnce();
  });

  it("keeps a stacked ordinary notification usable in the docked browser rail", async () => {
    const user = userEvent.setup();
    const undoFirst = vi.fn();
    const store = useUiStore.getState();
    useUiStore.setState({ browserUrl: "https://example.com/article" });
    store.showToast({ message: "First notice", actions: [{ label: "Undo first", onClick: undoFirst }] });
    store.showToast({ message: "Second notice", actions: [{ label: "Undo second", onClick: vi.fn() }] });
    render(<AppShell />, { wrapper: createWrapper() });

    try {
      const group = screen.getByTestId("browser-rail-toasts");
      const stack = screen.getByTestId("app-toast-stack");
      expect(group).toContainElement(stack);
      expect(group).toHaveClass("fixed", "top-1");
      const bounds = vi.spyOn(group, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 510, 38));
      act(() => setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 308 }));
      expect(group).toHaveAttribute("data-docked");

      fireEvent.pointerEnter(stack);
      expect(stack).toHaveAttribute("data-expanded", "false");
      act(() =>
        within(stack)
          .getByRole("button", { name: /close|閉じる/i })
          .focus(),
      );
      expect(stack).toHaveAttribute("data-expanded", "true");
      bounds.mockReturnValue(new DOMRect(0, document.documentElement.clientHeight - 120, 240, 120));
      act(() => flushTestResizeObservers());
      expect(group).toHaveAttribute("data-docked");
      expect(document.documentElement.style.getPropertyValue("--browser-toast-inset")).toBe("120px");

      const olderUndo = screen.getByRole("button", { name: "Undo first" });
      expect(olderUndo).toBeVisible();
      await user.click(olderUndo);
      expect(undoFirst).toHaveBeenCalledOnce();
    } finally {
      act(() => setBrowserRailToastBounds(null));
    }
  });

  it("places the primary recovery toast before protected cards in the browser rail order", () => {
    const store = useUiStore.getState();
    useUiStore.setState({ browserUrl: "https://example.com/article" });
    store.showToast({
      message: "Recover rail",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry", onClick: vi.fn() }],
    });
    store.showToast({
      message: "Protected notice",
      persistent: true,
      actions: [{ label: "Run protected", onClick: vi.fn() }],
    });
    render(<AppShell />, { wrapper: createWrapper() });

    const group = screen.getByTestId("browser-rail-toasts");
    const primary = within(group).getByTestId("app-toast");
    const protectedCard = within(group).getByTestId("app-toast-protected-0");
    expect(primary).toHaveTextContent("Recover rail");
    expect(primary.compareDocumentPosition(protectedCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders multiple recovery and protected action notices alongside ordinary stack cards", () => {
    const store = useUiStore.getState();
    const recoveryA = {
      message: "Recover A",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry A", onClick: vi.fn() }],
    };
    const recoveryB = {
      message: "Recover B",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry B", onClick: vi.fn() }],
    };
    const protectedAction = {
      message: "Protected action",
      persistent: true,
      actions: [{ label: "Run protected", onClick: vi.fn() }],
    };
    const update = {
      message: "Downloading 10%",
      persistent: true,
      variant: "update" as const,
      progress: 10,
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    store.showToast(recoveryA);
    store.showToast(recoveryB);
    store.showToast(protectedAction);
    store.showToast(update);
    store.showToast("New ordinary");
    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByTestId("app-toast")).toHaveTextContent("Recover B");
    const protectedCards = screen.getAllByTestId(/^app-toast-protected-/);
    expect(protectedCards).toHaveLength(3);
    const protectedText = protectedCards.map((card) => card.textContent ?? "").join(" ");
    expect(protectedText).toContain("Recover A");
    expect(protectedText).toContain("Protected action");
    expect(protectedText).toContain("Downloading 10%");
    expect(screen.getByRole("button", { name: "Retry A" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Run protected" })).toBeVisible();
    const stack = screen.getByTestId("app-toast-stack");
    expect(stack).toHaveTextContent("New ordinary");
    expect(stack).toHaveClass("pointer-events-auto");
    const bottomStack = document.querySelector("[data-toast-bottom-stack]");
    expect(bottomStack).toHaveClass(
      "max-h-[calc(100dvh-2rem)]",
      "max-w-[calc(100vw-2rem)]",
      "overflow-y-auto",
      "overscroll-contain",
    );
    expect(bottomStack).toContainElement(stack);
    expect(bottomStack).toContainElement(protectedCards[0] ?? null);
    const protectedGroup = document.querySelector("[data-toast-protected-group]");
    expect(protectedGroup).toHaveClass("contents");
    expect(protectedGroup).not.toHaveClass("overflow-y-auto");
  });

  it("bounds the combined non-rail stack for protected notices, an operation followup, and an expanded ordinary stack", () => {
    const store = useUiStore.getState();
    store.selectAccount("acc-1");
    store.showToast({
      message: "Recover sync",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry", onClick: vi.fn() }],
    });
    store.showToast(
      createAddedFeedToast({
        accountId: "acc-1",
        feedId: "feed-new",
        folderWarning: null,
        t: i18n.getFixedT("en", "reader"),
      }),
    );
    for (let index = 1; index <= 6; index += 1) {
      store.showToast({
        message: `Protected ${index}`,
        persistent: true,
        actions: [{ label: `Protected ${index} action`, onClick: vi.fn() }],
      });
    }
    store.showToast("Ordinary older");
    store.showToast("Ordinary newest");
    render(<AppShell />, { wrapper: createWrapper() });

    const bottomStack = document.querySelector("[data-toast-bottom-stack]");
    expect(bottomStack).toHaveClass("max-h-[calc(100dvh-2rem)]", "overflow-y-auto", "overscroll-contain");
    const followup = screen.getByTestId("feed-added-toast");
    const protectedCards = screen.getAllByTestId(/^app-toast-protected-/);
    const stack = screen.getByTestId("app-toast-stack");
    expect(protectedCards.length).toBeGreaterThanOrEqual(6);
    expect(bottomStack).toContainElement(followup);
    for (const card of protectedCards) {
      expect(bottomStack).toContainElement(card);
    }
    expect(bottomStack).toContainElement(stack);
    expect(stack).toHaveAttribute("data-expanded", "false");

    const frontClose = within(stack).getByRole("button", { name: /close|閉じる/i });
    act(() => frontClose.focus());
    expect(stack).toHaveAttribute("data-expanded", "true");
    expect(stack).toHaveClass("toast-stack--expanded");
    expect(bottomStack).toContainElement(stack);
    expect(document.querySelector("[data-toast-protected-group]")).toHaveClass("contents");
  });

  it("bounds browser-open update primary and protected notices in the non-rail stack", () => {
    const restartUpdate = vi.fn();
    const retryRecovery = vi.fn();
    useUiStore.setState({
      browserUrl: "https://example.com/article",
      toastMessage: {
        message: "Update ready in browser",
        variant: "update",
        persistent: true,
        actions: [{ label: "Restart update", onClick: restartUpdate }],
      },
      toastStack: [
        {
          message: "Recover browser account",
          persistent: true,
          variant: "sync-recovery",
          actions: [{ label: "Retry recovery", onClick: retryRecovery }],
        },
        ...Array.from({ length: 5 }, (_, index) => ({
          message: `Protected ${index + 1}`,
          persistent: true,
          actions: [{ label: `Protected ${index + 1} action`, onClick: vi.fn() }],
        })),
      ],
    });
    render(<AppShell />, { wrapper: createWrapper() });

    const bottomStack = document.querySelector("[data-toast-bottom-stack]");
    expect(bottomStack).toHaveAttribute("data-toast-anchor", "bottom");
    expect(bottomStack).toHaveClass("max-h-[calc(100dvh-2rem)]", "overflow-y-auto", "overscroll-contain");
    expect(screen.queryByTestId("browser-rail-toasts")).not.toBeInTheDocument();
    const updateToast = screen.getByTestId("app-toast");
    const protectedCards = screen.getAllByTestId(/^app-toast-protected-/);
    expect(bottomStack).toContainElement(updateToast);
    for (const card of protectedCards) {
      expect(bottomStack).toContainElement(card);
    }
    expect(document.querySelector("[data-toast-protected-group]")).toHaveClass("contents");
    fireEvent.click(within(updateToast).getByRole("button", { name: "Restart update" }));
    expect(restartUpdate).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Retry recovery" }));
    expect(retryRecovery).toHaveBeenCalledOnce();
  });

  it("keeps browser-open operation followups in the bounded browser rail with update and recovery notices", () => {
    const openFeed = vi.fn();
    const revealExport = vi.fn();
    const retryRecovery = vi.fn();
    useUiStore.setState({
      browserUrl: "https://example.com/article",
      toastMessage: {
        message: "Update ready in browser",
        variant: "update",
        persistent: true,
        actions: [{ label: "Restart update", onClick: vi.fn() }],
      },
      operationToast: {
        message: "Feed added",
        variant: "feed-added",
        actions: [{ label: "Open feed", onClick: openFeed }],
      },
      companionToast: {
        message: "Export ready",
        variant: "opml-export",
        actions: [{ label: "Reveal export", onClick: revealExport }],
      },
      toastStack: [
        {
          message: "Recover browser account",
          persistent: true,
          variant: "sync-recovery",
          actions: [{ label: "Retry recovery", onClick: retryRecovery }],
        },
        {
          message: "Protected browser notice",
          persistent: true,
          actions: [{ label: "Protected browser action", onClick: vi.fn() }],
        },
      ],
    });
    render(<AppShell />, { wrapper: createWrapper() });

    const rail = screen.getByTestId("browser-rail-toasts");
    expect(rail).toHaveAttribute("data-docked");
    expect(rail).toHaveClass(
      "fixed",
      "top-1",
      "data-docked:max-h-[calc(100dvh-2rem)]",
      "data-docked:overflow-y-auto",
      "data-docked:overscroll-contain",
    );
    expect(document.querySelector("[data-toast-bottom-stack]")).not.toBeInTheDocument();
    const updateToast = screen.getByTestId("app-toast");
    const followup = screen.getByTestId("feed-added-toast");
    const exportFollowup = screen.getByTestId("opml-export-toast");
    const recovery = screen.getByRole("button", { name: "Retry recovery" });
    expect(rail).toContainElement(updateToast);
    expect(rail).toContainElement(followup);
    expect(rail).toContainElement(exportFollowup);
    expect(rail).toContainElement(recovery);
    expect(updateToast.compareDocumentPosition(followup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(updateToast.compareDocumentPosition(exportFollowup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(updateToast.compareDocumentPosition(recovery) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(followup).getByRole("button", { name: "Open feed" }));
    expect(openFeed).toHaveBeenCalledOnce();
    fireEvent.click(within(exportFollowup).getByRole("button", { name: "Reveal export" }));
    expect(revealExport).toHaveBeenCalledOnce();
    fireEvent.click(recovery);
    expect(retryRecovery).toHaveBeenCalledOnce();
  });

  it("disables hover expansion for an ordinary stack grouped in the docked browser rail", () => {
    useUiStore.setState({
      browserUrl: "https://example.com/article",
      toastMessage: {
        message: "Update ready",
        variant: "update",
        persistent: true,
        actions: [{ label: "Restart", onClick: vi.fn() }],
      },
      operationToast: {
        message: "Feed added",
        variant: "feed-added",
        actions: [{ label: "Open feed", onClick: vi.fn() }],
      },
      toastStack: [
        { message: "Ordinary rail latest", actions: [{ label: "Act latest", onClick: vi.fn() }] },
        { message: "Ordinary rail older", actions: [{ label: "Act older", onClick: vi.fn() }] },
      ],
    });
    render(<AppShell />, { wrapper: createWrapper() });

    const rail = screen.getByTestId("browser-rail-toasts");
    const stack = screen.getByTestId("app-toast-stack");
    expect(rail).toContainElement(stack);
    expect(stack).toHaveAttribute("data-expanded", "false");
    fireEvent.pointerEnter(stack);
    expect(stack).toHaveAttribute("data-expanded", "false");

    const frontClose = within(stack).getByRole("button", { name: /close|閉じる/i });
    act(() => frontClose.focus());
    expect(stack).toHaveAttribute("data-expanded", "true");
    fireEvent.keyDown(stack, { key: "Escape" });
    expect(stack).toHaveAttribute("data-expanded", "false");
    fireEvent.click(within(stack).getByText("Ordinary rail latest"));
    expect(stack).toHaveAttribute("data-expanded", "true");
  });

  it("keeps pending updater controls inside the bounded browser rail group", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        browserUrl: "https://example.com/article",
        toastMessage: {
          message: "Update ready",
          variant: "update",
          persistent: true,
          actions: [{ label: "Restart update", onClick: vi.fn() }],
        },
        operationToast: {
          message: "Feed added",
          variant: "feed-added",
          actions: [{ label: "Open feed", onClick: vi.fn() }],
        },
        toastStack: [
          {
            message: "Protected browser notice",
            persistent: true,
            actions: [{ label: "Protected browser action", onClick: vi.fn() }],
          },
        ],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const rail = screen.getByTestId("browser-rail-toasts");
      const pending = screen.getByTestId("updater-pending");
      expect(rail).toContainElement(pending);
      expect(document.querySelector("[data-toast-bottom-stack]")).not.toBeInTheDocument();
      expect(within(pending).getByRole("button", { name: "Restart again" })).toBeVisible();
      expect(within(pending).getByRole("button", { name: "Later" })).toBeVisible();
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("keeps an ungrouped fixed browser-rail toast outside the bounded pending stack", async () => {
    const user = userEvent.setup();
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        browserUrl: "https://example.com/article",
        toastMessage: {
          message: "Link copied",
          actions: [{ label: "Copy link", onClick: vi.fn() }],
        },
        operationToast: null,
        companionToast: null,
        toastStack: [],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const toast = screen.getByTestId("app-toast");
      expect(toast).toHaveClass("fixed", "top-1", "right-32");
      expect(toast.closest("[data-toast-bottom-stack]")).toBeNull();
      expect(toast.closest("[data-toast-pending-stack]")).toBeNull();
      expect(document.querySelector("[data-toast-bottom-stack]")).not.toBeInTheDocument();
      expect(screen.queryByTestId("browser-rail-toasts")).not.toBeInTheDocument();
      const pendingStack = document.querySelector("[data-toast-pending-stack]");
      expect(pendingStack).toHaveClass(
        "max-h-[calc(100dvh-2rem)]",
        "max-w-[calc(100vw-2rem)]",
        "overflow-y-auto",
        "overscroll-contain",
      );
      const pending = screen.getByTestId("updater-pending");
      expect(pendingStack).toContainElement(pending);
      expect(toast.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const copyLink = within(toast).getByRole("button", { name: "Copy link" });
      const fixedClose = within(toast).getByRole("button", { name: "Close" });
      const pendingLater = within(pending).getByRole("button", { name: "Later" });
      const restartAgain = within(pending).getByRole("button", { name: "Restart again" });
      expect(restartAgain).toBeVisible();
      expect(pendingLater).toBeVisible();
      act(() => copyLink.focus());
      expect(copyLink).toHaveFocus();
      await user.tab();
      expect(fixedClose).toHaveFocus();
      await user.tab();
      expect(pendingLater).toHaveFocus();
      await user.tab();
      expect(restartAgain).toHaveFocus();
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("preserves focused pending updater controls across ungrouped, grouped, and non-rail states", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        browserUrl: "https://example.com/article",
        toastMessage: {
          message: "Link copied",
          actions: [{ label: "Copy link", onClick: vi.fn() }],
        },
        operationToast: null,
        companionToast: null,
        toastStack: [],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const pending = screen.getByTestId("updater-pending");
      const pendingWrapper = pending.closest<HTMLElement>("[data-toast-pending-stack], .toast-pending-slot");
      const fixedToast = screen.getByTestId("app-toast");
      const restartAgain = within(pending).getByRole("button", { name: "Restart again" });
      const later = within(pending).getByRole("button", { name: "Later" });
      act(() => restartAgain.focus());
      expect(restartAgain).toHaveFocus();
      expect(pending.closest("[data-toast-pending-stack]")).not.toBeNull();
      expect(pending.closest("[data-toast-bottom-stack]")).toBeNull();
      expect(screen.queryByTestId("browser-rail-toasts")).not.toBeInTheDocument();
      expect(fixedToast.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      act(() =>
        useUiStore.setState({
          operationToast: {
            message: "Feed added",
            variant: "feed-added",
            actions: [{ label: "Open feed", onClick: vi.fn() }],
          },
        }),
      );
      const rail = screen.getByTestId("browser-rail-toasts");
      expect(rail).toContainElement(pending);
      expect(screen.getByTestId("updater-pending")).toBe(pending);
      expect(pending.closest(".toast-pending-slot")).toBe(pendingWrapper);
      expect(within(pending).getByRole("button", { name: "Restart again" })).toBe(restartAgain);
      expect(within(pending).getByRole("button", { name: "Later" })).toBe(later);
      expect(restartAgain).toHaveFocus();
      expect(pending.closest("[data-toast-pending-stack]")).toBeNull();
      expect(
        screen.getByTestId("app-toast").compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      act(() => useUiStore.setState({ browserUrl: null }));
      const bottomStack = document.querySelector("[data-toast-bottom-stack]");
      expect(bottomStack).toContainElement(pending);
      expect(screen.getByTestId("updater-pending")).toBe(pending);
      expect(pending.closest(".toast-pending-slot")).toBe(pendingWrapper);
      expect(within(pending).getByRole("button", { name: "Restart again" })).toBe(restartAgain);
      expect(within(pending).getByRole("button", { name: "Later" })).toBe(later);
      expect(restartAgain).toHaveFocus();
      expect(pending.closest("[data-toast-pending-stack]")).toBeNull();
      expect(pending.compareDocumentPosition(fixedToast) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("does not restore pending focus after clicking noninteractive content inside the card", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        browserUrl: null,
        toastMessage: { message: "Bottom latest" },
        operationToast: null,
        companionToast: null,
        toastStack: [],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const pending = screen.getByTestId("updater-pending");
      const restartAgain = within(pending).getByRole("button", { name: "Restart again" });
      act(() => restartAgain.focus());
      expect(restartAgain).toHaveFocus();
      fireEvent.pointerDown(within(pending).getByText(/Restart failed/));
      restartAgain.blur();
      expect(document.activeElement).toBe(document.body);

      act(() => useUiStore.setState({ toastMessage: { message: "Bottom updated" } }));
      expect(document.activeElement).toBe(document.body);
      expect(restartAgain).not.toHaveFocus();

      act(() =>
        useUiStore.setState({
          browserUrl: "https://example.com/article",
          operationToast: {
            message: "Feed added",
            variant: "feed-added",
            actions: [{ label: "Open feed", onClick: vi.fn() }],
          },
        }),
      );
      expect(screen.getByTestId("updater-pending")).toBe(pending);
      expect(within(pending).getByRole("button", { name: "Restart again" })).toBe(restartAgain);
      expect(document.activeElement).toBe(document.body);
      expect(restartAgain).not.toHaveFocus();
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("restores pending focus after an actual rail sibling reorder", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        browserUrl: null,
        toastMessage: { message: "Bottom latest" },
        operationToast: null,
        companionToast: null,
        toastStack: [],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const pending = screen.getByTestId("updater-pending");
      const restartAgain = within(pending).getByRole("button", { name: "Restart again" });
      act(() => restartAgain.focus());
      expect(restartAgain).toHaveFocus();
      act(() => restartAgain.blur());
      expect(document.activeElement).toBe(document.body);

      act(() =>
        useUiStore.setState({
          browserUrl: "https://example.com/article",
          operationToast: {
            message: "Feed added",
            variant: "feed-added",
            actions: [{ label: "Open feed", onClick: vi.fn() }],
          },
        }),
      );
      expect(screen.getByTestId("updater-pending")).toBe(pending);
      expect(within(pending).getByRole("button", { name: "Restart again" })).toBe(restartAgain);
      expect(restartAgain).toHaveFocus();
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("preserves focused pending updater controls across the top-anchored settings transition", async () => {
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        settingsOpen: true,
        settingsCategory: "general",
        toastMessage: { message: "Top latest" },
        operationToast: null,
        companionToast: null,
        toastStack: [],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const pending = screen.getByTestId("updater-pending");
      const pendingWrapper = pending.closest<HTMLElement>(".toast-pending-slot");
      const toast = screen.getByTestId("app-toast");
      const restartAgain = within(pending).getByRole("button", { name: "Restart again" });
      act(() => restartAgain.focus());
      expect(restartAgain).toHaveFocus();
      const bottomStack = document.querySelector("[data-toast-bottom-stack]");
      expect(bottomStack).toContainElement(pending);
      expect(pending.compareDocumentPosition(toast) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      act(() => useUiStore.setState({ settingsCategory: "accounts" }));
      expect(document.querySelector("[data-toast-bottom-stack]")).toBe(bottomStack);
      expect(bottomStack).toHaveAttribute("data-toast-anchor", "top");
      expect(screen.getByTestId("updater-pending")).toBe(pending);
      expect(pending.closest(".toast-pending-slot")).toBe(pendingWrapper);
      expect(within(pending).getByRole("button", { name: "Restart again" })).toBe(restartAgain);
      expect(restartAgain).toHaveFocus();
      expect(pending.closest("[data-toast-pending-stack]")).toBeNull();
      expect(toast.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("matches pending updater DOM and tab order to visual order in the grouped browser rail", async () => {
    const user = userEvent.setup();
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        browserUrl: "https://example.com/article",
        toastMessage: {
          message: "Update ready",
          variant: "update",
          persistent: true,
          actions: [{ label: "Restart update", onClick: vi.fn() }],
        },
        operationToast: {
          message: "Feed added",
          variant: "feed-added",
          actions: [{ label: "Open feed", onClick: vi.fn() }],
        },
        companionToast: null,
        toastStack: [
          {
            message: "Protected notice",
            persistent: true,
            actions: [{ label: "Protected action", onClick: vi.fn() }],
          },
        ],
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const rail = screen.getByTestId("browser-rail-toasts");
      const updateToast = screen.getByTestId("app-toast");
      const protectedCard = screen.getByTestId("app-toast-protected-0");
      const followup = screen.getByTestId("feed-added-toast");
      const pending = screen.getByTestId("updater-pending");
      const pendingSlot = pending.closest(".toast-pending-slot");
      expect(pendingSlot).not.toBeNull();
      expect(pendingSlot).not.toHaveClass("order-last");
      expect(rail.lastElementChild).toBe(pendingSlot);
      expect(updateToast.compareDocumentPosition(protectedCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(protectedCard.compareDocumentPosition(followup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(followup.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      const updateAction = within(updateToast).getByRole("button", { name: "Restart update" });
      const pendingAction = within(pending).getByRole("button", { name: "Restart again" });
      act(() => updateAction.focus());
      expect(updateAction).toHaveFocus();
      const focusOrder: string[] = [];
      for (let step = 0; step < 12; step += 1) {
        await user.tab();
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) break;
        focusOrder.push(active.getAttribute("aria-label") ?? active.textContent?.trim() ?? "");
        if (active === pendingAction) break;
      }
      expect(pendingAction).toHaveFocus();
      expect(focusOrder.indexOf("Open feed")).toBeGreaterThanOrEqual(0);
      expect(focusOrder.indexOf("Open feed")).toBeLessThan(focusOrder.indexOf("Restart again"));
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("matches pending updater DOM and tab order to visual order in top-anchored account settings", async () => {
    const user = userEvent.setup();
    const { useUpdaterPendingStore } = await import("@/hooks/updater/updater-pending-store");
    useUpdaterPendingStore.setState({
      pending: { status: "failed", kind: "restart", version: "1.2.3", reason: "restart failed", requestId: 1 },
    });
    try {
      useUiStore.setState({
        settingsOpen: true,
        settingsCategory: "accounts",
        toastMessage: {
          message: "Top latest",
          actions: [{ label: "Act top latest", onClick: vi.fn() }],
        },
        toastStack: [
          {
            message: "Protected notice",
            persistent: true,
            actions: [{ label: "Protected action", onClick: vi.fn() }],
          },
        ],
        operationToast: null,
        companionToast: null,
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const bottomStack = document.querySelector("[data-toast-bottom-stack]");
      const primary = screen.getByTestId("app-toast");
      const protectedCard = screen.getByTestId("app-toast-protected-0");
      const pending = screen.getByTestId("updater-pending");
      const pendingSlot = pending.closest<HTMLElement>(".toast-pending-slot");
      expect(bottomStack).toHaveAttribute("data-toast-anchor", "top");
      expect(pendingSlot).not.toBeNull();
      expect(pendingSlot).not.toHaveClass("order-last");
      expect(bottomStack).toContainElement(pendingSlot);
      expect(pendingSlot?.parentElement?.lastElementChild).toBe(pendingSlot);
      expect(primary.compareDocumentPosition(protectedCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(protectedCard.compareDocumentPosition(pending) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      const primaryAction = within(primary).getByRole("button", { name: "Act top latest" });
      const pendingAction = within(pending).getByRole("button", { name: "Restart again" });
      act(() => primaryAction.focus());
      expect(primaryAction).toHaveFocus();
      const focusOrder: string[] = [];
      for (let step = 0; step < 12; step += 1) {
        await user.tab();
        const active = document.activeElement;
        if (!(active instanceof HTMLElement)) break;
        focusOrder.push(active.getAttribute("aria-label") ?? active.textContent?.trim() ?? "");
        if (active === pendingAction) break;
      }
      expect(pendingAction).toHaveFocus();
      expect(focusOrder.indexOf("Protected action")).toBeGreaterThanOrEqual(0);
      expect(focusOrder.indexOf("Protected action")).toBeLessThan(focusOrder.indexOf("Restart again"));
    } finally {
      useUpdaterPendingStore.setState({ pending: { status: "idle" } });
    }
  });

  it("preserves the focused protected action while rail grouping and order change", async () => {
    vi.useFakeTimers();
    try {
      useUiStore.setState({
        browserUrl: "https://example.com/article",
        toastMessage: {
          message: "Update ready",
          variant: "update",
          persistent: true,
          actions: [{ label: "Restart", onClick: vi.fn() }],
        },
        toastStack: [
          {
            message: "Protected notice",
            persistent: true,
            actions: [{ label: "Protected action", onClick: vi.fn() }],
          },
          {
            message: "Recover sync",
            persistent: true,
            variant: "sync-recovery",
            actions: [{ label: "Retry", onClick: vi.fn() }],
          },
        ],
        operationToast: null,
      });
      render(<AppShell />, { wrapper: createWrapper() });

      const protectedCard = screen.getByTestId("app-toast-protected-0");
      const protectedAction = within(protectedCard).getByRole("button", { name: "Protected action" });
      act(() => protectedAction.focus());
      expect(protectedAction).toHaveFocus();
      const bottomStack = document.querySelector("[data-toast-bottom-stack]");
      expect(bottomStack).toHaveAttribute("data-toast-anchor", "bottom");
      expect(bottomStack).toContainElement(protectedCard);
      expect(screen.queryByTestId("browser-rail-toasts")).not.toBeInTheDocument();

      act(() =>
        useUiStore.setState({
          operationToast: {
            message: "Feed added",
            variant: "feed-added",
            actions: [{ label: "Open feed", onClick: vi.fn() }],
          },
        }),
      );
      const rail = screen.getByTestId("browser-rail-toasts");
      expect(rail).toHaveAttribute("data-docked");
      expect(rail).toContainElement(screen.getByTestId("feed-added-toast"));
      expect(rail).toContainElement(protectedCard);
      expect(screen.getByTestId("app-toast-protected-0")).toBe(protectedCard);
      expect(within(protectedCard).getByRole("button", { name: "Protected action" })).toBe(protectedAction);
      expect(protectedAction).toHaveFocus();
      expect(document.querySelector("[data-toast-bottom-stack]")).not.toBeInTheDocument();

      act(() => useUiStore.setState({ operationToast: null }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(TOAST_EXIT_DURATION_MS);
      });
      const nonRailStack = document.querySelector("[data-toast-bottom-stack]");
      expect(nonRailStack).toHaveAttribute("data-toast-anchor", "bottom");
      expect(nonRailStack).toContainElement(protectedCard);
      expect(screen.queryByTestId("browser-rail-toasts")).not.toBeInTheDocument();
      expect(screen.getByTestId("app-toast-protected-0")).toBe(protectedCard);
      expect(within(protectedCard).getByRole("button", { name: "Protected action" })).toBe(protectedAction);
      expect(protectedAction).toHaveFocus();
    } finally {
      vi.useRealTimers();
    }
  });

  it("switches account settings to a top-anchored bounded stack without remounting toasts", () => {
    useUiStore.setState({
      settingsOpen: true,
      settingsCategory: "general",
      toastMessage: { message: "Ordinary latest" },
      toastStack: [
        {
          message: "Protected notice",
          persistent: true,
          actions: [{ label: "Protected action", onClick: vi.fn() }],
        },
        {
          message: "Recover sync",
          persistent: true,
          variant: "sync-recovery",
          actions: [{ label: "Retry", onClick: vi.fn() }],
        },
      ],
    });
    render(<AppShell />, { wrapper: createWrapper() });

    const toast = screen.getByTestId("app-toast");
    const protectedCard = screen.getByTestId("app-toast-protected-0");
    const protectedAction = within(protectedCard).getByRole("button", { name: "Protected action" });
    act(() => protectedAction.focus());
    expect(protectedAction).toHaveFocus();
    const bottomStack = document.querySelector("[data-toast-bottom-stack]");
    expect(bottomStack).toHaveAttribute("data-toast-anchor", "bottom");
    expect(bottomStack).toHaveClass("max-h-[calc(100dvh-2rem)]");
    expect(bottomStack).not.toHaveClass("toast-bottom-stack--top");

    act(() => useUiStore.setState({ settingsCategory: "accounts" }));
    expect(screen.getByTestId("app-toast")).toBe(toast);
    expect(document.querySelector("[data-toast-bottom-stack]")).toBe(bottomStack);
    expect(bottomStack).toHaveAttribute("data-toast-anchor", "top");
    expect(bottomStack).toHaveClass(
      "toast-bottom-stack--top",
      "max-h-[calc(100dvh-6rem)]",
      "sm:max-h-[calc(100dvh-2rem)]",
    );
    expect(bottomStack).not.toHaveClass("max-h-[calc(100dvh-2rem)]");
    expect(bottomStack?.parentElement).toHaveClass("top-20", "sm:top-4");
    const primary = screen.getByTestId("app-toast");
    expect(primary.compareDocumentPosition(protectedCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("app-toast-protected-0")).toBe(protectedCard);
    expect(within(protectedCard).getByRole("button", { name: "Protected action" })).toBe(protectedAction);
    expect(protectedAction).toHaveFocus();
    expect(screen.getAllByRole("button", { name: "Retry" })[0]).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Protected action" })[0]).toBeVisible();

    act(() => useUiStore.setState({ settingsCategory: "general" }));
    expect(screen.getByTestId("app-toast")).toBe(toast);
    expect(document.querySelector("[data-toast-bottom-stack]")).toBe(bottomStack);
    expect(screen.getByTestId("app-toast-protected-0")).toBe(protectedCard);
    expect(within(protectedCard).getByRole("button", { name: "Protected action" })).toBe(protectedAction);
    expect(protectedAction).toHaveFocus();
    expect(bottomStack).toHaveAttribute("data-toast-anchor", "bottom");
    expect(bottomStack).toHaveClass("max-h-[calc(100dvh-2rem)]");
    expect(bottomStack).not.toHaveClass("toast-bottom-stack--top");
  });

  it("restores focus to the intended survivor when a stacked toast closes with operation and protected notices", async () => {
    const user = userEvent.setup();
    const store = useUiStore.getState();
    store.showToast({
      message: "Recover sync",
      persistent: true,
      variant: "sync-recovery",
      actions: [{ label: "Retry", onClick: vi.fn() }],
    });
    store.showToast({ message: "Feed added", variant: "feed-added" });
    store.clearToast();
    store.showToast({
      message: "Protected notice",
      persistent: true,
      actions: [{ label: "Protected action", onClick: vi.fn() }],
    });
    store.showToast("First ordinary");
    store.showToast("Second ordinary");
    render(<AppShell />, { wrapper: createWrapper() });

    const stack = screen.getByTestId("app-toast-stack");
    const frontClose = within(stack).getByRole("button", { name: /close|閉じる/i });
    act(() => frontClose.focus());
    expect(stack).toHaveAttribute("data-expanded", "true");
    const olderItem = stack.querySelector<HTMLElement>('[data-toast-stack-index="1"]');
    if (!olderItem) throw new Error("Expected a second stacked toast");
    const olderClose = within(olderItem).getByRole("button", { name: /close|閉じる/i });
    act(() => olderClose.focus());
    expect(olderClose).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(useUiStore.getState().toastStack).not.toContainEqual(expect.objectContaining({ message: "First ordinary" }));
    expect(screen.queryByTestId("app-toast-stack")).not.toBeInTheDocument();
    expect(screen.getByTestId("feed-added-toast")).toBeInTheDocument();
    expect(screen.getByTestId("app-toast-protected-0")).toHaveTextContent("Protected notice");
    const remainingClose = within(screen.getByTestId("app-toast")).getByRole("button", {
      name: /close|閉じる/i,
    });
    expect(remainingClose).toHaveFocus();
  });

  it("restores focus to the remaining toast after dismissing a focused back card", async () => {
    const user = userEvent.setup();
    const store = useUiStore.getState();
    store.showToast("First");
    store.showToast("Second");
    render(<AppShell />, { wrapper: createWrapper() });

    const stack = screen.getByTestId("app-toast-stack");
    const frontClose = within(stack).getByRole("button", { name: /close|閉じる/i });
    act(() => frontClose.focus());
    expect(stack).toHaveAttribute("data-expanded", "true");
    const olderItem = stack.querySelector<HTMLElement>('[data-toast-stack-index="1"]');
    if (!olderItem) throw new Error("Expected a second stacked toast");
    const olderClose = within(olderItem).getByRole("button", { name: /close|閉じる/i });
    act(() => olderClose.focus());
    expect(olderClose).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(useUiStore.getState().toastStack).toEqual([]);
    expect(screen.queryByTestId("app-toast-stack")).not.toBeInTheDocument();
    const remainingClose = within(screen.getByTestId("app-toast")).getByRole("button", {
      name: /close|閉じる/i,
    });
    expect(remainingClose).toHaveFocus();
  });

  it("preserves focus when update progress is replaced inside the protected stack", () => {
    const store = useUiStore.getState();
    const recovery = {
      message: "Reconnect",
      persistent: true,
      variant: "sync-recovery" as const,
      actions: [{ label: "Retry", onClick: vi.fn() }],
    };
    const update = {
      message: "Downloading 10%",
      persistent: true,
      variant: "update" as const,
      progress: 10,
      actions: [{ label: "View changes", onClick: vi.fn() }],
    };
    store.showToast(update);
    store.showToast(recovery);
    render(<AppShell />, { wrapper: createWrapper() });

    const button = screen.getByRole("button", { name: "View changes" });
    act(() => button.focus());
    expect(button).toHaveFocus();
    act(() => useUiStore.getState().showToast({ ...update, message: "Downloading 20%", progress: 20 }));
    expect(screen.getByRole("button", { name: "View changes" })).toBe(button);
    expect(button).toHaveFocus();
    expect(screen.getByTestId("app-toast-protected-0")).toHaveTextContent(/Downloading 20%/);
  });

  it("bounds the docked inset and constrains the docked stack at a short viewport", () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(document.documentElement, "clientHeight");
    Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 320 });
    try {
      const store = useUiStore.getState();
      useUiStore.setState({ browserUrl: "https://example.com/article" });
      store.showToast("First");
      store.showToast("Second");
      store.showToast("Third");
      render(<AppShell />, { wrapper: createWrapper() });

      const group = screen.getByTestId("browser-rail-toasts");
      expect(group).toHaveClass(
        "pointer-events-auto",
        "data-docked:max-h-[calc(100dvh-2rem)]",
        "data-docked:overflow-y-auto",
        "data-docked:overscroll-contain",
      );
      vi.spyOn(group, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -100, 240, 500));
      act(() => setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 308 }));
      expect(group).toHaveAttribute("data-docked");
      expect(document.documentElement.style.getPropertyValue("--browser-toast-inset")).toBe("304px");
    } finally {
      act(() => setBrowserRailToastBounds(null));
      if (originalDescriptor) {
        Object.defineProperty(document.documentElement, "clientHeight", originalDescriptor);
      } else {
        Reflect.deleteProperty(document.documentElement, "clientHeight");
      }
    }
  });

  it("moves the bottom-right debug HUD away while an undo toast is visible", async () => {
    enableDebugHud();
    setDebugHudUiState({
      toastMessage: {
        message: "Undo available",
        actions: [{ label: "Undo", onClick: vi.fn() }],
      },
    });

    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByTestId("app-toast")).toBeInTheDocument();

    const copyButton = await screen.findByRole("button", {
      name: "Copy debug HUD",
    });
    const container = copyButton.closest("section")?.parentElement;

    expect(container).toHaveClass("top-4", "right-4");
    expect(container).not.toHaveClass("bottom-4");
  });

  it("treats the debug HUD portal target as a document.body-only boundary", () => {
    expect(resolveFocusDebugHudPortalTarget()).toBe(document.body);
    expect(resolveFocusDebugHudPortalTarget(null)).toBeNull();
    expect(
      resolveFocusDebugHudPortalTarget({
        activeElement: null,
        body: { nodeType: Node.ELEMENT_NODE },
        defaultView: window,
      }),
    ).toBeNull();
  });

  it("describes malformed or unavailable debug HUD focus targets as none", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Debug action");
    document.body.append(button);

    try {
      button.focus();

      expect(getFocusDebugHudActiveElementDescription()).toContain("label=Debug action");
      expect(getFocusDebugHudActiveElementDescription(null)).toBe("none");
      expect(
        getFocusDebugHudActiveElementDescription({
          activeElement: { nodeType: Node.ELEMENT_NODE },
          body: document.body,
          defaultView: window,
        }),
      ).toBe("none");
      expect(
        getFocusDebugHudActiveElementDescription({
          get activeElement() {
            throw new Error("activeElement unavailable");
          },
          body: document.body,
          defaultView: window,
        }),
      ).toBe("none");
    } finally {
      button.remove();
    }
  });

  it("keeps regular toast width content-sized", () => {
    setDebugHudUiState({
      toastMessage: {
        message: "Copied",
      },
    });

    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByTestId("app-toast").className).not.toContain("w-[min(320px,calc(100vw-2rem))]");
  });

  it("keeps the update toast at the bottom-right instead of the browser rail while the in-app browser is open", () => {
    useUiStore.setState({
      browserUrl: "https://example.com/",
      toastMessage: {
        message: "v1.2.3 の更新を準備しました。再起動後に適用されます",
        variant: "update",
        persistent: true,
      },
    });

    render(<AppShell />, { wrapper: createWrapper() });

    const toast = screen.getByTestId("app-toast");
    expect(toast.closest(".bottom-4")).not.toBeNull();
    expect(toast.className).not.toContain("top-1");
  });

  it("updates download progress and keeps its action usable without rendering the main layout again", async () => {
    const openChanges = vi.fn();
    const user = userEvent.setup();
    render(<AppShell />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(usePlatformStore.getState().loaded).toBe(true);
    });

    function showDownloadProgress(progress: number) {
      act(() => {
        useUiStore.getState().showToast({
          message: `Downloading ${progress}%`,
          persistent: true,
          progress,
          variant: "update",
          actions: [{ label: "View changes", onClick: openChanges }],
        });
      });
    }

    showDownloadProgress(0);
    const rendersAfterOpeningToast = appLayoutRender.mock.calls.length;
    for (const progress of [15, 43, 91]) {
      showDownloadProgress(progress);
      expect(screen.getByTestId("app-toast")).toHaveTextContent(`Downloading ${progress}%`);
    }

    expect(appLayoutRender.mock.calls.length - rendersAfterOpeningToast).toBe(0);
    const changes = within(screen.getByTestId("app-toast")).getByRole("button", { name: "View changes" });
    changes.focus();
    await user.keyboard("{Enter}");
    expect(openChanges).toHaveBeenCalledOnce();
  });

  it("keeps a dismissed toast mounted through its exit transition", async () => {
    vi.useFakeTimers();
    useUiStore.setState({
      toastMessage: {
        message: "Saved",
        persistent: true,
      },
    });

    try {
      render(<AppShell />, { wrapper: createWrapper() });

      act(() => {
        useUiStore.getState().clearToast();
      });

      expect(screen.getByTestId("app-toast")).toHaveAttribute("data-ending-style");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(TOAST_EXIT_DURATION_MS - 1);
      });
      expect(screen.getByTestId("app-toast")).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(screen.queryByTestId("app-toast")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("places toast in the browser rail while the native web preview is open", () => {
    setDebugHudUiState({
      browserUrl: "https://example.com/article",
      toastMessage: {
        message: "Link copied",
      },
    });

    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByTestId("app-toast")).toHaveClass("top-1", "right-32");
    expect(screen.getByTestId("app-toast")).not.toHaveClass("left-1/2");
    expect(screen.getByTestId("app-toast")).not.toHaveClass("bottom-4");
  });

  it("fits the browser rail toast inside the free span the web preview rail publishes", () => {
    setDebugHudUiState({
      browserUrl: "https://example.com/article",
      toastMessage: { message: "Link copied" },
    });

    render(<AppShell />, { wrapper: createWrapper() });
    act(() => setBrowserRailToastBounds({ rightInsetPx: 116, maxWidthPx: 308 }));

    expect(screen.getByTestId("app-toast")).toHaveStyle({ right: "116px", maxWidth: "308px" });
    act(() => setBrowserRailToastBounds(null));
    expect(screen.getByTestId("app-toast").style.maxWidth).toBe("");
  });

  it("renders rapid toast replacements through a queued live region", () => {
    setDebugHudUiState();

    render(<AppShell />, { wrapper: createWrapper() });

    act(() => {
      useUiStore.getState().showToast({ message: "Downloading", persistent: true });
      useUiStore.getState().showToast("Saved");
      useUiStore.getState().showToast("Saved");
    });

    const liveRegion = screen.getByTestId("toast-live-region");
    expect(liveRegion).toHaveAttribute("aria-live", "polite");
    expect(liveRegion).toHaveAttribute("aria-atomic", "false");
    expect(screen.getByTestId("app-toast")).toHaveTextContent("Saved");
    expect(within(liveRegion).getByText("Downloading")).toBeInTheDocument();
    expect(within(liveRegion).getAllByText("Saved")).toHaveLength(1);
  });

  it("keeps the toast live region exposed to assistive tech while a modal dialog is open", async () => {
    setDebugHudUiState();

    render(
      <>
        <AppShell />
        <Dialog open>
          <DialogContent>
            <DialogTitle>Modal</DialogTitle>
            <DialogDescription>Modal description</DialogDescription>
          </DialogContent>
        </Dialog>
      </>,
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(screen.getByText("App Layout").closest("[aria-hidden='true']")).not.toBeNull();
    });

    act(() => {
      useUiStore.getState().showToast("Saved while dialog is open");
    });

    const liveRegion = screen.getByTestId("toast-live-region");
    expect(within(liveRegion).getByText("Saved while dialog is open")).toBeInTheDocument();
    expect(liveRegion.closest("[aria-hidden='true'], [inert]")).toBeNull();
  });

  it("keeps toast recovery actions keyboard reachable", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();

    setDebugHudUiState({
      toastMessage: {
        message: "Recovery required",
        persistent: true,
        actions: [{ label: "Retry", onClick: retry }],
      },
    });

    render(<AppShell />, { wrapper: createWrapper() });

    within(screen.getByTestId("app-toast")).getByRole("button", { name: "Retry" }).focus();
    await user.keyboard("{Enter}");

    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("applies a stable width to update toasts", () => {
    setDebugHudUiState({
      toastMessage: {
        message: "ダウンロード中… 90%",
        persistent: true,
        progress: 90,
        variant: "update",
      },
    });

    render(<AppShell />, { wrapper: createWrapper() });

    expect(screen.getByTestId("app-toast").className).toContain("w-[min(320px,calc(100vw-2rem))]");
  });

  it("temporarily hides the debug HUD while the settings modal is open", async () => {
    const { rerender } = renderAppShellWithDebugHud();

    expect(await screen.findByRole("button", { name: "Copy debug HUD" })).toBeInTheDocument();

    useUiStore.setState({ settingsOpen: true });
    rerender(<AppShell />);

    expect(screen.getByText("Settings Modal")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy debug HUD" })).not.toBeInTheDocument();

    useUiStore.setState({ settingsOpen: false });
    rerender(<AppShell />);

    expect(await screen.findByRole("button", { name: "Copy debug HUD" })).toBeInTheDocument();
  });

  it("temporarily hides the debug HUD while the confirm dialog is open", async () => {
    const { rerender } = renderAppShellWithDebugHud();

    expect(await screen.findByRole("button", { name: "Copy debug HUD" })).toBeInTheDocument();

    useUiStore.getState().showConfirm("Delete feed?", vi.fn(), { actionLabel: "Delete" });
    rerender(<AppShell />);

    expect(useUiStore.getState().confirmDialog.open).toBe(true);
    expect(screen.queryByRole("button", { name: "Copy debug HUD" })).not.toBeInTheDocument();

    useUiStore.getState().closeConfirm();
    rerender(<AppShell />);

    expect(await screen.findByRole("button", { name: "Copy debug HUD" })).toBeInTheDocument();
  });

  it("temporarily hides the debug HUD while shortcut and command overlays are open", async () => {
    const { rerender } = renderAppShellWithDebugHud();

    expect(await screen.findByRole("button", { name: "Copy debug HUD" })).toBeInTheDocument();

    useUiStore.setState({ shortcutsHelpOpen: true });
    rerender(<AppShell />);

    expect(useUiStore.getState().shortcutsHelpOpen).toBe(true);
    expect(screen.queryByRole("button", { name: "Copy debug HUD" })).not.toBeInTheDocument();

    useUiStore.setState({ shortcutsHelpOpen: false, commandPaletteOpen: true });
    rerender(<AppShell />);

    expect(useUiStore.getState().commandPaletteOpen).toBe(true);
    expect(screen.queryByRole("button", { name: "Copy debug HUD" })).not.toBeInTheDocument();

    useUiStore.setState({ commandPaletteOpen: false });
    rerender(<AppShell />);

    expect(await screen.findByRole("button", { name: "Copy debug HUD" })).toBeInTheDocument();
  });

  it("turns off the debug HUD preference from the HUD close action", async () => {
    const user = userEvent.setup();

    renderAppShellWithDebugHud();

    await user.click(await screen.findByRole("button", { name: "Hide debug HUD" }));

    expect(usePreferencesStore.getState().prefs.debug_browser_hud).toBe("false");
    expect(screen.queryByRole("button", { name: "Hide debug HUD" })).not.toBeInTheDocument();
  });

  it("shows browser geometry rows inside the debug HUD when preview diagnostics are published", async () => {
    renderAppShellWithDebugHud();

    fireEvent(
      window,
      new CustomEvent(APP_EVENTS.browserDebugGeometry, {
        detail: {
          layoutDiagnostics: {
            viewport: { width: 1274, height: 801 },
            overlay: { x: 0, y: 0, width: 1274, height: 801 },
            hostLogical: { x: 0, y: 56, width: 1274, height: 745 },
            stage: { x: 0, y: 56, width: 1274, height: 745 },
            lane: { left: 0, top: 56, right: 0, bottom: 0 },
          },
          nativeDiagnostics: {
            action: "create",
            requestedLogical: { x: 0, y: 56, width: 1274, height: 745 },
            appliedLogical: { x: 0, y: 56, width: 1274, height: 745 },
            scaleFactor: 1.1,
            nativeWebviewBounds: { x: 0, y: 56, width: 1547, height: 905 },
          },
        },
      }),
    );

    fireEvent.click(await screen.findByRole("button", { name: "Expand debug HUD" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show" }));

    expect(await screen.findByText("Geometry")).toBeInTheDocument();
    expect(screen.getByText("viewport")).toBeInTheDocument();
    expect(screen.getByText("1274 x 801")).toBeInTheDocument();
    expect(screen.getByText("host")).toBeInTheDocument();
    expect(screen.getAllByText("0,56 1274 x 745").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("native")).toBeInTheDocument();
    expect(screen.getByText("0,56 1547 x 905")).toBeInTheDocument();
    expect(screen.getByText("delta")).toBeInTheDocument();
    expect(screen.getByText("x0 y0 w273 h160")).toBeInTheDocument();
  });

  it("keeps native browser input traces scoped to the debug HUD lifecycle", async () => {
    const cleanupNativeLifecycleCloseBlocked = vi.fn();
    const cleanupBrowserInputTrace = vi.fn();
    vi.mocked(listen).mockImplementation((eventName) =>
      Promise.resolve(
        eventName === "browser-webview-debug-input" ? cleanupBrowserInputTrace : cleanupNativeLifecycleCloseBlocked,
      ),
    );
    const hiddenHudRender = render(<AppShell />, { wrapper: createWrapper() });

    expect(vi.mocked(listen)).not.toHaveBeenCalledWith("browser-webview-debug-input", expect.any(Function));

    hiddenHudRender.unmount();
    const { unmount } = renderAppShellWithDebugHud();

    await waitFor(() => {
      expect(vi.mocked(listen)).toHaveBeenCalledWith("browser-webview-debug-input", expect.any(Function));
    });

    const browserTraceCall = vi
      .mocked(listen)
      .mock.calls.find(([eventName]) => eventName === "browser-webview-debug-input");
    const browserTraceListener = browserTraceCall?.[1];
    if (!browserTraceListener) {
      throw new Error("Expected browser debug input trace listener");
    }

    browserTraceListener({
      event: "browser-webview-debug-input",
      id: 1,
      payload: "native-click target=webview",
    });

    fireEvent.click(await screen.findByRole("button", { name: "Expand debug HUD" }));
    expect(await screen.findByText("native-click target=webview")).toBeInTheDocument();

    unmount();
    expect(screen.queryByText("native-click target=webview")).not.toBeInTheDocument();
    expect(cleanupBrowserInputTrace).toHaveBeenCalledTimes(1);
    expect(cleanupNativeLifecycleCloseBlocked).toHaveBeenCalledTimes(2);
  });

  it("keeps route and settings modal transitions from accumulating debug HUD Tauri listeners", async () => {
    const activeListeners = new Set<string>();
    const activeDebugHudListeners = new Set<string>();
    vi.mocked(listen).mockImplementation((eventName) => {
      const listenerKey = `${eventName}:${vi.mocked(listen).mock.calls.length}`;
      activeListeners.add(listenerKey);
      if (eventName === "browser-webview-debug-input") {
        activeDebugHudListeners.add(listenerKey);
      }
      return Promise.resolve(() => {
        activeListeners.delete(listenerKey);
        activeDebugHudListeners.delete(listenerKey);
      });
    });

    const { rerender, unmount } = renderAppShellWithDebugHud();

    await waitFor(() => {
      expect(activeDebugHudListeners.size).toBe(1);
      expect(activeListeners.size).toBe(2);
    });

    act(() => {
      useUiStore.setState({ settingsOpen: true });
    });
    rerender(<AppShell />);
    await waitFor(() => {
      expect(screen.getByText("Settings Modal")).toBeInTheDocument();
      expect(activeDebugHudListeners.size).toBe(1);
      expect(activeListeners.size).toBe(2);
    });

    act(() => {
      useUiStore.setState({
        settingsOpen: false,
        contentMode: "browser",
        browserUrl: "https://example.com",
      });
    });
    rerender(<AppShell />);
    await waitFor(() => {
      expect(activeDebugHudListeners.size).toBe(1);
      expect(activeListeners.size).toBe(2);
    });

    unmount();
    expect(activeListeners.size).toBe(0);
  });
});
