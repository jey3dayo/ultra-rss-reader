import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { FeedDto } from "@/api/tauri-commands";
import { markFeedRead } from "@/api/tauri-commands";
import { shouldRetainBulkMarkedRead } from "@/lib/articles/article-read-projection";
import { extractNormalizedSiteHost } from "@/lib/feed/feed";
import { invalidateArticleMutationQueries } from "@/lib/query/query-invalidation";
import { hasFeedTagFilter } from "@/lib/reader/reader-query";
import { useUiStore } from "@/stores/ui-store";
import { patchCachedArticlesMarkedRead } from "./article-cache-projection";

type MarkSameSiteFeedsReadParams = {
  targetFeed: FeedDto;
  allAccountFeeds: FeedDto[];
};

type MarkSameSiteFeedsReadResult = {
  succeededFeedIds: string[];
  failedFeedIds: string[];
  markedArticleIds: string[];
};

/**
 * Get all feeds that share the same site as the target feed.
 *
 * Site matching:
 * - Use the feed's site_url host if available, otherwise fall back to the feed URL host
 * - Normalize by lowercasing and stripping leading "www."
 * - Only feeds with a determinable host are matched; feeds with no valid host only match themselves
 * - Only matches feeds within the same account
 */
function getSameSiteFeeds(targetFeed: FeedDto, allAccountFeeds: FeedDto[]): FeedDto[] {
  const targetHost = extractNormalizedSiteHost(targetFeed.site_url, targetFeed.url);

  return allAccountFeeds.filter((feed) => {
    if (feed.account_id !== targetFeed.account_id) {
      return false;
    }

    const feedHost = extractNormalizedSiteHost(feed.site_url, feed.url);
    if (!feedHost || !targetHost) {
      return feed.id === targetFeed.id;
    }

    return feedHost === targetHost;
  });
}

/**
 * Mark all articles as read in every feed that shares the same site as the target feed.
 *
 * Follows the same retention policy as bulk mark-read: articles stay visible in unread view
 * until navigation.
 */
export function useMarkSameSiteFeedsRead() {
  const queryClient = useQueryClient();

  return useCallback(
    async ({ targetFeed, allAccountFeeds }: MarkSameSiteFeedsReadParams): Promise<MarkSameSiteFeedsReadResult> => {
      const owner = useUiStore.getState().selection;
      const matchingFeeds = getSameSiteFeeds(targetFeed, allAccountFeeds);

      const succeededFeedIds: string[] = [];
      const failedFeedIds: string[] = [];
      const allMarkedArticleIds: string[] = [];

      for (const feed of matchingFeeds) {
        if (owner !== useUiStore.getState().selection || hasFeedTagFilter(owner)) break;
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- accepted risk (owner-checked sequential mark-read loop), .claude/rules/react-doctor-triage.md#async-await-in-loop-findings
        const result = await markFeedRead(feed.id);
        if (Result.isSuccess(result)) {
          const feedMarkedArticleIds = Result.unwrap(result);
          allMarkedArticleIds.push(...feedMarkedArticleIds);
          succeededFeedIds.push(feed.id);
        } else {
          failedFeedIds.push(feed.id);
        }
      }

      const { viewMode, retainArticles } = useUiStore.getState();
      if (owner === useUiStore.getState().selection && shouldRetainBulkMarkedRead(viewMode)) {
        retainArticles(allMarkedArticleIds);
      }

      patchCachedArticlesMarkedRead(queryClient, new Set(allMarkedArticleIds));
      invalidateArticleMutationQueries(queryClient, "article-read");

      return {
        succeededFeedIds,
        failedFeedIds,
        markedArticleIds: allMarkedArticleIds,
      };
    },
    [queryClient],
  );
}
