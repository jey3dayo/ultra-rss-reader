import { Result } from "@praha/byethrow";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { runFeedTagSync } from "@/api/tauri-commands/feed-tag-sync";
import { queryKeys } from "@/lib/query/query-invalidation";
import { scheduleFeedTagSync, syncFeedTags } from "./use-feed-tag-sync";

vi.mock("@/api/tauri-commands/feed-tag-sync", () => ({ runFeedTagSync: vi.fn() }));

it("rechecks an edit that arrived during a failed folder read without touching normal feeds", async () => {
  const client = new QueryClient();
  const tags = queryKeys.feedTags.byAccount("a");
  const other = queryKeys.feedTags.byAccount("b");
  const feeds = queryKeys.feeds.byAccount("a");
  for (const key of [tags, other, feeds]) client.setQueryData(key, []);
  vi.mocked(runFeedTagSync)
    .mockRejectedValueOnce(new Error("Unavailable folder"))
    .mockResolvedValueOnce(Result.succeed([{ account_id: "a", failed: false, rejected: 0, changed: true }]));
  await Promise.all([syncFeedTags(client), syncFeedTags(client), syncFeedTags(client)]);
  expect(runFeedTagSync).toHaveBeenCalledTimes(2);
  expect(client.getQueryState(tags)?.isInvalidated).toBe(true);
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  expect(client.getQueryState(feeds)?.isInvalidated).toBe(false);
  client.clear();
});

it("coalesces automatic refreshes and does not queue a second scan after a manual sync", async () => {
  vi.useFakeTimers();
  const client = new QueryClient();
  const run = vi.mocked(runFeedTagSync).mockClear().mockResolvedValue(Result.succeed([]));
  try {
    scheduleFeedTagSync(client);
    scheduleFeedTagSync(client);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
    scheduleFeedTagSync(client);
    await Promise.all([syncFeedTags(client, "manual"), syncFeedTags(client, "manual")]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
    client.clear();
  }
});
