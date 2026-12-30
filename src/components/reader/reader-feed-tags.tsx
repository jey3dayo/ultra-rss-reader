import { ArrowRight } from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedTagDto, FeedTaggedArticleScope } from "@/api/tauri-commands";
import { Button, FeedTagIcon, SidebarSectionShell } from "@/design-system";
import { ContextMenu } from "@/design-system/context-menu";
import { useMarkFeedTagRead } from "@/hooks/use-articles";
import { useConfirmMarkAllRead } from "@/hooks/use-confirm-mark-all-read";
import { useFeedTagColors } from "@/hooks/use-feed-tag-colors";
import { useFeedTaggedUnreadCount, useFeedTags } from "@/hooks/use-feed-tags";
import { SIDEBAR_SELECTED_TARGET_ATTRIBUTE } from "@/lib/reader-focus";
import { formatSidebarUnreadCount } from "@/lib/sidebar/format-sidebar-unread-count";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { contextMenuStyles } from "./context-menu-styles";
import type { SidebarDensity } from "./sidebar-density";
import { SidebarFeedTagDialog } from "./sidebar-feed-tag-dialog";
import { SidebarNavButton } from "./sidebar-nav-button";

export function SidebarFeedTags({ accountId, density }: { accountId: string; density: SidebarDensity }) {
  const { t } = useTranslation("reader");
  const { data: tags, isError, refetch } = useFeedTags(accountId);
  const colors = useFeedTagColors(accountId);
  const openSettings = useUiStore((s) => s.openSettings);
  const openSubscriptions = useUiStore((s) => s.openSubscriptionsIndex);
  const selection = useUiStore((s) => s.selection);
  const selectAll = useUiStore((s) => s.selectAll);
  const isSectionOpen = useUiStore((s) => s.isFeedTagsSectionOpen);
  const setIsSectionOpen = useUiStore((s) => s.setIsFeedTagsSectionOpen);
  const hideEmptyFeedTags = usePreferencesStore(
    (s) => resolvePreferenceValue(s.prefs, "hide_empty_feed_tags") === "true",
  );
  const unreadView = useUiStore((s) => s.viewMode) === "unread";
  const activeTagId =
    selection.type === "all" && selection.feedTagIds?.length === 1 ? selection.feedTagIds[0] : undefined;
  const visibleTags: readonly FeedTagDto[] | undefined =
    hideEmptyFeedTags && !isError ? tags?.filter((tag) => tag.feed_ids.length > 0 || tag.id === activeTagId) : tags;

  return (
    <section aria-label={t("feed_tags.title")}>
      <SidebarSectionShell
        title={t("feed_tags.title")}
        isOpen={isSectionOpen}
        onToggle={() => setIsSectionOpen((open) => !open)}
        contextMenu={
          <ContextMenu.Portal>
            <ContextMenu.Positioner className={contextMenuStyles.positioner}>
              <ContextMenu.Popup className={contextMenuStyles.popup}>
                <ContextMenu.Item className={contextMenuStyles.item} onClick={() => openSettings("labels")}>
                  {t("feed_tags.manage_menu")}
                </ContextMenu.Item>
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        }
        bodyClassName="space-y-0"
      >
        {isError && (
          <div className="px-1.5">
            <p role="status" className="text-xs text-foreground-soft">
              {t(tags ? "feed_tags.cached" : "feed_tags.unavailable")}
            </p>
            <Button size="xs" variant="ghost" onClick={() => void refetch()}>
              {t("feed_tags.retry")}
            </Button>
          </div>
        )}
        {!isError && activeTagId && !tags?.some(({ id }) => id === activeTagId) && (
          <div className="px-1.5">
            <p role="status" className="text-xs text-foreground-soft">
              {t("feed_tags.not_found")}
            </p>
            <Button size="xs" variant="ghost" onClick={selectAll}>
              {t("feed_tags.back_to_all")}
            </Button>
          </div>
        )}
        {!tags && !isError ? (
          <p role="status" className="px-1.5 text-xs text-foreground-soft">
            {t("feed_tags.loading")}
          </p>
        ) : null}
        {tags?.length === 0 && !isError && (
          <>
            <p className="px-1.5 text-xs text-foreground-soft">{t("feed_tags.empty")}</p>
            <SidebarNavButton density={density} onClick={() => openSubscriptions(undefined, undefined, accountId)}>
              <FeedTagIcon className="size-4" />
              <span className="truncate">{t("feed_tags.manage")}</span>
              <ArrowRight aria-hidden="true" className="size-3 shrink-0" />
            </SidebarNavButton>
          </>
        )}
        <SidebarFeedTagList
          accountId={accountId}
          tags={tags}
          visibleTags={visibleTags}
          colors={colors}
          density={density}
          activeTagId={activeTagId}
          writable={!isError}
          hideZeroUnread={hideEmptyFeedTags && unreadView}
        />
      </SidebarSectionShell>
    </section>
  );
}

function openContextMenuFromKeyboard(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
  const { currentTarget } = event;
  event.preventDefault();
  const { left, bottom } = currentTarget.getBoundingClientRect();
  currentTarget.dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left, clientY: bottom }),
  );
}

function SidebarFeedTagList({
  accountId,
  tags,
  visibleTags,
  colors,
  density,
  activeTagId,
  writable,
  hideZeroUnread,
}: {
  accountId: string;
  tags: readonly FeedTagDto[] | undefined;
  visibleTags: readonly FeedTagDto[] | undefined;
  colors: ReadonlyMap<string, string>;
  density: SidebarDensity;
  activeTagId: string | undefined;
  writable: boolean;
  hideZeroUnread: boolean;
}) {
  const [dialog, setDialog] = useState<{ action: "rename" | "delete"; tagId: string } | null>(null);
  const dialogTag = dialog ? tags?.find((tag) => tag.id === dialog.tagId) : undefined;

  return (
    <>
      {visibleTags?.map((tag) => (
        <SidebarFeedTagRow
          key={`${accountId}:${tag.id}`}
          tag={tag}
          color={colors.get(tag.id)}
          density={density}
          selected={activeTagId === tag.id}
          writable={writable}
          hideZeroUnread={hideZeroUnread}
          onOpenDialog={(action) => setDialog({ action, tagId: tag.id })}
        />
      ))}
      {dialog && dialogTag ? (
        <SidebarFeedTagDialog
          action={dialog.action}
          tag={dialogTag}
          tags={tags ?? []}
          writable={writable}
          close={() => setDialog(null)}
        />
      ) : null}
    </>
  );
}

function SidebarFeedTagRow({
  tag,
  color,
  density,
  selected,
  writable,
  hideZeroUnread,
  onOpenDialog,
}: {
  tag: FeedTagDto;
  color?: string;
  density: SidebarDensity;
  selected: boolean;
  writable: boolean;
  hideZeroUnread: boolean;
  onOpenDialog: (action: "rename" | "delete") => void;
}) {
  const { t } = useTranslation("reader");
  const selectFeedTag = useUiStore((s) => s.selectFeedTag);
  const openSettings = useUiStore((s) => s.openSettings);
  const menuOpen = useRef(false);
  const hasFeeds = tag.feed_ids.length > 0;
  const scope: FeedTaggedArticleScope = { kind: "account", accountId: tag.account_id, tagIds: [tag.id] };
  const unread = useFeedTaggedUnreadCount(scope, writable && hasFeeds);
  const count = hasFeeds && unread.data ? formatSidebarUnreadCount(unread.data) : null;
  const confirmMarkAllRead = useConfirmMarkAllRead();
  const markFeedTagRead = useMarkFeedTagRead();
  // Missing or failed counts fail open; a cached 0 keeps hiding while its refetch is pending.
  if (hideZeroUnread && writable && hasFeeds && !selected && unread.data === 0 && !unread.isError) return null;
  const handleMarkAllRead = () =>
    confirmMarkAllRead({
      count: unread.data ?? 0,
      scope: "feedTag",
      onConfirm: () => markFeedTagRead.mutate({ accountId: tag.account_id, tagId: tag.id }),
    });
  const button = (
    <SidebarNavButton
      density={density}
      selected={selected}
      aria-current={selected ? "true" : undefined}
      aria-label={tag.name}
      trailing={count?.label}
      trailingTitle={count && unread.data !== undefined ? t("feed_tags.unread", { total: unread.data }) : undefined}
      {...(selected ? { [SIDEBAR_SELECTED_TARGET_ATTRIBUTE]: "true" } : {})}
      onClick={(event) => {
        if (!menuOpen.current && !event.ctrlKey) selectFeedTag(tag.account_id, tag.id);
      }}
    >
      <FeedTagIcon color={color} className="size-4" />
      <span className="min-w-0 flex-1 truncate" dir="auto" title={tag.name}>
        {tag.name}
      </span>
    </SidebarNavButton>
  );

  return (
    <ContextMenu.Root
      disabled={!writable}
      onOpenChange={(open) => {
        menuOpen.current = open;
      }}
    >
      <ContextMenu.Trigger render={button} onKeyDown={openContextMenuFromKeyboard} />
      <ContextMenu.Portal>
        <ContextMenu.Positioner className={contextMenuStyles.positioner}>
          <ContextMenu.Popup className={contextMenuStyles.popup}>
            <ContextMenu.Item
              className={contextMenuStyles.item}
              disabled={!hasFeeds || !unread.data}
              onClick={handleMarkAllRead}
            >
              {t("mark_all_as_read")}
            </ContextMenu.Item>
            <ContextMenu.Separator className={contextMenuStyles.separator} />
            <ContextMenu.Item
              className={contextMenuStyles.item}
              onClick={() => openSettings("labels", tag.account_id, tag.id)}
            >
              {t("feed_tags.manage_subscriptions_menu")}
            </ContextMenu.Item>
            <ContextMenu.Item className={contextMenuStyles.item} onClick={() => onOpenDialog("rename")}>
              {t("feed_tags.rename_menu")}
            </ContextMenu.Item>
            <ContextMenu.Separator className={contextMenuStyles.separator} />
            <ContextMenu.Item className={contextMenuStyles.destructiveItem} onClick={() => onOpenDialog("delete")}>
              {t("delete_ellipsis")}
            </ContextMenu.Item>
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
