import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FolderDto } from "@/api/tauri-commands";
import { useOldUnreadReadAction } from "@/components/reader/hooks/feed-actions/use-old-unread-read-action";
import { useMarkFolderRead } from "@/hooks/use-articles";
import { useConfirmMarkAllRead } from "@/hooks/use-confirm-mark-all-read";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import type { FolderOrderMode } from "@/lib/sidebar/folder-order";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { FolderContextMenuView, type FolderMenuMovement } from "./folder-context-menu-view";
import { RenameFolderDialog } from "./rename-folder-dialog";

type FolderContextMenuContentProps = {
  folder: FolderDto;
  folderUnread: number;
  feeds: FeedDto[];
  folderOrderMode: FolderOrderMode;
  onResetFolderOrder: () => void;
  movement?: FolderMenuMovement;
};

function buildFolderMarkAllReadConfirmation(params: {
  folderId: string;
  unreadCount: number;
  markFolderRead: { mutate: (folderId: string) => void };
}) {
  const { folderId, unreadCount, markFolderRead } = params;

  return {
    count: unreadCount,
    scope: "folder" as const,
    onConfirm: () => markFolderRead.mutate(folderId),
  };
}

export function FolderContextMenuContent({
  folder,
  folderUnread,
  folderOrderMode,
  onResetFolderOrder,
  movement,
}: FolderContextMenuContentProps) {
  const { t } = useTranslation("reader");
  const [renameOpen, setRenameOpen] = useState(false);
  const { t: sidebarT } = useTranslation("sidebar");
  const bulkDisabled = useUiStore((s) => hasFeedTagFilter(s.selection));
  const confirmMarkAllRead = useConfirmMarkAllRead();
  const markFolderRead = useMarkFolderRead();
  const markOldUnreadRead = useOldUnreadReadAction("folder", folder.id);
  const showToast = useUiStore((state) => state.showToast);

  const handleMarkAllRead = useCallback(() => {
    confirmMarkAllRead(
      buildFolderMarkAllReadConfirmation({
        folderId: folder.id,
        unreadCount: folderUnread,
        markFolderRead,
      }),
    );
  }, [confirmMarkAllRead, folder.id, folderUnread, markFolderRead]);

  return (
    <>
      <FolderContextMenuView
        editLabel={t("edit_ellipsis")}
        onRename={() => setRenameOpen(true)}
        bulkDisabled={bulkDisabled}
        markAllReadLabel={t("mark_all_as_read")}
        markOldUnreadReadLabel={t("mark_old_unread_read")}
        oldUnreadDayLabel={(days) => t("old_unread_older_than_days", { count: days })}
        resetOrderLabel={sidebarT("folder_reset_order")}
        movement={
          movement
            ? {
                ...movement,
                upLabel: sidebarT("folder_reorder_up"),
                downLabel: sidebarT("folder_reorder_down"),
                onMove: (direction) =>
                  createMenuActionHandler(
                    direction === "up" ? CONTEXT_MENU_ACTION_IDS.folderMoveUp : CONTEXT_MENU_ACTION_IDS.folderMoveDown,
                    () => movement.onMove(direction),
                  )(),
              }
            : undefined
        }
        hasUnreadArticles={folderUnread > 0}
        folderOrderMode={folderOrderMode}
        onMarkAllRead={handleMarkAllRead}
        onMarkOldUnreadRead={(days) =>
          createMenuActionHandler(
            CONTEXT_MENU_ACTION_IDS.folderMarkOldUnreadReadDays,
            async () => {
              await markOldUnreadRead(days);
            },
            {
              showToast,
            },
          )()
        }
        onResetOrder={() =>
          createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.folderResetOrder, onResetFolderOrder, { showToast })()
        }
      />
      {renameOpen && <RenameFolderDialog key={folder.id} folder={folder} onClose={() => setRenameOpen(false)} />}
    </>
  );
}
