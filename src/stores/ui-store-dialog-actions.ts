import type { StoreApi } from "zustand";
import type { ToastData } from "@/lib/ui/toast.types";
import {
  findToastByAction,
  getVisibleToastStack,
  inheritToastIdentity,
  isActionableRecoveryToast,
  isOperationToast,
  isProtectedToast,
  isStackedOrdinaryToast,
  isUpdateToast,
  MAX_VISIBLE_TOAST_STACK_CARDS,
  trimToastStack,
} from "@/lib/ui/toast-stack";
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

function operationSlot(state: UiStoreState, toast: ToastData): OperationToastSlot {
  if (state.companionToast?.variant === toast.variant) return "companionToast";
  if (!state.operationToast || state.operationToast.variant === toast.variant) return "operationToast";
  return "companionToast";
}

export type UiStoreDialogToastRuntime = {
  clearToastDismissTimer: (toast?: ToastData | null) => void;
  nextToastAnnouncementId: () => number;
  scheduleToastDismiss: (data: ToastData) => void;
  recordFailureToast: (toast: ToastData) => void;
  pauseToastDismissTimers: () => void;
  resumeToastDismissTimers: () => void;
};

function isRoutineToast(toast: ToastData) {
  return !isProtectedToast(toast) && toast.severity !== "warning" && toast.severity !== "error";
}

function canMergeCoalescedToast(current: ToastData | null, incoming: ToastData) {
  const coalesce = incoming.coalesce;
  return coalesce !== undefined && isRoutineToast(incoming) && current?.coalesce?.key === coalesce.key;
}

function mergeCoalescedToast(current: ToastData | null, incoming: ToastData): ToastData {
  const coalesce = incoming.coalesce;
  if (!coalesce || !isRoutineToast(incoming) || current?.coalesce?.key !== coalesce.key) return incoming;
  const knownIds = new Set(current.coalesce.items.map((item) => item.id));
  const items = [...current.coalesce.items, ...coalesce.items.filter((item) => !knownIds.has(item.id))];
  const merged: ToastData = { ...incoming, ...coalesce.compose(items), coalesce: { ...coalesce, items } };
  inheritToastIdentity(merged, current);
  return merged;
}

function maxStackOrdinaryCardsForPrimary(primary: ToastData | null) {
  return primary && isStackedOrdinaryToast(primary) ? MAX_VISIBLE_TOAST_STACK_CARDS - 1 : MAX_VISIBLE_TOAST_STACK_CARDS;
}

function removeToastFromState(
  state: UiStoreState,
  target: ToastData,
): {
  partial: Partial<UiStoreState>;
  removed: boolean;
  collapsedExpansion: boolean;
} {
  let toastMessage = state.toastMessage;
  let operationToast = state.operationToast;
  let companionToast = state.companionToast;
  let toastStack = state.toastStack;
  let removed = false;

  if (state.toastMessage === target) {
    removed = true;
    const [promoted, ...rest] = state.toastStack;
    toastMessage = promoted ?? null;
    toastStack = rest;
  } else if (state.operationToast === target) {
    removed = true;
    operationToast = null;
  } else if (state.companionToast === target) {
    removed = true;
    companionToast = null;
  } else {
    const stackIndex = state.toastStack.indexOf(target);
    if (stackIndex >= 0) {
      removed = true;
      toastStack = state.toastStack.filter((_, index) => index !== stackIndex);
    }
  }

  if (!removed) return { partial: {}, removed: false, collapsedExpansion: false };

  let toastStackExpanded = state.toastStackExpanded;
  let collapsedExpansion = false;
  if (toastStackExpanded && getVisibleToastStack({ toastMessage, toastStack }).length <= 1) {
    toastStackExpanded = false;
    collapsedExpansion = true;
  }

  return {
    partial: { toastMessage, operationToast, companionToast, toastStack, toastStackExpanded },
    removed: true,
    collapsedExpansion,
  };
}

export function createUiStoreDialogActions(
  set: UiStoreSet,
  toastRuntime: UiStoreDialogToastRuntime,
): UiStoreDialogSliceActions {
  const clearToastTarget = (resolveTarget: (state: UiStoreState) => ToastData | null) => {
    let clearedToast: ToastData | null = null;
    let collapsedExpansion = false;
    set((state) => {
      const target = resolveTarget(state);
      if (!target) return state;
      const removal = removeToastFromState(state, target);
      if (!removal.removed) return state;
      clearedToast = target;
      collapsedExpansion = removal.collapsedExpansion;
      return removal.partial;
    });
    if (clearedToast) toastRuntime.clearToastDismissTimer(clearedToast);
    if (collapsedExpansion) toastRuntime.resumeToastDismissTimers();
  };

  return {
    openAddFeedDialog: () => set({ isAddFeedDialogOpen: true }),
    closeAddFeedDialog: () => set({ isAddFeedDialogOpen: false }),
    showToast: (message, options) => {
      const incoming: ToastData = typeof message === "string" ? { message } : message;
      const replacement = options?.replaceCurrent;
      let replacementMatched = true;
      const timersToClear: ToastData[] = [];
      const scheduledToasts: ToastData[] = [];
      const recordedToasts: ToastData[] = [];
      let collapsedExpansion = false;

      set((state) => {
        const current = state.toastMessage;
        let toastMessage = current;
        let operationToast = state.operationToast;
        let companionToast = state.companionToast;
        let toastStack = state.toastStack;
        timersToClear.length = 0;
        scheduledToasts.length = 0;
        recordedToasts.length = 0;
        collapsedExpansion = false;

        const clearTimer = (toast: ToastData | null | undefined) => {
          if (toast) timersToClear.push(toast);
        };
        const schedule = (toast: ToastData) => scheduledToasts.push(toast);
        const record = (toast: ToastData) => recordedToasts.push(toast);

        if (replacement) {
          const matchesPrimary = state.toastMessage === replacement;
          const matchesOperation = state.operationToast === replacement;
          const matchesCompanion = state.companionToast === replacement;
          const stackIndex = state.toastStack.indexOf(replacement);
          if (!matchesPrimary && !matchesOperation && !matchesCompanion && stackIndex < 0) {
            replacementMatched = false;
            return state;
          }
          const data = mergeCoalescedToast(replacement, incoming);
          inheritToastIdentity(data, replacement);
          clearTimer(replacement);
          schedule(data);
          record(data);
          if (matchesPrimary) toastMessage = data;
          else if (matchesOperation) operationToast = data;
          else if (matchesCompanion) companionToast = data;
          else if (stackIndex >= 0) {
            toastStack = [...toastStack];
            toastStack[stackIndex] = data;
          }
        } else if (isOperationToast(incoming)) {
          if (isActionableRecoveryToast(current)) {
            const slot = operationSlot(state, incoming);
            const targetCurrent = state[slot];
            clearTimer(targetCurrent);
            const data = mergeCoalescedToast(targetCurrent, incoming);
            inheritToastIdentity(data, targetCurrent);
            if (slot === "operationToast") operationToast = data;
            else companionToast = data;
            schedule(data);
            record(data);
          } else {
            const matchingOperationSlot = operationSlot(state, incoming);
            if (state[matchingOperationSlot]?.variant === incoming.variant) {
              if (matchingOperationSlot === "operationToast") {
                clearTimer(operationToast);
                operationToast = null;
              } else {
                clearTimer(companionToast);
                companionToast = null;
              }
            }
            if (current && (isStackedOrdinaryToast(current) || isUpdateToast(current))) {
              toastStack = [current, ...toastStack];
            } else if (current) {
              clearTimer(current);
            }
            toastMessage = incoming;
            schedule(incoming);
            record(incoming);
          }
        } else if (isActionableRecoveryToast(incoming)) {
          if (current && isOperationToast(current)) {
            const moveSlot = operationSlot(state, current);
            const displaced = state[moveSlot];
            clearTimer(displaced);
            if (moveSlot === "operationToast") operationToast = current;
            else companionToast = current;
          } else if (current) {
            toastStack = [current, ...toastStack];
          }
          toastMessage = incoming;
          schedule(incoming);
          record(incoming);
        } else if (isUpdateToast(incoming)) {
          const existingUpdateIndex = toastStack.findIndex((toast) => isUpdateToast(toast));
          if (isUpdateToast(current)) {
            inheritToastIdentity(incoming, current);
            clearTimer(current);
            toastMessage = incoming;
            schedule(incoming);
            record(incoming);
          } else if (existingUpdateIndex >= 0) {
            const existing = toastStack[existingUpdateIndex];
            inheritToastIdentity(incoming, existing);
            clearTimer(existing);
            toastStack = [...toastStack];
            toastStack[existingUpdateIndex] = incoming;
            schedule(incoming);
            record(incoming);
          } else if (isActionableRecoveryToast(current)) {
            toastStack = [incoming, ...toastStack];
            schedule(incoming);
            record(incoming);
          } else {
            if (current && isOperationToast(current)) {
              const moveSlot = operationSlot(state, current);
              const displaced = state[moveSlot];
              clearTimer(displaced);
              if (moveSlot === "operationToast") operationToast = current;
              else companionToast = current;
            } else if (current) {
              toastStack = [current, ...toastStack];
            }
            toastMessage = incoming;
            schedule(incoming);
            record(incoming);
          }
        } else if (current && isActionableRecoveryToast(current)) {
          if (options?.keepVisibleDuringSyncRecovery) {
            const updated: ToastData = { ...current, completionMessage: incoming.message };
            inheritToastIdentity(updated, current);
            toastMessage = updated;
          } else {
            const topStack = toastStack[0] ?? null;
            if (topStack && !isProtectedToast(topStack) && canMergeCoalescedToast(topStack, incoming)) {
              const data = mergeCoalescedToast(topStack, incoming);
              clearTimer(topStack);
              toastStack = [data, ...toastStack.slice(1)];
              schedule(data);
              record(data);
            } else {
              toastStack = [incoming, ...toastStack];
              schedule(incoming);
              record(incoming);
            }
          }
        } else if (current && isUpdateToast(current)) {
          toastStack = [current, ...toastStack];
          toastMessage = incoming;
          schedule(incoming);
          record(incoming);
        } else if (current && isOperationToast(current)) {
          const moveSlot = operationSlot(state, current);
          const displaced = state[moveSlot];
          clearTimer(displaced);
          if (moveSlot === "operationToast") operationToast = current;
          else companionToast = current;
          toastMessage = incoming;
          schedule(incoming);
          record(incoming);
        } else if (current === null) {
          toastMessage = incoming;
          schedule(incoming);
          record(incoming);
        } else if (isStackedOrdinaryToast(current)) {
          if (canMergeCoalescedToast(current, incoming)) {
            const data = mergeCoalescedToast(current, incoming);
            clearTimer(current);
            toastMessage = data;
            schedule(data);
            record(data);
          } else if (isProtectedToast(current)) {
            toastStack = [current, ...toastStack];
            toastMessage = incoming;
            schedule(incoming);
            record(incoming);
          } else if (incoming.persistent || current.persistent || incoming.message === current.message) {
            inheritToastIdentity(incoming, current);
            clearTimer(current);
            toastMessage = incoming;
            schedule(incoming);
            record(incoming);
          } else {
            toastStack = [current, ...toastStack];
            toastMessage = incoming;
            schedule(incoming);
            record(incoming);
          }
        } else {
          clearTimer(current);
          toastMessage = incoming;
          schedule(incoming);
          record(incoming);
        }

        const trimmed = trimToastStack(toastStack, maxStackOrdinaryCardsForPrimary(toastMessage));
        toastStack = trimmed.stack;
        for (const removed of trimmed.removed) clearTimer(removed);

        let toastStackExpanded = state.toastStackExpanded;
        if (toastStackExpanded && getVisibleToastStack({ toastMessage, toastStack }).length <= 1) {
          toastStackExpanded = false;
          collapsedExpansion = true;
        }

        const toastAnnouncements =
          replacement?.message === incoming.message || state.toastAnnouncements.at(-1)?.message === incoming.message
            ? state.toastAnnouncements
            : [...state.toastAnnouncements, { id: toastRuntime.nextToastAnnouncementId(), message: incoming.message }];

        return {
          toastMessage,
          operationToast,
          companionToast,
          toastStack,
          toastStackExpanded,
          toastAnnouncements,
        };
      });

      if (!replacementMatched) return;
      for (const toast of timersToClear) toastRuntime.clearToastDismissTimer(toast);
      const recordedToast = recordedToasts[0];
      if (recordedToast && (recordedToast.severity === "warning" || recordedToast.severity === "error")) {
        toastRuntime.recordFailureToast(recordedToast);
      }
      const scheduledToast = scheduledToasts[0];
      if (scheduledToast) toastRuntime.scheduleToastDismiss(scheduledToast);
      if (collapsedExpansion) toastRuntime.resumeToastDismissTimers();
    },
    clearToast: (toast) => {
      clearToastTarget((state) => toast ?? state.toastMessage);
    },
    clearToastForAction: (action) => {
      clearToastTarget((state) => findToastByAction(state, action));
    },
    clearOperationToast: (slot = "operationToast") => {
      let clearedToast: ToastData | null = null;
      set((state) => {
        const target = state[slot];
        if (!target) return state;
        clearedToast = target;
        return { [slot]: null };
      });
      if (clearedToast) toastRuntime.clearToastDismissTimer(clearedToast);
    },
    clearToastAnnouncement: (id) =>
      set((state) => ({
        toastAnnouncements: state.toastAnnouncements.filter((announcement) => announcement.id !== id),
      })),
    setToastStackExpanded: (expanded) => {
      let changed = false;
      set((state) => {
        if (state.toastStackExpanded === expanded) return state;
        changed = true;
        return { toastStackExpanded: expanded };
      });
      if (!changed) return;
      if (expanded) toastRuntime.pauseToastDismissTimers();
      else toastRuntime.resumeToastDismissTimers();
    },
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
