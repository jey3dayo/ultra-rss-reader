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
type FeedLabelMenuEntry =
  ({ kind: "tag" } & FeedLabelMenuOption) | { kind: "group"; heading: string; options: FeedLabelMenuOption[] };

function buildFeedLabelMenuEntries(tags: readonly FeedTagDto[]): FeedLabelMenuEntry[] {
  const entries: FeedLabelMenuEntry[] = [];
  const groups = new Map<string, Extract<FeedLabelMenuEntry, { kind: "group" }>>();

  for (const tag of tags) {
    const colonIndex = tag.name.indexOf(":");
    const hasHeading = colonIndex > 0 && colonIndex < tag.name.length - 1;
    if (!hasHeading) {
      entries.push({ kind: "tag", tag, optionLabel: tag.name });
      continue;
    }

    const heading = tag.name.slice(0, colonIndex);
    const optionLabel = tag.name.slice(colonIndex + 1);
    let group = groups.get(heading);
    if (!group) {
      group = { kind: "group", heading, options: [] };
      groups.set(heading, group);
      entries.push(group);
    }
    group.options.push({ tag, optionLabel });
  }

  return entries;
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

  const renderOption = ({ tag, optionLabel }: FeedLabelMenuOption) => (
    <ContextMenu.CheckboxItem
      key={`tag:${tag.id}`}
      className={`${contextMenuStyles.item} gap-2`}
      label={optionLabel}
      aria-label={tag.name}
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
        {optionLabel}
      </span>
    </ContextMenu.CheckboxItem>
  );

  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={contextMenuStyles.item}>
        <span className="min-w-0 flex-1">{t("feed_tags.title")}</span>
        <ChevronRight aria-hidden="true" className="ml-3 size-4 text-foreground-soft" />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextSubmenuPositioner>
          <ContextMenu.Popup className={contextMenuStyles.submenuPopup}>
            {isPending || isError || !data?.length ? (
              <ContextMenu.Item disabled className={contextMenuStyles.item}>
                {t(isPending ? "feed_tags.loading" : isError ? "feed_tags.unavailable" : "feed_tags.empty")}
              </ContextMenu.Item>
            ) : (
              buildFeedLabelMenuEntries(data).map((entry) =>
                entry.kind === "group" ? (
                  <ContextMenu.Group key={`group:${entry.heading}`}>
                    <ContextMenu.GroupLabel className={contextMenuStyles.groupLabel} dir="auto" title={entry.heading}>
                      {entry.heading}
                    </ContextMenu.GroupLabel>
                    {entry.options.map(renderOption)}
                  </ContextMenu.Group>
                ) : (
                  renderOption(entry)
                ),
              )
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
