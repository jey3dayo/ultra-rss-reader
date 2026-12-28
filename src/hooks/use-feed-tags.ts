import { Result } from "@praha/byethrow";
import { type QueryClient, type QueryKey, skipToken, useQuery } from "@tanstack/react-query";
import {
  addFeedTagLinks,
  countFeedTaggedUnreadArticles,
  createFeedTag,
  deleteFeedTag,
  type FeedTagDto,
  type FeedTaggedArticleScope,
  listFeedTags,
  removeFeedTagLinks,
  renameFeedTag,
  reorderFeedTags,
} from "@/api/tauri-commands";
import { createMutation } from "@/hooks/create-mutation";
import { createQuery } from "@/hooks/create-query";
import { saveFeedTagColor } from "@/hooks/use-feed-tag-colors";
import { feedTagEdited } from "@/hooks/use-feed-tag-sync";
import { useTagOrderReorder } from "@/hooks/use-tag-order-reorder";
import { queryKeys } from "@/lib/query/query-invalidation";

export const useFeedTags = createQuery(queryKeys.feedTags.root, (accountId) => listFeedTags(accountId));

export function useReorderFeedTags(accountId: string) {
  return useTagOrderReorder<FeedTagDto>({
    queryKey: queryKeys.feedTags.byAccount(accountId),
    reorder: async (orderedIds) => Result.unwrap(await reorderFeedTags(accountId, orderedIds)),
  });
}

export function useFeedTaggedUnreadCount(scope: FeedTaggedArticleScope | undefined, enabled = true) {
  return useQuery({
    queryKey: scope ? queryKeys.feedTagged.unread(scope) : queryKeys.feedTagged.root,
    enabled,
    queryFn: scope ? () => countFeedTaggedUnreadArticles({ scope }).then(Result.unwrap()) : skipToken,
  });
}

type FeedTagChange = { accountId: string } & (
  | { kind: "create"; name: string }
  | { kind: "rename"; tagId: string; name: string }
  | { kind: "delete"; tagId: string }
  | { kind: "add" | "remove"; tagIds: readonly string[]; feedIds: readonly string[] }
);

async function refresh(client: QueryClient, queryKey: QueryKey) {
  await client.cancelQueries({ queryKey });
  await client.invalidateQueries({ queryKey });
}

export const useChangeFeedTags = createMutation<FeedTagChange, FeedTagDto | null>(
  (change) => {
    const { accountId } = change;
    switch (change.kind) {
      case "create":
        return createFeedTag(accountId, change.name);
      case "rename":
        return renameFeedTag(accountId, change.tagId, change.name);
      case "delete":
        return deleteFeedTag(accountId, change.tagId);
      case "add":
        return addFeedTagLinks(accountId, change.tagIds, change.feedIds);
      case "remove":
        return removeFeedTagLinks(accountId, change.tagIds, change.feedIds);
    }
  },
  async (client, change) => {
    const { accountId, kind } = change;
    if (change.kind === "delete") saveFeedTagColor(accountId, change.tagId, null);
    const updates = [refresh(client, queryKeys.feedTags.byAccount(accountId))];
    if (kind !== "create" && kind !== "rename") {
      updates.push(refresh(client, queryKeys.feedTagged.root));
    }
    await Promise.all(updates);
    feedTagEdited(client, accountId);
  },
);
