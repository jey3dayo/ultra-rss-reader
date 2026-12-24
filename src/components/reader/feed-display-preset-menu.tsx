import { Check, ChevronRight } from "lucide-react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { ContextMenu } from "@/design-system/context-menu";
import type { useUpdateFeedDisplaySettings } from "@/hooks/use-update-feed-display-mode";
import {
  buildFeedDisplayPresetOptions,
  displayPresetToTriStateModes,
  isFeedDisplayPresetOption,
  resolveFeedDisplayPreset,
} from "@/lib/articles/article-display";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

export function FeedDisplayPresetMenu({
  feed,
  liveFeed,
  updateDisplaySettings,
  inFlightRef,
  pending,
  setPending,
}: {
  feed: FeedDto;
  liveFeed?: FeedDto;
  updateDisplaySettings: ReturnType<typeof useUpdateFeedDisplaySettings>;
  inFlightRef: MutableRefObject<boolean>;
  pending: boolean;
  setPending: Dispatch<SetStateAction<boolean>>;
}) {
  const { t } = useTranslation("reader");
  const showToast = useUiStore((state) => state.showToast);

  const currentValue = resolveFeedDisplayPreset(liveFeed ?? feed);
  const options = buildFeedDisplayPresetOptions({
    default: t("display_mode_default"),
    standard: t("display_mode_standard"),
    preview: t("display_mode_preview"),
  });

  const handleValueChange = (nextValue: unknown) => {
    if (
      typeof nextValue !== "string" ||
      !isFeedDisplayPresetOption(nextValue) ||
      nextValue === currentValue ||
      inFlightRef.current
    ) {
      return;
    }
    const modes = displayPresetToTriStateModes(nextValue);
    createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.feedSetDisplayPreset,
      async () => {
        inFlightRef.current = true;
        setPending(true);
        try {
          await updateDisplaySettings(feed.id, modes.readerMode, modes.webPreviewMode);
        } finally {
          inFlightRef.current = false;
          setPending(false);
        }
      },
      { showToast },
    )();
  };

  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{t("display_mode")}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className={contextMenuStyles.positioner}>
          <ContextMenu.Popup
            className={`${contextMenuStyles.popup} max-h-[var(--available-height)] max-w-72 overflow-y-auto`}
          >
            <ContextMenu.RadioGroup value={currentValue} onValueChange={handleValueChange}>
              {options.map((option) => (
                <ContextMenu.RadioItem
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  closeOnClick
                  data-action-id={CONTEXT_MENU_ACTION_IDS.feedSetDisplayPreset}
                  data-action-value={option.value}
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
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
