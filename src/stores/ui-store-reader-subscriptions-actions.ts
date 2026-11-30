import type { StoreApi } from "zustand";
import type { SubscriptionsWorkspaceReturnState } from "@/schemas/subscriptions-workspace";
import type { UiStoreReaderActions, UiStoreState } from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

type UiStoreReaderSubscriptionsActions = Pick<
  UiStoreReaderActions,
  | "openSubscriptionsIndex"
  | "switchSubscriptionsAccount"
  | "retainSubscriptionsIndexState"
  | "consumeSubscriptionsNavigationRequest"
  | "closeSubscriptionsWorkspace"
>;

export type UiStoreReaderSubscriptionsRuntime = {
  parseSubscriptionsWorkspaceReturnState: (value: unknown) => SubscriptionsWorkspaceReturnState;
};

export function createUiStoreReaderSubscriptionsActions(
  set: UiStoreSet,
  runtime: UiStoreReaderSubscriptionsRuntime,
): UiStoreReaderSubscriptionsActions {
  return {
    openSubscriptionsIndex: (returnState, navigationRequest, accountId) =>
      set((state) => {
        if (state.subscriptionsWorkspace) {
          return navigationRequest
            ? { subscriptionsWorkspace: { ...state.subscriptionsWorkspace, navigationRequest } }
            : state;
        }
        const targetAccountId = navigationRequest?.accountId ?? accountId ?? state.selectedAccountId;
        const retained =
          returnState?.accountId === targetAccountId
            ? returnState
            : state.subscriptionsIndexReturnStates.get(targetAccountId);
        return {
          accountPaneOpen: false,
          subscriptionsWorkspace: {
            kind: "index",
            accountId: targetAccountId,
            ...(retained ? { returnState: runtime.parseSubscriptionsWorkspaceReturnState(retained) } : {}),
            ...(navigationRequest ? { navigationRequest } : {}),
          },
          focusedPane: "content",
        };
      }),
    switchSubscriptionsAccount: (accountId, returnState, preserveRequest = false) =>
      set((state) => {
        if (!state.subscriptionsWorkspace) return state;
        const states = new Map(state.subscriptionsIndexReturnStates);
        states.set(returnState.accountId, runtime.parseSubscriptionsWorkspaceReturnState(returnState));
        const retained = states.get(accountId);
        return {
          subscriptionsIndexReturnStates: states,
          subscriptionsWorkspace: {
            kind: "index",
            accountId,
            ...(retained ? { returnState: retained } : {}),
            ...(preserveRequest && state.subscriptionsWorkspace.navigationRequest
              ? { navigationRequest: state.subscriptionsWorkspace.navigationRequest }
              : {}),
          },
        };
      }),
    retainSubscriptionsIndexState: (returnState) =>
      set((state) => {
        if (
          state.subscriptionsWorkspace?.kind !== "index" ||
          state.subscriptionsWorkspace.accountId !== returnState.accountId
        ) {
          return state;
        }
        const parsed = runtime.parseSubscriptionsWorkspaceReturnState(returnState);
        const states = new Map(state.subscriptionsIndexReturnStates);
        states.set(returnState.accountId, parsed);
        return {
          subscriptionsIndexReturnStates: states,
          subscriptionsWorkspace: { ...state.subscriptionsWorkspace, returnState: parsed },
        };
      }),
    consumeSubscriptionsNavigationRequest: (request) =>
      set((state) => {
        if (!state.subscriptionsWorkspace || state.subscriptionsWorkspace.navigationRequest !== request) return state;
        const { navigationRequest: _request, ...workspace } = state.subscriptionsWorkspace;
        return { subscriptionsWorkspace: workspace };
      }),
    closeSubscriptionsWorkspace: (returnState) =>
      set((state) => {
        const states = new Map(state.subscriptionsIndexReturnStates);
        if (returnState) states.set(returnState.accountId, runtime.parseSubscriptionsWorkspaceReturnState(returnState));
        return {
          accountPaneOpen: false,
          subscriptionsWorkspace: null,
          subscriptionsIndexReturnStates: states,
          focusedPane: state.selectedArticleId ? "content" : "list",
        };
      }),
  };
}
