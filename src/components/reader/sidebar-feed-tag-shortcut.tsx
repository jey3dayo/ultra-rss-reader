import { hashKey, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { SingleFeedTagEditor } from "@/components/subscriptions-index/single-feed-tag-editor";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import {
  getReaderFocusBooleanSelector,
  SIDEBAR_FALLBACK_TARGET_ATTRIBUTE,
  SIDEBAR_ROW_LEAVING_ATTRIBUTE,
} from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";

export type FeedTagShortcutTarget = { feed: FeedDto; trigger: HTMLElement; sidebar: HTMLElement | null };

function returnFocus({ trigger, sidebar }: FeedTagShortcutTarget, canReturnToTrigger: boolean) {
  if (
    canReturnToTrigger &&
    trigger.isConnected &&
    !trigger.hasAttribute(SIDEBAR_ROW_LEAVING_ATTRIBUTE) &&
    !trigger.matches(":disabled")
  )
    return trigger;
  return sidebar?.isConnected
    ? sidebar.querySelector<HTMLElement>(getReaderFocusBooleanSelector(SIDEBAR_FALLBACK_TARGET_ATTRIBUTE))
    : null;
}

function isSidebarScopeActive(state: UiStoreState, accountId: string) {
  return state.selectedAccountId === accountId && !state.subscriptionsWorkspace;
}

function containsFeed(feeds: FeedDto[], accountId: string, feedId: string) {
  return feeds.some(({ id, account_id }) => id === feedId && account_id === accountId);
}

export function SidebarFeedTagShortcut({ target, close }: { target: FeedTagShortcutTarget; close: () => void }) {
  const { feed } = target;
  const { account_id: accountId, id: feedId } = feed;
  const queryClient = useQueryClient();
  const query = useFeedTags(accountId);
  const scopeActive = useRef(true);

  useEffect(() => {
    const feedKey = queryKeys.feeds.byAccount(accountId);
    const feedHash = hashKey(feedKey);
    function invalidateScope() {
      scopeActive.current = false;
      close();
    }
    function checkScope(state: UiStoreState) {
      if (!isSidebarScopeActive(state, accountId)) invalidateScope();
    }
    function checkTarget() {
      const feeds = queryClient.getQueryData<FeedDto[]>(feedKey);
      if (feeds && !containsFeed(feeds, accountId, feedId)) invalidateScope();
    }
    const unsubscribeScope = useUiStore.subscribe(checkScope);
    const unsubscribeFeeds = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.query.queryHash === feedHash) checkTarget();
    });
    checkScope(useUiStore.getState());
    checkTarget();
    return () => {
      unsubscribeScope();
      unsubscribeFeeds();
    };
  }, [accountId, close, feedId, queryClient]);

  return (
    <SingleFeedTagEditor
      feed={feed}
      query={query}
      isTargetActive={() => {
        const feeds = queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount(accountId));
        return (
          scopeActive.current &&
          isSidebarScopeActive(useUiStore.getState(), accountId) &&
          !!feeds &&
          containsFeed(feeds, accountId, feedId)
        );
      }}
      close={close}
      getReturnFocus={() => returnFocus(target, scopeActive.current)}
    />
  );
}
