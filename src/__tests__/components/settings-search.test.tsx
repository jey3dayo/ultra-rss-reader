import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createSampleAccounts } from "@tests/helpers/api-fixtures";
import { createQueryWrapper, createWrapper } from "@tests/helpers/create-wrapper";
import { createDeferred } from "@tests/helpers/deferred";
import { setupTauriMocks } from "@tests/helpers/tauri-mocks";
import { type ComponentType, lazy, Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { CommandPalette } from "@/components/reader/command-palette";
import { SettingsModal } from "@/components/settings/settings-modal";
import { SettingsModalView } from "@/components/settings/settings-modal-view";
import i18n from "@/lib/i18n";
import { queryKeys } from "@/lib/query/query-invalidation";
import { buildSettingsSearchItems, getSettingsSearchActionTarget } from "@/lib/settings/settings-search-catalog";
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
    vi.unstubAllGlobals();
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
    { language: "ja", prefix: "", alreadyOpen: false },
    { language: "ja", prefix: ">", alreadyOpen: false },
    { language: "en", prefix: "", alreadyOpen: false },
    { language: "en", prefix: ">", alreadyOpen: false },
    { language: "ja", prefix: "", alreadyOpen: true },
    { language: "en", prefix: ">", alreadyOpen: true },
  ] as const)(
    "lands on the MCP heading from search ($language, prefix: $prefix, alreadyOpen: $alreadyOpen)",
    async ({ language, prefix, alreadyOpen }) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      const tSettings = i18n.getFixedT(language, "settings");
      const account = {
        ...createSampleAccounts()[0],
        id: "local",
        name: "Local fixture",
        kind: "Local",
        server_url: null,
      };
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return [account];
        if (cmd === "get_local_mcp_access") {
          return {
            status: "disabled",
            read_granted: false,
            organization_granted: false,
            organization_status: "disabled",
            legacy_inbox_only: false,
            command: null,
          };
        }
        return undefined;
      });
      const { queryClient, wrapper } = createQueryWrapper();
      queryClient.setQueryData(queryKeys.accounts.root, [account]);
      if (alreadyOpen) {
        useUiStore.setState({ commandPaletteOpen: false });
        useUiStore.getState().openSettings("general");
        render(<SearchHarness />, { wrapper });
        await screen.findByRole("dialog", { name: tSettings("preferences") });
        act(() => useUiStore.getState().openCommandPalette());
      } else {
        render(<SearchHarness />, { wrapper });
      }

      const label = tSettings("nav.mcp");
      const placeholder = i18n.getFixedT(language, "reader")("command_palette.placeholder");
      await user.type(await screen.findByPlaceholderText(placeholder), `${prefix}${label}`);
      await user.click(await screen.findByRole("option", { name: label }));

      const settings = await screen.findByRole("dialog", { name: tSettings("preferences") });
      const heading = within(settings).getByRole("heading", { name: label });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(heading).toHaveAttribute("data-settings-control", "mcp-account");
      expect(heading).toHaveClass("focus:ring-2", "focus:ring-focus-ring");
      expect(await within(settings).findByText("Local fixture", { selector: "strong" })).toBeVisible();
      expect(useUiStore.getState().settingsCategory).toBe("mcp");
      expect(useUiStore.getState().toastMessage).toBeNull();
    },
  );

  it.each(["ja", "en"] as const)(
    "lands on the normal MCP heading from search on Store installations (%s)",
    async (language) => {
      await i18n.changeLanguage(language);
      vi.stubGlobal("__URR_MICROSOFT_STORE_BUILD__", true);
      const user = userEvent.setup();
      const tSettings = i18n.getFixedT(language, "settings");
      const account = {
        ...createSampleAccounts()[0],
        id: "local",
        name: "Local fixture",
        kind: "Local",
        server_url: null,
      };
      setupTauriMocks((cmd) => {
        if (cmd === "list_accounts") return [account];
        if (cmd === "get_local_mcp_access") {
          return {
            status: "disabled",
            read_granted: false,
            organization_granted: false,
            organization_status: "disabled",
            legacy_inbox_only: false,
            command: null,
          };
        }
        return undefined;
      });
      const { queryClient, wrapper } = createQueryWrapper();
      queryClient.setQueryData(queryKeys.accounts.root, [account]);
      render(<SearchHarness />, { wrapper });

      const label = tSettings("nav.mcp");
      const placeholder = i18n.getFixedT(language, "reader")("command_palette.placeholder");
      await user.type(screen.getByPlaceholderText(placeholder), `>${label}`);
      await user.click(await screen.findByRole("option", { name: label }));

      const settings = await screen.findByRole("dialog", { name: tSettings("preferences") });
      const heading = within(settings).getByRole("heading", { name: label });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(heading).toHaveAttribute("data-settings-control", "mcp-account");
      expect(heading).toHaveClass("focus:ring-2", "focus:ring-focus-ring");
      expect(await within(settings).findByText("Local fixture", { selector: "strong" })).toBeVisible();
      expect(useUiStore.getState().settingsCategory).toBe("mcp");
      expect(useUiStore.getState().toastMessage).toBeNull();
    },
  );

  it("focuses the sync folder heading from the sync search catalog without an unavailable warning", async () => {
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

    await user.type(screen.getByRole("combobox"), ">icloud");
    await user.click(await screen.findByRole("option", { name: "同期" }));

    const settings = await screen.findByRole("dialog", { name: "設定" });
    const heading = within(settings).getByRole("heading", { name: "端末間の同期" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute("data-settings-control", "sync-folder");
    expect(heading).toHaveClass("focus:ring-2", "focus:ring-focus-ring");
    expect(useUiStore.getState().settingsCategory).toBe("sync");
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it.each([
    { language: "ja", prefix: "" },
    { language: "ja", prefix: ">" },
    { language: "en", prefix: "" },
    { language: "en", prefix: ">" },
  ] as const)(
    "lands on named migration headings with visible focus and tabs to their controls ($language, prefix: $prefix)",
    async ({ language, prefix }) => {
      await i18n.changeLanguage(language);
      const user = userEvent.setup();
      const tSettings = i18n.getFixedT(language, "settings");
      const placeholder = i18n.getFixedT(language, "reader")("command_palette.placeholder");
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
      const fixtures = [
        {
          query: { ja: "設定プロファイル", en: "settings profile" },
          label: tSettings("data.settings_profile"),
          control: "settings-profile",
          nextKeys: [
            "data.settings_profile_info_aria_label",
            "data.settings_profile_export",
            "data.settings_profile_import",
          ],
        },
        {
          query: { ja: "OPML", en: "opml" },
          label: tSettings("data.opml_target"),
          control: "opml-transfer",
          nextKeys: ["account.export_opml", "account.import_opml"],
        },
        {
          query: { ja: "フィードタグ移行", en: "feed tag transfer" },
          label: tSettings("data.feed_tag_transfer_target"),
          control: "feed-tag-transfer",
          nextKeys: ["feed_tag_file.info_aria_label", "feed_tag_file.export", "feed_tag_file.select"],
        },
      ] as const;

      for (const fixture of fixtures) {
        const query = fixture.query[language];
        await user.type(await screen.findByPlaceholderText(placeholder), `${prefix}${query}`);
        await user.click(await screen.findByRole("option", { name: fixture.label }));

        const settings = await screen.findByRole("dialog", { name: tSettings("preferences") });
        const heading = within(settings).getByRole("heading", { name: fixture.label });
        await waitFor(() => expect(heading).toHaveFocus());
        expect(heading.closest("details")).toHaveAttribute("open");
        expect(heading).toBeVisible();
        expect(heading.tagName).toBe("H3");
        expect(heading).toHaveAttribute("data-settings-control", fixture.control);
        expect(heading).toHaveClass("focus:ring-2", "focus:ring-focus-ring");
        expect(useUiStore.getState().toastMessage).toBeNull();

        for (const nextKey of fixture.nextKeys) {
          await user.tab();
          expect(document.activeElement).toHaveAccessibleName(tSettings(nextKey));
        }
        act(() => useUiStore.getState().openCommandPalette());
      }
    },
  );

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

describe("settings search target ids", () => {
  it("keeps search target ids and their categories unchanged", () => {
    const expectedTargets = {
      language: "general",
      "unread-badge": "general",
      "show-sidebar-unread": "general",
      "show-sidebar-starred": "general",
      "show-sidebar-recent-articles": "general",
      "show-sidebar-tags": "general",
      "hide-empty-feed-tags": "general",
      "hide-empty-article-tags": "general",
      "mcp-account": "mcp",
      "sync-folder": "sync",
      "settings-profile": "sync",
      "opml-transfer": "sync",
      "feed-tag-transfer": "sync",
      "manage-labels": "labels",
      "startup-folder-expansion": "general",
      theme: "appearance",
      "font-style": "appearance",
      "font-size": "appearance",
      "sidebar-density": "appearance",
      "opaque-sidebars": "appearance",
      "display-favicons": "appearance",
      "grayscale-favicons": "appearance",
      "show-unread-count": "appearance",
      "show-starred-count": "appearance",
      "list-selection-style": "appearance",
      "image-previews": "appearance",
      "text-preview": "appearance",
      "dim-archived": "appearance",
      "reading-sort": "reading",
      "group-by": "reading",
      "open-first-article-on-feed-selection": "reading",
      "scroll-to-top-on-change": "reading",
      "after-reading": "reading",
      "ask-before-mark-all": "reading",
      "display-preset": "reading",
      "open-links": "reading",
      "web-preview-keep-focus": "reading",
      "window-always-on-top": "reading",
    } as const;

    for (const [id, category] of Object.entries(expectedTargets)) {
      expect(getSettingsSearchActionTarget(`setting:${id}`)).toEqual({ id, category });
    }
  });

  it("finds the dim read articles setting by its 既読 synonym", () => {
    const items = buildSettingsSearchItems(i18n.getFixedT("ja", "settings"));
    expect(items.find((item) => item.id === "setting:dim-archived")?.keywords).toContain("既読");
  });
});
