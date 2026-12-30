import { cn } from "cn";
import { Check, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto, FeedTagDto } from "@/api/tauri-commands";
import { ContextMenu } from "@/design-system/context-menu";
import { useChangeFeedTags, useFeedTags } from "@/hooks/use-feed-tags";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { contextMenuStyles } from "./context-menu-styles";
import { ContextSubmenuPositioner } from "./context-submenu-positioner";

type FeedLabelMenuOption = { tag: FeedTagDto; optionLabel: string };
type FeedLabelMenuGroup = { heading: string; options: FeedLabelMenuOption[] };
type FeedLabelMenuBlocks = { standalone: FeedLabelMenuOption[]; groups: FeedLabelMenuGroup[] };

function buildFeedLabelMenuBlocks(tags: readonly FeedTagDto[]): FeedLabelMenuBlocks {
  const standalone: FeedLabelMenuOption[] = [];
  const groups: FeedLabelMenuGroup[] = [];
  const groupsByHeading = new Map<string, FeedLabelMenuGroup>();

  for (const tag of tags) {
    const colonIndex = tag.name.indexOf(":");
    const hasHeading = colonIndex > 0 && colonIndex < tag.name.length - 1;
    if (!hasHeading) {
      standalone.push({ tag, optionLabel: tag.name });
      continue;
    }

    const heading = tag.name.slice(0, colonIndex);
    const optionLabel = tag.name.slice(colonIndex + 1);
    let group = groupsByHeading.get(heading);
    if (!group) {
      group = { heading, options: [] };
      groupsByHeading.set(heading, group);
      groups.push(group);
    }
    group.options.push({ tag, optionLabel });
  }

  return { standalone, groups };
}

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

  const renderOption = ({ tag, optionLabel }: FeedLabelMenuOption, nested: boolean) => (
    <ContextMenu.CheckboxItem
      key={`tag:${tag.id}`}
      className={cn(nested ? contextMenuStyles.indentedItem : contextMenuStyles.item, "gap-2")}
      label={optionLabel}
      aria-label={tag.name}
      checked={tag.feed_ids.includes(feed.id)}
      disabled={pending.has(tag.id)}
      onCheckedChange={(checked) => setLabel(tag.id, checked)}
    >
      <span className="min-w-0 flex-1 truncate" dir="auto" title={tag.name}>
        {optionLabel}
      </span>
      <span className="flex size-4 shrink-0 items-center justify-center">
        <ContextMenu.CheckboxItemIndicator>
          <Check aria-hidden="true" className="size-4" />
        </ContextMenu.CheckboxItemIndicator>
      </span>
    </ContextMenu.CheckboxItem>
  );

  const blocks = data ? buildFeedLabelMenuBlocks(data) : undefined;
  const showBoundarySeparator = Boolean(blocks && blocks.standalone.length > 0 && blocks.groups.length > 0);

  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{t("feed_tags.title")}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextSubmenuPositioner>
          <ContextMenu.Popup className={contextMenuStyles.submenuPopup}>
            {isPending || isError || !blocks || (blocks.standalone.length === 0 && blocks.groups.length === 0) ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t(isPending ? "feed_tags.loading" : isError ? "feed_tags.unavailable" : "feed_tags.empty")}
              </ContextMenu.Item>
            ) : (
              <>
                {blocks.standalone.map((option) => renderOption(option, false))}
                {showBoundarySeparator ? <ContextMenu.Separator className={contextMenuStyles.separator} /> : null}
                {blocks.groups.map((group) => (
                  <ContextMenu.Group key={`group:${group.heading}`}>
                    <ContextMenu.GroupLabel className={contextMenuStyles.groupLabel} dir="auto" title={group.heading}>
                      {group.heading}
                    </ContextMenu.GroupLabel>
                    {group.options.map((option) => renderOption(option, true))}
                  </ContextMenu.Group>
                ))}
              </>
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
        </ContextSubmenuPositioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
