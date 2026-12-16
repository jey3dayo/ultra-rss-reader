import type { StoreApi } from "zustand";
import type { ToastData } from "@/lib/ui/toast.types";
import type { UiStoreState, UiStoreToastActions } from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

type UiStoreDialogSliceActions = Pick<
  UiStoreState,
  "openAddFeedDialog" | "closeAddFeedDialog" | "showConfirm" | "closeConfirm"
> &
  UiStoreToastActions;

export type ToastSlot = "toastMessage" | "feedAddedToast";

export type UiStoreDialogToastRuntime = {
  clearToastDismissTimer: (slot?: ToastSlot) => void;
  nextToastAnnouncementId: () => number;
  scheduleToastDismiss: (data: ToastData, set: UiStoreSet, slot?: ToastSlot) => void;
};

function mergeCoalescedToast(current: ToastData | null, incoming: ToastData): ToastData {
  const coalesce = incoming.coalesce;
  const isRoutine = !incoming.persistent && incoming.severity !== "warning" && incoming.severity !== "error";
  if (!coalesce || !isRoutine || current?.coalesce?.key !== coalesce.key) return incoming;
  const knownIds = new Set(current.coalesce.items.map((item) => item.id));
  const items = [...current.coalesce.items, ...coalesce.items.filter((item) => !knownIds.has(item.id))];
  return { ...incoming, ...coalesce.compose(items), coalesce: { ...coalesce, items } };
}

export function createUiStoreDialogActions(
  set: UiStoreSet,
  toastRuntime: UiStoreDialogToastRuntime,
): UiStoreDialogSliceActions {
  return {
    openAddFeedDialog: () => set({ isAddFeedDialogOpen: true }),
    closeAddFeedDialog: () => set({ isAddFeedDialogOpen: false }),
    showToast: (message, options) => {
      const incoming: ToastData = typeof message === "string" ? { message } : message;
      let data = incoming;
      let canReplace = true;
      let slot: ToastSlot = "toastMessage";
      set((state) => {
        const isRoutineToast = !data.persistent && data.severity !== "warning" && data.severity !== "error";
        const recovering = state.toastMessage?.variant === "sync-recovery";
        if (incoming.variant === "feed-added" && recovering) slot = "feedAddedToast";
        canReplace = slot === "feedAddedToast" || !(recovering && isRoutineToast);
        const currentToast = state[slot];
        if (canReplace) data = mergeCoalescedToast(currentToast, incoming);
        const preservedToast =
          currentToast && options?.keepVisibleDuringSyncRecovery
            ? { ...currentToast, completionMessage: incoming.message }
            : currentToast;
        return {
          [slot]: canReplace ? data : preservedToast,
          ...(incoming.variant === "feed-added" && slot === "toastMessage" ? { feedAddedToast: null } : {}),
          toastAnnouncements:
            state.toastAnnouncements.at(-1)?.message === incoming.message
              ? state.toastAnnouncements
              : [
                  ...state.toastAnnouncements,
                  { id: toastRuntime.nextToastAnnouncementId(), message: incoming.message },
                ],
        };
      });
      toastRuntime.clearToastDismissTimer(slot);
      if (incoming.variant === "feed-added" && slot === "toastMessage") {
        toastRuntime.clearToastDismissTimer("feedAddedToast");
      }
      if (canReplace) toastRuntime.scheduleToastDismiss(data, set, slot);
    },
    clearToast: () => {
      toastRuntime.clearToastDismissTimer();
      set({ toastMessage: null });
    },
    clearFeedAddedToast: () => {
      toastRuntime.clearToastDismissTimer("feedAddedToast");
      set({ feedAddedToast: null });
    },
    clearToastAnnouncement: (id) =>
      set((state) => ({
        toastAnnouncements: state.toastAnnouncements.filter((announcement) => announcement.id !== id),
      })),
    showConfirm: (message, onConfirm, options) =>
      set({
        confirmDialog: {
          open: true,
          message,
          actionLabel: options?.actionLabel ?? null,
          actionAccessibleLabel: options?.actionAccessibleLabel ?? null,
          variant: options?.variant ?? "default",
          icon: options?.icon ?? null,
          onConfirm,
        },
      }),
    closeConfirm: () =>
      set({
        confirmDialog: {
          open: false,
          message: "",
          actionLabel: null,
          actionAccessibleLabel: null,
          variant: "default",
          icon: null,
          onConfirm: null,
        },
      }),
  };
}
