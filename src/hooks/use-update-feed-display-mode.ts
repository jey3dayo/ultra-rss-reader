import { Result } from "@praha/byethrow";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type FeedDto, updateFeedDisplaySettings } from "@/api/tauri-commands";
import type { TriStateDisplayMode } from "@/lib/articles/article-display";
import { invalidateFeedRootQueries, queryKeys } from "@/lib/query/query-invalidation";
import { localizeUserVisibleAppErrorMessage } from "@/lib/ui/localize-app-error-message";
import { useUiStore } from "@/stores/ui-store";

type UpdateFeedDisplaySettingsOptions = {
  /** Receives the failure instead of the toast, for callers that show it in their own surface. */
  onError?: (error: { message: string }) => void;
};

export function useUpdateFeedDisplaySettings() {
  const { t } = useTranslation("reader");
  const queryClient = useQueryClient();
  const showToast = useUiStore((state) => state.showToast);
  const latestRequestIdRef = useRef(0);

  return useCallback(
    async (
      feedId: string,
      readerMode: TriStateDisplayMode,
      webPreviewMode: TriStateDisplayMode,
      { onError }: UpdateFeedDisplaySettingsOptions = {},
    ): Promise<boolean> => {
      const requestId = latestRequestIdRef.current + 1;
      latestRequestIdRef.current = requestId;
      await queryClient.cancelQueries({ queryKey: queryKeys.feeds.root });
      const previousFeedsQueries = queryClient.getQueriesData<FeedDto[]>({ queryKey: queryKeys.feeds.root });

      queryClient.setQueriesData<FeedDto[]>({ queryKey: queryKeys.feeds.root }, (prev) =>
        prev?.map((feed) =>
          feed.id === feedId ? { ...feed, reader_mode: readerMode, web_preview_mode: webPreviewMode } : feed,
        ),
      );

      const result = await updateFeedDisplaySettings(feedId, readerMode, webPreviewMode);
      if (Result.isFailure(result)) {
        if (requestId !== latestRequestIdRef.current) {
          return false;
        }
        for (const [queryKey, previousFeeds] of previousFeedsQueries) {
          if (!previousFeeds) {
            continue;
          }
          const previousFeed = previousFeeds.find((candidate) => candidate.id === feedId);
          if (!previousFeed) {
            continue;
          }
          queryClient.setQueryData<FeedDto[]>(queryKey, (current) =>
            current?.map((feed) =>
              feed.id === feedId
                ? { ...feed, reader_mode: previousFeed.reader_mode, web_preview_mode: previousFeed.web_preview_mode }
                : feed,
            ),
          );
        }
        const error = Result.unwrapError(result);
        if (onError) {
          onError(error);
        } else {
          showToast({
            message: t("failed_to_update_display_settings", {
              message: localizeUserVisibleAppErrorMessage(error.message),
            }),
            severity: "error",
          });
        }
        return false;
      }

      // Latest-only: a newer persist already owns the optimistic state. Invalidating here
      // would refetch on behalf of superseded intent, and returning true would let the older
      // call report success to its caller and close the dialog over the newer selection.
      if (requestId !== latestRequestIdRef.current) {
        return false;
      }

      invalidateFeedRootQueries(queryClient, "feed-display-update");
      return true;
    },
    [queryClient, showToast, t],
  );
}
