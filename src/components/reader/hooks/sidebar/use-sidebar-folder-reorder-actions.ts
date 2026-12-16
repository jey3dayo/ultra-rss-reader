import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FolderDto } from "@/api/tauri-commands";
import { type FolderOrderRollback, useReorderFolders, useResetFolderOrder } from "@/hooks/use-folder-reorder";
import { HIDDEN_PANE_PREVIOUS_TAB_INDEX_ATTRIBUTE } from "@/lib/dom/hidden-pane-focus";
import { scheduleReaderFocusFrame } from "@/lib/reader-focus";
import {
  buildFullFolderOrderAfterVisibleMove,
  buildNameOrderedFolderIds,
  type FolderMoveDirection,
  type FolderOrderMode,
  resolveFolderOrderMode,
  resolveVisibleFolderNeighbor,
} from "@/lib/sidebar/folder-order";
import { hasConfirmedFolderOrder, rememberFolderOrderConfirmation } from "@/lib/sidebar/folder-order-confirmation";
import { useUiStore } from "@/stores/ui-store";

type UseSidebarFolderReorderActionsParams = {
  accountId: string | null;
  folderOrderMode: FolderOrderMode | undefined;
  folders: FolderDto[] | undefined;
  visibleOrderedFolderIds: readonly string[];
};

type FolderMoveTarget = Pick<FolderDto, "id" | "account_id" | "name">;

type FolderMoveFocus = {
  accountId: string;
  trigger: HTMLElement | null;
  originalVisibleOrder: readonly string[];
  optimisticVisibleOrder: readonly string[] | null;
  pending: boolean;
  rollback: FolderOrderRollback | null;
};

function isCurrentFolderAccount(accountId: string) {
  const state = useUiStore.getState();
  return state.selectedAccountId === accountId && state.subscriptionsWorkspace === null;
}

function canFocusFolder(trigger: HTMLElement | null): trigger is HTMLElement {
  return (
    !!trigger?.isConnected &&
    trigger.tabIndex >= 0 &&
    !trigger.hasAttribute(HIDDEN_PANE_PREVIOUS_TAB_INDEX_ATTRIBUTE) &&
    !trigger.closest("[hidden], [inert]")
  );
}

function restoreMovedFolderFocus({ trigger, accountId }: FolderMoveFocus) {
  if (!canFocusFolder(trigger) || !isCurrentFolderAccount(accountId)) return;
  const { activeElement, body } = trigger.ownerDocument;
  if (activeElement === body || activeElement === trigger) trigger.focus({ preventScroll: true });
}

function areSameVisibleFolderOrder(expected: readonly string[], actual: readonly string[]) {
  return expected.length === actual.length && expected.every((id, index) => actual[index] === id);
}

export function useSidebarFolderReorderActions({
  accountId,
  folderOrderMode,
  folders,
  visibleOrderedFolderIds,
}: UseSidebarFolderReorderActionsParams) {
  const { t } = useTranslation("sidebar");
  const showConfirm = useUiStore((state) => state.showConfirm);
  const reorderFoldersMutation = useReorderFolders();
  const resetFolderOrderMutation = useResetFolderOrder();
  const [liveRegionMessage, setLiveRegionMessage] = useState<string | null>(null);

  const resolvedFolderOrderMode = resolveFolderOrderMode(folderOrderMode);
  const folderList = useMemo(() => folders ?? [], [folders]);

  const submitFolderOrder = useCallback(
    async (orderedFolderIds: readonly string[], onRollback?: (rollback: FolderOrderRollback) => void) => {
      if (!accountId) {
        return;
      }
      await reorderFoldersMutation.mutateAsync({ accountId, orderedFolderIds: [...orderedFolderIds], onRollback });
    },
    [accountId, reorderFoldersMutation],
  );

  const reorderFolderToVisibleIndex = useCallback(
    (movedFolderId: string, targetVisibleIndex: number, onRollback?: (rollback: FolderOrderRollback) => void) => {
      const nextOrder = buildFullFolderOrderAfterVisibleMove({
        folders: folderList,
        folderOrderMode: resolvedFolderOrderMode,
        visibleOrderedFolderIds,
        movedFolderId,
        targetVisibleIndex,
      });
      return submitFolderOrder(nextOrder, onRollback).then(
        () => true,
        () => false,
      );
    },
    [folderList, resolvedFolderOrderMode, submitFolderOrder, visibleOrderedFolderIds],
  );

  const isReorderPending = reorderFoldersMutation.isPending || resetFolderOrderMutation.isPending;
  const moveFocusRef = useRef<FolderMoveFocus | null>(null);
  const currentMoveContext = useRef({
    accountId,
    folders,
    visibleOrderedFolderIds,
    isReorderPending,
    reorderFolderToVisibleIndex,
  });
  useLayoutEffect(() => {
    currentMoveContext.current = {
      accountId,
      folders,
      visibleOrderedFolderIds,
      isReorderPending,
      reorderFolderToVisibleIndex,
    };
  }, [accountId, folders, visibleOrderedFolderIds, isReorderPending, reorderFolderToVisibleIndex]);

  const restoreAfterRollback = useCallback((move: FolderMoveFocus, renderedFolders: FolderDto[] | undefined) => {
    if (moveFocusRef.current !== move || !move.rollback) return;
    const current = currentMoveContext.current;
    if (current.accountId !== move.accountId || !isCurrentFolderAccount(move.accountId) || !move.rollback.isCurrent()) {
      moveFocusRef.current = null;
      return;
    }
    if (renderedFolders !== move.rollback.folders) return;
    moveFocusRef.current = null;
    if (areSameVisibleFolderOrder(move.originalVisibleOrder, current.visibleOrderedFolderIds)) {
      restoreMovedFolderFocus(move);
    }
  }, []);

  useLayoutEffect(() => {
    const move = moveFocusRef.current;
    if (!move) return;
    if (move.accountId !== accountId || !isCurrentFolderAccount(move.accountId)) {
      moveFocusRef.current = null;
      return;
    }
    if (!move.pending) {
      restoreAfterRollback(move, folders);
      return;
    }
    if (
      move.optimisticVisibleOrder &&
      areSameVisibleFolderOrder(move.optimisticVisibleOrder, visibleOrderedFolderIds)
    ) {
      move.optimisticVisibleOrder = null;
      restoreMovedFolderFocus(move);
    }
  }, [accountId, folders, visibleOrderedFolderIds, restoreAfterRollback]);

  const moveFolderByDirection = useCallback(
    (folder: FolderMoveTarget, direction: FolderMoveDirection, trigger: HTMLElement | null) => {
      const { account_id: account, id, name } = folder;
      const initial = currentMoveContext.current;
      if (
        initial.accountId !== account ||
        !isCurrentFolderAccount(account) ||
        initial.isReorderPending ||
        moveFocusRef.current?.pending
      ) {
        return;
      }
      const neighbor = resolveVisibleFolderNeighbor(initial.visibleOrderedFolderIds, id, direction);
      if (!neighbor) return;

      const needsConfirmation = resolvedFolderOrderMode === "name" && !hasConfirmedFolderOrder(account);
      setLiveRegionMessage(null);
      const execute = async () => {
        const current = currentMoveContext.current;
        if (
          current.accountId !== account ||
          !isCurrentFolderAccount(account) ||
          current.isReorderPending ||
          moveFocusRef.current?.pending
        ) {
          return;
        }

        const next = resolveVisibleFolderNeighbor(current.visibleOrderedFolderIds, id, direction);
        if (next?.neighborId !== neighbor.neighborId) {
          if (needsConfirmation) setLiveRegionMessage(t("folder_reorder_changed"));
          return;
        }

        const optimisticVisibleOrder = [...current.visibleOrderedFolderIds];
        optimisticVisibleOrder[optimisticVisibleOrder.indexOf(id)] = next.neighborId;
        optimisticVisibleOrder[next.position - 1] = id;
        const move: FolderMoveFocus = {
          accountId: account,
          trigger,
          originalVisibleOrder: current.visibleOrderedFolderIds,
          optimisticVisibleOrder,
          pending: true,
          rollback: null,
        };
        moveFocusRef.current = move;
        try {
          const completed = await current.reorderFolderToVisibleIndex(id, next.targetVisibleIndex, (rollback) => {
            move.rollback = rollback;
          });
          if (!completed) return;
          if (needsConfirmation) rememberFolderOrderConfirmation(account);
          if (!isCurrentFolderAccount(account)) return;
          setLiveRegionMessage(
            t("folder_reorder_moved", {
              name,
              position: next.position,
              total: current.visibleOrderedFolderIds.length,
            }),
          );
        } finally {
          move.pending = false;
          if (move.rollback) {
            restoreAfterRollback(move, currentMoveContext.current.folders);
          } else {
            scheduleReaderFocusFrame(() => {
              if (moveFocusRef.current !== move) return;
              moveFocusRef.current = null;
              restoreMovedFolderFocus(move);
            });
          }
        }
      };

      if (needsConfirmation) {
        if (canFocusFolder(trigger)) trigger.focus({ preventScroll: true });
        const message = direction === "up" ? "folder_reorder_manual_confirm_up" : "folder_reorder_manual_confirm_down";
        showConfirm(t(message, { name }), execute, {
          actionLabel: t("folder_reorder_manual_confirm_action"),
          variant: "warning",
        });
        return;
      }
      void execute();
    },
    [resolvedFolderOrderMode, restoreAfterRollback, showConfirm, t],
  );

  const resetFolderOrder = useCallback(() => {
    if (!accountId || folderList.length === 0) {
      return;
    }

    const executeReset = async () => {
      try {
        await resetFolderOrderMutation.mutateAsync({
          accountId,
          orderedFolderIds: buildNameOrderedFolderIds(folderList),
        });
      } catch (error) {
        // The failure is surfaced by the mutation's onError toast; only the
        // success announcement is skipped here.
        console.warn("Failed to reset folder order.", error);
        return;
      }
      setLiveRegionMessage(t("folder_reorder_reset"));
    };

    if (resolvedFolderOrderMode === "manual") {
      showConfirm(t("folder_reset_order_confirm"), executeReset, {
        actionLabel: t("folder_reset_order"),
        variant: "warning",
      });
      return;
    }

    executeReset();
  }, [accountId, folderList, resetFolderOrderMutation, resolvedFolderOrderMode, showConfirm, t]);

  return {
    resolvedFolderOrderMode,
    liveRegionMessage,
    setLiveRegionMessage,
    reorderFolderToVisibleIndex,
    moveFolderByDirection,
    resetFolderOrder,
    isReorderPending,
  };
}
