import type { StoreApi } from "zustand";
import type { ToastData } from "@/lib/ui/toast.types";
import type { OperationToastSlot, UiStoreState, UiStoreToastActions } from "@/stores/ui-store.types";

type UiStoreSet = StoreApi<UiStoreState>["setState"];

type UiStoreDialogSliceActions = Pick<
  UiStoreState,
  "openAddFeedDialog" | "closeAddFeedDialog" | "showConfirm" | "closeConfirm"
> &
  UiStoreToastActions;

export type ToastSlot = "toastMessage" | OperationToastSlot;

export function visibleToastSlot(state: Pick<UiStoreState, ToastSlot>, toast: ToastData): ToastSlot | null {
  if (state.toastMessage === toast) return "toastMessage";
  if (state.operationToast === toast) return "operationToast";
  if (state.companionToast === toast) return "companionToast";
  return null;
}

function isOperationToast(toast: ToastData | null) {
  return toast?.variant === "feed-added" || toast?.variant === "opml-export";
}

function operationSlot(state: UiStoreState, toast: ToastData): OperationToastSlot {
  if (state.companionToast?.variant === toast.variant) return "companionToast";
  if (!state.operationToast || state.operationToast.variant === toast.variant) return "operationToast";
  return "companionToast";
}

export type UiStoreDialogToastRuntime = {
  moveToastDismissTimer: (to: OperationToastSlot) => void;
  clearToastDismissTimer: (slot?: ToastSlot) => void;
  nextToastAnnouncementId: () => number;
  scheduleToastDismiss: (data: ToastData, set: UiStoreSet, slot?: ToastSlot) => void;
  recordFailureToast: (toast: ToastData) => void;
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
      let moveOperation: OperationToastSlot | null = null;
      let data = incoming;
      let replacementMatched = true;
      let canReplace = true;
      let clearMatchingOperation: OperationToastSlot | null = null;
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
          slot = operationSlot(state, incoming);
        }
        canReplace = !!replacement || slot !== "toastMessage" || !(recovering && isRoutineToast);
        if (
          slot === "toastMessage" &&
          incoming.variant === "sync-recovery" &&
          state.toastMessage &&
          isOperationToast(state.toastMessage)
        ) {
          moveOperation = operationSlot(state, state.toastMessage);
        }
        if (!replacement && keepsRecoveryVisible && slot === "toastMessage") {
          const previous = operationSlot(state, incoming);
          if (state[previous]?.variant === incoming.variant) clearMatchingOperation = previous;
        }
        const currentToast = state[slot];
        if (canReplace) data = mergeCoalescedToast(currentToast, incoming);
        const preservedToast =
          currentToast && options?.keepVisibleDuringSyncRecovery
            ? { ...currentToast, completionMessage: incoming.message }
            : currentToast;
        return {
          [slot]: canReplace ? data : preservedToast,
          ...(moveOperation ? { [moveOperation]: state.toastMessage } : {}),
          ...(clearMatchingOperation ? { [clearMatchingOperation]: null } : {}),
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
      if (canReplace && (data.severity === "warning" || data.severity === "error")) {
        toastRuntime.recordFailureToast(data);
      }
      if (moveOperation) toastRuntime.moveToastDismissTimer(moveOperation);
      else toastRuntime.clearToastDismissTimer(slot);
      if (clearMatchingOperation) {
        toastRuntime.clearToastDismissTimer(clearMatchingOperation);
      }
      if (canReplace) toastRuntime.scheduleToastDismiss(data, set, slot);
    },
    clearToast: () => {
      toastRuntime.clearToastDismissTimer();
      set({ toastMessage: null });
    },
    clearOperationToast: (slot = "operationToast") => {
      toastRuntime.clearToastDismissTimer(slot);
      set({ [slot]: null });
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
