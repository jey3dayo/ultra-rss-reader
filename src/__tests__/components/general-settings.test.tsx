import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GeneralSettings } from "@/components/settings/general-settings";
import { executeAction } from "@/lib/actions";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { version as appVersion } from "../../../package.json";

describe("GeneralSettings", () => {
  beforeEach(() => {
    setupTauriMocks();
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    usePlatformStore.setState(usePlatformStore.getInitialState());
    useUiStore.setState(useUiStore.getInitialState());
  });

  it.each([false, undefined])("hides update check when platform capability is unavailable (%s)", (available) => {
    usePlatformStore.setState((state) => ({
      ...state,
      platform: { ...state.platform, manual_update_check_available: available },
    }));

    render(<GeneralSettings />, { wrapper: createWrapper() });

    expect(screen.queryByRole("button", { name: "Check for updates" })).not.toBeInTheDocument();
  });

  it("routes check for updates through the existing updater action", async () => {
    const user = userEvent.setup();
    const { calls, handler } = createTauriMockCallRecorder(() => null);
    setupTauriMocks(handler);
    usePlatformStore.setState((state) => ({
      ...state,
      platform: { ...state.platform, manual_update_check_available: true },
    }));

    render(<GeneralSettings />, { wrapper: createWrapper() });
    expect(screen.getByText(appVersion)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check for updates" }));

    await waitFor(() => {
      expect(calls).toContainEqual({ cmd: "check_for_update", args: {} });
    });
  });

  it.each(["no update", "failure"] as const)(
    "coalesces repeated checks while the general settings action is pending (%s)",
    async (outcome) => {
      const deferred = createDeferred<unknown>();
      const { calls, handler } = createTauriMockCallRecorder((cmd) =>
        cmd === "check_for_update" ? deferred.promise : null,
      );
      setupTauriMocks(handler);
      usePlatformStore.setState((state) => ({
        ...state,
        platform: { ...state.platform, manual_update_check_available: true },
      }));

      const user = userEvent.setup();
      render(<GeneralSettings />, { wrapper: createWrapper() });
      const checkButton = screen.getByRole("button", { name: "Check for updates" });
      const toastSpy = vi.spyOn(useUiStore.getState(), "showToast");
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        await user.click(checkButton);
        const wasLoading = checkButton.getAttribute("aria-busy") === "true" && checkButton.matches(":disabled");
        await user.click(checkButton);
        act(() => executeAction("check-for-updates"));
        await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "check_for_update")).toHaveLength(1));

        await act(async () => {
          if (outcome === "no update") deferred.resolve(null);
          else deferred.reject(new Error("network down"));
          await deferred.promise.catch(() => undefined);
        });

        await waitFor(() => expect(toastSpy).toHaveBeenCalled());
        expect(toastSpy).toHaveBeenCalledTimes(1);
        expect(wasLoading).toBe(true);
        expect(checkButton).toBeEnabled();

        await user.click(checkButton);
        await waitFor(() => expect(calls.filter(({ cmd }) => cmd === "check_for_update")).toHaveLength(2));
        await waitFor(() => expect(toastSpy).toHaveBeenCalledTimes(2));
      } finally {
        toastSpy.mockRestore();
        errorSpy.mockRestore();
      }
    },
  );

  it("always opens the release notes URL and reports opener failures", async () => {
    const user = userEvent.setup();
    const { calls, handler } = createTauriMockCallRecorder(() => null);
    setupTauriMocks(handler);

    render(<GeneralSettings />, { wrapper: createWrapper() });
    await user.click(screen.getByRole("button", { name: "Open release notes" }));

    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "plugin:opener|open_url",
        args: { url: "https://github.com/jey3dayo/ultra-rss-reader/releases" },
      });
    });

    setupTauriMocks(() => {
      throw new Error("opener unavailable");
    });
    await user.click(screen.getByRole("button", { name: "Open release notes" }));

    await waitFor(() => {
      expect(useUiStore.getState().toastMessage?.message).toBe(
        "Couldn't open the release notes. Open https://github.com/jey3dayo/ultra-rss-reader/releases in your browser.",
      );
    });
  });

  it("renders sidebar section switches and updates preferences", async () => {
    const user = userEvent.setup();

    render(<GeneralSettings />, { wrapper: createWrapper() });

    const unread = screen.getByRole("switch", { name: "Show unread in sidebar" });
    const starred = screen.getByRole("switch", { name: "Show starred in sidebar" });
    const recent = screen.getByRole("switch", { name: "Show recently viewed in sidebar" });
    const tags = screen.getByRole("switch", { name: "Show tags in sidebar" });

    expect(unread).toBeChecked();
    expect(starred).toBeChecked();
    expect(recent).toBeChecked();
    expect(tags).toBeChecked();

    await user.click(unread);
    await user.click(recent);
    await user.click(tags);

    expect(usePreferencesStore.getState().prefs.show_sidebar_unread).toBe("false");
    expect(usePreferencesStore.getState().prefs.show_sidebar_recent_articles).toBe("false");
    expect(usePreferencesStore.getState().prefs.show_sidebar_tags).toBe("false");
    expect(usePreferencesStore.getState().prefs.show_sidebar_starred).toBeUndefined();
  });

  it("does not expose the retired global startup sync control even when its value is stored", () => {
    usePreferencesStore.setState({ prefs: { sync_on_startup: "true" } });
    render(<GeneralSettings />, { wrapper: createWrapper() });

    expect(
      screen.queryByRole("switch", { name: /Sync when the app starts|general\.sync_on_startup/u }),
    ).not.toBeInTheDocument();
  });

  it("renders startup folder expansion in the sidebar section and updates the preference", async () => {
    const user = userEvent.setup();

    render(<GeneralSettings />, { wrapper: createWrapper() });

    const expansionMode = screen.getByRole("combobox", { name: "Startup folder expansion" });
    expect(expansionMode).toHaveTextContent("All collapsed");

    await user.click(expansionMode);
    await user.click(await screen.findByRole("option", { name: "Unread folders" }));

    expect(usePreferencesStore.getState().prefs.startup_folder_expansion).toBe("unread_folders");
  });

  it("does not expose the subscription sort control in general settings", () => {
    render(<GeneralSettings />, { wrapper: createWrapper() });

    expect(screen.queryByRole("combobox", { name: "Sort subscriptions" })).not.toBeInTheDocument();
  });

  it("does not expose reading behavior controls in general settings", () => {
    render(<GeneralSettings />, { wrapper: createWrapper() });

    expect(screen.queryByRole("switch", { name: "Ctrl-click opens Web Preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Open original article links in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Open links in background" })).not.toBeInTheDocument();
  });
});
