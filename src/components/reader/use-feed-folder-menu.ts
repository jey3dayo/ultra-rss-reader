import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { useAccounts } from "@/hooks/use-accounts";
import { useFolders } from "@/hooks/use-folders";
import { useUpdateFeedFolder } from "@/hooks/use-update-feed-folder";
import { sortSidebarFolders } from "@/lib/sidebar/folder-order";
import { getErrorMessage } from "@/lib/ui/errors";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { buildFolderOptions } from "./hooks/feed-dialogs/use-folder-selection";

type FeedFolderMenuStatus = "loading" | "error" | "empty" | "ready";

type UseFeedFolderMenuOptions = {
  noFolderLabel?: string;
};

function localizeMenuError(error: unknown): string {
  if (typeof error === "string") {
    return localizeUserVisibleAppErrorMessage(error);
  }
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    const kind =
      "kind" in error && (error.kind === "database_maintenance_busy" || error.kind === "invalid_clipboard_text")
        ? error.kind
        : undefined;
    return localizeUserVisibleAppErrorMessage({
      ...(kind === undefined ? {} : { kind }),
      message: error.message,
    });
  }
  return localizeUserVisibleAppErrorMessage(getErrorMessage(error));
}

export function useFeedFolderMenu(feed: FeedDto, options?: UseFeedFolderMenuOptions) {
  const { t } = useTranslation("reader");
  const { data, isError, isPending } = useFolders(feed.account_id);
  const { data: accounts } = useAccounts();
  const { mutateAsync } = useUpdateFeedFolder({ notifyOnError: false });
  const showToast = useUiStore((s) => s.showToast);
  const inFlightRef = useRef(false);
  const [pending, setPending] = useState(false);

  const folderOrderMode = accounts?.find((account) => account.id === feed.account_id)?.folder_order_mode;
  const sortedFolders = useMemo(() => sortSidebarFolders(data ?? [], folderOrderMode), [data, folderOrderMode]);
  const noFolderLabel = options?.noFolderLabel ?? t("no_folder");
  const folderOptions = useMemo(() => buildFolderOptions(sortedFolders, noFolderLabel), [sortedFolders, noFolderLabel]);
  const currentValue = feed.folder_id ?? "";

  const status: FeedFolderMenuStatus = isPending
    ? "loading"
    : isError
      ? "error"
      : sortedFolders.length === 0 && feed.folder_id === null
        ? "empty"
        : "ready";

  const handleValueChange = (nextValue: unknown) => {
    if (typeof nextValue !== "string" || nextValue === currentValue || inFlightRef.current) {
      return;
    }
    createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.feedMoveFolder,
      async () => {
        inFlightRef.current = true;
        setPending(true);
        try {
          await mutateAsync({ feedId: feed.id, folderId: nextValue === "" ? null : nextValue });
        } finally {
          inFlightRef.current = false;
          setPending(false);
        }
      },
      {
        showToast,
        getToastMessage: (error) => t("failed_to_update_folder", { message: localizeMenuError(error) }),
      },
    )();
  };

  return { status, options: folderOptions, currentValue, pending, handleValueChange };
}
