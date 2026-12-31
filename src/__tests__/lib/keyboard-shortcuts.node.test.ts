import { Result } from "@praha/byethrow";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { APP_ACTIONS, type AppActionAvailabilityContext, isAppActionAvailable } from "@/lib/app-actions";
import {
  buildKeyToActionMap,
  formatKeyAsNativeAccelerator,
  formatKeyForDisplay,
  getRenamedShortcutPreferenceKey,
  getShortcutConflict,
  type KeyToActionMap,
  keyboardEvents,
  normalizeRecordedShortcutKey,
  resolveKeyboardAction,
  shortcutDefinitions,
} from "@/lib/keyboard/keyboard-shortcuts";

describe("keyboard shortcut resolver", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves i to open the subscriptions index", () => {
    const result = resolveKeyboardAction({
      key: "i",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "open-subscriptions-index" });
  });

  it("opens settings on command comma even when an input is focused", () => {
    const result = resolveKeyboardAction({
      key: ",",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "INPUT",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "open-settings" });
  });

  it.each(["x", ""] as const)(
    "keeps Cmd+Comma as the fixed settings shortcut when open_settings has custom binding %j",
    (shortcut) => {
      const keyToAction = buildKeyToActionMap({
        shortcut_open_settings: shortcut,
      });

      expect(keyToAction.get("x")).toBeUndefined();
      expect(keyToAction.get("⌘,")).toBeUndefined();

      const result = resolveKeyboardAction({
        key: ",",
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        targetTag: "INPUT",
        selectedArticleId: null,
        contentMode: "empty",
        viewMode: "all",
        keyToAction,
      });

      expect(Result.unwrap(result)).toEqual({ type: "open-settings" });
    },
  );

  it("ignores a single-key open settings remap when an input is focused", () => {
    const result = resolveKeyboardAction({
      key: "o",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "INPUT",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      keyToAction: buildKeyToActionMap({
        shortcut_open_settings: "o",
      }),
    });

    expect(Result.unwrapError(result)).toBe("ignored_input");
  });

  it("only exempts the platform settings shortcut from conflicts for open_settings", () => {
    expect(getShortcutConflict("open_settings", "⌘+r", {})).toEqual({ type: "native_menu" });
    expect(getShortcutConflict("open_settings", "⌘+k", {})).toEqual({
      type: "duplicate",
      actionId: "open_command_palette",
    });
  });

  it("resolves a custom open_settings key as ignored_input in text inputs and open-settings elsewhere", () => {
    const keyToAction: KeyToActionMap = new Map([["o", "open_settings"]]);

    const textInputResult = resolveKeyboardAction({
      key: "o",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "INPUT",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      keyToAction,
    });
    const nonTextResult = resolveKeyboardAction({
      key: "o",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      keyToAction,
    });

    expect(Result.unwrapError(textInputResult)).toBe("ignored_input");
    expect(Result.unwrap(nonTextResult)).toEqual({ type: "open-settings" });
  });

  it("uses Cmd as the macOS runtime primary modifier", () => {
    const cmdResult = resolveKeyboardAction({
      key: "k",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      platformKind: "macos",
    });
    const ctrlResult = resolveKeyboardAction({
      key: "k",
      metaKey: false,
      ctrlKey: true,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      platformKind: "macos",
    });

    expect(Result.unwrap(cmdResult)).toEqual({ type: "open-command-palette" });
    expect(Result.unwrapError(ctrlResult)).toBe("no_action");
  });

  it.each(["windows", "linux"] as const)("uses Ctrl as the %s runtime primary modifier", (platformKind) => {
    const ctrlResult = resolveKeyboardAction({
      key: "k",
      metaKey: false,
      ctrlKey: true,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      platformKind,
    });
    const metaResult = resolveKeyboardAction({
      key: "k",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      platformKind,
    });

    expect(Result.unwrap(ctrlResult)).toEqual({ type: "open-command-palette" });
    expect(Result.unwrapError(metaResult)).toBe("no_action");
  });

  it("ignores Cmd+Shift+R in both dev and non-dev builds", () => {
    const resolveCmdShiftR = () =>
      resolveKeyboardAction({
        key: "R",
        metaKey: true,
        ctrlKey: false,
        shiftKey: true,
        targetTag: "DIV",
        selectedArticleId: null,
        contentMode: "reader",
        viewMode: "all",
      });

    vi.stubEnv("DEV", true);
    expect(Result.unwrapError(resolveCmdShiftR())).toBe("no_action");

    vi.stubEnv("DEV", false);
    expect(Result.unwrapError(resolveCmdShiftR())).toBe("no_action");
  });

  it("resolves Cmd+Backslash to toggle the sidebar", () => {
    const result = resolveKeyboardAction({
      key: "\\",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "toggle-sidebar" });
  });

  it("resolves Cmd+1 to show unread articles", () => {
    const result = resolveKeyboardAction({
      key: "1",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "set-view-mode",
      mode: "unread",
    });
  });

  it("resolves Cmd+2 to show all articles", () => {
    const result = resolveKeyboardAction({
      key: "2",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "unread",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "set-view-mode",
      mode: "all",
    });
  });

  it("resolves Cmd+3 to show starred articles", () => {
    const result = resolveKeyboardAction({
      key: "3",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "set-view-mode",
      mode: "starred",
    });
  });

  it("resolves h to navigate-feed backward", () => {
    const result = resolveKeyboardAction({
      key: "h",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "navigate-feed",
      direction: -1,
    });
  });

  it("resolves l to navigate-feed forward", () => {
    const result = resolveKeyboardAction({
      key: "l",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "navigate-feed",
      direction: 1,
    });
  });

  it("ignores shortcuts when a text input is focused", () => {
    const result = resolveKeyboardAction({
      key: "m",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "TEXTAREA",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("ignored_input");
  });

  it("emits toggle-read for m when an article is selected", () => {
    const result = resolveKeyboardAction({
      key: "m",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "emit",
      eventName: keyboardEvents.toggleRead,
    });
  });

  it("cycles the view mode for f", () => {
    const result = resolveKeyboardAction({
      key: "f",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "unread",
    });

    expect(Result.unwrap(result)).toEqual({
      type: "set-view-mode",
      mode: "starred",
    });
  });

  it("closes the browser on escape when browser mode is active", () => {
    const result = resolveKeyboardAction({
      key: "Escape",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "browser",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "close-browser" });
  });

  it("clears the selected article on escape in reader mode", () => {
    const result = resolveKeyboardAction({
      key: "Escape",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "clear-article" });
  });

  it("ignores escape when a subscriptions workspace is open", () => {
    const result = resolveKeyboardAction({
      key: "Escape",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
      subscriptionsWorkspaceOpen: true,
    });

    expect(Result.isFailure(result)).toBe(true);
    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("formats modifier shortcuts for macOS display", () => {
    expect(formatKeyForDisplay("⌘+k", "macos")).toBe("⌘ k");
    expect(formatKeyForDisplay("⌘,", "macos")).toBe("⌘ ,");
  });

  it("formats modifier shortcuts for Windows display", () => {
    expect(formatKeyForDisplay("⌘+k", "windows")).toBe("Ctrl k");
    expect(formatKeyForDisplay("⌘,", "windows")).toBe("Ctrl ,");
  });

  it("formats frontend platform modifiers as native accelerators", () => {
    expect(formatKeyAsNativeAccelerator("⌘+k")).toBe("CmdOrCtrl+K");
    expect(formatKeyAsNativeAccelerator("⌘,")).toBe("CmdOrCtrl+,");
    expect(formatKeyAsNativeAccelerator("Shift+⌘+\\")).toBe("Shift+CmdOrCtrl+\\");
  });

  it("keeps renamed shortcut action ids on the current binding path", () => {
    const keyToAction = buildKeyToActionMap({
      shortcut_view_in_browser: "x",
      shortcut_open_browser: "y",
    });

    expect(getRenamedShortcutPreferenceKey("shortcut_view_in_browser")).toBe("shortcut_open_in_app_browser");
    expect(getRenamedShortcutPreferenceKey("shortcut_open_browser")).toBe("shortcut_open_external_browser");
    expect(keyToAction.get("x")).toBe("open_in_app_browser");
    expect(keyToAction.get("y")).toBe("open_external_browser");
  });

  it("keeps action availability in one capability matrix for command, menu, shortcut, and dispatcher surfaces", () => {
    const baseContext: AppActionAvailabilityContext = {
      selectedAccountId: "acc-1",
      selectedArticleId: "art-1",
      contentMode: "reader",
      commandPaletteOpen: false,
      settingsOpen: false,
      shortcutsHelpOpen: false,
      isAddFeedDialogOpen: false,
    };

    expect(APP_ACTIONS).toContain("sync-all");
    expect(isAppActionAvailable("sync-all", "dispatcher", baseContext)).toBe(true);
    expect(isAppActionAvailable("check-for-updates", "nativeMenu", baseContext)).toBe(true);
    expect(isAppActionAvailable("check-for-updates", "keyboardShortcut", baseContext)).toBe(true);
    expect(isAppActionAvailable("check-for-updates", "dispatcher", baseContext)).toBe(true);
    expect(
      isAppActionAvailable("sync-all", "commandPalette", {
        ...baseContext,
        selectedAccountId: null,
      }),
    ).toBe(false);
    expect(
      isAppActionAvailable("sync-all", "nativeMenu", {
        ...baseContext,
      }),
    ).toBe(true);
    expect(
      isAppActionAvailable("toggle-star", "keyboardShortcut", {
        ...baseContext,
        selectedArticleId: null,
      }),
    ).toBe(false);
    expect(isAppActionAvailable("reload-webview", "keyboardShortcut", baseContext)).toBe(false);
    expect(
      isAppActionAvailable("mark-all-read", "commandPalette", {
        ...baseContext,
        settingsOpen: true,
      }),
    ).toBe(false);
    expect(
      isAppActionAvailable("open-settings", "commandPalette", {
        ...baseContext,
        settingsOpen: true,
      }),
    ).toBe(true);
  });

  it("disables a duplicate custom shortcut key instead of dispatching an ambiguous action", () => {
    const keyToAction = buildKeyToActionMap({
      shortcut_next_article: "x",
      shortcut_prev_article: "x",
    });

    expect(keyToAction.get("x")).toBeUndefined();

    const result = resolveKeyboardAction({
      key: "x",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
      keyToAction,
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("reports duplicate custom shortcut conflicts and leaves runtime resolution disabled", () => {
    const prefs = {
      shortcut_next_article: "x",
      shortcut_prev_article: "x",
    };

    expect(getShortcutConflict("prev_article", "x", prefs)).toEqual({
      type: "duplicate",
      actionId: "next_article",
    });
    expect(buildKeyToActionMap(prefs).get("x")).toBeUndefined();
  });

  it("treats platform modifier aliases as the same shortcut before saving", () => {
    const prefs = {
      shortcut_open_command_palette: "CmdOrCtrl+K",
    };

    expect(getShortcutConflict("search", "Ctrl+k", prefs)).toEqual({
      type: "duplicate",
      actionId: "open_command_palette",
    });
    expect(buildKeyToActionMap(prefs).get("⌘+k")).toBe("open_command_palette");
  });

  it.each([
    ["uppercase shifted letter", { key: "J", metaKey: false, ctrlKey: false, shiftKey: true }, "Shift+j"],
    ["lowercase letter with command", { key: "K", metaKey: true, ctrlKey: false, shiftKey: true }, "⌘+Shift+k"],
    ["shift slash question mark", { key: "?", metaKey: false, ctrlKey: false, shiftKey: true }, "Shift+?"],
  ] as const)("normalizes recorded %s shortcut values like runtime map keys", (_label, event, expected) => {
    expect(normalizeRecordedShortcutKey(event)).toBe(expected);
    expect(
      buildKeyToActionMap({
        shortcut_next_article: normalizeRecordedShortcutKey(event),
      }).get(expected),
    ).toBe("next_article");
  });

  it.each(["", "   "] as const)("treats a blank next-article shortcut override as disabled: %j", (shortcut) => {
    const keyToAction = buildKeyToActionMap({
      shortcut_next_article: shortcut,
    });

    expect(keyToAction.get(shortcut)).toBeUndefined();
    expect(keyToAction.get("j")).toBeUndefined();

    const result = resolveKeyboardAction({
      key: "j",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
      keyToAction,
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it.each(["input", "textarea"] as const)("ignores shortcuts for lowercase %s target tags", (targetTag) => {
    const result = resolveKeyboardAction({
      key: "m",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag,
      targetIsTextEditing: false,
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("ignored_input");
  });

  it("treats targetIsTextEditing as text input even when the target tag is not editable", () => {
    const result = resolveKeyboardAction({
      key: "m",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      targetIsTextEditing: true,
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("ignored_input");
  });

  it("does not fall back to the plain key when a command-modified shortcut is unmapped", () => {
    const map = buildKeyToActionMap({
      shortcut_open_command_palette: "⌘+p",
    });

    const result = resolveKeyboardAction({
      key: "k",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "empty",
      viewMode: "all",
      keyToAction: map,
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("does not fall back to the plain key when a ctrl-modified shortcut is unmapped", () => {
    const result = resolveKeyboardAction({
      key: "j",
      metaKey: false,
      ctrlKey: true,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it.each([
    ["Alt/Option modified key", { key: "j", altKey: true }],
    ["IME composition", { key: "j", isComposing: true }],
    ["IME legacy keyCode", { key: "j", keyCode: 229 }],
    ["dead key", { key: "Dead" }],
    ["unidentified key", { key: "Unidentified" }],
    ["process key", { key: "Process" }],
  ] as const)("does not resolve reader shortcuts during %s", (_label, event) => {
    const result = resolveKeyboardAction({
      key: event.key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: "altKey" in event ? event.altKey : undefined,
      isComposing: "isComposing" in event ? event.isComposing : undefined,
      keyCode: "keyCode" in event ? event.keyCode : undefined,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("resolves mapped modifier shortcuts without using the plain-key fallback", () => {
    const result = resolveKeyboardAction({
      key: "j",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "reader",
      viewMode: "all",
      keyToAction: buildKeyToActionMap({
        shortcut_next_feed: "⌘+j",
      }),
    });

    expect(Result.unwrap(result)).toEqual({
      type: "navigate-feed",
      direction: 1,
    });
  });

  it.each([
    { platformKind: "macos", modifier: "Cmd", metaKey: true, ctrlKey: false },
    { platformKind: "windows", modifier: "Ctrl", metaKey: false, ctrlKey: true },
    { platformKind: "linux", modifier: "Ctrl", metaKey: false, ctrlKey: true },
  ] as const)(
    "lets the native menu own $modifier+R on $platformKind even when Web Preview reload is remapped to it",
    ({ platformKind, metaKey, ctrlKey }) => {
      const result = resolveKeyboardAction({
        key: "r",
        metaKey,
        ctrlKey,
        shiftKey: false,
        targetTag: "DIV",
        selectedArticleId: "art-1",
        contentMode: "browser",
        viewMode: "all",
        platformKind,
        keyToAction: buildKeyToActionMap({
          shortcut_reload_webview: "⌘+r",
        }),
      });

      expect(Result.unwrapError(result)).toBe("no_action");
    },
  );

  it("does not include native menu owned shortcuts in the runtime key map", () => {
    expect(
      buildKeyToActionMap({
        shortcut_reload_webview: "⌘+r",
      }).get("⌘+r"),
    ).toBeUndefined();
  });

  it("keeps native menu owned keys as no_action even when a custom keyToAction map binds them", () => {
    const keyToAction: KeyToActionMap = new Map([["⌘+r", "reload_webview"]]);

    const result = resolveKeyboardAction({
      key: "r",
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "browser",
      viewMode: "all",
      keyToAction,
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("reports native menu owned shortcut conflicts", () => {
    expect(getShortcutConflict("reload_webview", "⌘+r", {})).toEqual({
      type: "native_menu",
    });
  });

  it("reserves F11 for fullscreen so it cannot be rebound to another action", () => {
    expect(getShortcutConflict("toggle_star", "F11", {})).toEqual({
      type: "native_menu",
    });
    expect(
      buildKeyToActionMap({
        shortcut_toggle_star: "F11",
      }).get("F11"),
    ).toBeUndefined();
  });

  it("reports the fixed settings shortcut as native menu owned for other custom shortcuts", () => {
    expect(getShortcutConflict("open_command_palette", "⌘,", {})).toEqual({
      type: "native_menu",
    });
  });

  it("does not report the locked settings shortcut as conflicting with itself", () => {
    expect(
      getShortcutConflict("open_settings", "⌘,", {
        shortcut_open_settings: "x",
      }),
    ).toBeNull();
  });

  it.each(["?", "Shift+?"] as const)(
    "reports %s as owned by shortcuts help and keeps help resolution ahead of custom bindings",
    (shortcut) => {
      const keyToAction = buildKeyToActionMap({
        shortcut_next_article: shortcut,
      });

      expect(getShortcutConflict("next_article", shortcut, {})).toEqual({
        type: "shortcuts_help",
      });
      expect(keyToAction.get(shortcut)).toBe("next_article");

      const result = resolveKeyboardAction({
        key: "?",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        targetTag: "DIV",
        selectedArticleId: "art-1",
        contentMode: "reader",
        viewMode: "all",
        keyToAction,
      });

      expect(Result.unwrap(result)).toEqual({ type: "open-shortcuts-help" });
    },
  );

  it("lets Web Preview reload use a non-native custom shortcut", () => {
    const result = resolveKeyboardAction({
      key: "e",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "browser",
      viewMode: "all",
      keyToAction: buildKeyToActionMap({
        shortcut_reload_webview: "e",
      }),
    });

    expect(Result.unwrap(result)).toEqual({ type: "reload-webview" });
  });

  it("keeps article keyboard navigation available while Web Preview is focused", () => {
    const result = resolveKeyboardAction({
      key: "j",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "browser",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "navigate-article", direction: 1 });
  });

  it.each([
    ["toggle_read", "m", keyboardEvents.toggleRead],
    ["toggle_star", "s", keyboardEvents.toggleStar],
    ["open_in_app_browser", "v", keyboardEvents.openInAppBrowser],
    ["open_external_browser", "b", keyboardEvents.openExternalBrowser],
  ] as const)("skips %s when there is no selected article and emits %s when selected", (actionId, key, eventName) => {
    const keyToAction = buildKeyToActionMap({
      [`shortcut_${actionId}`]: key,
    });
    const missingArticleResult = resolveKeyboardAction({
      key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "reader",
      viewMode: "all",
      keyToAction,
    });
    const selectedArticleResult = resolveKeyboardAction({
      key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
      keyToAction,
    });

    expect(Result.unwrapError(missingArticleResult)).toBe("missing_selected_article");
    expect(Result.unwrap(selectedArticleResult)).toEqual({
      type: "emit",
      eventName,
    });
  });

  it.each([
    ["browser mode", "browser", "art-1"],
    ["selected article", "reader", "art-1"],
    ["no selected article", "reader", null],
  ] as const)(
    "keeps close_or_clear as a noop while subscriptions workspace is open with %s",
    (_label, contentMode, selectedArticleId) => {
      const result = resolveKeyboardAction({
        key: "Escape",
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        targetTag: "DIV",
        selectedArticleId,
        contentMode,
        viewMode: "all",
        subscriptionsWorkspaceOpen: true,
      });

      expect(Result.unwrapError(result)).toBe("no_action");
    },
  );

  it.each([
    ["scroll_article_down", { key: " ", shiftKey: false }, 1],
    ["scroll_article_up", { key: " ", shiftKey: true }, -1],
  ] as const)("resolves default Space binding for %s", (actionId, keyEvent, direction) => {
    const result = resolveKeyboardAction({
      key: keyEvent.key,
      metaKey: false,
      ctrlKey: false,
      shiftKey: keyEvent.shiftKey,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrap(result)).toEqual({ type: "scroll-article", direction });
    expect(shortcutDefinitions.find((definition) => definition.id === actionId)?.defaultKey).toBe(
      keyEvent.shiftKey ? "Shift+Space" : "Space",
    );
  });

  it("fails scroll_article_down/up with missing_selected_article when no article is selected", () => {
    const downResult = resolveKeyboardAction({
      key: " ",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "reader",
      viewMode: "all",
    });
    const upResult = resolveKeyboardAction({
      key: " ",
      metaKey: false,
      ctrlKey: false,
      shiftKey: true,
      targetTag: "DIV",
      selectedArticleId: null,
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(downResult)).toBe("missing_selected_article");
    expect(Result.unwrapError(upResult)).toBe("missing_selected_article");
  });

  it("treats scroll_article_down/up as no_action while the browser overlay is active", () => {
    const result = resolveKeyboardAction({
      key: " ",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "DIV",
      selectedArticleId: "art-1",
      contentMode: "browser",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("does not intercept Space when focus is on a native-activation target", () => {
    const result = resolveKeyboardAction({
      key: " ",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      targetTag: "BUTTON",
      targetIsNativeActivation: true,
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    });

    expect(Result.unwrapError(result)).toBe("no_action");
  });

  it("blocks both scroll directions on native-activation targets without blocking other actions", () => {
    const baseContext = {
      metaKey: false,
      ctrlKey: false,
      targetTag: "BUTTON",
      targetIsNativeActivation: true,
      selectedArticleId: "art-1",
      contentMode: "reader",
      viewMode: "all",
    } as const;

    const nextArticle = resolveKeyboardAction({ ...baseContext, key: "j", shiftKey: false });
    const scrollDown = resolveKeyboardAction({ ...baseContext, key: " ", shiftKey: false });
    const scrollUp = resolveKeyboardAction({ ...baseContext, key: " ", shiftKey: true });

    expect(Result.unwrap(nextArticle)).toEqual({ type: "navigate-article", direction: 1 });
    expect(Result.unwrapError(scrollDown)).toBe("no_action");
    expect(Result.unwrapError(scrollUp)).toBe("no_action");
  });

  it("builds Space and Shift+Space into the key-to-action map by default", () => {
    const keyToAction = buildKeyToActionMap({});

    expect(keyToAction.get("Space")).toBe("scroll_article_down");
    expect(keyToAction.get("Shift+Space")).toBe("scroll_article_up");
  });
});
