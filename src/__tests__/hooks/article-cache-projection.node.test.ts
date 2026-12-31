import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vite-plus/test";
import {
  isAccountKnownDeleted,
  patchCachedArticleReadState,
  patchCachedArticleStarState,
  shouldInvalidateAfterRecordArticleView,
} from "@/hooks/article-cache-projection";
import { queryKeys } from "@/lib/query/query-invalidation";

describe("article cache deletion projection", () => {
  it("does not treat an article missing from the recent cache as proof of deletion", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [{ id: "account-1" }]);
    queryClient.setQueryData(queryKeys.recentArticles.byAccount("account-1", "all"), [{ id: "other-article" }]);

    expect(isAccountKnownDeleted(queryClient, "account-1")).toBe(false);
    expect(shouldInvalidateAfterRecordArticleView(queryClient, "account-1")).toBe(true);
  });

  it("only recognizes an account as deleted when the accounts cache proves it is absent", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(queryKeys.accounts.root, [{ id: "other-account" }]);

    expect(isAccountKnownDeleted(queryClient, "account-1")).toBe(true);
    expect(shouldInvalidateAfterRecordArticleView(queryClient, "account-1")).toBe(false);
  });

  it("fails open when the accounts cache cannot prove deletion", () => {
    const unsetQueryClient = new QueryClient();
    const malformedQueryClient = new QueryClient();
    malformedQueryClient.setQueryData(queryKeys.accounts.root, { id: "other-account" });

    for (const queryClient of [unsetQueryClient, malformedQueryClient]) {
      expect(isAccountKnownDeleted(queryClient, "account-1")).toBe(false);
      expect(shouldInvalidateAfterRecordArticleView(queryClient, "account-1")).toBe(true);
    }
  });
});

it("patches only matching tagged pages and searches without touching counts or other scopes", () => {
  const client = new QueryClient();
  const scope = { kind: "account" as const, accountId: "acc-1", tagIds: ["work"] };
  const row = { id: "older", feed_id: "feed-1", is_read: false, is_starred: true };
  const list = queryKeys.feedTagged.list(scope, "unread");
  const search = queryKeys.feedTagged.search(scope, "news", "starred");
  const other = queryKeys.feedTagged.list({ ...scope, tagIds: ["other"] }, "all");
  const count = queryKeys.feedTagged.unread(scope);
  client.setQueryData(list, { pages: [[], [row]], pageParams: [0, 20] });
  client.setQueryData(search, [{ ...row, title: "Tagged search" }]);
  client.setQueryData(other, []);
  client.setQueryData(count, 7);
  const countBefore = client.getQueryState(count);
  const otherBefore = client.getQueryState(other);
  patchCachedArticleReadState(client, row.id, true);
  expect(client.getQueryData(list)).toEqual({ pages: [[], []], pageParams: [0, 20] });
  expect(client.getQueryData(search)).toEqual([{ ...row, title: "Tagged search", is_read: true }]);
  patchCachedArticleStarState(client, row.id, false);
  expect(client.getQueryData(search)).toEqual([]);
  expect(client.getQueryState(count)).toBe(countBefore);
  expect(client.getQueryState(other)).toBe(otherBefore);
});
