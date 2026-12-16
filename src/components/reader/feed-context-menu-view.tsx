import { ContextMenu } from "@/design-system/context-menu";
import { CONTEXT_MENU_ACTION_IDS } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";
import { OldUnreadContextMenuItems, type OldUnreadDayPreset } from "./old-unread-context-menu-items";

type FeedContextMenuViewProps = {
  openSiteLabel: string;
  openInSubscriptionsLabel: string;
  bulkDisabled?: boolean;
  markAllReadLabel: string;
  markOldUnreadReadLabel: string;
  oldUnreadDayLabel: (days: OldUnreadDayPreset) => string;
  hasUnreadArticles?: boolean;
  markSameSiteFeedsReadLabel?: string;
  hasSameSiteUnread?: boolean;
  unsubscribeLabel: string;
  editLabel: string;
  editTagsLabel?: string;
  onEditTags?: () => void;
  onOpenSite: () => void;
  onOpenInSubscriptions: () => void;
  onMarkAllRead: () => void;
  onMarkOldUnreadRead: (days: OldUnreadDayPreset) => void;
  onMarkSameSiteFeedsRead?: () => void;
  onUnsubscribe: () => void;
  onEdit: () => void;
};

export function FeedContextMenuView({
  openSiteLabel,
  openInSubscriptionsLabel,
  bulkDisabled,
  markAllReadLabel,
  markOldUnreadReadLabel,
  oldUnreadDayLabel,
  hasUnreadArticles = true,
  markSameSiteFeedsReadLabel,
  hasSameSiteUnread = false,
  unsubscribeLabel,
  editLabel,
  editTagsLabel,
  onEditTags,
  onOpenSite,
  onOpenInSubscriptions,
  onMarkAllRead,
  onMarkOldUnreadRead,
  onMarkSameSiteFeedsRead,
  onUnsubscribe,
  onEdit,
}: FeedContextMenuViewProps) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Positioner className={contextMenuStyles.positioner}>
        <ContextMenu.Popup className={contextMenuStyles.popup}>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.feedEdit}
            className={contextMenuStyles.item}
            onClick={onEdit}
          >
            {editLabel}
          </ContextMenu.Item>
          {editTagsLabel && onEditTags ? (
            <ContextMenu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.feedEditTags}
              className={contextMenuStyles.item}
              onClick={onEditTags}
            >
              {editTagsLabel}
            </ContextMenu.Item>
          ) : null}
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.feedOpenInSubscriptionsIndex}
            className={contextMenuStyles.item}
            onClick={onOpenInSubscriptions}
          >
            {openInSubscriptionsLabel}
          </ContextMenu.Item>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.feedOpenSite}
            className={contextMenuStyles.item}
            onClick={onOpenSite}
          >
            {openSiteLabel}
          </ContextMenu.Item>
          {hasUnreadArticles && (
            <ContextMenu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.feedMarkAllRead}
              className={contextMenuStyles.item}
              disabled={bulkDisabled}
              onClick={onMarkAllRead}
            >
              {markAllReadLabel}
            </ContextMenu.Item>
          )}
          <OldUnreadContextMenuItems
            disabled={bulkDisabled}
            actionId={CONTEXT_MENU_ACTION_IDS.feedMarkOldUnreadRead}
            dayActionId={CONTEXT_MENU_ACTION_IDS.feedMarkOldUnreadReadDays}
            label={markOldUnreadReadLabel}
            dayLabel={oldUnreadDayLabel}
            onSelect={onMarkOldUnreadRead}
          />
          {markSameSiteFeedsReadLabel && hasSameSiteUnread && onMarkSameSiteFeedsRead && (
            <ContextMenu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.feedMarkSameSiteFeedsRead}
              className={contextMenuStyles.item}
              disabled={bulkDisabled}
              onClick={onMarkSameSiteFeedsRead}
            >
              {markSameSiteFeedsReadLabel}
            </ContextMenu.Item>
          )}
          <ContextMenu.Separator className={contextMenuStyles.separator} />
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.feedUnsubscribe}
            className={contextMenuStyles.destructiveItem}
            onClick={onUnsubscribe}
          >
            {unsubscribeLabel}
          </ContextMenu.Item>
        </ContextMenu.Popup>
      </ContextMenu.Positioner>
    </ContextMenu.Portal>
  );
}
