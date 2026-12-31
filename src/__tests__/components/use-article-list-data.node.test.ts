import { buildArticleListDataParams, buildArticleListDataSourcePlan } from "@tests/helpers/article-list-data-params";
import { sampleArticles, sampleFeeds } from "@tests/helpers/fixtures";
import { describe, expect, it } from "vite-plus/test";
import { buildArticleListData } from "@/components/reader/hooks/article-list/use-article-list-data";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";

describe("buildArticleListData", () => {
  it("does not reuse source articles as search results while current search data is unavailable", () => {
    const sourcePlan = buildArticleListDataSourcePlan({
      accountId: "acc-1",
      filter: "all",
    });

    const result = buildArticleListData({
      ...buildArticleListDataParams(sourcePlan),
      showSearch: true,
      trimmedDebouncedQuery: "urgent",
      searchResults: undefined,
    });

    expect(result.filteredArticles).toEqual([]);
  });

  it("filters moved folder articles while search is open with an empty query", () => {
    const sourcePlan = resolveReaderSourcePlan({ type: "folder", folderId: "folder-a" }, "all", "acc-2");
    const params = buildArticleListDataParams(sourcePlan);
    const feed = sampleFeeds.find((candidate) => candidate.id === "feed-2");
    const article = sampleArticles.find((candidate) => candidate.id === "art-3");

    if (!feed || !article) {
      throw new Error("Expected folder article-list fixtures");
    }

    const movedArticle = { ...article, id: "moved-article" };
    const feedInFolder = { ...feed, folder_id: "folder-a" };
    const feedMovedOut = { ...feed, folder_id: "folder-b" };

    expect(
      buildArticleListData({
        ...params,
        source: { ...params.source, feeds: [feedInFolder], articles: [movedArticle] },
        showSearch: true,
        trimmedDebouncedQuery: "",
      }).filteredArticles,
    ).toEqual([movedArticle]);

    expect(
      buildArticleListData({
        ...params,
        source: { ...params.source, feeds: [feedMovedOut], articles: [movedArticle] },
        showSearch: true,
        trimmedDebouncedQuery: "",
      }).filteredArticles,
    ).toEqual([]);

    expect(
      buildArticleListData({
        ...params,
        source: { ...params.source, feeds: [feedMovedOut], articles: [movedArticle] },
        showSearch: true,
        trimmedDebouncedQuery: "match",
        searchResults: [movedArticle],
      }).filteredArticles,
    ).toEqual([movedArticle]);
  });
});
