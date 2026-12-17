import { ContextMenu } from "@/design-system/context-menu";
import type { FolderMoveDirection, FolderOrderMode } from "@/lib/sidebar/folder-order";
import { CONTEXT_MENU_ACTION_IDS } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";
import { OldUnreadContextMenuItems, type OldUnreadDayPreset } from "./old-unread-context-menu-items";

export type FolderMenuMovement = {
  upDisabled: boolean;
  downDisabled: boolean;
  onMove: (direction: FolderMoveDirection) => void;
};

type FolderContextMenuViewProps = {
  bulkDisabled?: boolean;
  markAllReadLabel: string;
  markOldUnreadReadLabel: string;
  oldUnreadDayLabel: (days: OldUnreadDayPreset) => string;
  resetOrderLabel: string;
  movement?: FolderMenuMovement & { upLabel: string; downLabel: string };
  editLabel: string;
  onRename: () => void;
  hasUnreadArticles?: boolean;
  folderOrderMode: FolderOrderMode;
  onMarkAllRead: () => void;
  onMarkOldUnreadRead: (days: OldUnreadDayPreset) => void;
  onResetOrder: () => void;
};

export function FolderContextMenuView({
  bulkDisabled,
  markAllReadLabel,
  markOldUnreadReadLabel,
  oldUnreadDayLabel,
  resetOrderLabel,
  movement,
  editLabel,
  onRename,
  hasUnreadArticles = true,
  folderOrderMode,
  onMarkAllRead,
  onMarkOldUnreadRead,
  onResetOrder,
}: FolderContextMenuViewProps) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Positioner className={contextMenuStyles.positioner}>
        <ContextMenu.Popup className={contextMenuStyles.popup}>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.folderRename}
            className={contextMenuStyles.item}
            onClick={onRename}
          >
            {editLabel}
          </ContextMenu.Item>
          <ContextMenu.Separator className={contextMenuStyles.separator} />
          {hasUnreadArticles && (
            <ContextMenu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.folderMarkAllRead}
              className={contextMenuStyles.item}
              disabled={bulkDisabled}
              onClick={onMarkAllRead}
            >
              {markAllReadLabel}
            </ContextMenu.Item>
          )}
          <OldUnreadContextMenuItems
            disabled={bulkDisabled}
            actionId={CONTEXT_MENU_ACTION_IDS.folderMarkOldUnreadRead}
            dayActionId={CONTEXT_MENU_ACTION_IDS.folderMarkOldUnreadReadDays}
            label={markOldUnreadReadLabel}
            dayLabel={oldUnreadDayLabel}
            onSelect={onMarkOldUnreadRead}
          />
          {movement || folderOrderMode === "manual" ? (
            <ContextMenu.Separator className={contextMenuStyles.separator} />
          ) : null}
          {movement ? (
            <>
              <ContextMenu.Item
                data-action-id={CONTEXT_MENU_ACTION_IDS.folderMoveUp}
                className={contextMenuStyles.item}
                disabled={movement.upDisabled}
                onClick={() => movement.onMove("up")}
              >
                {movement.upLabel}
              </ContextMenu.Item>
              <ContextMenu.Item
                data-action-id={CONTEXT_MENU_ACTION_IDS.folderMoveDown}
                className={contextMenuStyles.item}
                disabled={movement.downDisabled}
                onClick={() => movement.onMove("down")}
              >
                {movement.downLabel}
              </ContextMenu.Item>
            </>
          ) : null}
          {folderOrderMode === "manual" ? (
            <ContextMenu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.folderResetOrder}
              className={contextMenuStyles.item}
              onClick={onResetOrder}
            >
              {resetOrderLabel}
            </ContextMenu.Item>
          ) : null}
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  );
}
