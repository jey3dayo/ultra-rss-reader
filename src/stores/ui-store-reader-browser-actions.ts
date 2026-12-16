import type { StoreApi } from "zustand";
import type { UiState, UiStoreReaderActions, UiStoreState } from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

type UiStoreReaderBrowserActions = Pick<
  UiStoreReaderActions,
  | "openBrowser"
  | "closeBrowser"
  | "setWebPreviewSessionMode"
  | "setBrowserNavigationState"
  | "setBrowserCloseInFlight"
  | "setPendingBrowserCloseAction"
>;

export function getResetBrowserState() {
  return {
    browserUrl: null,
    browserArticleId: null,
    browserNavigationState: null,
    browserCloseInFlight: false,
    pendingBrowserCloseAction: null,
    pendingBrowserCloseActionQueue: [],
  };
}

type ClosedBrowserReaderState = Pick<
  UiState,
  | "accountPaneOpen"
  | "contentMode"
  | "sidebarOpen"
  | "focusedPane"
  | "browserUrl"
  | "browserArticleId"
  | "browserNavigationState"
  | "browserCloseInFlight"
  | "pendingBrowserCloseAction"
  | "pendingBrowserCloseActionQueue"
>;

function getClosedBrowserReaderState(state: Pick<UiState, "selectedArticleId">): ClosedBrowserReaderState {
  return {
    accountPaneOpen: false,
    contentMode: state.selectedArticleId ? ("reader" as const) : ("empty" as const),
    sidebarOpen: true,
    focusedPane: "list" as const,
    ...getResetBrowserState(),
  };
}

export function createUiStoreReaderBrowserActions(set: UiStoreSet): UiStoreReaderBrowserActions {
  return {
    openBrowser: (url) =>
      set((state) => ({
        accountPaneOpen: false,
        contentMode: "browser",
        browserUrl: url,
        browserRequestId: state.browserRequestId + 1,
        browserArticleId: state.selectedArticleId,
        browserNavigationState: { canGoBack: false, canGoForward: false },
        focusedPane: "content",
        browserCloseInFlight: false,
        pendingBrowserCloseAction: null,
        pendingBrowserCloseActionQueue: [],
      })),
    closeBrowser: () => set((state) => getClosedBrowserReaderState(state)),
    setWebPreviewSessionMode: (mode) =>
      set((state) => ({
        webPreviewSessionMode: mode,
        ...(mode === "forced-off" && state.contentMode === "browser" ? getClosedBrowserReaderState(state) : {}),
      })),
    setBrowserNavigationState: (state) => set({ browserNavigationState: state }),
    setBrowserCloseInFlight: (inFlight) => set({ browserCloseInFlight: inFlight }),
    setPendingBrowserCloseAction: (action) =>
      set((state) =>
        action === null
          ? {
              pendingBrowserCloseAction: null,
              pendingBrowserCloseActionQueue: [],
            }
          : {
              pendingBrowserCloseAction: action,
              pendingBrowserCloseActionQueue: [...state.pendingBrowserCloseActionQueue, action],
            },
      ),
  };
}
