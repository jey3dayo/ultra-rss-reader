import { Result } from "@praha/byethrow";
import { parse } from "valibot";
import { create } from "zustand";
import { recordNotificationHistoryEntry } from "@/api/tauri-commands";
import type { FocusedPane } from "@/lib/layout/layout-state.types";
import { queryClient } from "@/lib/query/query-client";
import { invalidateQueryKeysLogOnly, queryKeys } from "@/lib/query/query-invalidation";
import { createSelectionHistory } from "@/lib/reader/selection-history";
import type { ToastData } from "@/lib/ui/toast.types";
import { SubscriptionsWorkspaceReturnStateSchema } from "@/schemas/subscriptions-workspace";
import type { UiActions, UiState, UiStoreState } from "@/stores/ui-store.types";
import {
  createUiStoreDialogActions,
  type ToastSlot,
  type UiStoreDialogToastRuntime,
} from "@/stores/ui-store-dialog-actions";
import { createUiStoreReaderActions } from "@/stores/ui-store-reader-actions";
import { createUiStoreSettingsActions } from "@/stores/ui-store-settings-actions";
import { createUiStoreSyncActions, getIdleSyncProgress } from "@/stores/ui-store-sync-actions";
import { TOAST_AUTO_DISMISS_TIMEOUT_MS } from "../constants/ui-runtime";

export type {
  SyncProgressUiState,
  UiStoreReaderState,
  UiStoreSettingsState,
  UiStoreState,
} from "@/stores/ui-store.types";

const toastTimers: Partial<Record<ToastSlot, ReturnType<typeof setTimeout>>> = {};
let toastAnnouncementId = 0;

function getSidebarHiddenFallbackPane(state: Pick<UiState, "contentMode">): FocusedPane {
  return state.contentMode === "empty" ? "list" : "content";
}

function clearToastDismissTimer(slot: ToastSlot = "toastMessage"): void {
  clearTimeout(toastTimers[slot]);
  delete toastTimers[slot];
}

const moveToastDismissTimer: UiStoreDialogToastRuntime["moveToastDismissTimer"] = (to) => {
  clearToastDismissTimer(to);
  if (toastTimers.toastMessage !== undefined) {
    toastTimers[to] = toastTimers.toastMessage;
    delete toastTimers.toastMessage;
  }
};

function nextToastAnnouncementId(): number {
  toastAnnouncementId += 1;
  return toastAnnouncementId;
}

function truncateForNotificationHistory(value: string, maxChars: number): string {
  let result = "";
  for (const char of value) {
    if (result.length + char.length > maxChars) break;
    result += char;
  }
  return result;
}

const recordFailureToast: UiStoreDialogToastRuntime["recordFailureToast"] = (toast: ToastData) => {
  if (toast.severity !== "warning" && toast.severity !== "error") return;
  void Result.pipe(
    recordNotificationHistoryEntry({
      severity: toast.severity,
      message: truncateForNotificationHistory(toast.message, 2000),
      ...(toast.context?.accountName
        ? { accountName: truncateForNotificationHistory(toast.context.accountName, 200) }
        : {}),
      ...(toast.context?.feedTitle ? { feedTitle: truncateForNotificationHistory(toast.context.feedTitle, 200) } : {}),
    }),
    Result.inspect(() => {
      void invalidateQueryKeysLogOnly(queryClient, [queryKeys.notificationHistory.root]);
    }),
    Result.inspectError((error) => console.error("Failed to record notification history:", error)),
  );
};

const scheduleToastDismiss: UiStoreDialogToastRuntime["scheduleToastDismiss"] = (data, set, slot = "toastMessage") => {
  if (data.persistent) {
    return;
  }

  const dismissTimer = setTimeout(() => {
    const activeSlot =
      toastTimers.operationToast === dismissTimer
        ? "operationToast"
        : toastTimers.companionToast === dismissTimer
          ? "companionToast"
          : "toastMessage";
    if (toastTimers[activeSlot] !== dismissTimer) return;
    delete toastTimers[activeSlot];
    set((state) => (state[activeSlot] === data ? { [activeSlot]: null } : state));
  }, TOAST_AUTO_DISMISS_TIMEOUT_MS);
  toastTimers[slot] = dismissTimer;
};

const initialState: UiState = {
  layoutMode: "wide",
  focusedPane: "sidebar",
  sidebarOpen: true,
  accountPaneOpen: false,
  contentMode: "empty",
  selectedAccountId: null,
  selection: { type: "all" },
  selectionHistory: createSelectionHistory({ type: "all" }),
  selectedArticleId: null,
  articleEngagement: "reading",
  viewMode: "unread",
  browserUrl: null,
  browserRequestId: 0,
  browserArticleId: null,
  webPreviewSessionMode: "auto",
  browserNavigationState: null,
  browserCloseInFlight: false,
  pendingBrowserCloseAction: null,
  pendingBrowserCloseActionQueue: [],
  articleNavigationDirection: null,
  hasNextArticle: false,
  expandedFolderIds: new Set(),
  isFeedsSectionOpen: true,
  isTagsSectionOpen: true,
  isFeedTagsSectionOpen: true,
  settingsOpen: false,
  settingsSearchRequest: null,
  settingsCategory: "general",
  settingsAccountId: null,
  settingsLabelsAccountId: null,
  settingsSyncAccountId: null,
  settingsAddAccount: false,
  settingsAddAccountInitialKind: null,
  settingsFirstRunIntent: null,
  settingsLoading: false,
  subscriptionsWorkspace: null,
  subscriptionsIndexReturnStates: new Map(),
  syncProgress: getIdleSyncProgress(),
  accountSetupSession: null,
  commandPaletteOpen: false,
  shortcutsHelpOpen: false,
  isAddFeedDialogOpen: false,
  toastMessage: null,
  operationToast: null,
  companionToast: null,
  toastAnnouncements: [],
  recentlyReadIds: new Set(),
  retainedArticleIds: new Set(),
  readingResume: null,
  articleReaderScrollPositions: new Map(),
  confirmDialog: {
    open: false,
    message: "",
    actionLabel: null,
    actionAccessibleLabel: null,
    variant: "default",
    icon: null,
    onConfirm: null,
  },
};

export const useUiStore = create<UiState & UiActions>()((set) => ({
  ...initialState,
  ...createUiStoreDialogActions(set, {
    clearToastDismissTimer,
    moveToastDismissTimer,
    nextToastAnnouncementId,
    scheduleToastDismiss,
    recordFailureToast,
  }),
  ...createUiStoreSettingsActions(set),
  ...createUiStoreSyncActions(set),
  ...createUiStoreReaderActions(set, {
    parseSubscriptionsWorkspaceReturnState: (returnState) =>
      parse(SubscriptionsWorkspaceReturnStateSchema, returnState),
  }),
  setLayoutMode: (mode) => set({ layoutMode: mode }),
  setFocusedPane: (pane) => set({ focusedPane: pane }),
  openSidebar: () => set({ sidebarOpen: true, focusedPane: "sidebar" }),
  closeSidebar: () =>
    set((state) => ({
      sidebarOpen: false,
      accountPaneOpen: false,
      focusedPane: state.focusedPane === "sidebar" ? getSidebarHiddenFallbackPane(state) : state.focusedPane,
    })),
  toggleSidebar: () =>
    set((state) =>
      state.sidebarOpen
        ? {
            sidebarOpen: false,
            accountPaneOpen: false,
            focusedPane: state.focusedPane === "sidebar" ? getSidebarHiddenFallbackPane(state) : state.focusedPane,
          }
        : {
            sidebarOpen: true,
            focusedPane: "sidebar",
          },
    ),
  openAccountPane: () => set({ accountPaneOpen: true, sidebarOpen: true, focusedPane: "sidebar" }),
  closeAccountPane: () => set({ accountPaneOpen: false }),
  toggleAccountPane: () =>
    set((state) => ({
      accountPaneOpen: !state.accountPaneOpen,
      sidebarOpen: true,
      focusedPane: "sidebar",
    })),
  openCommandPalette: () => set({ commandPaletteOpen: true, shortcutsHelpOpen: false }),
  closeCommandPalette: () => set({ commandPaletteOpen: false }),
  toggleCommandPalette: () =>
    set((s) => ({
      commandPaletteOpen: !s.commandPaletteOpen,
      shortcutsHelpOpen: !s.commandPaletteOpen ? false : s.shortcutsHelpOpen,
    })),
  openShortcutsHelp: () => set({ shortcutsHelpOpen: true, commandPaletteOpen: false }),
  closeShortcutsHelp: () => set({ shortcutsHelpOpen: false }),
}));

const setUiStoreState = useUiStore.setState;
function setUiStoreStateWithToastCleanup(
  partial: UiStoreState | Partial<UiStoreState> | ((state: UiStoreState) => UiStoreState | Partial<UiStoreState>),
  replace?: false,
): void;
function setUiStoreStateWithToastCleanup(
  state: UiStoreState | ((state: UiStoreState) => UiStoreState),
  replace: true,
): void;
function setUiStoreStateWithToastCleanup(
  partial: UiStoreState | Partial<UiStoreState> | ((state: UiStoreState) => UiStoreState | Partial<UiStoreState>),
  replace?: boolean,
): void {
  if (typeof partial === "function") {
    const partialWithToastCleanup = (state: UiStoreState) => {
      const nextState = partial(state);
      if (
        typeof nextState === "object" &&
        nextState !== null &&
        "toastMessage" in nextState &&
        nextState.toastMessage === null
      ) {
        clearToastDismissTimer();
      }
      if (nextState.operationToast === null) clearToastDismissTimer("operationToast");
      if (nextState.companionToast === null) clearToastDismissTimer("companionToast");
      return nextState;
    };
    if (replace === true) {
      setUiStoreState(partialWithToastCleanup as (state: UiStoreState) => UiStoreState, true);
      return;
    }
    setUiStoreState(partialWithToastCleanup, false);
    return;
  }

  if (typeof partial === "object" && partial !== null && "toastMessage" in partial && partial.toastMessage === null) {
    clearToastDismissTimer();
  }
  if (partial.operationToast === null) clearToastDismissTimer("operationToast");
  if (partial.companionToast === null) clearToastDismissTimer("companionToast");
  if (replace === true) {
    setUiStoreState(partial as UiStoreState | ((state: UiStoreState) => UiStoreState), true);
    return;
  }
  setUiStoreState(partial, false);
}
useUiStore.setState = setUiStoreStateWithToastCleanup as typeof useUiStore.setState;
