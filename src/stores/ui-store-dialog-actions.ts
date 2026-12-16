import type { StoreApi } from "zustand";
import type { ToastData } from "@/lib/ui/toast.types";
import type { UiStoreState, UiStoreToastActions } from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

type UiStoreDialogSliceActions = Pick<
  UiStoreState,
  "openAddFeedDialog" | "closeAddFeedDialog" | "showConfirm" | "closeConfirm"
> &
  UiStoreToastActions;

export type ToastSlot = "toastMessage" | "operationToast";

export function visibleToastSlot(state: Pick<UiStoreState, ToastSlot>, toast: ToastData): ToastSlot | null {
  if (state.toastMessage === toast) return "toastMessage";
  if (state.operationToast === toast) return "operationToast";
  return null;
}

function isOperationToast(toast: ToastData | null) {
  return toast?.variant === "feed-added" || toast?.variant === "opml-export";
}

export type UiStoreDialogToastRuntime = {
  moveToastDismissTimer: () => void;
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
      const replacement = options?.replaceCurrent;
      const keepsRecoveryVisible = isOperationToast(incoming);
      let moveOperation = false;
      let data = incoming;
      let replacementMatched = true;
      let canReplace = true;
      let clearMatchingOperation = false;
      let slot: ToastSlot = "toastMessage";
      set((state) => {
        const isRoutineToast = !data.persistent && data.severity !== "warning" && data.severity !== "error";
        const recovering = state.toastMessage?.variant === "sync-recovery";
        if (replacement) {
          const currentSlot = visibleToastSlot(state, replacement);
          if (!currentSlot) {
            replacementMatched = false;
            return state;
          }
          slot = currentSlot;
        } else if (keepsRecoveryVisible && recovering) {
          slot = "operationToast";
        }
        canReplace = !!replacement || slot === "operationToast" || !(recovering && isRoutineToast);
        moveOperation =
          slot === "toastMessage" && incoming.variant === "sync-recovery" && isOperationToast(state.toastMessage);
        clearMatchingOperation =
          !replacement &&
          keepsRecoveryVisible &&
          slot === "toastMessage" &&
          state.operationToast?.variant === incoming.variant;
        const currentToast = state[slot];
        if (canReplace) data = mergeCoalescedToast(currentToast, incoming);
        const preservedToast =
          currentToast && options?.keepVisibleDuringSyncRecovery
            ? { ...currentToast, completionMessage: incoming.message }
            : currentToast;
        return {
          [slot]: canReplace ? data : preservedToast,
          ...(moveOperation ? { operationToast: state.toastMessage } : {}),
          ...(clearMatchingOperation ? { operationToast: null } : {}),
          toastAnnouncements:
            replacement?.message === incoming.message || state.toastAnnouncements.at(-1)?.message === incoming.message
              ? state.toastAnnouncements
              : [
                  ...state.toastAnnouncements,
                  { id: toastRuntime.nextToastAnnouncementId(), message: incoming.message },
                ],
        };
      });
      if (!replacementMatched) return;
      if (moveOperation) toastRuntime.moveToastDismissTimer();
      else toastRuntime.clearToastDismissTimer(slot);
      if (clearMatchingOperation) {
        toastRuntime.clearToastDismissTimer("operationToast");
      }
      if (canReplace) toastRuntime.scheduleToastDismiss(data, set, slot);
    },
    clearToast: () => {
      toastRuntime.clearToastDismissTimer();
      set({ toastMessage: null });
    },
    clearOperationToast: () => {
      toastRuntime.clearToastDismissTimer("operationToast");
      set({ operationToast: null });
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
