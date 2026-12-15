import type { FeedTreeFeedViewModel } from "@/lib/sidebar/sidebar-feed-tree";
import type { ActiveDropTarget } from "./feed-tree-drag.types";
import { createTreePointerDragSession, type TreePointerDragSession } from "./tree-pointer-drag-session";

export type FeedTreePointerDragSession = TreePointerDragSession & {
  feed: FeedTreeFeedViewModel;
  hoverTarget: ActiveDropTarget;
};

export function createFeedTreePointerDragSession(
  feed: FeedTreeFeedViewModel,
  pointerId: number,
  clientX: number,
  clientY: number,
): FeedTreePointerDragSession {
  return {
    feed,
    ...createTreePointerDragSession(pointerId, clientX, clientY),
    hoverTarget: null,
  };
}
