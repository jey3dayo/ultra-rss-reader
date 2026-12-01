import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import type { AccountDto, FeedDto } from "@/api/tauri-commands";
import { localFeedSyncStatusesQueryOptions } from "@/hooks/use-local-feed-sync-statuses";
import { getLocalFeedFetchErrorsByFeedId } from "@/lib/subscriptions/local-feed-fetch-errors";
import { useUiStore } from "@/stores/ui-store";

type SidebarFetchErrorEntryParams = {
  selectedAccountId: string | null;
  accounts: readonly AccountDto[] | undefined;
  feeds: readonly FeedDto[] | undefined;
  openSubscriptionsIndex: () => void;
};

// While a local feed is failing, the subscriptions entry opens straight onto the 取得エラー filter.
export function useSidebarFetchErrorEntry({
  selectedAccountId,
  accounts,
  feeds,
  openSubscriptionsIndex,
}: SidebarFetchErrorEntryParams) {
  const account = accounts?.find((candidate) => candidate.id === selectedAccountId);
  const isLocalAccount = account?.kind.toLowerCase() === "local";
  const { data: statuses } = useQuery(localFeedSyncStatusesQueryOptions(selectedAccountId, isLocalAccount));
  const hasFetchErrors =
    isLocalAccount &&
    feeds !== undefined &&
    statuses !== undefined &&
    getLocalFeedFetchErrorsByFeedId(feeds, statuses).size > 0;

  const openSubscriptionsIndexEntry = useCallback(() => {
    if (hasFetchErrors && selectedAccountId) {
      useUiStore
        .getState()
        .openSubscriptionsIndex(undefined, { accountId: selectedAccountId, summaryFilter: "fetch_errors" });
      return;
    }
    openSubscriptionsIndex();
  }, [hasFetchErrors, openSubscriptionsIndex, selectedAccountId]);

  return { hasFetchErrors, openSubscriptionsIndex: openSubscriptionsIndexEntry };
}
