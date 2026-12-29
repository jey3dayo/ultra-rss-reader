import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useMarkFeedRead, useMarkFeedTagRead, useMarkFolderRead } from "@/hooks/use-articles";
import { useConfirmMarkAllRead } from "@/hooks/use-confirm-mark-all-read";
import { canMarkArticleListSelectionRead, resolveArticleListMarkAllReadCount } from "@/lib/articles/article-list";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import { countUnreadFeedsInFolder } from "@/lib/sidebar/sidebar";
import { useUiStore } from "@/stores/ui-store";
import type {
  UseArticleListHeaderActionsParams,
  UseArticleListHeaderActionsResult,
} from "./article-list-controller.types";

export function useArticleListHeaderActions({
  feedTagRead,
  selection,
  feeds,
  feedId,
  selectedFeed,
}: UseArticleListHeaderActionsParams): UseArticleListHeaderActionsResult {
  const { t } = useTranslation("reader");
  const showToast = useUiStore((s) => s.showToast);
  const confirmMarkAllRead = useConfirmMarkAllRead();
  const markFeedTagRead = useMarkFeedTagRead();
  const markFeedRead = useMarkFeedRead();
  const markFolderRead = useMarkFolderRead();

  const folderUnreadCount = useMemo(() => {
    if (selection.type !== "folder") {
      return 0;
    }

    return countUnreadFeedsInFolder(feeds, selection.folderId);
  }, [feeds, selection]);

  const markAllReadCount = resolveArticleListMarkAllReadCount({
    selection,
    selectedFeedUnreadCount: selectedFeed?.unread_count ?? 0,
    folderUnreadCount,
  });
  const unsupportedSelection = !canMarkArticleListSelectionRead(selection);

  const handleMarkAllRead = useCallback(() => {
    if (unsupportedSelection) {
      showToast(t(hasFeedTagFilter(selection) ? "feed_tags.bulk_disabled" : "mark_all_read_unavailable_in_view"));
      return;
    }

    switch (selection.type) {
      case "all": {
        if (!feedTagRead) {
          showToast(t("mark_all_read_unavailable_in_view"));
          return;
        }
        const { accountId, tagId, count } = feedTagRead;
        confirmMarkAllRead({
          count,
          scope: "feedTag",
          onConfirm: () => markFeedTagRead.mutate({ accountId, tagId }),
        });
        return;
      }
      case "feed":
        if (!feedId) {
          return;
        }
        confirmMarkAllRead({
          count: markAllReadCount,
          scope: "feed",
          onConfirm: () => markFeedRead.mutate(feedId),
        });
        return;
      case "folder":
        confirmMarkAllRead({
          count: markAllReadCount,
          scope: "folder",
          onConfirm: () => markFolderRead.mutate(selection.folderId),
        });
        return;
    }
  }, [
    confirmMarkAllRead,
    feedId,
    markAllReadCount,
    unsupportedSelection,
    feedTagRead,
    markFeedTagRead,
    markFeedRead,
    markFolderRead,
    selection,
    showToast,
    t,
  ]);

  return {
    handleMarkAllRead,
    markAllReadDisabled: unsupportedSelection || (selection.type === "all" && (!feedTagRead || feedTagRead.count <= 0)),
  };
}
