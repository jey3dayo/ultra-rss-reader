import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { READING_POSITION_VERSION } from "@/constants/storage";
import { READER_SCROLL_INTENT } from "@/lib/reader/reader-content-scroll";
import { captureReadingAnchor, restoreReadingAnchor } from "@/lib/reader/reading-anchor";
import { readingPositionGeneration, saveReadingPosition } from "@/lib/reader/reading-position-storage";
import type { ReadingPosition } from "@/schemas/reading-position";
import { useUiStore } from "@/stores/ui-store";

const gestureWindow = 400;
const saveDelay = 120;

function isReaderActive(state: ReturnType<typeof useUiStore.getState>, articleId: string, accountId: string) {
  return (
    state.selectedArticleId === articleId &&
    state.selectedAccountId === accountId &&
    state.articleEngagement === "reading" &&
    state.contentMode === "reader" &&
    !state.settingsOpen &&
    !state.subscriptionsWorkspace &&
    !state.commandPaletteOpen
  );
}

export function useReadingPosition(
  viewportRef: RefObject<HTMLElement | null>,
  articleId: string,
  accountId: string | undefined,
) {
  const resume = useUiStore((state) => state.readingResume);
  const activated = useRef<ReadingPosition | null>(null);
  const queue = useRef<(() => void) | null>(null);
  const onManualScroll = useCallback(() => queue.current?.(), []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !accountId) return;
    const state = useUiStore.getState();
    let stopAligning: (() => void) | undefined;
    if (
      resume?.articleId === articleId &&
      resume.accountId === accountId &&
      isReaderActive(state, articleId, accountId) &&
      (activated.current === resume || !state.articleReaderScrollPositions.has(articleId))
    ) {
      activated.current = resume;
      stopAligning = restoreReadingAnchor(viewport, resume.anchor);
      if (state.focusedPane === "content") {
        viewport.closest<HTMLElement>('[data-article-content-pane="true"]')?.focus({ preventScroll: true });
      }
    }

    let timer: number | undefined;
    let pending: (() => void) | null = null;
    const flush = () => {
      window.clearTimeout(timer);
      const commit = pending;
      pending = null;
      commit?.();
    };
    const releaseAnchor = () => {
      stopAligning?.();
      stopAligning = undefined;
    };
    const schedule = () => {
      const owner = useUiStore.getState();
      if (!isReaderActive(owner, articleId, accountId)) return;
      releaseAnchor();
      window.clearTimeout(timer);
      const generation = readingPositionGeneration();
      const { scrollTop, scrollHeight, clientWidth } = viewport;
      const { selection, viewMode } = owner;
      pending = () => {
        const current = useUiStore.getState();
        if (
          generation !== readingPositionGeneration() ||
          !isReaderActive(current, articleId, accountId) ||
          current.selection !== selection ||
          current.viewMode !== viewMode ||
          current.readingResume !== owner.readingResume ||
          !viewport.isConnected ||
          viewport.closest('[inert], [aria-hidden="true"]') ||
          scrollTop !== viewport.scrollTop ||
          scrollHeight !== viewport.scrollHeight ||
          clientWidth !== viewport.clientWidth
        )
          return;
        const anchor = captureReadingAnchor(viewport);
        if (!anchor) return;
        saveReadingPosition({
          version: READING_POSITION_VERSION,
          accountId,
          articleId,
          selection,
          viewMode,
          retained: current.retainedArticleIds.has(articleId),
          anchor,
        });
      };
      timer = window.setTimeout(flush, saveDelay);
    };
    queue.current = schedule;

    let intentUntil = 0;
    let previousTop = viewport.scrollTop;
    let previousHeight = viewport.scrollHeight;
    const start = () => {
      releaseAnchor();
      intentUntil = performance.now() + gestureWindow;
      previousTop = viewport.scrollTop;
      previousHeight = viewport.scrollHeight;
    };
    const stop = () => {
      intentUntil = 0;
    };
    const onScroll = () => {
      if (
        performance.now() >= intentUntil ||
        viewport.scrollHeight !== previousHeight ||
        viewport.scrollTop === previousTop
      )
        return;
      previousTop = viewport.scrollTop;
      schedule();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        ["PageUp", "PageDown", "Home", "End"].includes(event.key)
      )
        start();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target === viewport && event.offsetX >= viewport.clientWidth) start();
    };

    viewport.addEventListener(READER_SCROLL_INTENT, start);
    viewport.addEventListener("touchmove", start, { passive: true });
    viewport.addEventListener("pointerdown", onPointerDown);
    viewport.addEventListener("keydown", onKeyDown);
    viewport.addEventListener("scroll", onScroll, { passive: true });
    viewport.addEventListener("scrollend", stop);
    window.addEventListener("pagehide", flush);
    return () => {
      releaseAnchor();
      window.clearTimeout(timer);
      queue.current = null;
      viewport.removeEventListener(READER_SCROLL_INTENT, start);
      viewport.removeEventListener("touchmove", start);
      viewport.removeEventListener("pointerdown", onPointerDown);
      viewport.removeEventListener("keydown", onKeyDown);
      viewport.removeEventListener("scroll", onScroll);
      viewport.removeEventListener("scrollend", stop);
      window.removeEventListener("pagehide", flush);
    };
  }, [accountId, articleId, resume, viewportRef]);

  return onManualScroll;
}
