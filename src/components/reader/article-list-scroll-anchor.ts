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
}: {
  model: ArticleListWindowModel;
  sizes: ArticleListRowSizes;
  estimates: ArticleListRowEstimates;
  updates: readonly ArticleListRowSizeUpdate[];
  scrollTop: number;
}): number {
  const { starts } = computeArticleListRowStarts(model.rows, sizes, estimates);
  let correction = 0;
  for (const update of updates) {
    const rowIndex = model.rowIndexByKey.get(update.key);
    if (rowIndex !== undefined && starts[rowIndex] < scrollTop) {
      correction += update.size - sizeOfKey(update.key, sizes, estimates);
    }
  }
  return correction;
}
