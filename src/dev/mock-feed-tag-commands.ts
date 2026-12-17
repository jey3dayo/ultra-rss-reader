import type { FeedTagDto } from "@/api/tauri-commands";
import type { ParsedBrowserMockArgs } from "@/dev/mock-command-types";
import { mockAccounts, mockFeeds, mockFeedTags } from "@/dev/mock-data";
import { cloneMockResponse } from "@/dev/mock-response";
import i18n from "@/lib/i18n";

function normalized(name: string) {
  return name.replace(/[A-Z]/gu, (letter) => letter.toLowerCase());
}

function requireTag(accountId: string, tagId: string) {
  const tag = mockFeedTags.find((item) => item.account_id === accountId && item.id === tagId);
  if (!tag) throw { type: "UserVisible", message: i18n.t("reader:feed_tags.not_found") };
  return tag;
}

function checkName(accountId: string, name: string, except?: string) {
  if (
    mockFeedTags.some(
      (item) => item.account_id === accountId && item.id !== except && normalized(item.name) === normalized(name),
    )
  ) {
    throw { type: "UserVisible", message: i18n.t("reader:feed_tags.duplicate") };
  }
}

export function listMockFeedTags({ accountId }: ParsedBrowserMockArgs<"list_feed_tags">) {
  return cloneMockResponse(
    mockFeedTags
      .filter((tag) => tag.account_id === accountId)
      .toSorted((a, b) => normalized(a.name).localeCompare(normalized(b.name))),
  );
}

export function createMockFeedTag({ accountId, name }: ParsedBrowserMockArgs<"create_feed_tag">) {
  if (!mockAccounts.some((account) => account.id === accountId)) {
    throw { type: "UserVisible", message: "Account not found" };
  }
  checkName(accountId, name);
  const tag: FeedTagDto = { id: crypto.randomUUID(), account_id: accountId, name, feed_ids: [] };
  mockFeedTags.push(tag);
  return cloneMockResponse(tag);
}

export function renameMockFeedTag({ accountId, tagId, name }: ParsedBrowserMockArgs<"rename_feed_tag">) {
  const tag = requireTag(accountId, tagId);
  checkName(accountId, name, tagId);
  tag.name = name;
  return cloneMockResponse(tag);
}

export function deleteMockFeedTag({ accountId, tagId }: ParsedBrowserMockArgs<"delete_feed_tag">) {
  const tag = requireTag(accountId, tagId);
  mockFeedTags.splice(mockFeedTags.indexOf(tag), 1);
  return null;
}

export function changeMockFeedTagLinks(
  { accountId, tagIds, feedIds }: ParsedBrowserMockArgs<"add_feed_tag_links">,
  change: "add" | "remove",
) {
  const tags = Array.from(new Set(tagIds), (id) => requireTag(accountId, id));
  const targets = new Set(feedIds);
  const available = new Set(mockFeeds.filter((feed) => feed.account_id === accountId).map((feed) => feed.id));
  if (feedIds.some((id) => !available.has(id))) throw { type: "UserVisible", message: "Feed not found" };
  for (const tag of tags) {
    tag.feed_ids =
      change === "add"
        ? [...new Set([...tag.feed_ids, ...targets])].sort()
        : tag.feed_ids.filter((id) => !targets.has(id));
  }
  return null;
}
