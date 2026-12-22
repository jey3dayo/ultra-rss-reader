import { Check, ChevronRight } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { ContextMenu } from "@/design-system/context-menu";
import { useAccounts } from "@/hooks/use-accounts";
import { useFolders } from "@/hooks/use-folders";
import { useUpdateFeedFolder } from "@/hooks/use-update-feed-folder";
import { sortSidebarFolders } from "@/lib/sidebar/folder-order";
import { getErrorMessage } from "@/lib/ui/errors";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";
import { buildFolderOptions } from "./hooks/feed-dialogs/use-folder-selection";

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

export function FeedFolderMenu({ feed }: { feed: FeedDto }) {
  const { t } = useTranslation("reader");
  const { data, isError, isPending } = useFolders(feed.account_id);
  const { data: accounts } = useAccounts();
  const { mutateAsync } = useUpdateFeedFolder({ notifyOnError: false });
  const showToast = useUiStore((s) => s.showToast);
  const inFlightRef = useRef(false);
  const [pending, setPending] = useState(false);

  const folderOrderMode = accounts?.find((account) => account.id === feed.account_id)?.folder_order_mode;
  const sortedFolders = useMemo(() => sortSidebarFolders(data ?? [], folderOrderMode), [data, folderOrderMode]);
  const options = useMemo(() => buildFolderOptions(sortedFolders, t("no_folder")), [sortedFolders, t]);
  const currentValue = feed.folder_id ?? "";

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

  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{t("folder")}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className={contextMenuStyles.positioner}>
          <ContextMenu.Popup
            className={`${contextMenuStyles.popup} max-h-[var(--available-height)] max-w-72 overflow-y-auto`}
          >
            {isPending ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_loading")}
              </ContextMenu.Item>
            ) : isError ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_unavailable")}
              </ContextMenu.Item>
            ) : sortedFolders.length === 0 && feed.folder_id === null ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_empty")}
              </ContextMenu.Item>
            ) : (
              <ContextMenu.RadioGroup value={currentValue} onValueChange={handleValueChange}>
                {options.map((option) => (
                  <ContextMenu.RadioItem
                    key={option.value}
                    value={option.value}
                    label={option.label}
                    closeOnClick
                    className={`${contextMenuStyles.item} gap-2`}
                    disabled={pending}
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      <ContextMenu.RadioItemIndicator>
                        <Check aria-hidden="true" className="size-4" />
                      </ContextMenu.RadioItemIndicator>
                    </span>
                    <span className="truncate" dir="auto" title={option.label}>
                      {option.label}
                    </span>
                  </ContextMenu.RadioItem>
                ))}
              </ContextMenu.RadioGroup>
            )}
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
