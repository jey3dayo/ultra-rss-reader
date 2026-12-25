import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { type ComponentType, lazy, Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "@/components/reader/command-palette";
import { SettingsModal } from "@/components/settings/settings-modal";
import { SettingsModalView } from "@/components/settings/settings-modal-view";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

const settingsLoad = vi.hoisted(() => ({ pending: null as Promise<void> | null }));

vi.mock("@/lib/i18n-resources", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/i18n-resources")>();
  return {
    ...real,
    loadI18nResourceNamespace: async (...args: Parameters<typeof real.loadI18nResourceNamespace>) => {
      if (args[1] === "settings" && settingsLoad.pending !== null) {
        await settingsLoad.pending;
      }
      return real.loadI18nResourceNamespace(...args);
    },
  };
});

function SearchHarness({ Modal = SettingsModal }: { Modal?: ComponentType }) {
  const settingsOpen = useUiStore((state) => state.settingsOpen);
  const commandPaletteOpen = useUiStore((state) => state.commandPaletteOpen);
  return (
    <>
      {settingsOpen && (
        <Suspense fallback={null}>
          <Modal />
        </Suspense>
      )}
      {commandPaletteOpen && <CommandPalette />}
    </>
  );
}

describe("Settings search from the command palette", () => {
  beforeEach(() => {
    vi.stubEnv("DEV", false);
    Element.prototype.scrollIntoView = vi.fn();
    useUiStore.setState({ ...useUiStore.getInitialState(), commandPaletteOpen: true });
    usePreferencesStore.setState({ prefs: {}, pendingPreferenceSaves: 0, failedPreferenceSaveKeys: [] });
    setupTauriMocks((cmd) => {
      if (cmd === "get_preferences") return {};
      if (cmd === "list_accounts" || cmd === "list_tags") return [];
      return undefined;
    });
  });

  afterEach(async () => {
    settingsLoad.pending = null;
    useUiStore.setState(useUiStore.getInitialState());
    usePreferencesStore.setState(usePreferencesStore.getInitialState());
    await i18n.changeLanguage("en");
  });

  it.each([
    { language: "en", query: "text size", key: "appearance.font_size", role: "combobox", category: "appearance" },
    { language: "ja", query: "最前面", key: "reading.window_always_on_top", role: "switch", category: "reading" },
  ] as const)("opens a closed settings dialog and focuses the translated control ($language)", async (fixture) => {
    await i18n.changeLanguage(fixture.language);
    const user = userEvent.setup();
    const label = i18n.getFixedT(fixture.language, "settings")(fixture.key);
    i18n.removeResourceBundle("en", "settings");
    i18n.removeResourceBundle("ja", "settings");
    const load = createDeferred<void>();
    settingsLoad.pending = load.promise;
    render(<SearchHarness />, { wrapper: createWrapper() });

    expect(screen.getByRole("option", { name: i18n.t("reader:shortcuts.open_settings") })).toBeInTheDocument();
    await user.type(screen.getByRole("combobox"), `>${fixture.query}`);
    expect(screen.queryByRole("option", { name: label })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: fixture.key })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveFocus();

    await act(async () => load.resolve());
    await user.click(await screen.findByRole("option", { name: label }));

    const settings = await screen.findByRole("dialog", { name: i18n.t("settings:preferences") });
    await waitFor(() => expect(within(settings).getByRole(fixture.role, { name: label })).toHaveFocus());
    expect(useUiStore.getState().settingsCategory).toBe(fixture.category);
    expect(useUiStore.getState().commandPaletteOpen).toBe(false);
  });

  it.each([
    { query: "icloud", label: "同期", control: "sync-folder" },
    { query: "設定の書き出し", label: "設定プロファイル（JSON）", control: "settings-profile" },
    { query: "JSON移行", label: "フィードタグ（JSON）", control: "feed-tag-transfer" },
  ])("focuses the $control target from the sync search catalog without an unavailable warning", async (fixture) => {
    await i18n.changeLanguage("ja");
    const user = userEvent.setup();
    const account = {
      ...createSampleAccounts()[1],
      id: "remote",
      name: "FreshRSS fixture",
      kind: "FreshRss",
      server_url: "https://reader.example.test",
    };
    setupTauriMocks((cmd) => {
      if (cmd === "list_accounts") return [account];
      if (cmd === "get_database_info") {
        return { db_size_bytes: 1024, wal_size_bytes: 0, shm_size_bytes: 0, total_size_bytes: 1024 };
      }
      if (cmd === "get_credential_storage") return { storage: "os_keychain", configurable: true };
      return undefined;
    });
    const { queryClient, wrapper } = createQueryWrapper();
    queryClient.setQueryData(queryKeys.accounts.root, [account]);
    render(<SearchHarness />, { wrapper });

    await user.type(screen.getByRole("combobox"), `>${fixture.query}`);
    await user.click(await screen.findByRole("option", { name: fixture.label }));

    await screen.findByRole("dialog", { name: "環境設定" });
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-settings-control", fixture.control));
    expect(useUiStore.getState().settingsCategory).toBe("sync");
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it("navigates within an already open settings dialog and respects a pending-save lock", async () => {
    const user = userEvent.setup();
    useUiStore.setState({ commandPaletteOpen: false });
    useUiStore.getState().openSettings("general");
    usePreferencesStore.setState({ pendingPreferenceSaves: 1 });
    render(<SearchHarness />, { wrapper: createWrapper() });
    await screen.findByRole("dialog", { name: "Settings" });
    act(() => useUiStore.getState().openCommandPalette());

    const selectFontSize = async () => {
      const combo = await screen.findByPlaceholderText(i18n.t("reader:command_palette.placeholder"));
      await user.type(combo, ">font-size");
      await user.click(await screen.findByRole("option", { name: i18n.t("settings:appearance.font_size") }));
    };
    await selectFontSize();
    await waitFor(() => expect(useUiStore.getState().toastMessage?.severity).toBe("warning"));
    expect(useUiStore.getState().settingsCategory).toBe("general");

    act(() => {
      usePreferencesStore.setState({ pendingPreferenceSaves: 0 });
      useUiStore.getState().openCommandPalette();
    });
    await selectFontSize();

    const settings = await screen.findByRole("dialog", { name: "Settings" });
    await waitFor(() =>
      expect(within(settings).getByRole("combobox", { name: i18n.t("settings:appearance.font_size") })).toHaveFocus(),
    );
    expect(useUiStore.getState().settingsCategory).toBe("appearance");
  });

  it.each([false, true])("handles a target queued before settings finishes loading (locked: %s)", async (locked) => {
    const user = userEvent.setup();
    const modal = createDeferred<{ default: typeof SettingsModal }>();
    const LazySettingsModal = lazy(() => modal.promise);
    const label = i18n.t("settings:appearance.font_size");
    const targetFocused = vi.fn();
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.dataset.settingsControl === "font-size") targetFocused();
    };
    document.addEventListener("focusin", onFocus);
    try {
      render(<SearchHarness Modal={LazySettingsModal} />, { wrapper: createWrapper() });
      act(() => useUiStore.getState().openSettings("general"));
      expect(screen.queryByRole("dialog", { name: "Settings" })).not.toBeInTheDocument();
      if (locked) act(() => usePreferencesStore.setState({ pendingPreferenceSaves: 1 }));

      await user.type(screen.getByRole("combobox"), ">font-size");
      await user.click(await screen.findByRole("option", { name: label }));

      expect(useUiStore.getState().settingsSearchRequest).toMatchObject({ id: "font-size", initial: false });
      expect(useUiStore.getState().commandPaletteOpen).toBe(false);
      await act(async () => modal.resolve({ default: SettingsModal }));

      const settings = await screen.findByRole("dialog", { name: "Settings" });
      expect(useUiStore.getState().settingsSearchRequest).toBeNull();
      if (locked) {
        expect(useUiStore.getState().toastMessage?.message).toBe(i18n.t("settings:search_locked"));
        act(() => usePreferencesStore.setState({ pendingPreferenceSaves: 0 }));
        expect(useUiStore.getState().settingsCategory).toBe("general");
        expect(targetFocused).not.toHaveBeenCalled();
        return;
      }
      await waitFor(() => expect(useUiStore.getState().settingsCategory).toBe("appearance"));
      const target = within(settings).getByRole("combobox", { name: label });
      await waitFor(() => expect(document.activeElement === target).toBe(true));
      expect(targetFocused).toHaveBeenCalledTimes(1);

      const close = within(settings).getByRole("button", { name: i18n.t("settings:close_preferences") });
      close.focus();
      act(() => useUiStore.getState().showToast("Another notification"));
      expect(document.activeElement === close).toBe(true);
      expect(targetFocused).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("focusin", onFocus);
    }
  });

  it("does not claim a disabled control received initial focus", async () => {
    const onFocusResult = vi.fn();
    const request = { id: "theme", category: "appearance", initial: true } as const;
    render(
      <SettingsModalView
        open
        title="Settings"
        closeLabel="Close settings"
        navigation={null}
        accountsNavigation={null}
        content={
          <button type="button" data-settings-control="theme" disabled>
            Theme
          </button>
        }
        onClose={() => {}}
        onOpenChange={() => {}}
        focusRequest={request}
        onFocusResult={onFocusResult}
      />,
    );
    await waitFor(() => expect(onFocusResult).toHaveBeenCalledWith(request, false));
    expect(screen.getByRole("button", { name: "Theme" })).not.toHaveFocus();
  });
});
