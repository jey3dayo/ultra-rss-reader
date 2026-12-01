import type { FeedDto, LocalFeedSyncStatusDto } from "@/api/tauri-commands";

/** Fetch-error statuses for feeds that still exist, keyed by feed id; the 取得エラー filter and its entry share this. */
export function getLocalFeedFetchErrorsByFeedId(
  feeds: readonly Pick<FeedDto, "id">[],
  statuses: readonly LocalFeedSyncStatusDto[],
): Map<string, LocalFeedSyncStatusDto> {
  const feedIds = new Set(feeds.map((feed) => feed.id));
  return new Map(
    statuses
      .filter((status) => feedIds.has(status.feed_id) && status.error_kind !== null)
      .map((status) => [status.feed_id, status]),
  );
}
