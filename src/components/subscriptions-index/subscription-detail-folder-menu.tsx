import { Check, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { Menu } from "@/design-system/menu";
import { contextMenuStyles } from "../reader/context-menu-styles";
import { useFeedFolderMenu } from "../reader/use-feed-folder-menu";

type SubscriptionDetailFolderMenuProps = {
  feed: FeedDto;
  folderName: string | null;
  folderLabel: string;
  folderNoneLabel: string;
};

export function SubscriptionDetailFolderMenu({
  feed,
  folderName,
  folderLabel,
  folderNoneLabel,
}: SubscriptionDetailFolderMenuProps) {
  const { t } = useTranslation("reader");
  const { status, options, currentValue, pending, handleValueChange } = useFeedFolderMenu(feed, {
    noFolderLabel: folderNoneLabel,
  });
  const currentLabel = folderName ?? folderNoneLabel;

  return (
    <Menu.Root>
      <Menu.Trigger
        type="button"
        aria-label={`${folderLabel}: ${currentLabel}`}
        className="inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 -mx-1.5 -my-0.5 text-left text-[0.95rem] font-medium leading-5 text-foreground transition-colors hover:bg-surface-2/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span className="truncate" dir="auto" title={currentLabel}>
          {currentLabel}
        </span>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-foreground-soft" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="start" className={contextMenuStyles.positioner}>
          <Menu.Popup className={`${contextMenuStyles.popup} max-h-[var(--available-height)] max-w-72 overflow-y-auto`}>
            {status === "loading" ? (
              <Menu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_loading")}
              </Menu.Item>
            ) : status === "error" ? (
              <Menu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_unavailable")}
              </Menu.Item>
            ) : status === "empty" ? (
              <Menu.Item disabled className={contextMenuStyles.item}>
                {t("folder_menu_empty")}
              </Menu.Item>
            ) : (
              <Menu.RadioGroup value={currentValue} onValueChange={handleValueChange}>
                {options.map((option) => (
                  <Menu.RadioItem
                    key={option.value}
                    value={option.value}
                    label={option.label}
                    closeOnClick
                    className={`${contextMenuStyles.item} gap-2`}
                    disabled={pending}
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      <Menu.RadioItemIndicator>
                        <Check aria-hidden="true" className="size-4" />
                      </Menu.RadioItemIndicator>
                    </span>
                    <span className="truncate" dir="auto" title={option.label}>
                      {option.label}
                    </span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
