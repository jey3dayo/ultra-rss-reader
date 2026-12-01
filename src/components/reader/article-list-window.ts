export const ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT = 200;
export const ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX = 96;
export const ARTICLE_LIST_HEADER_ESTIMATE_HEIGHT_PX = 28;

const OVERSCAN_ROWS = 12;
const RANGE_STEP_ROWS = 5;
const ARTICLE_ROW_KEY_PREFIX = "a:";
const HEADER_ROW_KEY_PREFIX = "h:";

export type ArticleListWindowGroup = {
  id: string;
  showLabel: boolean;
  items: readonly { article: { id: string }; isSelected: boolean }[];
};

type ArticleListWindowRow = {
  key: string;
  kind: "header" | "item";
  groupIndex: number;
  itemIndex: number;
};

export type ArticleListWindowModel = {
  groups: readonly ArticleListWindowGroup[];
  rows: ArticleListWindowRow[];
  rowIndexByKey: Map<string, number>;
  itemRowIndices: number[];
  ordinalByArticleId: Map<string, number>;
  itemCount: number;
  selectedOrdinal: number;
};

export type ArticleListRowSizes = ReadonlyMap<string, number>;
export type ArticleListRowEstimates = { item: number; header: number };
export type ArticleListWindowRange = { start: number; end: number };
export type ArticleListRowSizeUpdate = { key: string; size: number };

type ArticleListWindowEntry =
  | { kind: "spacer"; key: string; height: number }
  | { kind: "item"; key: string; measureKey: string; itemIndex: number; ordinal: number };

export type ArticleListWindowSegment =
  | { kind: "spacer"; key: string; height: number }
  | {
      kind: "group";
      key: string;
      groupIndex: number;
      headerMeasureKey: string | null;
      entries: ArticleListWindowEntry[];
    };

export function articleRowKey(articleId: string): string {
  return `${ARTICLE_ROW_KEY_PREFIX}${articleId}`;
}

function headerRowKey(groupId: string): string {
  return `${HEADER_ROW_KEY_PREFIX}${groupId}`;
}

export function createArticleListWindowModel(groups: readonly ArticleListWindowGroup[]): ArticleListWindowModel {
  const rows: ArticleListWindowRow[] = [];
  const rowIndexByKey = new Map<string, number>();
  const itemRowIndices: number[] = [];
  const ordinalByArticleId = new Map<string, number>();
  let selectedOrdinal = -1;

  const pushRow = (row: ArticleListWindowRow) => {
    rowIndexByKey.set(row.key, rows.length);
    rows.push(row);
  };

  for (const [groupIndex, group] of groups.entries()) {
    if (group.showLabel) {
      pushRow({ key: headerRowKey(group.id), kind: "header", groupIndex, itemIndex: -1 });
    }
    for (const [itemIndex, item] of group.items.entries()) {
      const ordinal = itemRowIndices.length;
      itemRowIndices.push(rows.length);
      ordinalByArticleId.set(item.article.id, ordinal);
      if (selectedOrdinal === -1 && item.isSelected) {
        selectedOrdinal = ordinal;
      }
      pushRow({ key: articleRowKey(item.article.id), kind: "item", groupIndex, itemIndex });
    }
  }

  return {
    groups,
    rows,
    rowIndexByKey,
    itemRowIndices,
    ordinalByArticleId,
    itemCount: itemRowIndices.length,
    selectedOrdinal,
  };
}

function estimateFor(key: string, estimates: ArticleListRowEstimates): number {
  return key.startsWith(HEADER_ROW_KEY_PREFIX) ? estimates.header : estimates.item;
}

export function sizeOfKey(key: string, sizes: ArticleListRowSizes, estimates: ArticleListRowEstimates): number {
  return sizes.get(key) ?? estimateFor(key, estimates);
}

export function computeArticleListRowStarts(
  rows: readonly ArticleListWindowRow[],
  sizes: ArticleListRowSizes,
  estimates: ArticleListRowEstimates,
): { starts: number[]; total: number } {
  const starts: number[] = [];
  let total = 0;
  for (const row of rows) {
    starts.push(total);
    total += sizeOfKey(row.key, sizes, estimates);
  }
  return { starts, total };
}

function countWhere(starts: readonly number[], predicate: (start: number) => boolean): number {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (predicate(starts[mid])) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

export function resolveArticleListWindowRange({
  starts,
  scrollTop,
  viewportHeight,
}: {
  starts: readonly number[];
  scrollTop: number;
  viewportHeight: number;
}): ArticleListWindowRange {
  const rowCount = starts.length;
  if (rowCount === 0) {
    return { start: 0, end: 0 };
  }

  const firstVisible = Math.max(0, countWhere(starts, (start) => start <= scrollTop) - 1);
  const endVisible = Math.max(
    firstVisible + 1,
    countWhere(starts, (start) => start < scrollTop + viewportHeight),
  );
  const start = Math.floor(Math.max(0, firstVisible - OVERSCAN_ROWS) / RANGE_STEP_ROWS) * RANGE_STEP_ROWS;
  const end = Math.min(rowCount, Math.ceil((endVisible + OVERSCAN_ROWS) / RANGE_STEP_ROWS) * RANGE_STEP_ROWS);
  return { start, end };
}

function buildGroupEntries(
  model: ArticleListWindowModel,
  groupIndex: number,
  firstOrdinal: number,
  rendered: readonly boolean[],
  sizes: ArticleListRowSizes,
  estimates: ArticleListRowEstimates,
): ArticleListWindowEntry[] {
  const entries: ArticleListWindowEntry[] = [];
  const hiddenRun = { start: -1, height: 0 };
  const flushHiddenRun = () => {
    if (hiddenRun.height > 0) {
      entries.push({ kind: "spacer", key: `spacer:${hiddenRun.start}`, height: hiddenRun.height });
    }
    hiddenRun.start = -1;
    hiddenRun.height = 0;
  };

  for (const [itemIndex, item] of model.groups[groupIndex].items.entries()) {
    const measureKey = articleRowKey(item.article.id);
    if (rendered[itemIndex]) {
      flushHiddenRun();
      entries.push({
        kind: "item",
        key: item.article.id,
        measureKey,
        itemIndex,
        ordinal: firstOrdinal + itemIndex,
      });
    } else {
      if (hiddenRun.start === -1) {
        hiddenRun.start = itemIndex;
      }
      hiddenRun.height += sizeOfKey(measureKey, sizes, estimates);
    }
  }
  flushHiddenRun();
  return entries;
}

function hiddenGroupHeight(
  model: ArticleListWindowModel,
  groupIndex: number,
  sizes: ArticleListRowSizes,
  estimates: ArticleListRowEstimates,
): number {
  const group = model.groups[groupIndex];
  let height = group.showLabel ? sizeOfKey(headerRowKey(group.id), sizes, estimates) : 0;
  for (const item of group.items) {
    height += sizeOfKey(articleRowKey(item.article.id), sizes, estimates);
  }
  return height;
}

export function buildArticleListWindowLayout({
  model,
  range,
  sizes,
  estimates,
  focusedArticleId,
}: {
  model: ArticleListWindowModel;
  range: ArticleListWindowRange | null;
  sizes: ArticleListRowSizes;
  estimates: ArticleListRowEstimates;
  focusedArticleId: string | null;
}): ArticleListWindowSegment[] {
  const focusedOrdinal = focusedArticleId === null ? -1 : (model.ordinalByArticleId.get(focusedArticleId) ?? -1);
  const isRendered = (ordinal: number) => {
    if (range === null) {
      return true;
    }
    const rowIndex = model.itemRowIndices[ordinal];
    return (
      (rowIndex >= range.start && rowIndex < range.end) ||
      ordinal === 0 ||
      ordinal === focusedOrdinal ||
      (model.selectedOrdinal !== -1 && Math.abs(ordinal - model.selectedOrdinal) <= 1)
    );
  };

  const segments: ArticleListWindowSegment[] = [];
  const hiddenGroups = { key: "", height: 0 };
  const flushHiddenGroups = () => {
    if (hiddenGroups.height > 0) {
      segments.push({ kind: "spacer", key: hiddenGroups.key, height: hiddenGroups.height });
    }
    hiddenGroups.key = "";
    hiddenGroups.height = 0;
  };

  let firstOrdinal = 0;
  for (const [groupIndex, group] of model.groups.entries()) {
    const rendered = group.items.map((_, itemIndex) => isRendered(firstOrdinal + itemIndex));
    if (range !== null && !rendered.includes(true)) {
      if (hiddenGroups.key === "") {
        hiddenGroups.key = `spacer:${group.id}`;
      }
      hiddenGroups.height += hiddenGroupHeight(model, groupIndex, sizes, estimates);
    } else {
      flushHiddenGroups();
      segments.push({
        kind: "group",
        key: `group:${group.id}`,
        groupIndex,
        headerMeasureKey: group.showLabel ? headerRowKey(group.id) : null,
        entries: buildGroupEntries(model, groupIndex, firstOrdinal, rendered, sizes, estimates),
      });
    }
    firstOrdinal += group.items.length;
  }
  flushHiddenGroups();
  return segments;
}

export function averageArticleRowSize(updates: readonly ArticleListRowSizeUpdate[]): number | null {
  const articleSizes = updates.filter((update) => update.key.startsWith(ARTICLE_ROW_KEY_PREFIX));
  if (articleSizes.length === 0) {
    return null;
  }
  return articleSizes.reduce((sum, update) => sum + update.size, 0) / articleSizes.length;
}
