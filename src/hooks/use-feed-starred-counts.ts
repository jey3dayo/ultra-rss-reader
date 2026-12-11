import { Result } from "@praha/byethrow";
import { useQuery } from "@tanstack/react-query";
import { listFeedStarredCounts } from "@/api/tauri-commands";
import { normalizeQueryAccountId, queryKeys } from "@/lib/query/query-invalidation";
import { requireEnabledQueryValue } from "@/lib/require-enabled-query-value";

export function useFeedStarredCounts(accountId: string | null) {
  const normalizedAccountId = normalizeQueryAccountId(accountId);
  return useQuery({
    queryKey: queryKeys.accountStarredCount.byFeed(normalizedAccountId),
    queryFn: () =>
      listFeedStarredCounts(requireEnabledQueryValue(normalizedAccountId, "accountId")).then(Result.unwrap()),
    enabled: normalizedAccountId !== null,
  });
}
