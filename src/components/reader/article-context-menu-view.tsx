import type { ReactNode, RefObject } from "react";
import { ContextMenu } from "@/design-system/context-menu";
import { ArticleMenuPositioner } from "./article-menu-positioner";
import { CONTEXT_MENU_ACTION_IDS, type ContextMenuActionId } from "./context-menu-action-policy";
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

type ArticleMenuItem = {
  actionId: ContextMenuActionId;
  label: string;
  onClick: () => void;
};

function compactMenuItems(items: (ArticleMenuItem | null)[]): ArticleMenuItem[] {
  return items.filter((item): item is ArticleMenuItem => item !== null);
}

function buildSecondaryMenuItems({
  openInBrowserLabel,
  copyArticleLinkLabel,
  openFeedSiteLabel,
  onOpenInBrowser,
  onCopyArticleLink,
  onOpenFeedSite,
}: Pick<
  ArticleContextMenuViewProps,
  | "openInBrowserLabel"
  | "copyArticleLinkLabel"
  | "openFeedSiteLabel"
  | "onOpenInBrowser"
  | "onCopyArticleLink"
  | "onOpenFeedSite"
>): ArticleMenuItem[] {
  return compactMenuItems([
    onOpenInBrowser && openInBrowserLabel
      ? {
          actionId: CONTEXT_MENU_ACTION_IDS.articleOpenBrowser,
          label: openInBrowserLabel,
          onClick: onOpenInBrowser,
        }
      : null,
    onCopyArticleLink && copyArticleLinkLabel
      ? {
          actionId: CONTEXT_MENU_ACTION_IDS.articleCopyLink,
          label: copyArticleLinkLabel,
          onClick: onCopyArticleLink,
        }
      : null,
    onOpenFeedSite && openFeedSiteLabel
      ? {
          actionId: CONTEXT_MENU_ACTION_IDS.articleOpenFeedSite,
          label: openFeedSiteLabel,
          onClick: onOpenFeedSite,
        }
      : null,
  ]);
}

function buildSourceFeedMenuItems({
  openSourceFeedLabel,
  editSourceFeedLabel,
  onOpenSourceFeed,
  onEditSourceFeed,
}: Pick<
  ArticleContextMenuViewProps,
  "openSourceFeedLabel" | "editSourceFeedLabel" | "onOpenSourceFeed" | "onEditSourceFeed"
>): ArticleMenuItem[] {
  return compactMenuItems([
    onOpenSourceFeed && openSourceFeedLabel
      ? {
          actionId: CONTEXT_MENU_ACTION_IDS.articleOpenSourceFeed,
          label: openSourceFeedLabel,
          onClick: onOpenSourceFeed,
        }
      : null,
    onEditSourceFeed && editSourceFeedLabel
      ? {
          actionId: CONTEXT_MENU_ACTION_IDS.articleSourceFeedEdit,
          label: editSourceFeedLabel,
          onClick: onEditSourceFeed,
        }
      : null,
  ]);
}

function ArticleMenuActionGroup({ items }: { items: ArticleMenuItem[] }) {
  if (items.length === 0) {
    return null;
  }

  return (
    <>
      <ContextMenu.Separator className={contextMenuStyles.separator} />
      {items.map((item) => (
        <ContextMenu.Item
          key={item.actionId}
          data-action-id={item.actionId}
          className={contextMenuStyles.item}
          onClick={item.onClick}
        >
          {item.label}
        </ContextMenu.Item>
      ))}
    </>
  );
}

export function ArticleContextMenuView(props: ArticleContextMenuViewProps) {
  const { menuBoundaryRef, toggleReadLabel, toggleStarLabel, tagsMenu, feedTagsMenu, onToggleRead, onToggleStar } =
    props;
  const secondaryItems = buildSecondaryMenuItems(props);
  const sourceFeedItems = buildSourceFeedMenuItems(props);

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
          <ArticleMenuActionGroup items={secondaryItems} />
          <ArticleMenuActionGroup items={sourceFeedItems} />
        </ContextMenu.Popup>
      </ArticleMenuPositioner>
    </ContextMenu.Portal>
  );
}
