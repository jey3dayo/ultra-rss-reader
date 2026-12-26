import { cn } from "cn";
import { ChevronDown, Folder } from "lucide-react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ContextMenu } from "@/design-system/context-menu";
import { SIDEBAR_SELECTED_TARGET_ATTRIBUTE } from "@/lib/reader-focus";
import { FEED_MOVE_FOLDER_ROW_ATTRIBUTE } from "@/lib/sidebar/feed-move-animation";
import { FEED_DROP_TARGET_ID_ATTRIBUTE, FEED_DROP_TARGET_KIND_ATTRIBUTE } from "@/lib/sidebar/feed-tree-drop-target";
import {
  FOLDER_REORDER_FOLDER_ID_ATTRIBUTE,
  FOLDER_REORDER_TARGET_ATTRIBUTE,
} from "@/lib/sidebar/folder-tree-drop-target";
import { formatSidebarUnreadCount } from "@/lib/sidebar/format-sidebar-unread-count";
import { useContextMenuTargetSnapshot } from "./context-menu-target";
import type {
  ActiveDropTarget,
  FeedTreeFeedViewModel,
  FeedTreeFolderViewModel,
  FeedTreePresenceFolderViewModel,
  FeedTreeRowProps,
  FeedTreeViewProps,
} from "./feed-tree.types";
import { FeedTreeFolderInsertionLine } from "./feed-tree-folder-insertion-line";
import { handleMiddleMouseMarkRead } from "./feed-tree-middle-click";
import { FeedTreeRow } from "./feed-tree-row";
import { FeedTreeRowCollapse } from "./feed-tree-row-collapse";
import { useFeedTreeRowLeaveFocus } from "./hooks/sidebar/use-feed-tree-row-leave-focus";
import { getSidebarDensityTokens, type SidebarDensity } from "./sidebar-density";
import { SidebarNavButton } from "./sidebar-nav-button";

const folderParentRailClassName = "pl-0.5";
const folderChildRailClassName = "ml-[1.125rem] pl-3";

type FeedTreeFolderSectionProps = {
  sidebarDensity?: SidebarDensity;
  folder: FeedTreePresenceFolderViewModel;
  folderIndex?: number;
  activeDropTarget: ActiveDropTarget;
  draggedFeedId?: string | null;
  draggedFolderId?: string | null;
  folderDragInsertionIndex?: number | null;
  onToggleFolder: (folderId: string) => void;
  onSelectFolder?: (folderId: string) => void;
  onSelectFeed: (feedId: string) => void;
  onMarkFeedRead?: (feed: FeedTreeFeedViewModel) => void;
  onMarkFolderRead?: (folder: FeedTreeFolderViewModel) => void;
  displayFavicons: boolean;
  renderFolderContextMenu?: FeedTreeViewProps["renderFolderContextMenu"];
  renderFeedContextMenu?: FeedTreeRowProps["renderFeedContextMenu"];
  canDragFeeds?: boolean;
  canDragFolders?: boolean;
  onDragStartFeed?: (feed: FeedTreeFeedViewModel) => void;
  onDropToFolder?: (folderId: string) => void;
  onPointerDownFeed?: (feed: FeedTreeFeedViewModel, event: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerDownFolder?: (folder: FeedTreePresenceFolderViewModel, event: ReactPointerEvent<HTMLElement>) => void;
  consumeSuppressedHandleClick?: () => boolean;
};

type FolderDropTargetAttributes = {
  [FEED_DROP_TARGET_KIND_ATTRIBUTE]?: "folder";
  [FEED_DROP_TARGET_ID_ATTRIBUTE]?: string;
};

function getFolderDropTargetAttributes(folderId: string, enabled: boolean): FolderDropTargetAttributes {
  return enabled ? { [FEED_DROP_TARGET_KIND_ATTRIBUTE]: "folder", [FEED_DROP_TARGET_ID_ATTRIBUTE]: folderId } : {};
}

type InsertionLineVisibility = {
  before: boolean;
  after: boolean;
};

function resolveInsertionLineVisibility(
  folderDragInsertionIndex: number | null | undefined,
  folderIndex: number,
  draggedFolderId: string | null | undefined,
): InsertionLineVisibility {
  const activeIndex = folderDragInsertionIndex ?? null;
  const hasDraggedFolder = draggedFolderId !== null;
  return {
    before: hasDraggedFolder && activeIndex === folderIndex,
    after: hasDraggedFolder && activeIndex === folderIndex + 1,
  };
}

type FolderRowInteraction = {
  folder: FeedTreePresenceFolderViewModel;
  onToggleFolder: (folderId: string) => void;
  onSelectFolder?: (folderId: string) => void;
  consumeSuppressedHandleClick?: () => boolean;
};

function activateFolderRow({
  folder,
  onToggleFolder,
  onSelectFolder,
  consumeSuppressedHandleClick,
}: FolderRowInteraction) {
  if (consumeSuppressedHandleClick?.()) {
    return;
  }
  if (folder.isSelected && folder.isExpanded) {
    onToggleFolder(folder.id);
    return;
  }
  if (!folder.isExpanded) {
    onToggleFolder(folder.id);
  }
  onSelectFolder?.(folder.id);
}

type FolderRowHandlersInput = FolderRowInteraction & {
  canDragFolders?: boolean;
  onMarkFolderRead?: (folder: FeedTreeFolderViewModel) => void;
  onPointerDownFolder?: (folder: FeedTreePresenceFolderViewModel, event: ReactPointerEvent<HTMLElement>) => void;
  captureTarget: () => void;
  captureKeyboardTarget: (event: ReactKeyboardEvent<HTMLElement>) => void;
};

function createFolderRowHandlers(input: FolderRowHandlersInput) {
  const { folder } = input;
  if (folder.isLeaving) {
    return {
      onContextMenu: undefined,
      onKeyDownCapture: undefined,
      onPointerDown: undefined,
      onClick: undefined,
      onMouseDown: undefined,
    };
  }
  return {
    onContextMenu: input.captureTarget,
    onKeyDownCapture: input.captureKeyboardTarget,
    onPointerDown: input.canDragFolders
      ? (event: ReactPointerEvent<HTMLElement>) => {
          input.onPointerDownFolder?.(folder, event);
        }
      : undefined,
    onClick: () => {
      activateFolderRow(input);
    },
    onMouseDown: (event: ReactMouseEvent<HTMLElement>) =>
      handleMiddleMouseMarkRead(event, folder, input.onMarkFolderRead),
  };
}

function FolderDropOverlay({
  folderId,
  folderName,
  onDropToFolder,
}: {
  folderId: string;
  folderName: string;
  onDropToFolder?: (folderId: string) => void;
}) {
  const { t } = useTranslation("sidebar");
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={t("move_to_folder", {
        defaultValue: "Move to folder {{name}}",
        name: folderName,
      })}
      {...getFolderDropTargetAttributes(folderId, true)}
      className="absolute inset-y-0 right-0 left-8 z-10 rounded-r-md"
      onClick={() => {
        onDropToFolder?.(folderId);
      }}
    />
  );
}

function FolderSelectedIndicator({ folderId }: { folderId: string }) {
  return (
    <span
      aria-hidden="true"
      data-folder-row-selected-indicator={folderId}
      className="pointer-events-none absolute inset-y-1.5 left-0 z-[1] w-0.5 rounded-full bg-primary/85 transition-[opacity,transform,background-color] duration-200 ease-standard motion-reduce:transition-none"
    />
  );
}

function createFolderRowButtonElement({
  sidebarDensity,
  folder,
  panelId,
  isDropTarget,
  isCurrentSelection,
  isActive,
  isFolderDragging,
  canDragFolders,
  unreadCountPresentation,
}: {
  sidebarDensity: SidebarDensity;
  folder: FeedTreePresenceFolderViewModel;
  panelId: string;
  isDropTarget: boolean | undefined;
  isCurrentSelection: boolean;
  isActive: boolean;
  isFolderDragging: boolean;
  canDragFolders?: boolean;
  unreadCountPresentation: ReturnType<typeof formatSidebarUnreadCount> | null;
}) {
  return (
    <SidebarNavButton
      density={sidebarDensity}
      aria-expanded={folder.isExpanded}
      aria-controls={panelId}
      selected={folder.isSelected}
      selectedIndicatorMode="hidden"
      registerSidebarNavigationTarget={!folder.isLeaving}
      trailing={unreadCountPresentation?.label}
      trailingTitle={unreadCountPresentation?.title}
      trailingKeepLastOnClear
      trailingClassName="text-[0.72rem] text-[var(--sidebar-foreground-tertiary)]"
      {...(isCurrentSelection ? { [SIDEBAR_SELECTED_TARGET_ATTRIBUTE]: "true" } : {})}
      {...getFolderDropTargetAttributes(folder.id, Boolean(isDropTarget))}
      // See feed-tree-row.tsx: a keyboard-issued `contextmenu` targets
      // whatever holds focus, so `pointer-events: none` alone does not
      // close that path. Leaving the tab order does, and the prop is
      // spread only while leaving so React does not own the attribute
      // at rest.
      {...(folder.isLeaving ? { tabIndex: -1 } : {})}
      className={cn(
        "flex-1 rounded-lg pl-0.5",
        folderParentRailClassName,
        isActive && "border-dashed bg-[var(--feed-tree-drop-target-surface)] ring-1 ring-sidebar-border",
        isFolderDragging && "opacity-55",
        canDragFolders && !folder.isLeaving && "cursor-grab active:cursor-grabbing",
      )}
    />
  );
}

function FolderRowContent({
  folder,
  displayFavicons,
}: {
  folder: FeedTreePresenceFolderViewModel;
  displayFavicons: boolean;
}) {
  const { t } = useTranslation("sidebar");
  return (
    <>
      <span
        aria-hidden="true"
        className="motion-disclosure-trigger flex size-5 shrink-0 items-center justify-center text-sidebar-foreground/54"
      >
        <ChevronDown className={cn("motion-disclosure-icon size-3.5", folder.isExpanded ? "rotate-0" : "-rotate-90")} />
      </span>
      {displayFavicons ? (
        <span className="flex size-5 shrink-0 items-center justify-center text-sidebar-foreground/46">
          <Folder className="size-3.5" aria-hidden="true" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate text-left font-medium tracking-[-0.01em]" dir="auto" title={folder.name}>
        {folder.name}
      </span>{" "}
      <span className="sr-only">{t("select_folder")}</span>{" "}
    </>
  );
}

function FolderFeedPanel({
  sidebarDensity,
  folder,
  isFolderDragging,
  displayFavicons,
  onSelectFeed,
  onMarkFeedRead,
  renderFeedContextMenu,
  canDragFeeds,
  draggedFeedId,
  onDragStartFeed,
  onPointerDownFeed,
  consumeSuppressedHandleClick,
}: {
  sidebarDensity: SidebarDensity;
  folder: FeedTreePresenceFolderViewModel;
  isFolderDragging: boolean;
  displayFavicons: boolean;
  onSelectFeed: (feedId: string) => void;
  onMarkFeedRead?: (feed: FeedTreeFeedViewModel) => void;
  renderFeedContextMenu?: FeedTreeRowProps["renderFeedContextMenu"];
  canDragFeeds?: boolean;
  draggedFeedId?: string | null;
  onDragStartFeed?: (feed: FeedTreeFeedViewModel) => void;
  onPointerDownFeed?: (feed: FeedTreeFeedViewModel, event: ReactPointerEvent<HTMLButtonElement>) => void;
  consumeSuppressedHandleClick?: () => boolean;
}) {
  const tokens = getSidebarDensityTokens(sidebarDensity);
  const isPanelOpen = folder.isExpanded && !isFolderDragging;
  return (
    <div
      id={`feed-tree-folder-panel-${folder.id}`}
      data-state={isPanelOpen ? "open" : "closed"}
      aria-hidden={isPanelOpen ? "false" : "true"}
      inert={isPanelOpen ? undefined : true}
      className="motion-disclosure-panel"
    >
      <div className="motion-disclosure-body">
        <div
          className={cn(
            "mt-0.5 border-l border-[var(--feed-tree-rail-border)]",
            folderChildRailClassName,
            tokens.childGap,
          )}
        >
          {folder.feeds.map((feed) => (
            // The folder itself owns the collapse when it is leaving (its
            // whole subtree, children included, is already shrinking to
            // zero height); collapsing the child too here would collapse
            // it twice. Only this wrapper collapses when the child is
            // leaving on its own (folder not leaving).
            <FeedTreeRowCollapse key={feed.id} collapsing={feed.isLeaving && !folder.isLeaving}>
              <FeedTreeRow
                sidebarDensity={sidebarDensity}
                feed={feed}
                displayFavicons={displayFavicons}
                onSelectFeed={onSelectFeed}
                onMarkFeedRead={onMarkFeedRead}
                renderFeedContextMenu={renderFeedContextMenu}
                canDragFeeds={canDragFeeds}
                isDragged={draggedFeedId === feed.id}
                onDragStartFeed={onDragStartFeed}
                onPointerDownFeed={onPointerDownFeed}
                consumeSuppressedHandleClick={consumeSuppressedHandleClick}
              />
            </FeedTreeRowCollapse>
          ))}
        </div>
      </div>
    </div>
  );
}

export function FeedTreeFolderSection({
  sidebarDensity = "normal",
  folder,
  folderIndex = 0,
  activeDropTarget,
  draggedFeedId,
  draggedFolderId,
  folderDragInsertionIndex,
  onToggleFolder,
  onSelectFolder,
  onSelectFeed,
  onMarkFeedRead,
  onMarkFolderRead,
  displayFavicons,
  renderFolderContextMenu,
  renderFeedContextMenu,
  canDragFeeds,
  canDragFolders,
  onDragStartFeed,
  onDropToFolder,
  onPointerDownFeed,
  onPointerDownFolder,
  consumeSuppressedHandleClick,
}: FeedTreeFolderSectionProps) {
  const { contextMenuTarget, captureTarget, captureKeyboardTarget, clearTarget } = useContextMenuTargetSnapshot(folder);
  const menuTrigger = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  useFeedTreeRowLeaveFocus(rowRef, folder.isLeaving);
  const isDropTarget = Boolean(canDragFeeds) && !folder.isLeaving && draggedFolderId == null;
  const showDropOverlay = isDropTarget && draggedFeedId !== null;
  const isFolderDragging = draggedFolderId === folder.id;
  const insertionLine = resolveInsertionLineVisibility(folderDragInsertionIndex, folderIndex, draggedFolderId);
  const isActive = isDropTarget && activeDropTarget?.kind === "folder" && activeDropTarget.folderId === folder.id;
  const panelId = `feed-tree-folder-panel-${folder.id}`;
  const isCurrentSelection = folder.isSelected && !folder.isLeaving;
  const unreadCountPresentation = folder.unreadCount > 0 ? formatSidebarUnreadCount(folder.unreadCount) : null;
  const rowHandlers = createFolderRowHandlers({
    folder,
    canDragFolders,
    onToggleFolder,
    onSelectFolder,
    onMarkFolderRead,
    onPointerDownFolder,
    consumeSuppressedHandleClick,
    captureTarget,
    captureKeyboardTarget,
  });

  return (
    <div
      ref={rowRef}
      className={cn("relative rounded-md", isActive && "bg-[var(--feed-tree-active-folder-surface)]")}
      {...{
        [FOLDER_REORDER_TARGET_ATTRIBUTE]: canDragFolders && !folder.isLeaving ? "true" : undefined,
        [FOLDER_REORDER_FOLDER_ID_ATTRIBUTE]: folder.id,
      }}
      {...getFolderDropTargetAttributes(folder.id, isDropTarget)}
    >
      <FeedTreeFolderInsertionLine visible={insertionLine.before} />
      {showDropOverlay ? (
        <FolderDropOverlay folderId={folder.id} folderName={folder.name} onDropToFolder={onDropToFolder} />
      ) : null}
      <div className="relative flex items-center gap-0.5" {...{ [FEED_MOVE_FOLDER_ROW_ATTRIBUTE]: folder.id }}>
        {folder.isSelected ? <FolderSelectedIndicator folderId={folder.id} /> : null}
        <ContextMenu.Root onOpenChange={(open) => !open && clearTarget()}>
          <ContextMenu.Trigger
            ref={menuTrigger}
            render={createFolderRowButtonElement({
              sidebarDensity,
              folder,
              panelId,
              isDropTarget,
              isCurrentSelection,
              isActive,
              isFolderDragging,
              canDragFolders,
              unreadCountPresentation,
            })}
            {...rowHandlers}
          >
            <FolderRowContent folder={folder} displayFavicons={displayFavicons} />
          </ContextMenu.Trigger>
          {renderFolderContextMenu?.(contextMenuTarget, menuTrigger)}
        </ContextMenu.Root>
      </div>
      <FolderFeedPanel
        sidebarDensity={sidebarDensity}
        folder={folder}
        isFolderDragging={isFolderDragging}
        displayFavicons={displayFavicons}
        onSelectFeed={onSelectFeed}
        onMarkFeedRead={onMarkFeedRead}
        renderFeedContextMenu={renderFeedContextMenu}
        canDragFeeds={canDragFeeds}
        draggedFeedId={draggedFeedId}
        onDragStartFeed={onDragStartFeed}
        onPointerDownFeed={onPointerDownFeed}
        consumeSuppressedHandleClick={consumeSuppressedHandleClick}
      />
      <FeedTreeFolderInsertionLine visible={insertionLine.after} className="-bottom-px top-auto" />
    </div>
  );
}
