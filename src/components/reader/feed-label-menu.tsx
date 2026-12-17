import { Check, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { ContextMenu } from "@/design-system/context-menu";
import { useChangeFeedTags, useFeedTags } from "@/hooks/use-feed-tags";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";

export function FeedLabelMenu({ feed, onManage }: { feed: FeedDto; onManage: () => void }) {
  const { t } = useTranslation("reader");
  const { data, isError, isPending } = useFeedTags(feed.account_id);
  const { mutateAsync } = useChangeFeedTags();
  const showToast = useUiStore((s) => s.showToast);
  const inFlight = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const setLabel = (tagId: string, checked: boolean) =>
    createMenuActionHandler(
      CONTEXT_MENU_ACTION_IDS.feedToggleLabel,
      async () => {
        if (inFlight.current.has(tagId)) return;
        inFlight.current.add(tagId);
        setPending(new Set(inFlight.current));
        try {
          await mutateAsync({
            kind: checked ? "add" : "remove",
            accountId: feed.account_id,
            tagIds: [tagId],
            feedIds: [feed.id],
          });
        } finally {
          inFlight.current.delete(tagId);
          setPending(new Set(inFlight.current));
        }
      },
      { showToast, getToastMessage: () => t("feed_tags.assignment_failed") },
    )();

  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{t("feed_tags.title")}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner className={contextMenuStyles.positioner}>
          <ContextMenu.Popup
            className={`${contextMenuStyles.popup} max-h-[var(--available-height)] max-w-72 overflow-y-auto`}
          >
            {isPending || isError || !data?.length ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t(isPending ? "feed_tags.loading" : isError ? "feed_tags.unavailable" : "feed_tags.empty")}
              </ContextMenu.Item>
            ) : (
              data.map((tag) => (
                <ContextMenu.CheckboxItem
                  key={tag.id}
                  className={`${contextMenuStyles.item} gap-2`}
                  label={tag.name}
                  checked={tag.feed_ids.includes(feed.id)}
                  disabled={pending.has(tag.id)}
                  onCheckedChange={(checked) => setLabel(tag.id, checked)}
                >
                  <span className="flex size-4 shrink-0 items-center justify-center">
                    <ContextMenu.CheckboxItemIndicator>
                      <Check aria-hidden="true" className="size-4" />
                    </ContextMenu.CheckboxItemIndicator>
                  </span>
                  <span className="truncate" dir="auto" title={tag.name}>
                    {tag.name}
                  </span>
                </ContextMenu.CheckboxItem>
              ))
            )}
            <ContextMenu.Separator className={contextMenuStyles.separator} />
            <ContextMenu.Item
              data-action-id={CONTEXT_MENU_ACTION_IDS.feedEditTags}
              className={contextMenuStyles.item}
              onClick={createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.feedEditTags, onManage, { showToast })}
            >
              {t("feed_tags.edit_menu")}
            </ContextMenu.Item>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
