import { hashKey, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { SingleFeedTagEditor } from "@/components/subscriptions-index/single-feed-tag-editor";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { isPaneVisible, resolveLayout, resolveVisiblePane } from "@/hooks/use-layout";
import { HIDDEN_PANE_PREVIOUS_TAB_INDEX_ATTRIBUTE } from "@/lib/dom/hidden-pane-focus";
import { queryKeys } from "@/lib/query/query-invalidation";
import {
  getReaderFocusBooleanSelector,
  isReaderFocusTargetDisabled,
  SIDEBAR_FALLBACK_TARGET_ATTRIBUTE,
  SIDEBAR_ROW_LEAVING_ATTRIBUTE,
  SIDEBAR_SELECTED_TARGET_ATTRIBUTE,
} from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";

export type FeedTagShortcutTarget = {
  feed: FeedDto;
  trigger: HTMLElement;
  sidebar: HTMLElement | null;
  fallbackContainer?: HTMLElement | null;
};

function canRestoreFocus(target: HTMLElement) {
  return (
    target.isConnected &&
    !target.hasAttribute(SIDEBAR_ROW_LEAVING_ATTRIBUTE) &&
    !target.hasAttribute(HIDDEN_PANE_PREVIOUS_TAB_INDEX_ATTRIBUTE) &&
    !isReaderFocusTargetDisabled(target) &&
    !target.matches(":disabled") &&
    !target.closest('[hidden],[data-state="closed"][inert]')
  );
}

function isSidebarPaneVisible(state: UiStoreState) {
  const { layoutMode, focusedPane, contentMode, sidebarOpen, selectedAccountId, subscriptionsWorkspace } = state;
  if (subscriptionsWorkspace) return false;
  if (layoutMode === "wide")
    return sidebarOpen && resolveLayout(layoutMode, focusedPane, contentMode).includes("sidebar");
  return isPaneVisible(layoutMode, resolveVisiblePane(layoutMode, focusedPane, selectedAccountId), "sidebar");
}

function findSidebarFallbackFocus(sidebar: HTMLElement | null, state: UiStoreState, sameScope: boolean) {
  if (!sidebar?.isConnected || !isSidebarPaneVisible(state)) return false;
  const selected = sameScope
    ? Array.from(
        sidebar.querySelectorAll<HTMLElement>(getReaderFocusBooleanSelector(SIDEBAR_SELECTED_TARGET_ATTRIBUTE)),
      ).find(canRestoreFocus)
    : undefined;
  const fallback = sidebar.querySelector<HTMLElement>(getReaderFocusBooleanSelector(SIDEBAR_FALLBACK_TARGET_ATTRIBUTE));
  return selected ?? (fallback && canRestoreFocus(fallback) ? fallback : false);
}

function findContainerFocus(container: HTMLElement, trigger: HTMLElement) {
  const remaining = Array.from(container.querySelectorAll<HTMLElement>("button, a[href]")).find(
    (element) => element !== trigger && canRestoreFocus(element),
  );
  if (remaining) return remaining;
  return canRestoreFocus(container) ? container : false;
}

function findLocalFocus(
  trigger: HTMLElement,
  fallbackContainer: HTMLElement | null | undefined,
  canReturnToTrigger: boolean,
) {
  if (canReturnToTrigger && canRestoreFocus(trigger)) return trigger;
  if (!fallbackContainer?.isConnected) return false;
  return findContainerFocus(fallbackContainer, trigger);
}

function returnFocusWithoutSidebar(
  { trigger, fallbackContainer }: FeedTagShortcutTarget,
  state: UiStoreState,
  sameScope: boolean,
  canReturnToTrigger: boolean,
) {
  if (sameScope) {
    const localFocus = findLocalFocus(trigger, fallbackContainer, canReturnToTrigger);
    if (localFocus) return localFocus;
  }
  const documentSidebar = (fallbackContainer?.ownerDocument ?? trigger.ownerDocument).querySelector<HTMLElement>(
    '[data-sidebar-pane="true"]',
  );
  return findSidebarFallbackFocus(documentSidebar, state, sameScope);
}

function canReturnToSidebarTrigger(
  sidebar: HTMLElement,
  trigger: HTMLElement,
  sameScope: boolean,
  canReturnToTrigger: boolean,
) {
  return sameScope && canReturnToTrigger && sidebar.contains(trigger) && canRestoreFocus(trigger);
}

function returnFocus(target: FeedTagShortcutTarget, canReturnToTrigger: boolean) {
  const { feed, trigger, sidebar } = target;
  const state = useUiStore.getState();
  const sameScope = isSidebarScopeActive(state, feed.account_id);
  if (!sidebar) return returnFocusWithoutSidebar(target, state, sameScope, canReturnToTrigger);
  if (!sidebar.isConnected || !isSidebarPaneVisible(state)) return false;
  if (canReturnToSidebarTrigger(sidebar, trigger, sameScope, canReturnToTrigger)) return trigger;
  return findSidebarFallbackFocus(sidebar, state, sameScope);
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
