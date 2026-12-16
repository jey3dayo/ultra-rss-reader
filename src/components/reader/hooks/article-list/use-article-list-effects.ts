import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import type { ArticleDto } from "@/api/tauri-commands";
import { queryElementByDataAttribute } from "@/lib/dom/data-attribute";
import type { ContentMode, FocusedPane } from "@/lib/layout/layout-state.types";
import { scheduleReaderFocusFrame } from "@/lib/reader-focus";
import type { ArticleListSelection } from "./article-list-controller.types";

type UseArticleListEffectsParams = {
  selection: ArticleListSelection;
  scrollToTopOnChange: string;
  listRef: RefObject<HTMLDivElement | null>;
  viewportRef: RefObject<HTMLDivElement | null>;
  filteredArticles: ArticleDto[];
  focusedPane: FocusedPane;
  contentMode: ContentMode;
  selectedArticleId: string | null;
  isPrimarySourceLoading: boolean;
  isSearchLoading: boolean;
  clearArticle: () => void;
  closeBrowser: () => void;
};

export function useArticleListEffects({
  selection,
  scrollToTopOnChange,
  listRef,
  viewportRef,
  filteredArticles,
  focusedPane,
  contentMode,
  selectedArticleId,
  isPrimarySourceLoading,
  isSearchLoading,
  clearArticle,
  closeBrowser,
}: UseArticleListEffectsParams) {
  const selectedArticleClearGenerationRef = useRef(0);
  const isListDataLoading = isPrimarySourceLoading || isSearchLoading;

  useEffect(() => {
    selectedArticleClearGenerationRef.current += 1;
    const selectedArticleClearGeneration = selectedArticleClearGenerationRef.current;

    if (!selectedArticleId || isListDataLoading) {
      return;
    }

    const isSelectedArticleVisible = filteredArticles.some((article) => article.id === selectedArticleId);
    if (!isSelectedArticleVisible) {
      return scheduleReaderFocusFrame(() => {
        if (selectedArticleClearGenerationRef.current !== selectedArticleClearGeneration) {
          return;
        }

        const currentSelectedArticleId = selectedArticleId;
        const selectedArticleStillMissing = !filteredArticles.some(
          (article) => article.id === currentSelectedArticleId,
        );
        if (!isListDataLoading && selectedArticleStillMissing) {
          if (contentMode === "browser") {
            closeBrowser();
          }
          clearArticle();
        }
      });
    }
  }, [clearArticle, closeBrowser, contentMode, filteredArticles, isListDataLoading, selectedArticleId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll to top when selection changes
  useEffect(() => {
    if (scrollToTopOnChange === "true" && viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- accepted risk (stable ref object, adding it changes nothing), docs/react-doctor-warning-classification-249.md#effect-without-deps（C. 依存が本当に無い 1 件）
  }, [selection, scrollToTopOnChange]);

  useEffect(() => {
    if (focusedPane !== "list" || isListDataLoading) {
      return;
    }

    const targetArticleId = selectedArticleId ?? filteredArticles[0]?.id;
    if (!targetArticleId) {
      return;
    }

    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLElement &&
      (activeElement.closest("[data-reader-tag-filter]") ||
        activeElement.tagName === "INPUT" ||
        activeElement.tagName === "TEXTAREA" ||
        activeElement.isContentEditable)
    ) {
      return;
    }

    const targetRow = listRef.current
      ? queryElementByDataAttribute<HTMLElement>(listRef.current, "data-article-id", targetArticleId)
      : null;
    if (!targetRow || targetRow === activeElement) {
      return;
    }

    const cleanupFocusTargetRow = scheduleReaderFocusFrame(() => {
      const currentTargetRow = listRef.current
        ? queryElementByDataAttribute<HTMLElement>(listRef.current, "data-article-id", targetArticleId)
        : null;
      if (!currentTargetRow || currentTargetRow !== targetRow) {
        return;
      }

      currentTargetRow.focus({ preventScroll: true });
      currentTargetRow.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    });

    return cleanupFocusTargetRow;
  }, [filteredArticles, focusedPane, isListDataLoading, listRef, selectedArticleId]);
}
