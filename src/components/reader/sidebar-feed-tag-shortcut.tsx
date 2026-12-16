import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { SingleFeedTagEditor } from "@/components/subscriptions-index/single-feed-tag-editor";
import { useFeedTags } from "@/hooks/use-feed-tags";
import { queryKeys } from "@/lib/query/query-invalidation";
import {
  getReaderFocusBooleanSelector,
  SIDEBAR_FALLBACK_TARGET_ATTRIBUTE,
  SIDEBAR_ROW_LEAVING_ATTRIBUTE,
  SIDEBAR_SELECTED_TARGET_ATTRIBUTE,
} from "@/lib/reader-focus";
import { useUiStore } from "@/stores/ui-store";
import type { UiStoreState } from "@/stores/ui-store.types";

export type FeedTagShortcutTarget = { feed: FeedDto; trigger: HTMLElement };

function returnFocus({ trigger }: FeedTagShortcutTarget) {
  if (trigger.isConnected && !trigger.hasAttribute(SIDEBAR_ROW_LEAVING_ATTRIBUTE) && !trigger.matches(":disabled"))
    return trigger;
  const owner = trigger.ownerDocument;
  return (
    owner.querySelector<HTMLElement>(getReaderFocusBooleanSelector(SIDEBAR_SELECTED_TARGET_ATTRIBUTE)) ??
    owner.querySelector<HTMLElement>(getReaderFocusBooleanSelector(SIDEBAR_FALLBACK_TARGET_ATTRIBUTE))
  );
}

export function SidebarFeedTagShortcut({ target, close }: { target: FeedTagShortcutTarget; close: () => void }) {
  const { feed } = target;
  const accountId = feed.account_id;
  const queryClient = useQueryClient();
  const query = useFeedTags(accountId);

  useEffect(() => {
    function closeOutsideScope(state: UiStoreState) {
      if (state.selectedAccountId !== accountId || state.subscriptionsWorkspace) close();
    }
    const unsubscribe = useUiStore.subscribe(closeOutsideScope);
    closeOutsideScope(useUiStore.getState());
    return unsubscribe;
  }, [accountId, close]);

  return (
    <SingleFeedTagEditor
      feed={feed}
      query={query}
      isTargetActive={() => {
        const current = useUiStore.getState();
        const feeds = queryClient.getQueryData<FeedDto[]>(queryKeys.feeds.byAccount(accountId));
        return (
          current.selectedAccountId === accountId &&
          !current.subscriptionsWorkspace &&
          !!feeds?.some(({ id, account_id }) => id === feed.id && account_id === accountId)
        );
      }}
      close={close}
      getReturnFocus={() => returnFocus(target)}
    />
  );
}
