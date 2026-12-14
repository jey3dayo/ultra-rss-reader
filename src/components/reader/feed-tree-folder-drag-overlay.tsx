import { Folder } from "lucide-react";
import type { FolderTreeDragOverlayPreview } from "@/components/reader/hooks/feed-tree/folder-tree-drag.types";
import { FeedTreeDragPreview } from "./feed-tree-drag-preview";

type FeedTreeFolderDragOverlayProps = {
  preview: FolderTreeDragOverlayPreview;
  displayFavicons: boolean;
};

export function FeedTreeFolderDragOverlay({ preview, displayFavicons }: FeedTreeFolderDragOverlayProps) {
  return (
    <FeedTreeDragPreview
      preview={preview}
      testId="feed-tree-folder-drag-overlay"
      icon={displayFavicons ? <Folder className="size-3.5 text-sidebar-foreground/46" aria-hidden="true" /> : null}
    >
      <span className="truncate font-medium">{preview.folder.name}</span>
    </FeedTreeDragPreview>
  );
}
