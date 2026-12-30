import type { StoreApi } from "zustand";
import type { AddAccountProviderKind } from "@/lib/account/add-account-form";
import type { SettingsCategory } from "@/lib/settings/settings-category.types";
import type { SettingsSearchTarget } from "@/lib/settings/settings-search-catalog";
import type { SettingsFirstRunIntent, UiState, UiStoreSettingsActions, UiStoreState } from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

export function getSettingsAccountsViewState(
  accountId: string | null,
  addAccount: boolean,
  initialKind: AddAccountProviderKind | null = null,
  settingsFirstRunIntent: SettingsFirstRunIntent | null = null,
): Pick<
  UiState,
  "settingsAccountId" | "settingsAddAccount" | "settingsAddAccountInitialKind" | "settingsFirstRunIntent"
> {
  if (addAccount) {
    return {
      settingsAccountId: null,
      settingsAddAccount: true,
      settingsAddAccountInitialKind: initialKind,
      settingsFirstRunIntent,
    };
  }

  return {
    settingsAccountId: accountId,
    settingsAddAccount: false,
    settingsAddAccountInitialKind: null,
    settingsFirstRunIntent,
  };
}

function retainFirstRunIntent(intent: SettingsFirstRunIntent | null, accountId: string | null) {
  return intent?.phase !== "create" && intent?.accountId === accountId ? intent : null;
}

function isSettingsSetupLocked(
  state: Pick<
    UiState,
    "accountSetupSession" | "settingsOpen" | "settingsCategory" | "settingsAccountId" | "settingsAddAccount"
  >,
): boolean {
  const { accountSetupSession } = state;
  if (!state.settingsOpen || accountSetupSession === null) {
    return false;
  }

  if (accountSetupSession.state === "verifying") {
    return state.settingsCategory === "accounts" && state.settingsAddAccount;
  }

  return (
    (accountSetupSession.state === "syncing" || accountSetupSession.state === "failed") &&
    state.settingsCategory === "accounts" &&
    state.settingsAccountId === accountSetupSession.accountId
  );
}

function canApplySettingsAccountTransition(
  state: Pick<
    UiState,
    "accountSetupSession" | "settingsOpen" | "settingsCategory" | "settingsAccountId" | "settingsAddAccount"
  >,
  accountId: string | null,
  addAccount: boolean,
): boolean {
  if (!isSettingsSetupLocked(state)) {
    return true;
  }

  const { accountSetupSession } = state;
  return (
    accountSetupSession !== null &&
    !addAccount &&
    accountSetupSession.state !== "verifying" &&
    accountSetupSession.accountId === accountId
  );
}

export function createUiStoreSettingsActions(set: UiStoreSet): UiStoreSettingsActions {
  return {
    openSettings: (tab?: SettingsCategory, accountId?: string, labelsTagId?: string) =>
      set((state) =>
        tab === undefined || isSettingsSetupLocked(state)
          ? { settingsOpen: true }
          : {
              settingsOpen: true,
              settingsCategory: tab,
              settingsLabelsAccountId: tab === "labels" ? (accountId ?? null) : null,
              settingsLabelsTagId: tab === "labels" ? (labelsTagId ?? null) : null,
              settingsSyncAccountId: tab === "sync" ? (accountId ?? null) : null,
              ...getSettingsAccountsViewState(null, false),
            },
      ),
    openSettingsSearchTarget: (target: SettingsSearchTarget) =>
      set((state) =>
        state.settingsOpen
          ? { settingsSearchRequest: { ...target, initial: false } }
          : {
              settingsOpen: true,
              settingsCategory: target.category,
              settingsSearchRequest: { ...target, initial: true },
              settingsLabelsTagId: null,
              ...getSettingsAccountsViewState(null, false),
            },
      ),
    closeSettings: () =>
      set((state) =>
        isSettingsSetupLocked(state)
          ? state
          : {
              settingsOpen: false,
              settingsSearchRequest: null,
              settingsLabelsAccountId: null,
              settingsLabelsTagId: null,
              settingsSyncAccountId: null,
              settingsAddAccount: false,
              settingsAddAccountInitialKind: null,
              settingsFirstRunIntent: null,
              settingsLoading: false,
            },
      ),
    setSettingsCategory: (category) =>
      set((state) =>
        isSettingsSetupLocked(state)
          ? state
          : {
              settingsCategory: category,
              settingsLabelsAccountId: null,
              settingsLabelsTagId: null,
              settingsSyncAccountId: null,
              settingsAccountId: null,
              settingsAddAccount: false,
              settingsAddAccountInitialKind: null,
              settingsFirstRunIntent: null,
            },
      ),
    setSettingsLabelsTagId: (tagId) => set({ settingsLabelsTagId: tagId }),
    openSettingsAccount: (accountId) =>
      set((state) =>
        !canApplySettingsAccountTransition(state, accountId, false)
          ? state
          : {
              settingsOpen: true,
              settingsCategory: "accounts",
              ...getSettingsAccountsViewState(accountId, false),
            },
      ),
    openSettingsAddAccount: (initialKind, destination) =>
      set((state) =>
        isSettingsSetupLocked(state)
          ? state
          : {
              settingsOpen: true,
              settingsCategory: "accounts",
              ...getSettingsAccountsViewState(
                null,
                true,
                initialKind ?? null,
                initialKind === "Local" && destination ? { phase: "create", destination } : null,
              ),
            },
      ),
    setSettingsAccountId: (accountId) =>
      set((state) =>
        canApplySettingsAccountTransition(state, accountId, false)
          ? getSettingsAccountsViewState(
              accountId,
              false,
              null,
              retainFirstRunIntent(state.settingsFirstRunIntent, accountId),
            )
          : state,
      ),
    setSettingsAddAccount: (show, initialKind) =>
      set((state) =>
        canApplySettingsAccountTransition(state, null, show)
          ? getSettingsAccountsViewState(null, show, initialKind ?? null)
          : state,
      ),
    setSettingsAccountsView: (accountId, addAccount, initialKind) =>
      set((state) =>
        canApplySettingsAccountTransition(state, accountId, addAccount)
          ? getSettingsAccountsViewState(
              accountId,
              addAccount,
              initialKind ?? null,
              addAccount ? null : retainFirstRunIntent(state.settingsFirstRunIntent, accountId),
            )
          : state,
      ),
    setSettingsLoading: (loading) => set({ settingsLoading: loading }),
  };
}
