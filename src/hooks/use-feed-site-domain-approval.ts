import { Result } from "@praha/byethrow";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type FeedSiteDomainApprovalDto,
  getFeedSiteDomainApproval,
  setFeedSiteDomainApproval,
} from "@/api/tauri-commands";
import { shouldRetryReadQuery } from "@/lib/query/query-client";
import { queryKeys } from "@/lib/query/query-invalidation";

export function useFeedSiteDomainApproval(feedId: string, enabled = true) {
  return useQuery<FeedSiteDomainApprovalDto, { message: string }>({
    queryKey: queryKeys.feeds.siteDomainApproval(feedId),
    enabled: enabled && feedId.trim().length > 0,
    queryFn: async () => Result.unwrap(await getFeedSiteDomainApproval(feedId)),
    retry: shouldRetryReadQuery,
  });
}

export function useSetFeedSiteDomainApproval() {
  const queryClient = useQueryClient();
  return useMutation<FeedSiteDomainApprovalDto, { message: string }, { feedId: string; approved: boolean }>({
    mutationFn: async ({ feedId, approved }) => Result.unwrap(await setFeedSiteDomainApproval(feedId, approved)),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.feeds.siteDomainApproval(data.feed_id), data);
    },
  });
}
