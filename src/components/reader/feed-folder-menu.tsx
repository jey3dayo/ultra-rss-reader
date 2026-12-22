import { Check, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { ContextMenu } from "@/design-system/context-menu";
import { contextMenuStyles } from "./context-menu-styles";
import { useFeedFolderMenu } from "./use-feed-folder-menu";

export function FeedFolderMenu({ feed }: { feed: FeedDto }) {
  const { t } = useTranslation("reader");
  const { status, options, currentValue, pending, handleValueChange } = useFeedFolderMenu(feed);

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
            {status === "loading" ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_loading")}
              </ContextMenu.Item>
            ) : status === "error" ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_unavailable")}
              </ContextMenu.Item>
            ) : status === "empty" ? (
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
