import { renderHook } from "@testing-library/react";
import { buildArticleListDataParams, buildArticleListDataSourcePlan } from "@tests/helpers/article-list-data-params";
import { setupBrowserTestDom } from "@tests/helpers/browser-test-globals";
import { sampleArticles } from "@tests/helpers/fixtures";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { UseArticleListDataParams } from "@/components/reader/hooks/article-list/article-list-controller.types";
import { useArticleListData } from "@/components/reader/hooks/article-list/use-article-list-data";
import * as articleList from "@/lib/articles/article-list";
import { getRetainedArticleIdsAfterSelectingArticle } from "@/lib/articles/article-retention";
import { resolveReaderSourcePlan } from "@/lib/reader/reader-query";

setupBrowserTestDom();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useArticleListData", () => {
  it.each(["all", "unread", "starred"] as const)(
    "reuses the sorted articles and date groups when selection does not change visible rows in %s mode",
    (mode) => {
      const sourcePlan =
        mode === "starred"
          ? resolveReaderSourcePlan({ type: "smart", kind: "starred" }, "starred", "acc-1")
          : buildArticleListDataSourcePlan({ accountId: "acc-1", filter: mode });
      const params = buildArticleListDataParams(sourcePlan);
      const articles = sampleArticles.map((article) => ({ ...article, is_read: false, is_starred: true }));
      const initialProps = { ...params, source: { ...params.source, articles }, groupBy: "date" };
      const selectVisibleArticles = vi.spyOn(articleList, "selectVisibleArticles");
      const groupArticles = vi.spyOn(articleList, "groupArticles");
      const { result, rerender } = renderHook(useArticleListData, { initialProps });
      const { filteredArticles, groupedArticles } = result.current;
      expect(selectVisibleArticles).toHaveBeenCalled();
      expect(groupArticles).toHaveBeenCalled();
      selectVisibleArticles.mockClear();
      groupArticles.mockClear();

      rerender({
        ...initialProps,
        selectedArticleId: "art-1",
        retainedArticleIds: getRetainedArticleIdsAfterSelectingArticle({
          articleId: "art-1",
          viewMode: mode,
          currentRetainedArticleIds: initialProps.retainedArticleIds,
        }),
      });

      expect(result.current.filteredArticles).toBe(filteredArticles);
      expect(result.current.groupedArticles).toBe(groupedArticles);
      expect(selectVisibleArticles).not.toHaveBeenCalled();
      expect(groupArticles).not.toHaveBeenCalled();
    },
  );

  it("reuses unread date groups when the source rebuilds the same retained rows", () => {
    const sourcePlan = buildArticleListDataSourcePlan({ accountId: "acc-1", filter: "unread" });
    const params = buildArticleListDataParams(sourcePlan);
    const initialProps = { ...params, retainedArticleIds: new Set(["art-2"]), groupBy: "date" };
    const { result, rerender } = renderHook(useArticleListData, { initialProps });
    const { filteredArticles, groupedArticles } = result.current;

    rerender({
      ...initialProps,
      source: { ...params.source, articles: [...sampleArticles] },
      selectedArticleId: "art-1",
      retainedArticleIds: new Set(["art-2", "art-1"]),
    });

    expect(result.current.filteredArticles).toBe(filteredArticles);
    expect(result.current.groupedArticles).toBe(groupedArticles);
  });

  it("keeps an unstarred row while it is selected in the starred smart view", () => {
    const sourcePlan = resolveReaderSourcePlan({ type: "smart", kind: "starred" }, "starred", "acc-1");
    const params = buildArticleListDataParams(sourcePlan);
    const initialProps = { ...params, selectedArticleId: "art-2", groupBy: "date" };
    const { result, rerender } = renderHook(useArticleListData, { initialProps });
    const articles = sampleArticles.map((article) => ({ ...article, is_starred: article.id === "art-1" }));
    const source = { ...params.source, articles };

    rerender({ ...initialProps, source });
    expect(result.current.filteredArticles.map((article) => article.id)).toEqual(["art-1", "art-2"]);
    expect(Object.values(result.current.groupedArticles).flat()).toEqual(result.current.filteredArticles);

    rerender({ ...initialProps, source, selectedArticleId: "art-1" });
    expect(result.current.filteredArticles.map((article) => article.id)).toEqual(["art-1"]);
    expect(Object.values(result.current.groupedArticles).flat()).toEqual(result.current.filteredArticles);
  });

  it("updates date groups after the local day changes", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const yesterday = new Date(2026, 2, 25, 12);
      vi.setSystemTime(yesterday);
      const params = buildArticleListDataParams(buildArticleListDataSourcePlan({ accountId: "acc-1", filter: "all" }));
      const articles = [{ ...sampleArticles[0], published_at: yesterday.toISOString() }];
      const initialProps = { ...params, source: { ...params.source, articles }, groupBy: "date" };
      const { result, rerender } = renderHook(useArticleListData, { initialProps });
      expect(result.current.groupedArticles).toEqual({ TODAY: articles });

      vi.setSystemTime(new Date(2026, 2, 26, 12));
      rerender({ ...initialProps, selectedArticleId: "art-1" });
      expect(result.current.groupedArticles).toEqual({ YESTERDAY: articles });
    } finally {
      vi.useRealTimers();
    }
  });

  it("updates date groups after a time zone change with the same local midnight timestamp", () => {
    vi.stubEnv("TZ", "America/Denver");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-02T18:00:00Z"));
      const params = buildArticleListDataParams(buildArticleListDataSourcePlan({ accountId: "acc-1", filter: "all" }));
      const articles = [{ ...sampleArticles[0], published_at: "2026-11-01T06:30:00Z" }];
      const initialProps = { ...params, source: { ...params.source, articles }, groupBy: "date" };
      const { result, rerender } = renderHook(useArticleListData, { initialProps });
      expect(result.current.groupedArticles).toEqual({ YESTERDAY: articles });

      vi.stubEnv("TZ", "America/Phoenix");
      rerender({ ...initialProps, selectedArticleId: "art-1" });

      const october31 = new Date(2026, 9, 31, 12).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      expect(result.current.groupedArticles).toEqual({ [october31]: articles });
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });

  it.each(["Etc/Unknown", "not-a-time-zone", ""])(
    "uses the local calendar when the reported time zone is %j",
    (timeZone) => {
      vi.stubEnv("TZ", "America/Phoenix");
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-11-02T18:00:00Z"));
        const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
        vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (
          this: Intl.DateTimeFormat,
        ) {
          return { ...resolvedOptions.call(this), timeZone };
        });
        const params = buildArticleListDataParams(
          buildArticleListDataSourcePlan({ accountId: "acc-1", filter: "all" }),
        );
        const articles = [{ ...sampleArticles[0], published_at: "2026-11-01T06:30:00Z" }];
        const initialProps = { ...params, source: { ...params.source, articles }, groupBy: "date" };
        const { result } = renderHook(useArticleListData, { initialProps });

        const october31 = new Date(2026, 9, 31, 12).toLocaleDateString(undefined, {
          year: "numeric",
          month: "long",
          day: "numeric",
        });
        expect(result.current.groupedArticles).toEqual({ [october31]: articles });
      } finally {
        vi.useRealTimers();
        vi.unstubAllEnvs();
      }
    },
  );

  it("keeps filtered article memo stable when an equivalent sourcePlan object is recreated", () => {
    const firstPlan = buildArticleListDataSourcePlan({
      accountId: "acc-1",
      filter: "all",
    });
    const { result, rerender } = renderHook(
      ({ params }: { params: UseArticleListDataParams }) => useArticleListData(params),
      {
        initialProps: { params: buildArticleListDataParams(firstPlan) },
      },
    );
    const firstFilteredArticles = result.current.filteredArticles;

    rerender({
      params: buildArticleListDataParams(
        buildArticleListDataSourcePlan({
          accountId: "acc-1",
          filter: "all",
        }),
      ),
    });

    expect(result.current.filteredArticles).toBe(firstFilteredArticles);

    rerender({
      params: buildArticleListDataParams(
        buildArticleListDataSourcePlan({
          accountId: "acc-1",
          filter: "unread",
        }),
      ),
    });

    expect(result.current.filteredArticles).not.toBe(firstFilteredArticles);
  });

  it("ignores source loading and paging changes but invalidates filtering on a scope change", () => {
    const params = buildArticleListDataParams(buildArticleListDataSourcePlan({ accountId: "acc-1", filter: "all" }));
    const initialSource = { ...params.source, isLoadingArticles: false, hasNextPage: false, isFetchingNextPage: false };
    const { result, rerender } = renderHook(({ source }) => useArticleListData({ ...params, source }), {
      initialProps: { source: initialSource },
    });
    const firstFiltered = result.current.filteredArticles;

    rerender({ source: { ...initialSource, isLoadingArticles: true, hasNextPage: true, isFetchingNextPage: true } });
    expect(result.current.filteredArticles).toBe(firstFiltered);

    rerender({
      source: {
        ...initialSource,
        sourcePlan: resolveReaderSourcePlan({ type: "feed", feedId: "feed-1" }, "all", "acc-1"),
      },
    });
    expect(result.current.filteredArticles).not.toBe(firstFiltered);
    expect(result.current.filteredArticles.map((article) => article.id)).toEqual(["art-1", "art-2"]);
  });
});
