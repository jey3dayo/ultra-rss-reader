import { Result } from "@praha/byethrow";
import { act, render, waitFor } from "@testing-library/react";
import { testRetryableAppError, testUserVisibleAppError } from "@tests/helpers/app-error";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { createDeferred } from "@tests/helpers/deferred";
import { type DevIntentState, resetDevIntentState } from "@tests/helpers/dev-intent";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { App } from "@/App";
import type { WakeSyncResultDto } from "@/api/schemas";
import type { AppError } from "@/api/tauri-commands";
import { MOTION_DATA_APP_BOOTING_ATTRIBUTE } from "@/constants";
import { STORAGE_KEYS } from "@/constants/storage";
import { APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS } from "@/constants/ui-runtime";

setupBrowserTestDom();

type UiState = {
  selectedAccountId: string | null;
  settingsOpen: boolean;
};

const { loadPreferencesMock, triggerStartupSyncMock, triggerWakeSyncMock, preferencesState, devIntentState, uiState } =
  await vi.hoisted(async () => {
    const { createDevIntentState } = await import("@tests/helpers/dev-intent");
    const devIntentState: DevIntentState = createDevIntentState();
    const uiState: UiState = { selectedAccountId: null, settingsOpen: false };

    return {
      loadPreferencesMock: vi.fn(),
      triggerStartupSyncMock: vi.fn<(accountId?: string) => Promise<Result.Result<boolean, AppError>>>(() =>
        Promise.resolve(Result.succeed(true)),
      ),
      triggerWakeSyncMock: vi.fn<() => Promise<Result.Result<WakeSyncResultDto, AppError>>>(() =>
        Promise.resolve(Result.succeed([])),
      ),
      preferencesState: {
        prefs: {},
        loaded: true,
      },
      devIntentState,
      uiState,
    };
  });

vi.mock("@/components/app-shell", () => ({
  AppShell: () => <div>App Shell</div>,
}));

vi.mock("@/stores/preferences-store", () => ({
  usePreferencesStore: <T,>(
    selector: (state: { loadPreferences: () => void; prefs: Record<string, string>; loaded: boolean }) => T,
  ) =>
    selector({
      loadPreferences: loadPreferencesMock,
      prefs: preferencesState.prefs,
      loaded: preferencesState.loaded,
    }),
}));

vi.mock("@/stores/ui-store", () => ({
  useUiStore: <T,>(selector: (state: { selectedAccountId: string | null; settingsOpen: boolean }) => T) =>
    selector({
      selectedAccountId: uiState.selectedAccountId,
      settingsOpen: uiState.settingsOpen,
    }),
}));

vi.mock("@/api/tauri-commands", () => ({
  triggerWakeSync: triggerWakeSyncMock,
  triggerStartupSync: triggerStartupSyncMock,
}));

vi.mock("@/dev/use-resolved-dev-intent", () => ({
  useResolvedDevIntent: () => ({
    intent: devIntentState.intent,
    ready: true,
  }),
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => {}),
}));

vi.mock("agentation", () => ({
  Agentation: ({ className }: { className?: string }) => <div className={className} data-testid="agentation-toolbar" />,
}));

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: hidden,
  });
}

function dispatchVisibilityChange(): void {
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
    loadPreferencesMock.mockClear();
    triggerStartupSyncMock.mockClear();
    triggerWakeSyncMock.mockClear();
    setDocumentHidden(false);
    preferencesState.prefs = {};
    preferencesState.loaded = true;
    resetDevIntentState(devIntentState);
    uiState.selectedAccountId = null;
    uiState.settingsOpen = false;
    document.documentElement.setAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE, "true");
  });

  it("shows Agentation while settings is open by default", async () => {
    uiState.settingsOpen = true;

    const view = render(<App />);

    expect(await view.findByTestId("agentation-toolbar")).not.toBeNull();
  });

  it("keeps Agentation above dialogs by default", async () => {
    const dialog = document.createElement("div");
    dialog.dataset.slot = "dialog-content";
    dialog.dataset.open = "";
    document.body.append(dialog);

    const view = render(<App />);

    expect((await view.findByTestId("agentation-toolbar")).className).toContain("ultra-agentation-toolbar");
    dialog.remove();
  });

  it("hides Agentation when debug visibility is off", () => {
    preferencesState.prefs = { debug_agentation_visibility: "off" };
    uiState.settingsOpen = true;

    const view = render(<App />);

    expect(view.queryByTestId("agentation-toolbar")).toBeNull();
  });

  it("delegates startup sync to account settings once preferences load", async () => {
    uiState.selectedAccountId = "acc-2";

    render(<App />);

    await waitFor(() => {
      expect(loadPreferencesMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(triggerStartupSyncMock).toHaveBeenCalledTimes(1);
    });
    expect(triggerStartupSyncMock).toHaveBeenCalledWith("acc-2");
    expect(triggerWakeSyncMock).not.toHaveBeenCalled();
  });

  it("checks account startup sync when the retired global preference is disabled", async () => {
    preferencesState.prefs = { sync_on_startup: "false" };

    render(<App />);

    await waitFor(() => {
      expect(loadPreferencesMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(triggerStartupSyncMock).toHaveBeenCalledTimes(1);
    });
  });

  it("does not trigger startup sync while any dev intent is active", async () => {
    devIntentState.intent = "open-web-preview-url";

    render(<App />);

    await waitFor(() => {
      expect(loadPreferencesMock).toHaveBeenCalledTimes(1);
    });
    expect(triggerStartupSyncMock).not.toHaveBeenCalled();
  });

  it("does not trigger startup sync when a startup sync ran within the last 90 seconds", async () => {
    const now = new Date("2026-04-18T03:00:00+09:00").getTime();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    uiState.selectedAccountId = "acc-2";
    localStorage.setItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`, String(now - 89_000));

    render(<App />);

    await waitFor(() => {
      expect(loadPreferencesMock).toHaveBeenCalledTimes(1);
    });
    expect(triggerStartupSyncMock).not.toHaveBeenCalled();
    dateNowSpy.mockRestore();
  });

  it("triggers startup sync again once the 90-second cooldown has passed", async () => {
    const now = new Date("2026-04-18T03:00:00+09:00").getTime();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    uiState.selectedAccountId = "acc-2";
    localStorage.setItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`, String(now - 90_001));

    render(<App />);

    await waitFor(() => {
      expect(triggerStartupSyncMock).toHaveBeenCalledTimes(1);
    });
    expect(triggerStartupSyncMock).toHaveBeenCalledWith("acc-2");
    dateNowSpy.mockRestore();
  });

  it("keeps startup sync throttle scoped to the selected account", async () => {
    const now = new Date("2026-04-18T03:00:00+09:00").getTime();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    uiState.selectedAccountId = "acc-2";
    localStorage.setItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-1`, String(now - 1_000));

    render(<App />);

    await waitFor(() => {
      expect(triggerStartupSyncMock).toHaveBeenCalledTimes(1);
    });
    expect(triggerStartupSyncMock).toHaveBeenCalledWith("acc-2");
    expect(localStorage.getItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`)).toBe(String(now));
    dateNowSpy.mockRestore();
  });

  it("cleans an invalid startup sync timestamp and runs startup sync", async () => {
    uiState.selectedAccountId = "acc-2";
    localStorage.setItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`, "not-a-timestamp");

    render(<App />);

    await waitFor(() => {
      expect(triggerStartupSyncMock).toHaveBeenCalledTimes(1);
    });
    expect(localStorage.getItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`)).not.toBe("not-a-timestamp");
  });

  it("cleans a future startup sync timestamp and runs startup sync", async () => {
    const now = new Date("2026-04-18T03:00:00+09:00").getTime();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    uiState.selectedAccountId = "acc-2";
    localStorage.setItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`, String(now + 1_000));

    render(<App />);

    await waitFor(() => {
      expect(triggerStartupSyncMock).toHaveBeenCalledTimes(1);
    });
    expect(Number(localStorage.getItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`))).toBe(now);
    dateNowSpy.mockRestore();
  });

  it("logs startup sync Result.fail without reverting the startup throttle marker", async () => {
    const now = new Date("2026-04-18T03:00:00+09:00").getTime();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    uiState.selectedAccountId = "acc-2";
    triggerStartupSyncMock.mockResolvedValueOnce(Result.fail(testUserVisibleAppError("sync failed")));

    render(<App />);

    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith("Startup sync failed:", testUserVisibleAppError("sync failed"));
    });
    expect(Number(localStorage.getItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`))).toBe(now);
    dateNowSpy.mockRestore();
  });

  it("logs rejected startup sync promises without reverting the startup throttle marker", async () => {
    const now = new Date("2026-04-18T03:00:00+09:00").getTime();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = new Error("runtime rejected");
    uiState.selectedAccountId = "acc-2";
    triggerStartupSyncMock.mockRejectedValueOnce(error);

    render(<App />);

    await waitFor(() => {
      expect(warn).toHaveBeenCalledWith("Startup sync rejected:", error);
    });
    expect(Number(localStorage.getItem(`${STORAGE_KEYS.startupSyncLastTriggeredAt}:acc-2`))).toBe(now);
    dateNowSpy.mockRestore();
  });

  it("requests one batch after the hidden threshold and consumes the visibility transition", async () => {
    const pendingBatch = createDeferred<Awaited<ReturnType<typeof triggerWakeSyncMock>>>();
    triggerWakeSyncMock.mockReturnValueOnce(pendingBatch.promise);
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(0);

    render(<App />);
    dispatchVisibilityChange();

    expect(triggerWakeSyncMock).not.toHaveBeenCalled();

    setDocumentHidden(true);
    dispatchVisibilityChange();
    dateNowSpy.mockReturnValue(APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS);
    setDocumentHidden(false);
    dispatchVisibilityChange();
    dispatchVisibilityChange();

    expect(triggerWakeSyncMock.mock.calls).toEqual([[]]);
    pendingBatch.resolve(Result.succeed([]));
    await pendingBatch.promise;
    dispatchVisibilityChange();

    expect(triggerWakeSyncMock).toHaveBeenCalledTimes(1);
    dateNowSpy.mockRestore();
  });

  it("does not request wake sync below the hidden threshold", () => {
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(0);

    render(<App />);

    setDocumentHidden(true);
    dispatchVisibilityChange();
    dateNowSpy.mockReturnValue(APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS - 1);
    setDocumentHidden(false);
    dispatchVisibilityChange();

    expect(triggerWakeSyncMock).not.toHaveBeenCalled();
    dateNowSpy.mockRestore();
  });

  it("suppresses another qualifying wake while a batch is pending and allows a later wake", async () => {
    const pendingBatch = createDeferred<Awaited<ReturnType<typeof triggerWakeSyncMock>>>();
    triggerWakeSyncMock.mockReturnValueOnce(pendingBatch.promise);
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    const wakeAfterHiddenInterval = (wakeNumber: number) => {
      setDocumentHidden(true);
      dispatchVisibilityChange();
      clock.mockReturnValue(APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS * wakeNumber);
      setDocumentHidden(false);
      dispatchVisibilityChange();
    };

    render(<App />);

    wakeAfterHiddenInterval(1);
    wakeAfterHiddenInterval(2);
    const callsWhilePending = triggerWakeSyncMock.mock.calls.length;
    await act(async () => {
      pendingBatch.resolve(Result.succeed([]));
      await pendingBatch.promise;
    });

    expect(callsWhilePending).toBe(1);
    wakeAfterHiddenInterval(3);
    expect(triggerWakeSyncMock).toHaveBeenCalledTimes(2);
    clock.mockRestore();
  });

  it("keeps one stable visibility listener across rerenders", async () => {
    const addEventListenerSpy = vi.spyOn(document, "addEventListener");
    const removeEventListenerSpy = vi.spyOn(document, "removeEventListener");

    const { rerender, unmount } = render(<App />);

    await waitFor(() => {
      expect(loadPreferencesMock).toHaveBeenCalledTimes(1);
    });

    rerender(<App />);

    expect(addEventListenerSpy.mock.calls.filter(([eventName]) => eventName === "visibilitychange")).toHaveLength(1);
    expect(removeEventListenerSpy.mock.calls.filter(([eventName]) => eventName === "visibilitychange")).toHaveLength(0);

    unmount();

    expect(removeEventListenerSpy.mock.calls.filter(([eventName]) => eventName === "visibilitychange")).toHaveLength(1);

    addEventListenerSpy.mockRestore();
    removeEventListenerSpy.mockRestore();
  });

  it("logs a failed wake command and can request sync on the next wake", async () => {
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(0);
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = testRetryableAppError("temporary wake failure");
    triggerWakeSyncMock.mockResolvedValueOnce(Result.fail(error));

    render(<App />);

    setDocumentHidden(true);
    dispatchVisibilityChange();
    dateNowSpy.mockReturnValue(APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS);
    setDocumentHidden(false);
    dispatchVisibilityChange();

    await waitFor(() => {
      expect(logError).toHaveBeenCalledWith("Sync on wake failed:", error);
    });

    setDocumentHidden(true);
    dispatchVisibilityChange();
    dateNowSpy.mockReturnValue(APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS * 2);
    setDocumentHidden(false);
    dispatchVisibilityChange();

    expect(triggerWakeSyncMock).toHaveBeenCalledTimes(2);
    dateNowSpy.mockRestore();
    logError.mockRestore();
  });

  it("logs a rejected wake command at the app boundary", async () => {
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(0);
    const logError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("wake rejected");
    triggerWakeSyncMock.mockRejectedValueOnce(error);

    render(<App />);

    setDocumentHidden(true);
    dispatchVisibilityChange();
    dateNowSpy.mockReturnValue(APP_HIDDEN_DURATION_SYNC_THRESHOLD_MS);
    setDocumentHidden(false);
    dispatchVisibilityChange();

    await waitFor(() => {
      expect(logError).toHaveBeenCalledWith("Sync on wake rejected at app boundary:", error);
    });
    dateNowSpy.mockRestore();
    logError.mockRestore();
  });

  describe("boot motion suppression", () => {
    function mockAnimationFrames() {
      const callbacks: FrameRequestCallback[] = [];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
        callbacks.push(callback);
        return callbacks.length;
      });
      vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

      const flushFrames = (count: number) => {
        for (let index = 0; index < count; index += 1) {
          const callback = callbacks.shift();
          if (callback) {
            act(() => {
              callback(0);
            });
          }
        }
      };

      const flushUntilBootCleared = () => {
        let safety = 0;
        while (document.documentElement.hasAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE) && safety < 12) {
          if (callbacks.length === 0) {
            break;
          }
          flushFrames(1);
          safety += 1;
        }
      };

      return { callbacks, flushFrames, flushUntilBootCleared };
    }

    it("keeps data-app-booting while preferences are still loading", () => {
      preferencesState.loaded = false;

      render(<App />);

      expect(document.documentElement.getAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe("true");
    });

    it("removes data-app-booting only after preferencesLoaded and two animation frames", () => {
      const { flushFrames, flushUntilBootCleared } = mockAnimationFrames();

      render(<App />);

      expect(document.documentElement.getAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe("true");

      flushFrames(1);
      expect(document.documentElement.getAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe("true");

      flushUntilBootCleared();
      expect(document.documentElement.hasAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe(false);
    });

    it("does not clear boot motion before preferences finish loading even after animation frames", () => {
      preferencesState.loaded = false;
      const { flushFrames } = mockAnimationFrames();

      render(<App />);
      flushFrames(2);

      expect(document.documentElement.getAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe("true");
    });

    it("does not re-apply data-app-booting after it was cleared", () => {
      const { flushUntilBootCleared } = mockAnimationFrames();

      const { rerender } = render(<App />);
      flushUntilBootCleared();
      expect(document.documentElement.hasAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe(false);

      preferencesState.loaded = false;
      rerender(<App />);

      expect(document.documentElement.hasAttribute(MOTION_DATA_APP_BOOTING_ATTRIBUTE)).toBe(false);
    });
  });
});
