import { type RefObject, useCallback, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { useOldUnreadReadAction } from "@/components/reader/hooks/feed-actions/use-old-unread-read-action";
import { useMarkFeedRead } from "@/hooks/use-articles";
import { useConfirmMarkAllRead } from "@/hooks/use-confirm-mark-all-read";
import { useDeleteFeed } from "@/hooks/use-delete-feed";
import { useMarkSameSiteFeedsRead } from "@/hooks/use-mark-same-site-feeds-read";
import type { SameSiteFeedStats } from "@/hooks/use-same-site-feed-index";
import { closeBrowserWebviewBeforeReaderMode } from "@/lib/browser/close-browser-webview-before-reader-mode";
import { normalizeSiteHost, resolveSiteHostLabel } from "@/lib/feed/feed";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import { resolvePreferenceValue } from "@/schemas/preference-values";
import { usePreferencesStore } from "@/stores/preferences-store";
import { useUiStore } from "@/stores/ui-store";
import { CONTEXT_MENU_ACTION_IDS, createMenuActionHandler } from "./context-menu-action-policy";
import { openFeedSiteInBrowser } from "./feed-context-menu-actions";
import { FeedContextMenuView } from "./feed-context-menu-view";
import { FeedEditDialog } from "./feed-edit-dialog";
import { buildFeedMarkAllReadConfirmation } from "./feed-mark-all-read";
import { type FeedTagShortcutTarget, SidebarFeedTagShortcut } from "./sidebar-feed-tag-shortcut";
import { UnsubscribeDialog } from "./unsubscribe-feed-dialog";

type FeedContextMenuContentProps = {
  feed: FeedDto;
  tagShortcutTrigger?: RefObject<HTMLElement | null>;
  allFeeds: FeedDto[] | undefined;
  sameSiteFeedIndex: ReadonlyMap<string, SameSiteFeedStats>;
};

type FeedContextMenuState = {
  showFeedEditDialog: boolean;
  showUnsubscribeDialog: boolean;
};

type FeedContextMenuAction =
  { type: "set-rename-dialog"; value: boolean } | { type: "set-unsubscribe-dialog"; value: boolean };

const initialFeedContextMenuState: FeedContextMenuState = {
  showFeedEditDialog: false,
  showUnsubscribeDialog: false,
};

function feedContextMenuReducer(state: FeedContextMenuState, action: FeedContextMenuAction): FeedContextMenuState {
  switch (action.type) {
    case "set-rename-dialog":
      return { ...state, showFeedEditDialog: action.value };
    case "set-unsubscribe-dialog":
      return { ...state, showUnsubscribeDialog: action.value };
    default:
      return state;
  }
}

export function FeedContextMenuContent({
  feed,
  tagShortcutTrigger,
  allFeeds,
  sameSiteFeedIndex,
}: FeedContextMenuContentProps) {
  const { t } = useTranslation("reader");
  const { t: tc } = useTranslation("common");
  const [state, dispatch] = useReducer(feedContextMenuReducer, initialFeedContextMenuState);
  const { showFeedEditDialog, showUnsubscribeDialog } = state;
  const [tagTarget, setTagTarget] = useState<FeedTagShortcutTarget | null>(null);
  const closeTagEditor = useCallback(() => setTagTarget(null), []);
  const bulkDisabled = useUiStore((s) => hasFeedTagFilter(s.selection));
  const confirmMarkAllRead = useConfirmMarkAllRead();
  const markFeedRead = useMarkFeedRead();
  const markOldUnreadRead = useOldUnreadReadAction("feed", feed.id);
  const deleteFeedMutation = useDeleteFeed();
  const showToast = useUiStore((s) => s.showToast);
  const showConfirm = useUiStore((s) => s.showConfirm);
  const askBeforeMarkAll = usePreferencesStore((s) => resolvePreferenceValue(s.prefs, "ask_before_mark_all"));
  const browserUrl = useUiStore((s) => s.browserUrl);
  const closeBrowser = useUiStore((s) => s.closeBrowser);
  const setBrowserCloseInFlight = useUiStore((s) => s.setBrowserCloseInFlight);
  const unsubscribePendingRef = useRef(false);
  const [unsubscribePending, setUnsubscribePending] = useState(false);

  const markSameSiteFeedsRead = useMarkSameSiteFeedsRead();
  const siteHost = resolveSiteHostLabel(feed.site_url, feed.url);
  const sameSiteStats = siteHost ? sameSiteFeedIndex.get(normalizeSiteHost(siteHost)) : undefined;
  const sameSiteFeedsCount = sameSiteStats?.feedIds.length ?? 0;
  const sameSiteUnreadCount = sameSiteStats?.unreadCount ?? 0;

  const handleOpenSite = useCallback(async () => {
    const url = feed.site_url || feed.url;
    if (url) {
      const bg = resolvePreferenceValue(usePreferencesStore.getState().prefs, "open_links_background") === "true";
      await openFeedSiteInBrowser(url, bg);
    }
  }, [feed.site_url, feed.url]);

  const handleOpenInSubscriptions = useCallback(() => {
    useUiStore.getState().openSubscriptionsIndex(undefined, {
      accountId: feed.account_id,
      summaryFilter: "all",
      feedId: feed.id,
    });
  }, [feed.account_id, feed.id]);

  const handleMarkAllRead = useCallback(() => {
    confirmMarkAllRead(
      buildFeedMarkAllReadConfirmation({
        feedId: feed.id,
        unreadCount: feed.unread_count,
        onConfirmRead: (feedId) => markFeedRead.mutate(feedId),
      }),
    );
  }, [confirmMarkAllRead, feed.id, feed.unread_count, markFeedRead]);

  const handleMarkSameSiteFeedsRead = useCallback(() => {
    const owner = useUiStore.getState().selection;
    if (hasFeedTagFilter(owner) || !allFeeds || sameSiteFeedsCount === 0) {
      return;
    }

    const executeMarkRead = async () => {
      if (owner !== useUiStore.getState().selection) return;
      const result = await markSameSiteFeedsRead({ targetFeed: feed, allAccountFeeds: allFeeds });
      const succeededCount = result.succeededFeedIds.length;
      const failedCount = result.failedFeedIds.length;

      if (succeededCount > 0) {
        showToast(t("marked_same_site_feeds_read", { count: succeededCount }));
      }

      if (failedCount > 0) {
        showToast({ message: t("failed_to_mark_same_site_feeds_read", { count: failedCount }), severity: "error" });
      }
    };

    if (askBeforeMarkAll !== "true") {
      void executeMarkRead();
      return;
    }

    const confirmMessage = t("confirm_mark_same_site_feeds_read", { count: sameSiteFeedsCount, host: siteHost });
    const executeWithBrowserClose = () => {
      if (browserUrl) {
        setBrowserCloseInFlight(true);
        void closeBrowserWebviewBeforeReaderMode().finally(() => {
          if (owner !== useUiStore.getState().selection) {
            setBrowserCloseInFlight(false);
            return;
          }
          closeBrowser();
          showConfirm(confirmMessage, executeMarkRead, {
            actionLabel: tc("mark_as_read_action"),
            actionAccessibleLabel: t("mark_read_count_accessible_label", { count: sameSiteUnreadCount }),
            variant: "warning",
          });
        });
      } else {
        showConfirm(confirmMessage, executeMarkRead, {
          actionLabel: tc("mark_as_read_action"),
          actionAccessibleLabel: t("mark_read_count_accessible_label", { count: sameSiteUnreadCount }),
          variant: "warning",
        });
      }
    };

    executeWithBrowserClose();
  }, [
    allFeeds,
    askBeforeMarkAll,
    browserUrl,
    closeBrowser,
    feed,
    markSameSiteFeedsRead,
    sameSiteFeedsCount,
    sameSiteUnreadCount,
    setBrowserCloseInFlight,
    showConfirm,
    showToast,
    siteHost,
    t,
    tc,
  ]);

  const handleOpenUnsubscribeDialog = useCallback(() => {
    dispatch({ type: "set-unsubscribe-dialog", value: true });
  }, []);

  const handleOpenFeedEditDialog = useCallback(() => {
    dispatch({ type: "set-rename-dialog", value: true });
  }, []);

  function openTagEditor() {
    const trigger = tagShortcutTrigger?.current;
    const current = useUiStore.getState();
    if (!trigger?.isConnected || current.selectedAccountId !== feed.account_id || current.subscriptionsWorkspace)
      return;
    setTagTarget({ feed, trigger });
  }

  const handleConfirmUnsubscribe = async () => {
    if (unsubscribePendingRef.current) {
      return;
    }

    unsubscribePendingRef.current = true;
    setUnsubscribePending(true);
    try {
      await deleteFeedMutation.mutateAsync({
        feedId: feed.id,
        accountId: feed.account_id,
        title: feed.title,
        onSuccess: () => dispatch({ type: "set-unsubscribe-dialog", value: false }),
      });
    } catch {
      return;
    } finally {
      unsubscribePendingRef.current = false;
      setUnsubscribePending(false);
    }
  };

  return (
    <>
      <FeedContextMenuView
        openSiteLabel={t("open_site", { host: siteHost })}
        openInSubscriptionsLabel={t("open_in_subscriptions_index")}
        bulkDisabled={bulkDisabled}
        markAllReadLabel={t("mark_all_as_read")}
        markOldUnreadReadLabel={t("mark_old_unread_read")}
        oldUnreadDayLabel={(days) => t("old_unread_older_than_days", { count: days })}
        markSameSiteFeedsReadLabel={
          sameSiteFeedsCount > 1 ? t("mark_same_site_feeds_read", { host: siteHost }) : undefined
        }
        hasSameSiteUnread={sameSiteUnreadCount > 0}
        unsubscribeLabel={t("unsubscribe_ellipsis")}
        editLabel={t("edit_ellipsis")}
        editTagsLabel={tagShortcutTrigger ? t("feed_tags.edit_menu") : undefined}
        onEditTags={
          tagShortcutTrigger
            ? createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.feedEditTags, openTagEditor, { showToast })
            : undefined
        }
        hasUnreadArticles={feed.unread_count > 0}
        onOpenSite={createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.feedOpenSite, handleOpenSite, { showToast })}
        onOpenInSubscriptions={createMenuActionHandler(
          CONTEXT_MENU_ACTION_IDS.feedOpenInSubscriptionsIndex,
          handleOpenInSubscriptions,
          { showToast },
        )}
        onMarkAllRead={handleMarkAllRead}
        onMarkOldUnreadRead={(days) => {
          createMenuActionHandler(
            CONTEXT_MENU_ACTION_IDS.feedMarkOldUnreadReadDays,
            async () => {
              await markOldUnreadRead(days);
            },
            {
              showToast,
            },
          )();
        }}
        onMarkSameSiteFeedsRead={
          sameSiteFeedsCount > 1 && sameSiteUnreadCount > 0
            ? createMenuActionHandler(CONTEXT_MENU_ACTION_IDS.feedMarkSameSiteFeedsRead, handleMarkSameSiteFeedsRead, {
                showToast,
              })
            : undefined
        }
        onUnsubscribe={handleOpenUnsubscribeDialog}
        onEdit={handleOpenFeedEditDialog}
      />

      {tagTarget ? <SidebarFeedTagShortcut target={tagTarget} close={closeTagEditor} /> : null}
      <FeedEditDialog
        feed={feed}
        open={showFeedEditDialog}
        onOpenChange={(value) => dispatch({ type: "set-rename-dialog", value })}
      />
      <UnsubscribeDialog
        feed={feed}
        open={showUnsubscribeDialog}
        pending={unsubscribePending || deleteFeedMutation.isPending}
        onOpenChange={(value) => dispatch({ type: "set-unsubscribe-dialog", value })}
        onConfirm={handleConfirmUnsubscribe}
      />
    </>
  );
}
