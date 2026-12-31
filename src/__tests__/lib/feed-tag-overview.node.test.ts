import { describe, expect, it } from "vite-plus/test";
import type { FeedTagDto } from "@/api/tauri-commands";
import { buildFeedTagOverview } from "@/lib/subscriptions/feed-tag-overview";

const tag = (id: string, name: string, feed_ids: string[]): FeedTagDto => ({
  id,
  account_id: "acc-1",
  name,
  feed_ids,
});

describe("buildFeedTagOverview", () => {
  it("sorts tags by name and counts only feeds present in the current account", () => {
    const overview = buildFeedTagOverview(
      [tag("b", "Zeta", ["f1", "dangling"]), tag("a", "Alpha", ["f1", "f2"])],
      ["f1", "f2", "f3"],
    );
    expect(overview.tags.map((entry) => entry.name)).toEqual(["Alpha", "Zeta"]);
    expect(overview.tags[0].feedIds).toEqual(["f1", "f2"]);
    expect(overview.tags[1].feedIds).toEqual(["f1"]);
    expect(overview.isEmpty).toBe(false);
  });

  it("keeps zero-feed tags and reports untagged feeds outside the union", () => {
    const overview = buildFeedTagOverview([tag("a", "Alpha", []), tag("b", "Beta", ["f1"])], ["f1", "f2"]);
    expect(overview.tags[0].feedIds).toEqual([]);
    expect(overview.untagged.feedIds).toEqual(["f2"]);
  });

  it("counts a feed under each of its tags, so tag counts may exceed the total", () => {
    const overview = buildFeedTagOverview([tag("a", "Alpha", ["f1"]), tag("b", "Beta", ["f1", "f2"])], ["f1", "f2"]);
    expect(overview.tags.map((entry) => entry.feedIds.length)).toEqual([1, 2]);
    expect(overview.untagged.feedIds).toEqual([]);
  });

  it("is empty only when both tags and feeds are empty", () => {
    expect(buildFeedTagOverview([], []).isEmpty).toBe(true);
    expect(buildFeedTagOverview([], ["f1"]).isEmpty).toBe(false);
    expect(buildFeedTagOverview([tag("a", "Alpha", [])], []).isEmpty).toBe(false);
  });
});
