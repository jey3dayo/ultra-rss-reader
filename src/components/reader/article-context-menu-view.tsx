import type { ReactNode, RefObject } from "react";
import { ContextMenu } from "@/design-system/context-menu";
import { ArticleMenuPositioner } from "./article-menu-positioner";
import { CONTEXT_MENU_ACTION_IDS } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

type ArticleContextMenuViewProps = {
  menuBoundaryRef?: RefObject<HTMLElement | null>;
  toggleReadLabel: string;
  toggleStarLabel: string;
  openInBrowserLabel?: string;
  copyArticleLinkLabel?: string;
  openFeedSiteLabel?: string;
  openSourceFeedLabel?: string;
  editSourceFeedLabel?: string;
  tagsMenu?: ReactNode;
  feedTagsMenu?: ReactNode;
  onToggleRead: () => void;
  onToggleStar: () => void;
  onOpenInBrowser?: () => void;
  onCopyArticleLink?: () => void;
  onOpenFeedSite?: () => void;
  onOpenSourceFeed?: () => void;
  onEditSourceFeed?: () => void;
};

export function ArticleContextMenuView({
  menuBoundaryRef,
  toggleReadLabel,
  toggleStarLabel,
  openInBrowserLabel,
  copyArticleLinkLabel,
  openFeedSiteLabel,
  openSourceFeedLabel,
  editSourceFeedLabel,
  tagsMenu,
  feedTagsMenu,
  onToggleRead,
  onToggleStar,
  onOpenInBrowser,
  onCopyArticleLink,
  onOpenFeedSite,
  onOpenSourceFeed,
  onEditSourceFeed,
}: ArticleContextMenuViewProps) {
  const hasSecondaryActions =
    (onOpenInBrowser && openInBrowserLabel) ||
    (onCopyArticleLink && copyArticleLinkLabel) ||
    (onOpenFeedSite && openFeedSiteLabel);

  return (
    <ContextMenu.Portal>
      <ArticleMenuPositioner boundaryRef={menuBoundaryRef}>
        <ContextMenu.Popup className={contextMenuStyles.articlePopup}>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.articleToggleRead}
            className={contextMenuStyles.item}
            onClick={onToggleRead}
          >
            {toggleReadLabel}
          </ContextMenu.Item>
          <ContextMenu.Item
            data-action-id={CONTEXT_MENU_ACTION_IDS.articleToggleStar}
            className={contextMenuStyles.item}
            onClick={onToggleStar}
          >
            {toggleStarLabel}
          </ContextMenu.Item>
          {tagsMenu}
          {feedTagsMenu}
          {hasSecondaryActions && (
            <>
              <ContextMenu.Separator className={contextMenuStyles.separator} />
              {onOpenInBrowser && openInBrowserLabel && (
                <ContextMenu.Item
                  data-action-id={CONTEXT_MENU_ACTION_IDS.articleOpenBrowser}
                  className={contextMenuStyles.item}
                  onClick={onOpenInBrowser}
                >
                  {openInBrowserLabel}
                </ContextMenu.Item>
              )}
              {onCopyArticleLink && copyArticleLinkLabel && (
                <ContextMenu.Item
                  data-action-id={CONTEXT_MENU_ACTION_IDS.articleCopyLink}
                  className={contextMenuStyles.item}
                  onClick={onCopyArticleLink}
                >
                  {copyArticleLinkLabel}
                </ContextMenu.Item>
              )}
              {onOpenFeedSite && openFeedSiteLabel && (
                <ContextMenu.Item
                  data-action-id={CONTEXT_MENU_ACTION_IDS.articleOpenFeedSite}
                  className={contextMenuStyles.item}
                  onClick={onOpenFeedSite}
                >
                  {openFeedSiteLabel}
                </ContextMenu.Item>
              )}
            </>
          )}
          {(onOpenSourceFeed || onEditSourceFeed) && (
            <>
              <ContextMenu.Separator className={contextMenuStyles.separator} />
              {onOpenSourceFeed && openSourceFeedLabel && (
                <ContextMenu.Item
                  data-action-id={CONTEXT_MENU_ACTION_IDS.articleOpenSourceFeed}
                  className={contextMenuStyles.item}
                  onClick={onOpenSourceFeed}
                >
                  {openSourceFeedLabel}
                </ContextMenu.Item>
              )}
              {onEditSourceFeed && editSourceFeedLabel && (
                <ContextMenu.Item
                  data-action-id={CONTEXT_MENU_ACTION_IDS.articleSourceFeedEdit}
                  className={contextMenuStyles.item}
                  onClick={onEditSourceFeed}
                >
                  {editSourceFeedLabel}
                </ContextMenu.Item>
              )}
            </>
          )}
        </ContextMenu.Popup>
      </ArticleMenuPositioner>
    </ContextMenu.Portal>
  );
}
