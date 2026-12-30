import { Result } from "@praha/byethrow";
import { parse } from "valibot";
import { create, type StoreApi } from "zustand";
import { recordNotificationHistoryEntry } from "@/api/tauri-commands";
import type { FocusedPane } from "@/lib/layout/layout-state.types";
import { queryClient } from "@/lib/query/query-client";
import { invalidateQueryKeysLogOnly, queryKeys } from "@/lib/query/query-invalidation";
import { createSelectionHistory } from "@/lib/reader/selection-history";
import { truncateNotificationHistoryText } from "@/lib/ui/notification-history";
import type { ToastData } from "@/lib/ui/toast.types";
import { isProtectedToast, isToastInState } from "@/lib/ui/toast-stack";
import { SubscriptionsWorkspaceReturnStateSchema } from "@/schemas/subscriptions-workspace";
import type { UiActions, UiState, UiStoreState } from "@/stores/ui-store.types";
import { createUiStoreDialogActions, type UiStoreDialogToastRuntime } from "@/stores/ui-store-dialog-actions";
import { createUiStoreReaderActions } from "@/stores/ui-store-reader-actions";
import { createUiStoreSettingsActions } from "@/stores/ui-store-settings-actions";
import {
  clearManualSyncCooldownTickTimer,
  clearSyncProgressStuckRecoveryTimer,
  createUiStoreSyncActions,
  getIdleSyncProgress,
} from "@/stores/ui-store-sync-actions";
import { TOAST_AUTO_DISMISS_TIMEOUT_MS } from "../constants/ui-runtime";

export type {
  UiStoreReaderState,
  UiStoreSettingsState,
  UiStoreState,
} from "@/stores/ui-store.types";
export {
  getManualSyncCooldownRemainingMs,
  isAccountSyncRunning,
  isManualSyncCoolingDown,
} from "@/stores/ui-store-sync-actions";

type ToastTimerEntry = {
  timeoutId: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number | null;
};

const toastTimers = new Map<ToastData, ToastTimerEntry>();
let toastAnnouncementId = 0;
let storeSet: StoreApi<UiStoreState>["setState"] | null = null;
let storeGet: StoreApi<UiStoreState>["getState"] | null = null;

function getSidebarHiddenFallbackPane(state: Pick<UiState, "contentMode">): FocusedPane {
  return state.contentMode === "empty" ? "list" : "content";
}

function removeToastFromTimerState(state: UiStoreState, toast: ToastData): UiStoreState | Partial<UiStoreState> {
  if (state.toastMessage === toast) {
    const [promoted, ...rest] = state.toastStack;
    return { toastMessage: promoted ?? null, toastStack: rest };
  }
  if (state.operationToast === toast) return { operationToast: null };
  if (state.companionToast === toast) return { companionToast: null };
  const stackIndex = state.toastStack.indexOf(toast);
  if (stackIndex >= 0) return { toastStack: state.toastStack.filter((_, index) => index !== stackIndex) };
  return state;
}

function clearToastDismissTimer(toast?: ToastData | null): void {
  if (!toast) return;
  const entry = toastTimers.get(toast);
  if (!entry) return;
  if (entry.timeoutId !== null) clearTimeout(entry.timeoutId);
  toastTimers.delete(toast);
}

function startToastDismissTimer(toast: ToastData, entry: ToastTimerEntry): void {
  entry.startedAt = Date.now();
  entry.timeoutId = setTimeout(() => {
    toastTimers.delete(toast);
    storeSet?.((state) => removeToastFromTimerState(state, toast));
  }, entry.remainingMs);
}

function pauseToastDismissTimers(): void {
  const now = Date.now();
  for (const entry of toastTimers.values()) {
    if (entry.timeoutId === null) continue;
    clearTimeout(entry.timeoutId);
    entry.timeoutId = null;
    if (entry.startedAt !== null) {
      entry.remainingMs = Math.max(0, entry.remainingMs - (now - entry.startedAt));
      entry.startedAt = null;
    }
  }
}

function resumeToastDismissTimers(): void {
  for (const [toast, entry] of toastTimers) {
    if (entry.timeoutId !== null) continue;
    startToastDismissTimer(toast, entry);
  }
}

function reconcileToastTimers(
  state: Pick<UiStoreState, "toastMessage" | "operationToast" | "companionToast" | "toastStack">,
): void {
  const present = new Set<ToastData>();
  if (state.toastMessage) present.add(state.toastMessage);
  if (state.operationToast) present.add(state.operationToast);
  if (state.companionToast) present.add(state.companionToast);
  for (const toast of state.toastStack) present.add(toast);
  for (const toast of [...toastTimers.keys()]) {
    if (!present.has(toast)) clearToastDismissTimer(toast);
  }
}

function nextToastAnnouncementId(): number {
  toastAnnouncementId += 1;
  return toastAnnouncementId;
}

const recordFailureToast: UiStoreDialogToastRuntime["recordFailureToast"] = (toast: ToastData) => {
  if (toast.severity !== "warning" && toast.severity !== "error") return;
  void Result.pipe(
    recordNotificationHistoryEntry({
      severity: toast.severity,
      message: truncateNotificationHistoryText(toast.message, 2000),
      ...(toast.context?.accountName
        ? { accountName: truncateNotificationHistoryText(toast.context.accountName, 200) }
        : {}),
      ...(toast.context?.feedTitle ? { feedTitle: truncateNotificationHistoryText(toast.context.feedTitle, 200) } : {}),
    }),
    Result.inspect(() => {
      void invalidateQueryKeysLogOnly(queryClient, [queryKeys.notificationHistory.root]);
    }),
    Result.inspectError((error) => console.error("Failed to record notification history:", error)),
  );
};

const scheduleToastDismiss: UiStoreDialogToastRuntime["scheduleToastDismiss"] = (data) => {
  clearToastDismissTimer(data);
  if (data.persistent || isProtectedToast(data)) return;
  const state = storeGet?.();
  if (!state || !isToastInState(state, data)) return;

  const entry: ToastTimerEntry = {
    timeoutId: null,
    remainingMs: TOAST_AUTO_DISMISS_TIMEOUT_MS,
    startedAt: null,
  };
  toastTimers.set(data, entry);
  if (state.toastStackExpanded) return;
  startToastDismissTimer(data, entry);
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
  settingsLabelsTagId: null,
  settingsSyncAccountId: null,
  settingsAddAccount: false,
  settingsAddAccountInitialKind: null,
  settingsFirstRunIntent: null,
  settingsLoading: false,
  subscriptionsWorkspace: null,
  subscriptionsIndexReturnStates: new Map(),
  syncProgress: getIdleSyncProgress(),
  manualSyncCooldownUntil: 0,
  manualSyncCooldownNow: 0,
  accountSetupSession: null,
  commandPaletteOpen: false,
  shortcutsHelpOpen: false,
  isAddFeedDialogOpen: false,
  toastMessage: null,
  operationToast: null,
  companionToast: null,
  toastStack: [],
  toastStackExpanded: false,
  toastAnnouncements: [],
  recentlyReadIds: new Set(),
  retainedArticleIds: new Set(),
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

export const useUiStore = create<UiState & UiActions>()((set, get) => {
  storeSet = set;
  storeGet = get;
  return {
    ...initialState,
    ...createUiStoreDialogActions(set, {
      clearToastDismissTimer,
      nextToastAnnouncementId,
      scheduleToastDismiss,
      recordFailureToast,
      pauseToastDismissTimers,
      resumeToastDismissTimers,
    }),
    ...createUiStoreSettingsActions(set),
    ...createUiStoreSyncActions(set, get),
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
  };
});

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
  if (replace === true) {
    setUiStoreState(partial as UiStoreState | ((state: UiStoreState) => UiStoreState), true);
  } else {
    setUiStoreState(partial, false);
  }
  const state = useUiStore.getState();
  if (state.syncProgress.status !== "running") {
    clearSyncProgressStuckRecoveryTimer();
  }
  if (state.manualSyncCooldownUntil <= 0) {
    clearManualSyncCooldownTickTimer();
  }
  reconcileToastTimers(state);
}
useUiStore.setState = setUiStoreStateWithToastCleanup as typeof useUiStore.setState;
