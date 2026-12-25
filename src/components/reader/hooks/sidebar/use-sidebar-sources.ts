import { useMemo } from "react";
import { useSidebarAccountStatusLabels } from "@/components/reader/hooks/sidebar/use-sidebar-account-status-labels";
import { useAccounts } from "@/hooks/use-accounts";
import { useAccountStarredCount } from "@/hooks/use-articles";
import { useFeedStarredCounts } from "@/hooks/use-feed-starred-counts";
import { useFeeds } from "@/hooks/use-feeds";
import { useFolders } from "@/hooks/use-folders";
import { adoptSnapshotByKey, useScreenSnapshot } from "@/hooks/use-screen-snapshot";
import { useTagArticleCounts, useTags } from "@/hooks/use-tags";
import { resolveReaderAccounts } from "@/lib/account/account-selection";
import { buildStarredCountByFeedId, sumUnreadCounts } from "@/lib/sidebar/sidebar";
import type { SidebarSourcesParams, SidebarSourcesResult } from "../../sidebar-sources.types";

export function useSidebarSources({ selectedAccountId }: SidebarSourcesParams): SidebarSourcesResult {
  const accountQuery = useAccounts();
  const { accounts: confirmedAccounts, isFirstRun } = resolveReaderAccounts(accountQuery);
  const accounts = accountQuery.data;
  const { data: feeds } = useFeeds(selectedAccountId);
  const { data: folders } = useFolders(selectedAccountId);
  const { data: tags } = useTags();
  const {
    data: tagArticleCounts,
    isError: isTagArticleCountsError,
    isFetching: isTagArticleCountsFetching,
  } = useTagArticleCounts(selectedAccountId);
  const { data: feedStarredCounts } = useFeedStarredCounts(selectedAccountId);
  const { data: accountStarredCount } = useAccountStarredCount(selectedAccountId);

  const accountStatusLabels = useSidebarAccountStatusLabels(accounts);
  const selectedAccount = useMemo(
    () => accounts?.find((account) => account.id === selectedAccountId),
    [accounts, selectedAccountId],
  );
  const latestStarredCountByFeedId = useMemo(() => buildStarredCountByFeedId(feedStarredCounts), [feedStarredCounts]);
  const sidebarSnapshotCandidate = useMemo(
    () =>
      selectedAccountId !== null && feeds !== undefined && folders !== undefined
        ? {
            accountId: selectedAccountId,
            selectedAccount,
            feeds,
            folders,
            starredCountByFeedId: latestStarredCountByFeedId,
          }
        : null,
    [feeds, folders, latestStarredCountByFeedId, selectedAccount, selectedAccountId],
  );
  const { snapshot: sidebarSnapshot } = useScreenSnapshot(sidebarSnapshotCandidate, sidebarSnapshotCandidate !== null);
  const adoptedSnapshot = adoptSnapshotByKey(sidebarSnapshot, "accountId", selectedAccountId);
  const isFeedTreeLoading = selectedAccountId !== null && (feeds === undefined || folders === undefined);
  const showFeedTreeSkeleton = isFeedTreeLoading && adoptedSnapshot === null;
  // Memoised rather than a bare `?? []`; see use-sidebar-feed-section-controller.ts.
  const feedList = useMemo(() => adoptedSnapshot?.feeds ?? feeds ?? [], [adoptedSnapshot?.feeds, feeds]);
  const folderList = useMemo(() => adoptedSnapshot?.folders ?? folders ?? [], [adoptedSnapshot?.folders, folders]);
  const starredCountByFeedId = adoptedSnapshot?.starredCountByFeedId ?? latestStarredCountByFeedId;
  const sidebarCountsSnapshotCandidate = useMemo(
    () =>
      selectedAccountId !== null && tagArticleCounts !== undefined && accountStarredCount !== undefined
        ? {
            accountId: selectedAccountId,
            tagArticleCounts,
            starredCount: accountStarredCount,
          }
        : null,
    [accountStarredCount, selectedAccountId, tagArticleCounts],
  );
  const { snapshot: sidebarCountsSnapshot } = useScreenSnapshot(
    sidebarCountsSnapshotCandidate,
    sidebarCountsSnapshotCandidate !== null,
  );
  const adoptedCountsSnapshot = adoptSnapshotByKey(sidebarCountsSnapshot, "accountId", selectedAccountId);
  const resolvedTagArticleCounts = adoptedCountsSnapshot?.tagArticleCounts ?? tagArticleCounts;
  const starredCount = adoptedCountsSnapshot?.starredCount ?? accountStarredCount ?? 0;
  const totalUnread = useMemo(() => sumUnreadCounts(feedList), [feedList]);

  return {
    accounts,
    isFirstRun,
    confirmedAccounts,
    accountStatusLabels,
    selectedAccount: adoptedSnapshot?.selectedAccount ?? selectedAccount,
    feeds: adoptedSnapshot?.feeds ?? feeds,
    folders: adoptedSnapshot?.folders ?? folders,
    isFeedTreeLoading,
    showFeedTreeSkeleton,
    tags,
    tagArticleCounts: resolvedTagArticleCounts,
    isTagArticleCountsError,
    isTagArticleCountsFetching,
    starredCountByFeedId,
    feedList,
    folderList,
    totalUnread,
    starredCount,
  };
}
