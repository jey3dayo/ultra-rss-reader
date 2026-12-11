import { Result } from "@praha/byethrow";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { FeedDto } from "@/api/tauri-commands";
import { updateFeedFolder } from "@/api/tauri-commands";
import { invalidateFeedRootQueries, invalidateQueryKeysLogOnly, queryKeys } from "@/lib/query/query-invalidation";
import { isArticleSearchQueryKeyInScope } from "@/lib/query/query-keys";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";

export type UpdateFeedFolderArgs = {
  feedId: string;
  folderId: string | null;
};

type UpdateFeedFolderContext = {
  previousFeedsQueries: Array<readonly [readonly unknown[], FeedDto[] | undefined]>;
};

type UseUpdateFeedFolderOptions = {
  /** Set to false when the caller shows the failure itself, so the toast would duplicate it. */
  notifyOnError?: boolean;
};

export function useUpdateFeedFolder({ notifyOnError = true }: UseUpdateFeedFolderOptions = {}) {
  const { t } = useTranslation("reader");
  const qc = useQueryClient();
  const showToast = useUiStore((state) => state.showToast);

  return useMutation<null, { message: string }, UpdateFeedFolderArgs, UpdateFeedFolderContext>({
    mutationFn: async ({ feedId, folderId }) => {
      const result = await updateFeedFolder(feedId, folderId);
      return Result.unwrap(result);
    },
    onMutate: async ({ feedId, folderId }) => {
      await qc.cancelQueries({ queryKey: queryKeys.feeds.root });
      const previousFeedsQueries = qc.getQueriesData<FeedDto[]>({ queryKey: queryKeys.feeds.root });

      qc.setQueriesData<FeedDto[]>({ queryKey: queryKeys.feeds.root }, (previousFeeds) =>
        previousFeeds?.map((feed) => (feed.id === feedId ? { ...feed, folder_id: folderId } : feed)),
      );

      return { previousFeedsQueries };
    },
    onSuccess: () => {
      invalidateFeedRootQueries(qc, "feed-folder-move");
      const scopedSearchKeys = qc
        .getQueryCache()
        .findAll({ queryKey: queryKeys.search.root })
        .map((query) => query.queryKey)
        .filter((queryKey) => isArticleSearchQueryKeyInScope(queryKey, "folder"));
      invalidateQueryKeysLogOnly(qc, scopedSearchKeys, { actionOwner: "feed-folder-move" });
    },
    onError: (error, variables, context) => {
      for (const [queryKey, previousFeeds] of context?.previousFeedsQueries ?? []) {
        const previousFeedById = new Map<string, FeedDto>();
        for (const previousFeed of previousFeeds ?? []) {
          previousFeedById.set(previousFeed.id, previousFeed);
        }

        qc.setQueryData<FeedDto[]>(queryKey, (currentFeeds) => {
          if (!currentFeeds) {
            return previousFeeds;
          }

          return currentFeeds.map((feed) => {
            if (feed.id !== variables.feedId || feed.folder_id !== variables.folderId) {
              return feed;
            }

            return previousFeedById.get(variables.feedId) ?? feed;
          });
        });
      }
      if (notifyOnError) {
        showToast({
          message: t("failed_to_update_folder", { message: localizeUserVisibleAppErrorMessage(error.message) }),
          severity: "error",
        });
      }
    },
  });
}
