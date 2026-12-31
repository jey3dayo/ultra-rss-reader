import { describe, expect, it } from "vite-plus/test";
import type { FeedDto, LocalFeedSyncStatusDto, RemoteFeedSyncStatusDto } from "@/api/tauri-commands";
import {
  attachLocalFeedFetchErrors,
  attachRemoteFeedFetchFailures,
} from "@/components/subscriptions-index/hooks/subscriptions-index-fetch-error-summary";
import type { SubscriptionListRow } from "@/lib/subscriptions/subscriptions-index.types";

function feed(id: string, url = "https://example.com/feed.xml"): FeedDto {
  return {
    id,
    account_id: "account",
    folder_id: null,
    remote_id: null,
    title: id,
    url,
    site_url: "",
    icon_url: null,
    unread_count: 0,
    reader_mode: "inherit",
    web_preview_mode: "inherit",
    created_at: null,
  };
}

function row(feedDto: FeedDto): SubscriptionListRow {
  return {
    feed: feedDto,
    folderId: null,
    folderName: null,
    latestArticleAt: null,
    latestArticleDays: null,
    inactiveDays: null,
    recentArticleCount: 0,
    status: { labelKey: "normal" },
    reasonTooltipKey: null,
  };
}

function localStatus(feedId: string, errorKind: LocalFeedSyncStatusDto["error_kind"]): LocalFeedSyncStatusDto {
  return {
    feed_id: feedId,
    last_attempt_at: "2026-11-30T00:00:00Z",
    last_success_at: null,
    error_kind: errorKind,
    error_count: errorKind === null ? 0 : 1,
    diagnostic_id: null,
  };
}

describe("attachLocalFeedFetchErrors", () => {
  it("returns the rows untouched for a non-local account or without statuses", () => {
    const rows = [row(feed("a"))];
    const statuses = [localStatus("a", "network")];
    expect(attachLocalFeedFetchErrors(rows, [feed("a")], statuses, false)).toBe(rows);
    expect(attachLocalFeedFetchErrors(rows, [feed("a")], undefined, true)).toBe(rows);
  });

  it("attaches the error only to rows whose feed has an error status", () => {
    const feeds = [feed("a"), feed("b"), feed("c")];
    const rows = feeds.map(row);
    const statuses = [localStatus("a", "network"), localStatus("b", null), localStatus("unknown", "parse")];
    const result = attachLocalFeedFetchErrors(rows, feeds, statuses, true);

    expect(result[0].fetchError).toEqual(statuses[0]);
    expect(result[0].reasonTooltipKey).toBe("fetch_error");
    expect(result[1]).toBe(rows[1]);
    expect(result[2]).toBe(rows[2]);
  });
});

describe("attachRemoteFeedFetchFailures", () => {
  const bridgeUrl = (name: string) => `https://manga-feeds.svc.cluster.local/${name}.xml`;
  const freshAt = "2026-11-30T00:00:00Z";
  const staleAt = "2026-11-26T00:00:00Z";

  it("returns the rows untouched for a non-FreshRSS account or without statuses", () => {
    const feeds = [feed("a", bridgeUrl("a")), feed("b", bridgeUrl("b"))];
    const rows = feeds.map(row);
    const statuses: RemoteFeedSyncStatusDto[] = [
      { feed_id: "a", last_success_at: staleAt },
      { feed_id: "b", last_success_at: freshAt },
    ];
    expect(attachRemoteFeedFetchFailures(rows, feeds, statuses, false)).toBe(rows);
    expect(attachRemoteFeedFetchFailures(rows, feeds, undefined, true)).toBe(rows);
  });

  it("returns the rows untouched when no feed lags behind the freshest success", () => {
    const feeds = [feed("a", bridgeUrl("a")), feed("b", bridgeUrl("b"))];
    const rows = feeds.map(row);
    const statuses: RemoteFeedSyncStatusDto[] = [
      { feed_id: "a", last_success_at: freshAt },
      { feed_id: "b", last_success_at: freshAt },
    ];
    expect(attachRemoteFeedFetchFailures(rows, feeds, statuses, true)).toBe(rows);
  });

  it("attaches a failure only to the bridge feed lagging behind the freshest success", () => {
    const feeds = [feed("a", bridgeUrl("a")), feed("b", bridgeUrl("b"))];
    const rows = feeds.map(row);
    const statuses: RemoteFeedSyncStatusDto[] = [
      { feed_id: "a", last_success_at: staleAt },
      { feed_id: "b", last_success_at: freshAt },
    ];
    const result = attachRemoteFeedFetchFailures(rows, feeds, statuses, true);

    expect(result[0].remoteFetchFailure).toEqual({ lastSuccessAt: staleAt });
    expect(result[0].reasonTooltipKey).toBe("remote_fetch_error");
    expect(result[1]).toBe(rows[1]);
  });
});
