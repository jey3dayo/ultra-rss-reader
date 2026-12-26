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

type ToastDraft = {
  toastMessage: ToastData | null;
  operationToast: ToastData | null;
  companionToast: ToastData | null;
  toastStack: ToastData[];
};

type ToastEffects = {
  timersToClear: ToastData[];
  scheduledToasts: ToastData[];
  recordedToasts: ToastData[];
};

type ToastStateUpdate = Pick<
  UiStoreState,
  "toastMessage" | "operationToast" | "companionToast" | "toastStack" | "toastStackExpanded" | "toastAnnouncements"
>;

function resetToastEffects(effects: ToastEffects) {
  effects.timersToClear.length = 0;
  effects.scheduledToasts.length = 0;
  effects.recordedToasts.length = 0;
}

function clearTimerFor(effects: ToastEffects, toast: ToastData | null | undefined) {
  if (toast) effects.timersToClear.push(toast);
}

function presentToast(effects: ToastEffects, toast: ToastData) {
  effects.scheduledToasts.push(toast);
  effects.recordedToasts.push(toast);
}

function replaceToastAt(stack: ToastData[], index: number, toast: ToastData): ToastData[] {
  const next = [...stack];
  next[index] = toast;
  return next;
}

function stashOperationToastInSlot(draft: ToastDraft, state: UiStoreState, current: ToastData, effects: ToastEffects) {
  const slot = operationSlot(state, current);
  clearTimerFor(effects, state[slot]);
  if (slot === "operationToast") draft.operationToast = current;
  else draft.companionToast = current;
}

function promoteIncomingOverCurrent(
  draft: ToastDraft,
  state: UiStoreState,
  current: ToastData | null,
  incoming: ToastData,
  effects: ToastEffects,
) {
  if (current && isOperationToast(current)) {
    stashOperationToastInSlot(draft, state, current, effects);
  } else if (current) {
    draft.toastStack = [current, ...draft.toastStack];
  }
  draft.toastMessage = incoming;
  presentToast(effects, incoming);
}

function pushCurrentToStackAndPromote(
  draft: ToastDraft,
  current: ToastData,
  incoming: ToastData,
  effects: ToastEffects,
) {
  draft.toastStack = [current, ...draft.toastStack];
  draft.toastMessage = incoming;
  presentToast(effects, incoming);
}

function applyReplacementToast(
  draft: ToastDraft,
  state: UiStoreState,
  replacement: ToastData,
  incoming: ToastData,
  effects: ToastEffects,
): boolean {
  const matchesPrimary = state.toastMessage === replacement;
  const matchesOperation = state.operationToast === replacement;
  const matchesCompanion = state.companionToast === replacement;
  const stackIndex = state.toastStack.indexOf(replacement);
  if (!matchesPrimary && !matchesOperation && !matchesCompanion && stackIndex < 0) return false;

  const data = mergeCoalescedToast(replacement, incoming);
  inheritToastIdentity(data, replacement);
  clearTimerFor(effects, replacement);
  presentToast(effects, data);
  if (matchesPrimary) draft.toastMessage = data;
  else if (matchesOperation) draft.operationToast = data;
  else if (matchesCompanion) draft.companionToast = data;
  else draft.toastStack = replaceToastAt(draft.toastStack, stackIndex, data);
  return true;
}

function applyOperationToast(
  draft: ToastDraft,
  state: UiStoreState,
  current: ToastData | null,
  incoming: ToastData,
  effects: ToastEffects,
) {
  if (isActionableRecoveryToast(current)) {
    const slot = operationSlot(state, incoming);
    const targetCurrent = state[slot];
    clearTimerFor(effects, targetCurrent);
    const data = mergeCoalescedToast(targetCurrent, incoming);
    inheritToastIdentity(data, targetCurrent);
    if (slot === "operationToast") draft.operationToast = data;
    else draft.companionToast = data;
    presentToast(effects, data);
    return;
  }

  const matchingSlot = operationSlot(state, incoming);
  if (state[matchingSlot]?.variant === incoming.variant) {
    clearTimerFor(effects, state[matchingSlot]);
    if (matchingSlot === "operationToast") draft.operationToast = null;
    else draft.companionToast = null;
  }
  if (current && (isStackedOrdinaryToast(current) || isUpdateToast(current))) {
    draft.toastStack = [current, ...draft.toastStack];
  } else if (current) {
    clearTimerFor(effects, current);
  }
  draft.toastMessage = incoming;
  presentToast(effects, incoming);
}

function applyUpdateToast(
  draft: ToastDraft,
  state: UiStoreState,
  current: ToastData | null,
  incoming: ToastData,
  effects: ToastEffects,
) {
  if (isUpdateToast(current)) {
    inheritToastIdentity(incoming, current);
    clearTimerFor(effects, current);
    draft.toastMessage = incoming;
    presentToast(effects, incoming);
    return;
  }

  const existingUpdateIndex = draft.toastStack.findIndex((toast) => isUpdateToast(toast));
  if (existingUpdateIndex >= 0) {
    const existing = draft.toastStack[existingUpdateIndex];
    inheritToastIdentity(incoming, existing);
    clearTimerFor(effects, existing);
    draft.toastStack = replaceToastAt(draft.toastStack, existingUpdateIndex, incoming);
    presentToast(effects, incoming);
    return;
  }

  if (isActionableRecoveryToast(current)) {
    draft.toastStack = [incoming, ...draft.toastStack];
    presentToast(effects, incoming);
    return;
  }

  promoteIncomingOverCurrent(draft, state, current, incoming, effects);
}

function applyIncomingOverActionableRecovery(
  draft: ToastDraft,
  current: ToastData,
  incoming: ToastData,
  keepVisibleDuringSyncRecovery: boolean,
  effects: ToastEffects,
) {
  if (keepVisibleDuringSyncRecovery) {
    const updated: ToastData = { ...current, completionMessage: incoming.message };
    inheritToastIdentity(updated, current);
    draft.toastMessage = updated;
    return;
  }

  const topStack = draft.toastStack[0] ?? null;
  if (topStack && !isProtectedToast(topStack) && canMergeCoalescedToast(topStack, incoming)) {
    const data = mergeCoalescedToast(topStack, incoming);
    clearTimerFor(effects, topStack);
    draft.toastStack = [data, ...draft.toastStack.slice(1)];
    presentToast(effects, data);
    return;
  }

  draft.toastStack = [incoming, ...draft.toastStack];
  presentToast(effects, incoming);
}

function applyIncomingOverOrdinaryToast(
  draft: ToastDraft,
  current: ToastData,
  incoming: ToastData,
  effects: ToastEffects,
) {
  if (canMergeCoalescedToast(current, incoming)) {
    const data = mergeCoalescedToast(current, incoming);
    clearTimerFor(effects, current);
    draft.toastMessage = data;
    presentToast(effects, data);
    return;
  }
  if (isProtectedToast(current)) {
    pushCurrentToStackAndPromote(draft, current, incoming, effects);
    return;
  }
  if (incoming.persistent || current.persistent || incoming.message === current.message) {
    inheritToastIdentity(incoming, current);
    clearTimerFor(effects, current);
    draft.toastMessage = incoming;
    presentToast(effects, incoming);
    return;
  }
  pushCurrentToStackAndPromote(draft, current, incoming, effects);
}

function finalizeToastState(
  draft: ToastDraft,
  state: UiStoreState,
  incoming: ToastData,
  replacement: ToastData | undefined,
  effects: ToastEffects,
  nextAnnouncementId: () => number,
): { partial: ToastStateUpdate; collapsedExpansion: boolean } {
  const trimmed = trimToastStack(draft.toastStack, maxStackOrdinaryCardsForPrimary(draft.toastMessage));
  for (const removed of trimmed.removed) clearTimerFor(effects, removed);

  let toastStackExpanded = state.toastStackExpanded;
  let collapsedExpansion = false;
  if (
    toastStackExpanded &&
    getVisibleToastStack({ toastMessage: draft.toastMessage, toastStack: trimmed.stack }).length <= 1
  ) {
    toastStackExpanded = false;
    collapsedExpansion = true;
  }

  const toastAnnouncements =
    replacement?.message === incoming.message || state.toastAnnouncements.at(-1)?.message === incoming.message
      ? state.toastAnnouncements
      : [...state.toastAnnouncements, { id: nextAnnouncementId(), message: incoming.message }];

  return {
    partial: {
      toastMessage: draft.toastMessage,
      operationToast: draft.operationToast,
      companionToast: draft.companionToast,
      toastStack: trimmed.stack,
      toastStackExpanded,
      toastAnnouncements,
    },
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
      const effects: ToastEffects = { timersToClear: [], scheduledToasts: [], recordedToasts: [] };
      let collapsedExpansion = false;

      set((state) => {
        resetToastEffects(effects);
        collapsedExpansion = false;
        const current = state.toastMessage;
        const draft: ToastDraft = {
          toastMessage: current,
          operationToast: state.operationToast,
          companionToast: state.companionToast,
          toastStack: state.toastStack,
        };

        if (replacement) {
          if (!applyReplacementToast(draft, state, replacement, incoming, effects)) {
            replacementMatched = false;
            return state;
          }
        } else if (isOperationToast(incoming)) {
          applyOperationToast(draft, state, current, incoming, effects);
        } else if (isActionableRecoveryToast(incoming)) {
          promoteIncomingOverCurrent(draft, state, current, incoming, effects);
        } else if (isUpdateToast(incoming)) {
          applyUpdateToast(draft, state, current, incoming, effects);
        } else if (current && isActionableRecoveryToast(current)) {
          applyIncomingOverActionableRecovery(
            draft,
            current,
            incoming,
            options?.keepVisibleDuringSyncRecovery === true,
            effects,
          );
        } else if (current && isUpdateToast(current)) {
          pushCurrentToStackAndPromote(draft, current, incoming, effects);
        } else if (current && isOperationToast(current)) {
          promoteIncomingOverCurrent(draft, state, current, incoming, effects);
        } else if (current === null) {
          draft.toastMessage = incoming;
          presentToast(effects, incoming);
        } else if (isStackedOrdinaryToast(current)) {
          applyIncomingOverOrdinaryToast(draft, current, incoming, effects);
        } else {
          clearTimerFor(effects, current);
          draft.toastMessage = incoming;
          presentToast(effects, incoming);
        }

        const finalized = finalizeToastState(draft, state, incoming, replacement, effects, () =>
          toastRuntime.nextToastAnnouncementId(),
        );
        collapsedExpansion = finalized.collapsedExpansion;
        return finalized.partial;
      });

      if (!replacementMatched) return;
      for (const toast of effects.timersToClear) toastRuntime.clearToastDismissTimer(toast);
      const recordedToast = effects.recordedToasts[0];
      if (recordedToast && (recordedToast.severity === "warning" || recordedToast.severity === "error")) {
        toastRuntime.recordFailureToast(recordedToast);
      }
      const scheduledToast = effects.scheduledToasts[0];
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
