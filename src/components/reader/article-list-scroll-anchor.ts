import {
  type ArticleListRowEstimates,
  type ArticleListRowSizes,
  type ArticleListRowSizeUpdate,
  type ArticleListWindowModel,
  computeArticleListRowStarts,
  sizeOfKey,
} from "./article-list-window";

export function supportsScrollAnchoring(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("overflow-anchor", "auto");
}

export function computeScrollAnchorCorrection({
  model,
  sizes,
  estimates,
  updates,
  scrollTop,
  viewportHeight,
  maxScrollTop,
}: {
  model: ArticleListWindowModel;
  sizes: ArticleListRowSizes;
  estimates: ArticleListRowEstimates;
  updates: readonly ArticleListRowSizeUpdate[];
  scrollTop: number;
  viewportHeight: number;
  maxScrollTop: number;
}): number {
  const { starts } = computeArticleListRowStarts(model.rows, sizes, estimates);
  // A selected row in view is what keyboard navigation just scrolled to, so it stays put instead of the viewport top.
  const selectedStart = model.selectedOrdinal === -1 ? -1 : starts[model.itemRowIndices[model.selectedOrdinal]];
  const anchorStart =
    selectedStart >= scrollTop && selectedStart < scrollTop + viewportHeight ? selectedStart : scrollTop;
  let correction = 0;
  for (const update of updates) {
    const rowIndex = model.rowIndexByKey.get(update.key);
    if (rowIndex !== undefined && starts[rowIndex] < anchorStart) {
      correction += update.size - sizeOfKey(update.key, sizes, estimates);
    }
  }
  // Rows shrinking at the end of the list already made the browser clamp scrollTop; correcting again would leave the end.
  return correction < 0 && scrollTop >= maxScrollTop - 1 ? 0 : correction;
}
