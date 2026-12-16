import type { TFunction } from "i18next";
import type { ToastAction, ToastData } from "@/lib/ui/toast.types";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";

type AddedFeedToastParams = {
  accountId: string;
  feedId: string;
  exitSubscriptionsWorkspace?: () => boolean;
  folderWarning: string | null;
  t: TFunction<"reader">;
};

export function createAddedFeedToast({
  accountId,
  feedId,
  exitSubscriptionsWorkspace,
  folderWarning,
  t,
}: AddedFeedToastParams): ToastData {
  function createAction(label: string, run: (store: UiStoreState) => void): ToastAction {
    const action: ToastAction = {
      label,
      onClick: () => {
        const store = useUiStore.getState();
        if (!store.toastMessage?.actions?.includes(action)) return;

        store.clearToast();
        const activeAccountId = exitSubscriptionsWorkspace
          ? store.subscriptionsWorkspace?.accountId
          : store.subscriptionsWorkspace === null
            ? store.selectedAccountId
            : null;
        if (
          activeAccountId !== accountId ||
          store.isAddFeedDialogOpen ||
          store.confirmDialog.open ||
          store.settingsOpen ||
          store.commandPaletteOpen ||
          store.shortcutsHelpOpen
        )
          return;

        run(store);
      },
    };
    return action;
  }

  return {
    message: folderWarning ?? t("feed_added"),
    severity: folderWarning === null ? "success" : "warning",
    actions: [
      createAction(t("feed_added_open"), (store) => {
        if (exitSubscriptionsWorkspace && !exitSubscriptionsWorkspace()) return;
        store.openAddedFeed(accountId, feedId);
      }),
      createAction(t("feed_added_add_another"), (store) => store.openAddFeedDialog()),
    ],
  };
}
