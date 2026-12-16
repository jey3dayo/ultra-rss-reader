import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FolderDto } from "@/api/tauri-commands";
import { useReorderFolders, useResetFolderOrder } from "@/hooks/use-folder-reorder";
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

function restoreMovedFolderFocus(trigger: HTMLElement | null, accountId: string) {
  scheduleReaderFocusFrame(() => {
    if (!canFocusFolder(trigger) || !isCurrentFolderAccount(accountId)) return;
    const { activeElement, body } = trigger.ownerDocument;
    if (activeElement === body || activeElement === trigger) trigger.focus({ preventScroll: true });
  });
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
    async (orderedFolderIds: readonly string[]) => {
      if (!accountId) {
        return;
      }
      await reorderFoldersMutation.mutateAsync({ accountId, orderedFolderIds: [...orderedFolderIds] });
    },
    [accountId, reorderFoldersMutation],
  );

  const reorderFolderToVisibleIndex = useCallback(
    (movedFolderId: string, targetVisibleIndex: number) => {
      const nextOrder = buildFullFolderOrderAfterVisibleMove({
        folders: folderList,
        folderOrderMode: resolvedFolderOrderMode,
        visibleOrderedFolderIds,
        movedFolderId,
        targetVisibleIndex,
      });
      return submitFolderOrder(nextOrder).then(
        () => true,
        () => false,
      );
    },
    [folderList, resolvedFolderOrderMode, submitFolderOrder, visibleOrderedFolderIds],
  );

  const isReorderPending = reorderFoldersMutation.isPending || resetFolderOrderMutation.isPending;
  const moveInFlight = useRef(false);
  const currentMoveContext = useRef({
    accountId,
    visibleOrderedFolderIds,
    isReorderPending,
    reorderFolderToVisibleIndex,
  });
  useLayoutEffect(() => {
    currentMoveContext.current = { accountId, visibleOrderedFolderIds, isReorderPending, reorderFolderToVisibleIndex };
  }, [accountId, visibleOrderedFolderIds, isReorderPending, reorderFolderToVisibleIndex]);

  const moveFolderByDirection = useCallback(
    (folder: FolderMoveTarget, direction: FolderMoveDirection, trigger: HTMLElement | null) => {
      const { account_id: account, id, name } = folder;
      const initial = currentMoveContext.current;
      if (
        initial.accountId !== account ||
        !isCurrentFolderAccount(account) ||
        initial.isReorderPending ||
        moveInFlight.current
      ) {
        return;
      }
      const neighbor = resolveVisibleFolderNeighbor(initial.visibleOrderedFolderIds, id, direction);
      if (!neighbor) return;

      const needsConfirmation = resolvedFolderOrderMode === "name" && !hasConfirmedFolderOrder(account);
      const execute = async () => {
        const current = currentMoveContext.current;
        const next = resolveVisibleFolderNeighbor(current.visibleOrderedFolderIds, id, direction);
        if (
          current.accountId !== account ||
          !isCurrentFolderAccount(account) ||
          current.isReorderPending ||
          moveInFlight.current ||
          next?.neighborId !== neighbor.neighborId
        ) {
          return;
        }

        moveInFlight.current = true;
        setLiveRegionMessage(null);
        try {
          if (!(await current.reorderFolderToVisibleIndex(id, next.targetVisibleIndex))) return;
          if (needsConfirmation) rememberFolderOrderConfirmation(account);
          if (!isCurrentFolderAccount(account)) return;
          setLiveRegionMessage(
            t("folder_reorder_moved", {
              name,
              position: next.position,
              total: current.visibleOrderedFolderIds.length,
            }),
          );
          restoreMovedFolderFocus(trigger, account);
        } finally {
          moveInFlight.current = false;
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
    [resolvedFolderOrderMode, showConfirm, t],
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
