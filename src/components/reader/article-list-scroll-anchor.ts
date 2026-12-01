import {
  type ArticleListRowEstimates,
  type ArticleListRowSizes,
  type ArticleListRowSizeUpdate,
  type ArticleListWindowModel,
  computeArticleListRowStarts,
  sizeOfKey,
} from "./article-list-window";

const END_TOLERANCE_PX = 1;

/** The viewport as the list last read it, before the layout that a batch of measurements describes. */
export type ArticleListSeenViewport = { scrollTop: number; isAtEnd: boolean };

export function isScrollAtEnd(scrollTop: number, maxScrollTop: number): boolean {
  return maxScrollTop > END_TOLERANCE_PX && scrollTop >= maxScrollTop - END_TOLERANCE_PX;
}

function sumSizeChangesAbove({
  model,
  sizes,
  estimates,
  updates,
  scrollTop,
  viewportHeight,
}: {
  model: ArticleListWindowModel;
  sizes: ArticleListRowSizes;
  estimates: ArticleListRowEstimates;
  updates: readonly ArticleListRowSizeUpdate[];
  scrollTop: number;
  viewportHeight: number;
}): number {
  const { starts } = computeArticleListRowStarts(model.rows, sizes, estimates);
  // A selected row in view is what keyboard navigation just scrolled to, so it stays put instead of the viewport top.
  const selectedStart = model.selectedOrdinal === -1 ? -1 : starts[model.itemRowIndices[model.selectedOrdinal]];
  const anchorStart =
    selectedStart >= scrollTop && selectedStart < scrollTop + viewportHeight ? selectedStart : scrollTop;
  let change = 0;
  for (const update of updates) {
    const rowIndex = model.rowIndexByKey.get(update.key);
    if (rowIndex !== undefined && starts[rowIndex] < anchorStart) {
      change += update.size - sizeOfKey(update.key, sizes, estimates);
    }
  }
  return change;
}

/** `sizes` must still hold the sizes from before `updates`; `scrollTop` and `maxScrollTop` are read after the layout. */
export function resolveScrollTopAfterMeasure({
  model,
  sizes,
  estimates,
  updates,
  scrollTop,
  viewportHeight,
  maxScrollTop,
  seen,
}: {
  model: ArticleListWindowModel;
  sizes: ArticleListRowSizes;
  estimates: ArticleListRowEstimates;
  updates: readonly ArticleListRowSizeUpdate[];
  scrollTop: number;
  viewportHeight: number;
  maxScrollTop: number;
  seen: ArticleListSeenViewport | null;
}): number {
  const isAtEnd = isScrollAtEnd(scrollTop, maxScrollTop);
  // A viewport seen at the end follows the end, unless it has moved up from there since.
  if (seen?.isAtEnd && (isAtEnd || scrollTop >= seen.scrollTop - END_TOLERANCE_PX)) {
    return maxScrollTop;
  }
  // Rows that shrank by more than the distance to the end made the browser clamp, so the position seen before is corrected.
  const wasClamped = seen !== null && isAtEnd && seen.scrollTop > scrollTop + END_TOLERANCE_PX;
  const base = wasClamped ? seen.scrollTop : scrollTop;
  const change = sumSizeChangesAbove({ model, sizes, estimates, updates, scrollTop: base, viewportHeight });
  // With no earlier position to go by, a viewport at the end whose rows shrank is where the browser clamped it.
  return !wasClamped && isAtEnd && change < 0 ? scrollTop : base + change;
}
