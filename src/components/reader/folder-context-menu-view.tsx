import { ContextMenu } from "@/design-system/context-menu";
import type { FolderOrderMode } from "@/lib/sidebar/folder-order";
import { CONTEXT_MENU_ACTION_IDS } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";
import { OldUnreadContextMenuItems, type OldUnreadDayPreset } from "./old-unread-context-menu-items";

type FolderContextMenuViewProps = {
  bulkDisabled?: boolean;
  markAllReadLabel: string;
  markOldUnreadReadLabel: string;
  oldUnreadDayLabel: (days: OldUnreadDayPreset) => string;
  resetOrderLabel: string;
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
          {folderOrderMode === "manual" ? (
            <>
              <ContextMenu.Separator className={contextMenuStyles.separator} />
              <ContextMenu.Item
                data-action-id={CONTEXT_MENU_ACTION_IDS.folderResetOrder}
                className={contextMenuStyles.item}
                onClick={onResetOrder}
              >
                {resetOrderLabel}
              </ContextMenu.Item>
            </>
          ) : null}
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  );
}
