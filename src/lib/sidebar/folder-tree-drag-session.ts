import type { FeedTreeFolderViewModel } from "@/lib/sidebar/sidebar-feed-tree";
import type { FolderReorderDropTarget } from "./folder-tree-drop-target";
import { createTreePointerDragSession, type TreePointerDragSession } from "./tree-pointer-drag-session";

export type FolderTreePointerDragSession = TreePointerDragSession & {
  folder: FeedTreeFolderViewModel;
  dropTarget: FolderReorderDropTarget;
};

export function createFolderTreePointerDragSession(
  folder: FeedTreeFolderViewModel,
  pointerId: number,
  clientX: number,
  clientY: number,
): FolderTreePointerDragSession {
  return {
    folder,
    ...createTreePointerDragSession(pointerId, clientX, clientY),
    dropTarget: null,
  };
}
