import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { createTauriMockCallRecorder, setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { GeneralSettings } from "@/components/settings/general-settings";
import { InfoSettings } from "@/components/settings/info-settings";
import { ReleaseNotesDialog } from "@/components/settings/release-notes-dialog";
import { Dialog, DialogContent, DialogTitle } from "@/design-system";
import { executeAction } from "@/lib/actions";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useReleaseNotesStore } from "@/stores/release-notes-store";
import { useUiStore } from "@/stores/ui-store";
import { version as appVersion } from "../../../package.json";

describe("GeneralSettings and InfoSettings", () => {
  beforeEach(() => {
    setupTauriMocks();
    usePreferencesStore.setState({ prefs: {}, loaded: true });
    usePlatformStore.setState(usePlatformStore.getInitialState());
    useUiStore.setState(useUiStore.getInitialState());
    useReleaseNotesStore.setState(useReleaseNotesStore.getInitialState());
  });

  it.each([false, undefined])("hides update check when platform capability is unavailable (%s)", (available) => {
    usePlatformStore.setState((state) => ({
      ...state,
      platform: { ...state.platform, manual_update_check_available: available },
    }));

    render(<InfoSettings />, { wrapper: createWrapper() });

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

    render(<InfoSettings />, { wrapper: createWrapper() });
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
      render(<InfoSettings />, { wrapper: createWrapper() });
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

  it("opens the installed release from history inside settings and offers GitHub as a secondary action", async () => {
    const user = userEvent.setup();
    const { calls, handler } = createTauriMockCallRecorder((cmd) =>
      cmd === "get_release_history"
        ? { releases: [{ version: appVersion, body: "## 🚀 Features\n- An app setting" }], has_more: false }
        : null,
    );
    setupTauriMocks(handler);
    const onSettingsOpenChange = vi.fn();

    render(
      <Dialog open onOpenChange={onSettingsOpenChange}>
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <InfoSettings />
          <ReleaseNotesDialog />
        </DialogContent>
      </Dialog>,
      { wrapper: createWrapper() },
    );
    const trigger = screen.getByRole("button", { name: "View release notes" });
    await user.click(trigger);
    const history = await screen.findByRole("dialog", { name: "Version history" });
    await waitFor(() => expect(within(history).queryByRole("status")).toBeNull());
    await user.click(within(history).getByRole("button", { name: `v${appVersion} Installed An app setting` }));
    const dialog = await screen.findByRole("dialog", { name: `Release notes for v${appVersion}` });
    expect(await within(dialog).findByText("An app setting")).toBeVisible();
    expect(calls).toContainEqual({ cmd: "get_release_history", args: { page: 1 } });
    expect(calls).not.toContainEqual(expect.objectContaining({ cmd: "get_release_notes" }));
    expect(calls).not.toContainEqual(expect.objectContaining({ cmd: "plugin:opener|open_url" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus());

    const openOnGitHub = within(dialog).getByRole("button", { name: "Open on GitHub" });
    await user.tab({ shift: true });
    expect(openOnGitHub).toHaveFocus();
    await user.keyboard("{Enter}");
    const url = `https://github.com/jey3dayo/ultra-rss-reader/releases/tag/v${appVersion}`;
    await waitFor(() => {
      expect(calls).toContainEqual({
        cmd: "plugin:opener|open_url",
        args: { url },
      });
    });

    setupTauriMocks(() => {
      throw new Error("opener unavailable");
    });
    await user.click(openOnGitHub);

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(`Couldn't open the browser. Enter ${url}`);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: `Release notes for v${appVersion}` })).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(onSettingsOpenChange).not.toHaveBeenCalled();
  });

  it("renders sidebar section switches and updates preferences", async () => {
    const user = userEvent.setup();

    render(<GeneralSettings />, { wrapper: createWrapper() });

    const unread = screen.getByRole("switch", { name: "Show unread in sidebar" });
    const starred = screen.getByRole("switch", { name: "Show starred in sidebar" });
    const recent = screen.getByRole("switch", { name: "Show recently viewed in sidebar" });
    const tags = screen.getByRole("switch", { name: "Show article tags in sidebar" });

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

  it("saves and restores the hide-empty tag switches independently", async () => {
    const user = userEvent.setup();
    const stored: Record<string, string> = {};
    setupTauriMocks((cmd, args) => {
      if (cmd === "set_preference") {
        stored[String(args.key)] = String(args.value);
        return null;
      }
      if (cmd === "get_preferences") return { ...stored };
      return undefined;
    });

    const { unmount } = render(<GeneralSettings />, { wrapper: createWrapper() });
    const feedTags = screen.getByRole("switch", {
      name: "Hide empty feed tags in sidebar (unread view also hides tags with no unread)",
    });
    const articleTags = screen.getByRole("switch", { name: "Hide empty article tags in sidebar" });
    expect(feedTags).not.toBeChecked();
    expect(articleTags).not.toBeChecked();

    await user.click(feedTags);
    await waitFor(() => expect(stored.hide_empty_feed_tags).toBe("true"));
    expect(feedTags).toBeChecked();
    expect(articleTags).not.toBeChecked();
    expect(stored.hide_empty_article_tags).toBeUndefined();

    await user.click(articleTags);
    await waitFor(() => expect(stored.hide_empty_article_tags).toBe("true"));
    expect(articleTags).toBeChecked();

    await user.click(feedTags);
    await waitFor(() => expect(stored.hide_empty_feed_tags).toBe("false"));
    expect(feedTags).not.toBeChecked();
    expect(articleTags).toBeChecked();

    unmount();
    usePreferencesStore.setState({
      prefs: {},
      loaded: false,
      pendingPreferenceSaves: 0,
      failedPreferenceSaveKeys: [],
    });
    await act(async () => {
      await usePreferencesStore.getState().loadPreferences();
    });
    render(<GeneralSettings />, { wrapper: createWrapper() });

    expect(
      screen.getByRole("switch", {
        name: "Hide empty feed tags in sidebar (unread view also hides tags with no unread)",
      }),
    ).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Hide empty article tags in sidebar" })).toBeChecked();
  });

  it("does not expose the retired global startup sync control even when its value is stored", () => {
    usePreferencesStore.setState({ prefs: { sync_on_startup: "true" } });
    render(<GeneralSettings />, { wrapper: createWrapper() });

    expect(
      screen.queryByRole("switch", { name: /Sync when the app starts|general\.sync_on_startup/u }),
    ).not.toBeInTheDocument();
  });

  it("shows a stored only_inbox unread badge preference as selected-account unread without rewriting it", async () => {
    const user = userEvent.setup();
    const { calls, handler } = createTauriMockCallRecorder(() => null);
    setupTauriMocks(handler);
    usePreferencesStore.setState({ prefs: { unread_badge: "only_inbox" }, loaded: true });

    render(<GeneralSettings />, { wrapper: createWrapper() });

    const badge = screen.getByRole("combobox", { name: "Unread count badge" });
    expect(badge).toHaveTextContent("Selected account unread");
    await user.click(badge);
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
      "Don't display",
      "Selected account unread",
    ]);
    expect(usePreferencesStore.getState().prefs.unread_badge).toBe("only_inbox");
    expect(calls.filter(({ cmd }) => cmd === "set_preference")).toEqual([]);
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
