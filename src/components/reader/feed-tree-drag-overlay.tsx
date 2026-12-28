import { FeedFavicon } from "@/design-system";
import type { FeedTreeFeedViewModel } from "./feed-tree.types";
import { FeedTreeDragPreview } from "./feed-tree-drag-preview";

export type FeedTreeDragOverlayPreview = {
  feed: FeedTreeFeedViewModel;
  pointerId: number;
  x: number;
  y: number;
};

type FeedTreeDragOverlayProps = {
  preview: FeedTreeDragOverlayPreview;
  displayFavicons: boolean;
};

export function FeedTreeDragOverlay({ preview, displayFavicons }: FeedTreeDragOverlayProps) {
  const { feed } = preview;
  return (
    <FeedTreeDragPreview
      preview={preview}
      testId="feed-tree-drag-overlay"
      icon={
        displayFavicons ? (
          <FeedFavicon
            title={feed.title}
            url={feed.url}
            siteUrl={feed.siteUrl}
            iconUrl={feed.iconUrl}
            grayscale={feed.grayscaleFavicon}
            size="xs"
          />
        ) : null
      }
    >
      <span className="truncate">{feed.title}</span>
    </FeedTreeDragPreview>
  );
}
