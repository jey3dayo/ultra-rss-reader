import type { FeedTagDto } from "@/api/tauri-commands";

/** Feed ids a tag overview entry claims, intersected with the current account's feeds. */
export type FeedTagOverviewEntry = {
  kind: "tag" | "untagged";
  tagId: string | null;
  name: string;
  /** Feed ids present in the current account's rows, in row order. */
  feedIds: string[];
};

export type FeedTagOverview = {
  tags: FeedTagOverviewEntry[];
  untagged: FeedTagOverviewEntry;
  /** True only when both the tag list and the current feed list are empty. */
  isEmpty: boolean;
};

/**
 * Builds the tag overview for the current account from its feed tags and feeds.
 * Counts are intersections with the current feed list, so dangling tag feed ids
 * never inflate a tag count. The untagged entry covers feeds outside every
 * tag's feed_ids union, so tag counts plus the untagged count may exceed the
 * feed total when feeds carry several tags.
 */
export function buildFeedTagOverview(tags: readonly FeedTagDto[], feedIds: readonly string[]): FeedTagOverview {
  const tagged = new Set<string>();
  const sorted = [...tags].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const entries = sorted.map((tag) => {
    const ids = feedIds.filter((id) => tag.feed_ids.includes(id));
    for (const id of ids) tagged.add(id);
    return { kind: "tag" as const, tagId: tag.id, name: tag.name, feedIds: ids };
  });
  const untaggedIds = feedIds.filter((id) => !tagged.has(id));
  return {
    tags: entries,
    untagged: { kind: "untagged", tagId: null, name: "untagged", feedIds: untaggedIds },
    isEmpty: tags.length === 0 && feedIds.length === 0,
  };
}
