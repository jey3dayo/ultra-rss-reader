import type { TFunction } from "i18next";
import { lookupSubscriptionsWorkspaceFeedActions } from "@/lib/subscriptions/subscriptions-workspace-feed-actions";
import type { ToastAction, ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";
import { visibleToastSlot } from "@/stores/ui-store-dialog-actions";

type AddedFeedToastParams = {
  accountId: string;
  feedId: string;
  fromSubscriptionsWorkspace?: boolean;
  folderWarning: string | null;
  t: TFunction<"reader">;
};

type WorkspaceActions = ReturnType<typeof lookupSubscriptionsWorkspaceFeedActions>;

export function isAddedFeedActionBlocked(store: UiStoreState) {
  return (
    store.isAddFeedDialogOpen ||
    store.confirmDialog.open ||
    store.settingsOpen ||
    store.commandPaletteOpen ||
    store.shortcutsHelpOpen
  );
}

export function createAddedFeedToast({
  accountId,
  feedId,
  fromSubscriptionsWorkspace,
  folderWarning,
  t,
}: AddedFeedToastParams): ToastData {
  function createAction(
    label: string,
    run: (store: UiStoreState, workspace: WorkspaceActions) => boolean,
  ): ToastAction {
    return {
      label,
      onClick: () => {
        const store = useUiStore.getState();
        if (!visibleToastSlot(store, toast) || isAddedFeedActionBlocked(store)) return;

        const activeAccountId = fromSubscriptionsWorkspace
          ? store.subscriptionsWorkspace?.accountId
          : store.subscriptionsWorkspace === null
            ? store.selectedAccountId
            : null;
        const workspace = fromSubscriptionsWorkspace ? lookupSubscriptionsWorkspaceFeedActions(accountId) : null;
        if (activeAccountId !== accountId || (fromSubscriptionsWorkspace && (!workspace || workspace.isBlocked())))
          return;

        if (!run(store, workspace)) return;
        const current = useUiStore.getState();
        const slot = visibleToastSlot(current, toast);
        if (slot === "operationToast") current.clearOperationToast();
        if (slot === "toastMessage") current.clearToast();
      },
    };
  }

  const toast: ToastData = {
    message: folderWarning ?? t("feed_added"),
    variant: "feed-added",
    severity: folderWarning === null ? "success" : "warning",
    actions: [
      createAction(t("feed_added_open"), (store, workspace) => {
        if (workspace && !workspace.exit()) return false;
        store.openAddedFeed(accountId, feedId);
        return true;
      }),
      createAction(t("feed_added_add_another"), (store) => {
        store.openAddFeedDialog();
        return true;
      }),
    ],
  };
  return toast;
}
