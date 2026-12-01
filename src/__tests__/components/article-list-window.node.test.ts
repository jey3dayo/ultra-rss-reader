import { afterEach, describe, expect, it, vi } from "vitest";
import { computeScrollAnchorCorrection, supportsScrollAnchoring } from "@/components/reader/article-list-scroll-anchor";
import {
  ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT,
  type ArticleListRowEstimates,
  type ArticleListWindowGroup,
  type ArticleListWindowSegment,
  articleRowKey,
  buildArticleListWindowLayout,
  computeArticleListRowStarts,
  createArticleListWindowModel,
  resolveArticleListWindowRange,
} from "@/components/reader/article-list-window";

const estimates: ArticleListRowEstimates = { item: 100, header: 30 };

function makeGroups(counts: number[], selectedId?: string): ArticleListWindowGroup[] {
  return counts.map((count, groupIndex) => ({
    id: `g${groupIndex}`,
    showLabel: true,
    items: Array.from({ length: count }, (_, itemIndex) => {
      const id = `g${groupIndex}-${itemIndex}`;
      return { article: { id }, isSelected: id === selectedId };
    }),
  }));
}

function renderedIds(segments: ArticleListWindowSegment[]): string[] {
  return segments.flatMap((segment) =>
    segment.kind === "group" ? segment.entries.flatMap((entry) => (entry.kind === "item" ? [entry.key] : [])) : [],
  );
}

function sumHeights(segments: ArticleListWindowSegment[]): number {
  return segments.reduce(
    (total, segment) =>
      total +
      (segment.kind === "spacer"
        ? segment.height
        : segment.entries.reduce((inner, entry) => inner + (entry.kind === "spacer" ? entry.height : 0), 0)),
    0,
  );
}

function renderedRowsHeight(segments: ArticleListWindowSegment[], sizes: ReadonlyMap<string, number>): number {
  return segments.reduce((total, segment) => {
    if (segment.kind !== "group") {
      return total;
    }
    const header = segment.headerMeasureKey === null ? 0 : (sizes.get(segment.headerMeasureKey) ?? estimates.header);
    const items = segment.entries.reduce(
      (inner, entry) => inner + (entry.kind === "item" ? (sizes.get(entry.measureKey) ?? estimates.item) : 0),
      0,
    );
    return total + header + items;
  }, 0);
}

describe("article list window layout", () => {
  it("renders every group and row without spacers when no range is applied", () => {
    const model = createArticleListWindowModel(makeGroups([3, 2]));

    const segments = buildArticleListWindowLayout({
      model,
      range: null,
      sizes: new Map(),
      estimates,
      focusedArticleId: null,
    });

    expect(segments.map((segment) => segment.kind)).toEqual(["group", "group"]);
    expect(renderedIds(segments)).toEqual(["g0-0", "g0-1", "g0-2", "g1-0", "g1-1"]);
    expect(sumHeights(segments)).toBe(0);
  });

  it("collapses rows outside the range into spacers that keep the total height", () => {
    const count = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 100;
    const model = createArticleListWindowModel(makeGroups([count]));
    const sizes = new Map([[articleRowKey("g0-10"), 140]]);
    const { total } = computeArticleListRowStarts(model.rows, sizes, estimates);

    const segments = buildArticleListWindowLayout({
      model,
      range: { start: 10, end: 20 },
      sizes,
      estimates,
      focusedArticleId: null,
    });

    const rendered = renderedIds(segments);
    expect(rendered).toContain("g0-0");
    expect(rendered).toContain("g0-10");
    expect(rendered).not.toContain("g0-100");
    expect(rendered.length).toBeLessThan(count / 2);
    expect(sumHeights(segments) + renderedRowsHeight(segments, sizes)).toBe(total);
  });

  it("keeps the first, selected, neighboring and focused rows rendered outside the range", () => {
    const count = ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT + 100;
    const model = createArticleListWindowModel(makeGroups([count], "g0-150"));
    const { total } = computeArticleListRowStarts(model.rows, new Map(), estimates);

    const segments = buildArticleListWindowLayout({
      model,
      range: { start: 0, end: 5 },
      sizes: new Map(),
      estimates,
      focusedArticleId: "g0-250",
    });

    const rendered = renderedIds(segments);
    expect(rendered).toEqual(expect.arrayContaining(["g0-0", "g0-149", "g0-150", "g0-151", "g0-250"]));
    expect(rendered).not.toContain("g0-148");
    const group = segments[0];
    expect(group.kind).toBe("group");
    if (group.kind === "group") {
      const kinds = group.entries.map((entry) => entry.kind);
      expect(kinds.slice(kinds.indexOf("item", 5))).toContain("spacer");
    }
    expect(sumHeights(segments) + renderedRowsHeight(segments, new Map())).toBe(total);
  });

  it("merges groups without rendered rows into one spacer and keeps headers on rendered groups", () => {
    const model = createArticleListWindowModel(makeGroups([ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT, 50, 50, 50]));
    const firstRowOfLastGroup = model.rowIndexByKey.get(articleRowKey("g3-0")) ?? -1;

    const segments = buildArticleListWindowLayout({
      model,
      range: { start: firstRowOfLastGroup, end: firstRowOfLastGroup + 5 },
      sizes: new Map(),
      estimates,
      focusedArticleId: null,
    });

    expect(segments.map((segment) => segment.kind)).toEqual(["group", "spacer", "group"]);
    const [first, spacer, last] = segments;
    expect(spacer.kind === "spacer" ? spacer.height : 0).toBe(2 * (estimates.header + 50 * estimates.item));
    for (const group of [first, last]) {
      expect(group.kind === "group" ? group.headerMeasureKey : null).not.toBeNull();
    }
  });
});

describe("article list window range", () => {
  it("follows scrollTop and viewport height over measured and estimated rows", () => {
    const model = createArticleListWindowModel(makeGroups([400]));
    const sizes = new Map(model.rows.slice(0, 50).map((row) => [row.key, 50] as const));
    const { starts } = computeArticleListRowStarts(model.rows, sizes, estimates);

    const top = resolveArticleListWindowRange({ starts, scrollTop: 0, viewportHeight: 500 });
    const middle = resolveArticleListWindowRange({ starts, scrollTop: 10_000, viewportHeight: 500 });
    const taller = resolveArticleListWindowRange({ starts, scrollTop: 10_000, viewportHeight: 3_000 });

    expect(top.start).toBe(0);
    expect(middle.start).toBeGreaterThan(top.end);
    expect(middle.start).toBeLessThanOrEqual(starts.findIndex((start) => start > 10_000));
    expect(middle.end).toBeGreaterThan(starts.findIndex((start) => start >= 10_500));
    expect(taller.end - taller.start).toBeGreaterThan(middle.end - middle.start);
  });
});

describe("scroll anchor correction", () => {
  it("sums size changes only for rows that start above the scroll position", () => {
    const model = createArticleListWindowModel(makeGroups([10]));
    const sizes = new Map([[articleRowKey("g0-1"), 80]]);

    const correction = computeScrollAnchorCorrection({
      model,
      sizes,
      estimates,
      updates: [
        { key: articleRowKey("g0-1"), size: 90 },
        { key: articleRowKey("g0-2"), size: 60 },
        { key: articleRowKey("g0-9"), size: 500 },
      ],
      scrollTop: 400,
      viewportHeight: 300,
      maxScrollTop: 5_000,
    });

    expect(correction).toBe(90 - 80 + (60 - estimates.item));
  });

  it("keeps a selected row in view in place when rows between the viewport top and it change size", () => {
    const updates = [
      { key: articleRowKey("g0-5"), size: 160 },
      { key: articleRowKey("g0-7"), size: 500 },
    ];
    const input = { sizes: new Map<string, number>(), estimates, updates, scrollTop: 400, maxScrollTop: 5_000 };
    const selectedInView = createArticleListWindowModel(makeGroups([10], "g0-6"));

    expect(computeScrollAnchorCorrection({ ...input, model: selectedInView, viewportHeight: 300 })).toBe(
      160 - estimates.item,
    );
    expect(computeScrollAnchorCorrection({ ...input, model: selectedInView, viewportHeight: 100 })).toBe(0);
  });

  it("leaves the viewport at the end of the list when rows above it shrink", () => {
    const model = createArticleListWindowModel(makeGroups([10]));
    const input = {
      model,
      sizes: new Map<string, number>(),
      estimates,
      updates: [{ key: articleRowKey("g0-3"), size: 60 }],
      scrollTop: 420,
      viewportHeight: 300,
    };

    expect(computeScrollAnchorCorrection({ ...input, maxScrollTop: 420 })).toBe(0);
    expect(computeScrollAnchorCorrection({ ...input, maxScrollTop: 5_000 })).toBe(60 - estimates.item);
  });
});

describe("supportsScrollAnchoring", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("treats a missing CSS global as unsupported", () => {
    vi.stubGlobal("CSS", undefined);

    expect(supportsScrollAnchoring()).toBe(false);
  });

  it("follows CSS.supports for overflow-anchor", () => {
    vi.stubGlobal("CSS", { supports: (property: string) => property === "overflow-anchor" });

    expect(supportsScrollAnchoring()).toBe(true);
  });
});
