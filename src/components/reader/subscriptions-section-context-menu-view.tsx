import { ContextMenu } from "@/design-system/context-menu";
import { CONTEXT_MENU_ACTION_IDS } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

type SubscriptionsSectionContextMenuViewProps = {
  openSubscriptionsIndexLabel: string;
  expandAllFoldersLabel: string;
  collapseAllFoldersLabel: string;
  hasFolders?: boolean;
  onOpenSubscriptionsIndex: () => void;
  onExpandAllFolders: () => void;
  onCollapseAllFolders: () => void;
};

export function SubscriptionsSectionContextMenuView({
  openSubscriptionsIndexLabel,
  expandAllFoldersLabel,
  collapseAllFoldersLabel,
  hasFolders: _hasFolders = true,
  onOpenSubscriptionsIndex,
  onExpandAllFolders,
  onCollapseAllFolders,
}: SubscriptionsSectionContextMenuViewProps) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Positioner className={contextMenuStyles.positioner}>
        <ContextMenu.Popup className={contextMenuStyles.popup}>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.subscriptionsOpenIndex}
            className={contextMenuStyles.item}
            onClick={onOpenSubscriptionsIndex}
          >
            {openSubscriptionsIndexLabel}
          </ContextMenu.Item>
          <ContextMenu.Separator className={contextMenuStyles.separator} />
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.subscriptionsExpandAllFolders}
            className={contextMenuStyles.item}
            onClick={onExpandAllFolders}
          >
            {expandAllFoldersLabel}
          </ContextMenu.Item>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.subscriptionsCollapseAllFolders}
            className={contextMenuStyles.item}
            onClick={onCollapseAllFolders}
          >
            {collapseAllFoldersLabel}
          </ContextMenu.Item>
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  );
}
