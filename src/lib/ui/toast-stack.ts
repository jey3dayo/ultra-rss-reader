import type { BrowserRailToastBounds } from "@/lib/browser/browser-rail-toast-bounds";
import type { ToastAction, ToastData } from "@/lib/ui/toast.types";

export const MAX_VISIBLE_TOAST_STACK_CARDS = 3;

export function isActionableRecoveryToast(toast: ToastData | null | undefined): boolean {
  return toast?.variant === "sync-recovery";
}

export function isOperationToast(toast: ToastData | null | undefined): boolean {
  return toast?.variant === "feed-added" || toast?.variant === "opml-export";
}

export function isUpdateToast(toast: ToastData | null | undefined): boolean {
  return toast?.variant === "update";
}

export function isStackedOrdinaryToast(toast: ToastData): boolean {
  return toast.variant === undefined;
}

export function isProtectedToast(toast: ToastData): boolean {
  const isPersistentErrorNotice =
    toast.persistent === true &&
    ((toast.actions?.length ?? 0) > 0 || toast.severity === "warning" || toast.severity === "error");
  return (
    isActionableRecoveryToast(toast) ||
    (isUpdateToast(toast) && (toast.persistent === true || toast.progress !== undefined)) ||
    isPersistentErrorNotice
  );
}

export function getVisibleToastStack(state: {
  toastMessage: ToastData | null;
  toastStack: readonly ToastData[];
}): readonly ToastData[] {
  const ordinaryStack = state.toastStack.filter((toast) => !isProtectedToast(toast));
  if (state.toastMessage && isStackedOrdinaryToast(state.toastMessage)) {
    return [state.toastMessage, ...ordinaryStack];
  }
  return ordinaryStack;
}

function getProtectedStackToasts(state: { toastStack: readonly ToastData[] }): readonly ToastData[] {
  return state.toastStack.filter((toast) => isProtectedToast(toast));
}

export function trimToastStack(
  stack: readonly ToastData[],
  maxOrdinaryCards: number,
): { stack: ToastData[]; removed: ToastData[] } {
  const next = [...stack];
  const removed: ToastData[] = [];
  let ordinaryCount = next.filter((toast) => !isProtectedToast(toast)).length;
  for (let index = next.length - 1; index >= 0 && ordinaryCount > maxOrdinaryCards; index -= 1) {
    const toast = next[index];
    if (!toast || isProtectedToast(toast)) continue;
    removed.push(toast);
    next.splice(index, 1);
    ordinaryCount -= 1;
  }
  return { stack: next, removed };
}

export function isToastInState(
  state: {
    toastMessage: ToastData | null;
    operationToast: ToastData | null;
    companionToast: ToastData | null;
    toastStack: readonly ToastData[];
  },
  toast: ToastData,
): boolean {
  return (
    state.toastMessage === toast ||
    state.operationToast === toast ||
    state.companionToast === toast ||
    state.toastStack.includes(toast)
  );
}

export function findToastByAction(
  state: {
    toastMessage: ToastData | null;
    operationToast: ToastData | null;
    companionToast: ToastData | null;
    toastStack: readonly ToastData[];
  },
  action: ToastAction,
): ToastData | null {
  const candidates = [state.toastMessage, state.operationToast, state.companionToast, ...state.toastStack];
  for (const toast of candidates) {
    if (toast?.actions?.includes(action) || toast?.linkAction === action) return toast;
  }
  return null;
}

const toastIdentityIds = new WeakMap<ToastData, number>();
let nextToastIdentityId = 0;

export function getToastIdentityId(toast: ToastData): number {
  const existing = toastIdentityIds.get(toast);
  if (existing !== undefined) return existing;
  nextToastIdentityId += 1;
  toastIdentityIds.set(toast, nextToastIdentityId);
  return nextToastIdentityId;
}

export function inheritToastIdentity(target: ToastData, source: ToastData | null | undefined): void {
  if (!source) return;
  const sourceId = getToastIdentityId(source);
  if (!toastIdentityIds.has(target)) toastIdentityIds.set(target, sourceId);
}

export function orderToastRailNodes<T>(
  inRail: boolean,
  nodes: {
    primary: T;
    protectedCards: T;
    secondaryStack: T | null;
    followups: readonly (T | null)[];
  },
  topAnchored = false,
): (T | null)[] {
  return inRail || topAnchored
    ? [nodes.primary, nodes.protectedCards, nodes.secondaryStack, ...nodes.followups]
    : [...nodes.followups, nodes.protectedCards, nodes.secondaryStack, nodes.primary];
}

function isBrowserRailActionToast(toast: ToastData | null | undefined): boolean {
  return isActionableRecoveryToast(toast) || isOperationToast(toast);
}

type ToastStackPresentationInput = {
  toastMessage: ToastData | null;
  renderedToast: ToastData | null;
  toastStack: readonly ToastData[];
  operationToast: ToastData | null;
  companionToast: ToastData | null;
  browserUrl: string | null;
  railBounds: BrowserRailToastBounds | null;
};

function getExitingOrdinaryToasts(input: ToastStackPresentationInput): readonly ToastData[] {
  if (input.toastMessage !== null || !input.renderedToast || !isStackedOrdinaryToast(input.renderedToast)) {
    return [];
  }
  return [input.renderedToast];
}

function resolveVisibleStacks(input: ToastStackPresentationInput): {
  visibleOrdinaryStack: readonly ToastData[];
  protectedStack: readonly ToastData[];
} {
  if (!input.toastMessage) {
    return { visibleOrdinaryStack: getExitingOrdinaryToasts(input), protectedStack: [] };
  }
  return {
    visibleOrdinaryStack: getVisibleToastStack({
      toastMessage: input.toastMessage,
      toastStack: input.toastStack,
    }),
    protectedStack: getProtectedStackToasts({ toastStack: input.toastStack }),
  };
}

function resolveStackUsage(
  hasToastMessage: boolean,
  primaryIsOrdinary: boolean,
  visibleOrdinaryCount: number,
): { usesPrimaryStack: boolean; usesSecondaryStack: boolean } {
  return {
    usesPrimaryStack: primaryIsOrdinary && visibleOrdinaryCount > 1,
    usesSecondaryStack: !primaryIsOrdinary && hasToastMessage && visibleOrdinaryCount > 0,
  };
}

function isInRail(input: ToastStackPresentationInput, hasOperation: boolean): boolean {
  return Boolean(
    input.browserUrl && input.renderedToast?.variant !== "update" && (input.renderedToast || hasOperation),
  );
}

function shouldFitActions(
  input: ToastStackPresentationInput,
  hasOperation: boolean,
  inRail: boolean,
  rendersToastStack: boolean,
): boolean {
  if (input.browserUrl && hasOperation) return true;
  if (input.browserUrl && inRail && rendersToastStack) return true;
  if (!inRail) return false;
  if (isBrowserRailActionToast(input.renderedToast)) return true;
  return input.railBounds !== null && input.railBounds.maxWidthPx < 192;
}

export function resolveToastStackPresentation(input: ToastStackPresentationInput) {
  const hasOperation = Boolean(input.operationToast || input.companionToast);
  const primaryIsOrdinary = input.toastMessage !== null && isStackedOrdinaryToast(input.toastMessage);
  const { visibleOrdinaryStack, protectedStack } = resolveVisibleStacks(input);
  const { usesPrimaryStack, usesSecondaryStack } = resolveStackUsage(
    input.toastMessage !== null,
    primaryIsOrdinary,
    visibleOrdinaryStack.length,
  );
  const rendersToastStack = usesPrimaryStack || usesSecondaryStack || protectedStack.length > 0;
  const inRail = isInRail(input, hasOperation);
  return {
    visibleOrdinaryStack,
    protectedStack,
    usesPrimaryStack,
    usesSecondaryStack,
    inRail,
    paired: Boolean(inRail && input.renderedToast && hasOperation),
    fitActions: shouldFitActions(input, hasOperation, inRail, rendersToastStack),
  };
}
