import { Result } from "@praha/byethrow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type FeedSiteDomainApprovalDto,
  getFeedSiteDomainApproval,
  setFeedSiteDomainApproval,
} from "@/api/tauri-commands";
import { shouldRetryReadQuery } from "@/lib/query/query-client";
import { queryKeys } from "@/lib/query/query-invalidation";

export type SetFeedSiteDomainApprovalVariables = {
  feedId: string;
  approved: boolean;
  candidateDomain: string | null;
};

export function useFeedSiteDomainApproval(feedId: string, enabled = true) {
  return useQuery<FeedSiteDomainApprovalDto, { message: string }>({
    queryKey: queryKeys.feedSiteDomainApproval.byFeed(feedId),
    enabled: enabled && feedId.trim().length > 0,
    queryFn: async () => Result.unwrap(await getFeedSiteDomainApproval(feedId)),
    retry: shouldRetryReadQuery,
  });
}

export function useSetFeedSiteDomainApproval() {
  const queryClient = useQueryClient();
  return useMutation<FeedSiteDomainApprovalDto, { message: string }, SetFeedSiteDomainApprovalVariables>({
    mutationFn: async ({ feedId, approved, candidateDomain }) =>
      Result.unwrap(await setFeedSiteDomainApproval(feedId, approved, candidateDomain)),
    onSuccess: async (data) => {
      const queryKey = queryKeys.feedSiteDomainApproval.byFeed(data.feed_id);
      // An in-flight refetch from an earlier failure would overwrite this confirmed state.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, data);
    },
    onError: (_error, { feedId }) => {
      // A rejected approval means the displayed candidate is stale; refetch the current state.
      void queryClient
        .invalidateQueries({ queryKey: queryKeys.feedSiteDomainApproval.byFeed(feedId) })
        .catch((error: unknown) => {
          console.error("Failed to refresh feed site domain approval:", error);
        });
    },
  });
}
