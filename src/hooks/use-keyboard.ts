import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useMemo, useRef } from "react";
import {
  closeAccountPaneAndFocusSidebar,
  focusAdjacentAccountPaneTarget,
  normalizePaneNavigationKey,
  selectCurrentAccountPaneTargetAndFocusSidebar,
} from "@/lib/account/account-pane-navigation";
import { executeAction } from "@/lib/actions";
import { emitDebugInputTrace } from "@/lib/debug/debug-input-trace";
import {
  isGlobalShortcutNativeActivationTarget,
  isGlobalShortcutTextEditingTarget,
  shouldIgnoreGlobalShortcutKeyboardEvent,
} from "@/lib/keyboard/global-shortcut-targets";
import {
  buildKeyToActionMap,
  formatKeyForDisplay,
  isShortcutsHelpBinding,
  type KeyboardAction,
  type keyboardEvents,
  resolveKeyboardAction,
  type ShortcutActionId,
} from "@/lib/keyboard/keyboard-shortcuts";
import { scrollArticleContentByViewport } from "@/lib/reader/reader-content-scroll";
import {
  focusArticleListRowTargetWhenReady,
  focusSelectedSidebarTarget,
  getAccountPaneNavigationTargetSelector,
  isSidebarPaneTarget,
  resolveReaderFocusReturnAction,
  scheduleReaderFocusFrame,
} from "@/lib/reader-focus";
import { bindWindowEvents, createKeyboardEventListener } from "@/lib/window/window-events";
import { usePlatformStore } from "@/stores/platform-store";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "../stores/ui-store";

function emitKeyboardEvent(name: (typeof keyboardEvents)[keyof typeof keyboardEvents]) {
  window.dispatchEvent(new Event(name));
}

const blockingTopLayerSelector = [
  '[data-slot="dialog-content"][data-stack-layer]',
  "dialog[open]",
  '[role="dialog"][aria-modal="true"]',
].join(", ");

function hasOpenPopoverElement(): boolean {
  const popoverElements = document.querySelectorAll("[popover]");
  for (const element of popoverElements) {
    if (element.matches('[data-state="open"], [data-open]')) {
      return true;
    }

    try {
      if (element.matches(":popover-open")) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function isGlobalShortcutBlockedByTopLayer(): boolean {
  return document.querySelector(blockingTopLayerSelector) !== null || hasOpenPopoverElement();
}

type RepeatNavigationAction =
  { type: "navigate-article"; direction: 1 | -1 } | { type: "navigate-feed"; direction: 1 | -1 };

function isRepeatNavigationAction(action: { type: string }): action is RepeatNavigationAction {
  return action.type === "navigate-article" || action.type === "navigate-feed";
}

function handleAccountPaneNavigation(
  e: KeyboardEvent,
  currentStore: ReturnType<typeof useUiStore.getState>,
  targetElement: Element | null,
): boolean {
  const normalizedPaneKey = normalizePaneNavigationKey(e.key);
  const targetInAccountPane = targetElement?.closest('[data-account-pane="true"]');
  const targetInSidebarPane = targetElement?.closest('[data-sidebar-pane="true"]');
  const targetInAccountSwitcherMenu = targetElement?.closest('[data-account-switcher-menu="true"]');
  const shouldRouteAccountPaneKey =
    currentStore.accountPaneOpen &&
    currentStore.focusedPane === "sidebar" &&
    !isGlobalShortcutTextEditingTarget(targetElement) &&
    (!targetInSidebarPane || targetInAccountPane || targetInAccountSwitcherMenu);
  if (!shouldRouteAccountPaneKey) {
    return false;
  }

  if (
    normalizedPaneKey === "Enter" &&
    targetInAccountPane &&
    isGlobalShortcutNativeActivationTarget(targetElement) &&
    !targetElement?.closest(getAccountPaneNavigationTargetSelector())
  ) {
    // Keep native activation and skip any configured shortcut for this Enter.
    return true;
  }

  if (normalizedPaneKey === "ArrowDown" || normalizedPaneKey === "ArrowUp") {
    e.preventDefault();
    e.stopPropagation();
    focusAdjacentAccountPaneTarget(normalizedPaneKey === "ArrowDown" ? 1 : -1);
    emitDebugInputTrace(`window-key ${e.key} -> focus-account-pane`);
    return true;
  }

  if (normalizedPaneKey === "ArrowRight" || normalizedPaneKey === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    selectCurrentAccountPaneTargetAndFocusSidebar();
    emitDebugInputTrace(`window-key ${e.key} -> select-account-pane`);
    return true;
  }

  if (normalizedPaneKey === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeAccountPaneAndFocusSidebar();
    emitDebugInputTrace(`window-key ${e.key} -> close-account-pane`);
    return true;
  }

  return false;
}

function handleReaderFocusReturn(
  e: KeyboardEvent,
  currentStore: ReturnType<typeof useUiStore.getState>,
  targetElement: Element | null,
): boolean {
  const readerFocusReturnAction = resolveReaderFocusReturnAction({
    key: e.key,
    focusedPane: currentStore.focusedPane,
    target: targetElement,
    targetIsTextEditing: isGlobalShortcutTextEditingTarget(targetElement),
  });
  if (readerFocusReturnAction === "focus-sidebar") {
    e.preventDefault();
    e.stopPropagation();
    currentStore.openSidebar();
    emitDebugInputTrace("window-key ArrowLeft -> focus-sidebar");
    focusSelectedSidebarTarget();
    scheduleReaderFocusFrame(() => {
      focusSelectedSidebarTarget();
    });
    return true;
  }

  if (readerFocusReturnAction === "focus-list") {
    e.preventDefault();
    e.stopPropagation();
    currentStore.setFocusedPane("list");
    emitDebugInputTrace("window-key ArrowLeft -> focus-list");
    focusArticleListRowTargetWhenReady(currentStore.selectedArticleId);
    return true;
  }

  return false;
}

function handleRepeatNavigation(
  e: KeyboardEvent,
  resolvedAction: KeyboardAction,
  queueRepeatNavigation: (action: RepeatNavigationAction) => void,
  cancelRepeatNavigation: () => void,
): boolean {
  if (e.repeat && isRepeatNavigationAction(resolvedAction)) {
    queueRepeatNavigation(resolvedAction);
    return true;
  }

  cancelRepeatNavigation();
  return e.repeat;
}

function executeResolvedKeyboardAction(
  resolvedAction: KeyboardAction,
  deps: {
    clearArticle: () => void;
    toggleSidebar: () => void;
    openSidebar: () => void;
  },
): void {
  switch (resolvedAction.type) {
    case "open-settings":
      executeAction("open-settings");
      break;
    case "open-command-palette":
      executeAction("open-command-palette");
      break;
    case "open-subscriptions-index":
      executeAction("open-subscriptions-index");
      break;
    case "open-shortcuts-help":
      useUiStore.getState().openShortcutsHelp();
      break;
    case "restart-app":
      executeAction("restart-app");
      break;
    case "emit":
      emitKeyboardEvent(resolvedAction.eventName);
      break;
    case "set-view-mode":
      executeAction(`set-filter-${resolvedAction.mode}`);
      break;
    case "close-browser":
      executeAction("close-browser");
      break;
    case "clear-article":
      deps.clearArticle();
      break;
    case "toggle-sidebar":
      deps.toggleSidebar();
      break;
    case "focus-sidebar":
      deps.openSidebar();
      focusSelectedSidebarTarget();
      scheduleReaderFocusFrame(() => {
        focusSelectedSidebarTarget();
      });
      break;
    case "navigate-article":
      executeAction(resolvedAction.direction === 1 ? "next-article" : "prev-article");
      break;
    case "scroll-article": {
      const scrollResult = scrollArticleContentByViewport(resolvedAction.direction, "keyboard");
      if (scrollResult === "reached-end" && resolvedAction.direction === 1) {
        executeAction("next-article");
      }
      break;
    }
    case "navigate-feed":
      executeAction(resolvedAction.direction === 1 ? "next-feed" : "prev-feed");
      break;
    case "reload-webview":
      executeAction("reload-webview");
      break;
  }
}

type KeyboardActionDeps = Parameters<typeof executeResolvedKeyboardAction>[1];

type ShortcutResolutionContext = Pick<
  Parameters<typeof resolveKeyboardAction>[0],
  "selectedArticleId" | "contentMode" | "viewMode" | "subscriptionsWorkspaceOpen" | "keyToAction" | "platformKind"
>;

type KeyboardHandlerDeps = {
  resolution: ShortcutResolutionContext;
  actions: KeyboardActionDeps;
  queueRepeatNavigation: (action: RepeatNavigationAction) => void;
  cancelRepeatNavigation: () => void;
};

function shouldIgnoreKeyboardEvent(e: KeyboardEvent, targetElement: Element | null): boolean {
  if (e.defaultPrevented) {
    return true;
  }

  if (targetElement?.closest('[data-disable-global-shortcuts="true"]')) {
    return true;
  }

  if (isGlobalShortcutBlockedByTopLayer()) {
    return true;
  }

  return shouldIgnoreGlobalShortcutKeyboardEvent(e);
}

function isSidebarArrowKey(e: KeyboardEvent, targetElement: Element | null): boolean {
  const isArrowKey = e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "ArrowRight";
  return isArrowKey && isSidebarPaneTarget(targetElement);
}

function isReaderHorizontalScrollKey(e: KeyboardEvent, targetElement: Element | null): boolean {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") {
    return false;
  }

  return targetElement?.closest('[data-reader-horizontal-scroll-region="true"]') != null;
}

function handleWindowsFullscreenKey(
  e: KeyboardEvent,
  platformKind: ShortcutResolutionContext["platformKind"],
): boolean {
  // Windows only: F11 is advertised by the View menu, but the native menu
  // accelerator does not reach the app while the webview has focus there, so
  // the key is handled here instead. macOS uses the native Cmd+Ctrl+F
  // accelerator and Linux keeps the native F11 accelerator (GTK resolves
  // menu accelerators before the focused widget), so neither needs this.
  const isWindowsF11 = platformKind === "windows" && e.key === "F11" && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  if (!isWindowsF11) {
    return false;
  }

  if (!e.repeat) {
    e.preventDefault();
    executeAction("toggle-fullscreen");
    emitDebugInputTrace(`window-key ${e.key} -> toggle-fullscreen`);
  }
  return true;
}

function dispatchResolvedShortcut(e: KeyboardEvent, targetElement: Element | null, deps: KeyboardHandlerDeps): void {
  const action = resolveKeyboardAction({
    key: e.key,
    metaKey: e.metaKey,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    isComposing: e.isComposing,
    keyCode: e.keyCode,
    targetTag: targetElement?.tagName,
    targetIsTextEditing: isGlobalShortcutTextEditingTarget(targetElement),
    targetIsNativeActivation: isGlobalShortcutNativeActivationTarget(targetElement),
    ...deps.resolution,
  });

  if (Result.isFailure(action)) {
    return;
  }

  e.preventDefault();
  e.stopPropagation();
  const resolvedAction = Result.unwrap(action);
  emitDebugInputTrace(`window-key ${e.key} -> ${resolvedAction.type}`);

  if (handleRepeatNavigation(e, resolvedAction, deps.queueRepeatNavigation, deps.cancelRepeatNavigation)) {
    return;
  }

  executeResolvedKeyboardAction(resolvedAction, deps.actions);
}

function handleWindowKeydown(e: KeyboardEvent, deps: KeyboardHandlerDeps): void {
  const targetElement = e.target instanceof Element ? e.target : null;
  if (shouldIgnoreKeyboardEvent(e, targetElement)) {
    return;
  }

  const currentStore = useUiStore.getState();

  if (handleAccountPaneNavigation(e, currentStore, targetElement)) {
    return;
  }

  if (isSidebarArrowKey(e, targetElement) || isReaderHorizontalScrollKey(e, targetElement)) {
    return;
  }

  if (handleReaderFocusReturn(e, currentStore, targetElement)) {
    return;
  }

  if (handleWindowsFullscreenKey(e, deps.resolution.platformKind)) {
    return;
  }

  dispatchResolvedShortcut(e, targetElement, deps);
}

function useKeyToActionMap() {
  const prefs = usePreferencesStore((state) => state.prefs);
  return useMemo(() => buildKeyToActionMap(prefs), [prefs]);
}

export function useShortcutHints() {
  const keyToAction = useKeyToActionMap();
  const platformKind = usePlatformStore((state) => state.platform.kind);
  return useMemo(() => {
    const hints = new Map<ShortcutActionId, string>();
    for (const [key, action] of keyToAction) {
      if (isShortcutsHelpBinding(key)) {
        continue;
      }
      hints.set(action, formatKeyForDisplay(key, platformKind));
    }
    return hints;
  }, [keyToAction, platformKind]);
}

export function useKeyboard() {
  const selectedArticleId = useUiStore((state) => state.selectedArticleId);
  const contentMode = useUiStore((state) => state.contentMode);
  const viewMode = useUiStore((state) => state.viewMode);
  const subscriptionsWorkspaceOpen = useUiStore((state) => state.subscriptionsWorkspace !== null);
  const clearArticle = useUiStore((state) => state.clearArticle);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const openSidebar = useUiStore((state) => state.openSidebar);
  const keyToAction = useKeyToActionMap();
  const platformKind = usePlatformStore((state) => state.platform.kind);
  const pendingRepeatNavigationRef = useRef<RepeatNavigationAction | null>(null);
  const repeatNavigationCleanupRef = useRef<(() => void) | null>(null);

  const cancelRepeatNavigation = useCallback(() => {
    repeatNavigationCleanupRef.current?.();
    repeatNavigationCleanupRef.current = null;
    pendingRepeatNavigationRef.current = null;
  }, []);

  const flushRepeatNavigation = useCallback(() => {
    const pendingAction = pendingRepeatNavigationRef.current;
    pendingRepeatNavigationRef.current = null;
    repeatNavigationCleanupRef.current = null;

    if (!pendingAction) {
      return;
    }

    if (pendingAction.type === "navigate-article") {
      executeAction(pendingAction.direction === 1 ? "next-article" : "prev-article");
      return;
    }

    executeAction(pendingAction.direction === 1 ? "next-feed" : "prev-feed");
  }, []);

  const queueRepeatNavigation = useCallback(
    (action: RepeatNavigationAction) => {
      pendingRepeatNavigationRef.current = action;
      if (repeatNavigationCleanupRef.current !== null) {
        return;
      }

      repeatNavigationCleanupRef.current = scheduleReaderFocusFrame(flushRepeatNavigation);
    },
    [flushRepeatNavigation],
  );

  useEffect(() => {
    return () => {
      cancelRepeatNavigation();
    };
  }, [cancelRepeatNavigation]);

  useEffect(() => {
    const deps: KeyboardHandlerDeps = {
      resolution: {
        selectedArticleId,
        contentMode,
        viewMode,
        subscriptionsWorkspaceOpen,
        keyToAction,
        platformKind,
      },
      actions: { clearArticle, toggleSidebar, openSidebar },
      queueRepeatNavigation,
      cancelRepeatNavigation,
    };
    const handler = createKeyboardEventListener((e) => handleWindowKeydown(e, deps));

    return bindWindowEvents([{ type: "keydown", listener: handler, options: true }]);
  }, [
    clearArticle,
    contentMode,
    cancelRepeatNavigation,
    keyToAction,
    openSidebar,
    queueRepeatNavigation,
    selectedArticleId,
    subscriptionsWorkspaceOpen,
    toggleSidebar,
    viewMode,
    platformKind,
  ]);
}
