import { act, cleanup, renderHook } from "@testing-library/react";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { useArticleViewUiState } from "@/components/reader/hooks/article/use-article-view-ui-state";
import { useArticleListUiState } from "@/components/reader/hooks/article-list/use-article-list-ui-state";
import { useCommandPaletteUiState } from "@/components/reader/hooks/command-palette/use-command-palette-ui-state";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";

setupBrowserTestDom();

afterEach(async () => {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

describe("reader UI state hooks", () => {
  beforeEach(() => {
    useUiStore.setState(useUiStore.getInitialState());
    usePlatformStore.setState(usePlatformStore.getInitialState());
    usePreferencesStore.setState({ prefs: {}, loaded: true });
  });

  it("keeps article view public return names while reading the shared UI store slice", () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      contentMode: "browser",
      browserUrl: "https://example.com/article",
      viewMode: "starred",
    });
    usePreferencesStore.setState({
      prefs: { after_reading: "after_1s" },
      loaded: true,
    });

    const { result } = renderHook(() => useArticleViewUiState());

    expect(result.current.contentMode).toBe("browser");
    expect(result.current.browserUrl).toBe("https://example.com/article");
    expect(result.current.viewMode).toBe("starred");
    expect(result.current.afterReading).toBe("after_1s");
    expect(result.current.closeBrowser).toBe(useUiStore.getState().closeBrowser);
    expect(result.current.clearArticle).toBe(useUiStore.getState().clearArticle);

    act(() => {
      result.current.closeBrowser();
    });

    expect(result.current.contentMode).toBe("empty");
    expect(result.current.browserUrl).toBeNull();
  });

  it("falls back to defaults for invalid article list preference values", () => {
    usePreferencesStore.setState({
      prefs: { image_previews: "huge", reading_sort: "sideways", group_by: "week" },
      loaded: true,
    });

    const { result } = renderHook(() => useArticleListUiState());

    expect(result.current.imagePreviews).toBe("medium");
    expect(result.current.sortUnread).toBe("newest_first");
    expect(result.current.groupBy).toBe("date");
  });

  it("retains current and legacy article list shortcuts while excluding unrelated preferences", () => {
    const shortcuts = { shortcut_next_article: "Shift+J", shortcut_view_in_browser: "B" };
    usePreferencesStore.setState({ prefs: { ...shortcuts, reading_sort: "oldest_first", shortcut_unknown: "X" } });

    const { result } = renderHook(() => useArticleListUiState());

    expect(result.current.keyboardPrefs).toEqual(shortcuts);
  });

  it.each([
    { loaded: true, loadError: false, flag: true, available: true, known: true },
    { loaded: true, loadError: false, flag: false, available: false, known: true },
    { loaded: true, loadError: false, flag: undefined, available: false, known: false },
    { loaded: false, loadError: false, flag: true, available: true, known: false },
    { loaded: true, loadError: true, flag: true, available: true, known: false },
  ])(
    "reports manual update availability for loaded=$loaded loadError=$loadError flag=$flag",
    ({ loaded, loadError, flag, available, known }) => {
      usePlatformStore.setState({
        loaded,
        loadError,
        platform: { ...usePlatformStore.getState().platform, manual_update_check_available: flag },
      });

      const { result } = renderHook(() => useCommandPaletteUiState());

      expect(result.current.manualUpdateCheckAvailable).toBe(available);
      expect(result.current.manualUpdateCheckAvailabilityKnown).toBe(known);
    },
  );

  it("keeps command palette public return names while reading the shared UI store slice", () => {
    useUiStore.setState({
      ...useUiStore.getInitialState(),
      commandPaletteOpen: true,
      selectedAccountId: "acc-1",
      syncProgress: {
        status: "running",
        sessionId: 1,
        kind: "manual_all",
        stage: "started",
        total: 0,
        completed: 0,
        currentAccountName: null,
        activeAccountIds: new Set(),
        lastSettledSessionId: 0,
      },
    });
    usePlatformStore.setState({
      platform: {
        kind: "macos",
        capabilities: {
          supports_reading_list: true,
          supports_background_browser_open: true,
          supports_runtime_window_icon_replacement: true,
          supports_native_browser_navigation: true,
          uses_dev_file_credentials: false,
        },
      },
    });
    usePreferencesStore.setState({
      prefs: { shortcut_open_command_palette: "Meta+K" },
      loaded: true,
    });

    const { result } = renderHook(() => useCommandPaletteUiState());

    expect(result.current.open).toBe(true);
    expect(result.current.selectedAccountId).toBe("acc-1");
    expect(result.current.platformKind).toBe("macos");
    expect(result.current.shortcutPrefs).toEqual({
      shortcut_open_command_palette: "Meta+K",
    });
    expect(result.current.closeCommandPalette).toBe(useUiStore.getState().closeCommandPalette);
    expect(result.current.selectArticle).toBe(useUiStore.getState().selectArticle);

    act(() => {
      result.current.closeCommandPalette();
    });

    expect(result.current.open).toBe(false);
  });
});
