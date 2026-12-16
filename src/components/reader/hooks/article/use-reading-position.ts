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
    let pending: ((owner: typeof state) => void) | null = null;
    const commitPending = (owner: typeof state) => {
      window.clearTimeout(timer);
      const commit = pending;
      pending = null;
      commit?.(owner);
    };
    const flush = () => commitPending(useUiStore.getState());
    const unsubscribe = useUiStore.subscribe((current, previous) => {
      if (
        pending &&
        previous.selectedArticleId === articleId &&
        current.selectedArticleId !== articleId &&
        current.selectedAccountId === accountId &&
        current.selection === previous.selection &&
        current.viewMode === previous.viewMode &&
        !current.readingResume &&
        !current.subscriptionsWorkspace &&
        !current.settingsOpen &&
        (current.contentMode === "reader" || current.contentMode === "empty")
      )
        commitPending(previous);
    });
    const releaseAnchor = () => {
      stopAligning?.();
      stopAligning = undefined;
    };
    const schedule = () => {
      const owner = useUiStore.getState();
      if (!isReaderActive(owner, articleId, accountId)) return;
      releaseAnchor();
      const anchor = captureReadingAnchor(viewport);
      if (!anchor) return;
      window.clearTimeout(timer);
      const generation = readingPositionGeneration();
      const { selection, viewMode } = owner;
      pending = (current) => {
        if (
          generation !== readingPositionGeneration() ||
          !isReaderActive(current, articleId, accountId) ||
          current.selection !== selection ||
          current.viewMode !== viewMode ||
          current.readingResume !== owner.readingResume ||
          !viewport.isConnected ||
          viewport.closest('[inert], [aria-hidden="true"]')
        )
          return;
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

    let dragging: number | null = null;
    let intentUntil = 0;
    let direction = 0;
    let previousTop = viewport.scrollTop;
    let previousHeight = viewport.scrollHeight;
    const start = (delta = 0) => {
      direction = delta;
      intentUntil = performance.now() + gestureWindow;
      previousTop = viewport.scrollTop;
      previousHeight = viewport.scrollHeight;
    };
    const stop = () => {
      intentUntil = 0;
      direction = 0;
    };
    const startKeyboardScroll = (delta: number) => {
      if (delta < 0 ? viewport.scrollTop > 0 : viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight) {
        start(delta);
      } else stop();
    };
    const onIntent = (event: Event) => {
      if (event instanceof CustomEvent && (event.detail === 1 || event.detail === -1))
        startKeyboardScroll(event.detail);
    };
    const onTouchMove = () => start();
    const onScroll = () => {
      if (
        (dragging === null && performance.now() >= intentUntil) ||
        (direction !== 0 && Math.sign(viewport.scrollTop - previousTop) !== direction) ||
        viewport.scrollTop === previousTop
      )
        return;
      previousTop = viewport.scrollTop;
      if (previousHeight !== viewport.scrollHeight) {
        previousHeight = viewport.scrollHeight;
        return;
      }
      schedule();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        ["PageUp", "PageDown", "Home", "End"].includes(event.key)
      )
        startKeyboardScroll(event.key === "Home" || event.key === "PageUp" ? -1 : 1);
      else stop();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target !== viewport || event.offsetX < viewport.clientWidth || event.button !== 0) return;
      dragging = event.pointerId;
      start();
    };
    const endDrag = (event: PointerEvent) => {
      if (dragging !== event.pointerId) return;
      onScroll();
      cancelDrag();
    };
    const cancelDrag = () => {
      dragging = null;
      stop();
    };

    viewport.addEventListener(READER_SCROLL_INTENT, onIntent);
    viewport.addEventListener("touchmove", onTouchMove, { passive: true });
    viewport.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", endDrag, true);
    window.addEventListener("pointercancel", endDrag, true);
    window.addEventListener("blur", cancelDrag);
    document.addEventListener("focusin", stop, true);
    viewport.addEventListener("keydown", onKeyDown);
    viewport.addEventListener("scroll", onScroll, { passive: true });
    viewport.addEventListener("scrollend", stop);
    window.addEventListener("pagehide", flush);
    return () => {
      releaseAnchor();
      window.clearTimeout(timer);
      queue.current = null;
      viewport.removeEventListener(READER_SCROLL_INTENT, onIntent);
      viewport.removeEventListener("touchmove", onTouchMove);
      unsubscribe();
      viewport.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", endDrag, true);
      window.removeEventListener("pointercancel", endDrag, true);
      window.removeEventListener("blur", cancelDrag);
      document.removeEventListener("focusin", stop, true);
      viewport.removeEventListener("keydown", onKeyDown);
      viewport.removeEventListener("scroll", onScroll);
      viewport.removeEventListener("scrollend", stop);
      window.removeEventListener("pagehide", flush);
    };
  }, [accountId, articleId, resume, viewportRef]);

  return onManualScroll;
}
