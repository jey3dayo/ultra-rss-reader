import { describe, expect, it } from "vite-plus/test";
import {
  addRetainedArticle,
  addRetainedArticles,
  getRetainedArticleIdsAfterSelectingArticle,
  MAX_RETAINED_ARTICLE_IDS,
} from "@/lib/articles/article-retention";

describe("article retention", () => {
  it("retains the selected article in unread mode before auto-read can refetch it away", () => {
    const retainedArticleIds = getRetainedArticleIdsAfterSelectingArticle({
      articleId: "art-1",
      viewMode: "unread",
      currentRetainedArticleIds: new Set(),
    });

    expect(retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("keeps previously read articles visible when selecting another article in unread mode", () => {
    const retainedArticleIds = getRetainedArticleIdsAfterSelectingArticle({
      articleId: "art-2",
      viewMode: "unread",
      currentRetainedArticleIds: new Set(["art-1"]),
    });

    expect(retainedArticleIds).toEqual(new Set(["art-1", "art-2"]));
  });

  it("keeps an explicitly retained article visible outside unread mode only while it remains selected", () => {
    const retainedArticleIds = getRetainedArticleIdsAfterSelectingArticle({
      articleId: "art-1",
      viewMode: "all",
      currentRetainedArticleIds: new Set(["art-1"]),
    });

    expect(retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("does not change retained articles when selecting in all mode", () => {
    const retainedArticleIds = getRetainedArticleIdsAfterSelectingArticle({
      articleId: "art-2",
      viewMode: "all",
      currentRetainedArticleIds: new Set(["art-1"]),
    });

    expect(retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("adds explicitly retained articles without mutating the previous set", () => {
    const previousRetainedArticleIds = new Set(["art-1"]);
    const retainedArticleIds = addRetainedArticle(previousRetainedArticleIds, "art-2");

    expect(previousRetainedArticleIds).toEqual(new Set(["art-1"]));
    expect(retainedArticleIds).toEqual(new Set(["art-1", "art-2"]));
  });

  it("ignores blank article ids when selecting in unread mode", () => {
    const retainedArticleIds = getRetainedArticleIdsAfterSelectingArticle({
      articleId: "   ",
      viewMode: "unread",
      currentRetainedArticleIds: new Set(["art-1"]),
    });

    expect(retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("ignores blank or whitespace article ids when adding retained articles directly", () => {
    const previousRetainedArticleIds = new Set(["art-1"]);
    const retainedArticleIds = addRetainedArticle(previousRetainedArticleIds, "   ");

    expect(previousRetainedArticleIds).toEqual(new Set(["art-1"]));
    expect(retainedArticleIds).toEqual(new Set(["art-1"]));
  });

  it("caps retained article ids to the newest selected articles", () => {
    const retainedArticleIds = Array.from({ length: MAX_RETAINED_ARTICLE_IDS + 2 }, (_, index) => `art-${index}`);

    const result = addRetainedArticle(new Set(retainedArticleIds.slice(0, -1)), retainedArticleIds.at(-1) ?? "");

    expect(result).toHaveLength(MAX_RETAINED_ARTICLE_IDS);
    expect([...result]).toEqual(retainedArticleIds.slice(2));
  });

  it("applies the same size cap when selecting unread articles", () => {
    const retainedArticleIds = Array.from({ length: MAX_RETAINED_ARTICLE_IDS + 2 }, (_, index) => `art-${index}`);

    const result = getRetainedArticleIdsAfterSelectingArticle({
      articleId: retainedArticleIds.at(-1) ?? "",
      viewMode: "unread",
      currentRetainedArticleIds: new Set(retainedArticleIds.slice(0, -1)),
    });

    expect(result).toHaveLength(MAX_RETAINED_ARTICLE_IDS);
    expect([...result]).toEqual(retainedArticleIds.slice(2));
  });

  it("adds bulk retained articles while skipping blank ids and preserving the previous set", () => {
    const previousRetainedArticleIds = new Set(["art-1"]);

    const result = addRetainedArticles(previousRetainedArticleIds, ["art-2", "   ", "art-3"]);

    expect(previousRetainedArticleIds).toEqual(new Set(["art-1"]));
    expect(result).toEqual(new Set(["art-1", "art-2", "art-3"]));
  });

  it("keeps a realistic bulk read batch retained without evicting article ids", () => {
    const articleIds = Array.from({ length: 51 }, (_, index) => `art-${index}`);

    const result = addRetainedArticles(new Set(), articleIds);

    expect(result).toEqual(new Set(articleIds));
  });

  it("caps bulk retained articles to the newest ids", () => {
    const articleIds = Array.from({ length: MAX_RETAINED_ARTICLE_IDS + 10 }, (_, index) => `art-${index}`);

    const result = addRetainedArticles(new Set(), articleIds);

    expect(result).toHaveLength(MAX_RETAINED_ARTICLE_IDS);
    expect([...result]).toEqual(articleIds.slice(10));
  });
});
