import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type ArticleListRowBatchHandler, createArticleListRowMeasurer } from "../../article-list-row-measurer";
import { computeScrollAnchorCorrection, supportsScrollAnchoring } from "../../article-list-scroll-anchor";
import {
  ARTICLE_LIST_HEADER_ESTIMATE_HEIGHT_PX,
  ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX,
  ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT,
  type ArticleListRowEstimates,
  type ArticleListRowSizeUpdate,
  type ArticleListWindowGroup,
  type ArticleListWindowModel,
  type ArticleListWindowRange,
  averageArticleRowSize,
  buildArticleListWindowLayout,
  computeArticleListRowStarts,
  createArticleListWindowModel,
  resolveArticleListWindowRange,
} from "../../article-list-window";
import { useArticleListFocusedRow } from "./use-article-list-focused-row";

const ALL_ROWS_RANGE: ArticleListWindowRange = { start: 0, end: Number.POSITIVE_INFINITY };
const END_TOLERANCE_PX = 1;

function initialViewportHeight(): number {
  return typeof window === "undefined" ? 0 : window.innerHeight;
}

type UseArticleListWindowParams = {
  groups: readonly ArticleListWindowGroup[];
  scrollElementRef: RefObject<HTMLElement | null> | undefined;
};

export function useArticleListWindow({ groups, scrollElementRef }: UseArticleListWindowParams) {
  const model = useMemo(() => createArticleListWindowModel(groups), [groups]);
  const [measurer] = useState(createArticleListRowMeasurer);
  const { sizes } = measurer;
  const [itemEstimate, setItemEstimate] = useState(ARTICLE_LIST_ITEM_ESTIMATE_HEIGHT_PX);
  const isEstimateLockedRef = useRef(false);
  const estimates = useMemo<ArticleListRowEstimates>(
    () => ({ item: itemEstimate, header: ARTICLE_LIST_HEADER_ESTIMATE_HEIGHT_PX }),
    [itemEstimate],
  );
  const isWindowed = scrollElementRef !== undefined && model.itemCount > ARTICLE_LIST_WINDOW_MIN_ITEM_COUNT;
  const [range, setRange] = useState(() =>
    isWindowed
      ? resolveArticleListWindowRange({
          starts: computeArticleListRowStarts(model.rows, sizes, estimates).starts,
          scrollTop: 0,
          viewportHeight: initialViewportHeight(),
        })
      : ALL_ROWS_RANGE,
  );
  const focusedArticleId = useArticleListFocusedRow(scrollElementRef);
  const hasScrollElement = scrollElementRef !== undefined;
  const modelSeenAtEndRef = useRef<ArticleListWindowModel | null>(null);

  const updateRange = useCallback(() => {
    const scrollElement = scrollElementRef?.current;
    if (!scrollElement) {
      return;
    }
    const next = resolveArticleListWindowRange({
      starts: computeArticleListRowStarts(model.rows, sizes, estimates).starts,
      scrollTop: scrollElement.scrollTop,
      viewportHeight: scrollElement.clientHeight,
    });
    setRange((current) => (current.start === next.start && current.end === next.end ? current : next));
    const maxScrollTop = scrollElement.scrollHeight - scrollElement.clientHeight;
    const isAtEnd = maxScrollTop > END_TOLERANCE_PX && scrollElement.scrollTop >= maxScrollTop - END_TOLERANCE_PX;
    modelSeenAtEndRef.current = isAtEnd ? model : null;
  }, [model, scrollElementRef, sizes, estimates]);

  // An ancestor's DOM ref is not attached yet when a descendant's layout effect first runs.
  useEffect(() => {
    const scrollElement = scrollElementRef?.current;
    if (!isWindowed || !scrollElement) {
      return;
    }

    updateRange();
    scrollElement.addEventListener("scroll", updateRange, { passive: true });
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateRange);
    resizeObserver?.observe(scrollElement);
    return () => {
      scrollElement.removeEventListener("scroll", updateRange);
      resizeObserver?.disconnect();
    };
  }, [isWindowed, scrollElementRef, updateRange]);

  const batchHandler = useMemo<ArticleListRowBatchHandler>(
    () => ({
      beforeApply: (updates: ArticleListRowSizeUpdate[]) => {
        if (!isEstimateLockedRef.current) {
          const average = averageArticleRowSize(updates);
          if (average !== null) {
            isEstimateLockedRef.current = true;
            setItemEstimate(average);
          }
        }

        const scrollElement = scrollElementRef?.current;
        if (!isWindowed || !scrollElement) {
          return;
        }
        // Rows measured at the end move the end, so a viewport seen there follows it. Rows added since then must not pull it along.
        if (modelSeenAtEndRef.current === model) {
          scrollElement.scrollTop = scrollElement.scrollHeight - scrollElement.clientHeight;
          return;
        }
        if (supportsScrollAnchoring()) {
          return;
        }
        const correction = computeScrollAnchorCorrection({
          model,
          sizes,
          estimates,
          updates,
          scrollTop: scrollElement.scrollTop,
          viewportHeight: scrollElement.clientHeight,
          maxScrollTop: scrollElement.scrollHeight - scrollElement.clientHeight,
        });
        if (correction !== 0) {
          scrollElement.scrollTop += correction;
        }
      },
      // Measured rows can be shorter than estimated, which leaves the viewport short of rows with no scroll event to follow.
      afterApply: () => {
        if (isWindowed) {
          updateRange();
        }
      },
    }),
    [isWindowed, model, scrollElementRef, sizes, estimates, updateRange],
  );

  useLayoutEffect(() => {
    measurer.setBatchHandler(batchHandler);
    return () => measurer.setBatchHandler(null);
  }, [measurer, batchHandler]);

  useEffect(() => (hasScrollElement ? measurer.connect() : undefined), [measurer, hasScrollElement]);

  const segments = useMemo(
    () =>
      buildArticleListWindowLayout({
        model,
        range: isWindowed ? range : null,
        sizes,
        estimates,
        focusedArticleId,
      }),
    [model, isWindowed, range, sizes, estimates, focusedArticleId],
  );

  // Rows are measured in the commit that renders them, so no other code reads a layout the scroll correction has not caught up with.
  useLayoutEffect(() => {
    if (isWindowed) {
      measurer.measureNow();
    }
  });

  return { segments, isWindowed, itemCount: model.itemCount, measure: measurer.register };
}
