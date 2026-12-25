import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  isSameVerticalReorderDropTarget,
  resolveVerticalReorderInsertionIndex,
  type VerticalReorderDropTarget,
} from "@/lib/reorder/vertical-reorder";
import { applyDragEdgeAutoScroll } from "@/lib/sidebar/drag-edge-auto-scroll";
import {
  createTreePointerDragSession,
  getMatchingTreePointerDragSession,
  shouldStartTreePointerDrag,
  type TreePointerDragSession,
  updateTreePointerDragSessionPosition,
} from "@/lib/sidebar/tree-pointer-drag-session";
import { bindWindowEvents, createKeyboardEventListener, createPointerEventListener } from "@/lib/window/window-events";

type TagListDragSession = TreePointerDragSession & {
  tagId: string;
  dropTarget: VerticalReorderDropTarget;
  cancelled: boolean;
};

type TagListDragState = {
  draggedId: string | null;
  insertionIndex: number | null;
};

const initialTagListDragState: TagListDragState = {
  draggedId: null,
  insertionIndex: null,
};

export function useTagListDrag({
  enabled,
  itemIds,
  onDrop,
}: {
  enabled: boolean;
  itemIds: readonly string[];
  onDrop: (tagId: string, insertionIndex: number) => void;
}): {
  listRef: RefObject<HTMLUListElement | null>;
  draggedId: string | null;
  insertionIndex: number | null;
  handlePointerDown: (tagId: string, event: ReactPointerEvent<HTMLButtonElement>) => void;
} {
  const [state, setState] = useState<TagListDragState>(initialTagListDragState);
  const listRef = useRef<HTMLUListElement>(null);
  const pointerDragRef = useRef<TagListDragSession | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const latestRef = useRef({ enabled, itemIds, onDrop });

  useLayoutEffect(() => {
    latestRef.current = { enabled, itemIds, onDrop };
    const session = pointerDragRef.current;
    if (session && (!enabled || !itemIds.includes(session.tagId))) {
      session.cancelled = true;
      session.dropTarget = null;
    }
  });

  const clearPointerTracking = useCallback(() => {
    pointerDragRef.current = null;
    const cleanup = cleanupRef.current;
    cleanupRef.current = null;
    cleanup?.();
    setState(initialTagListDragState);
  }, []);

  useEffect(
    () => () => {
      pointerDragRef.current = null;
      const cleanup = cleanupRef.current;
      cleanupRef.current = null;
      cleanup?.();
    },
    [],
  );

  const handlePointerDown = useCallback(
    (tagId: string, event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!enabled || event.button !== 0) return;
      cleanupRef.current?.();
      pointerDragRef.current = {
        tagId,
        ...createTreePointerDragSession(event.pointerId, event.clientX, event.clientY),
        dropTarget: null,
        cancelled: false,
      };
      setState(initialTagListDragState);

      const getTargets = () => {
        const list = listRef.current;
        if (!list) return [];
        return Array.from(list.querySelectorAll<HTMLElement>('[data-tag-reorder-target="true"]'));
      };
      const getScrollContainer = () => {
        const container = listRef.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null;
        if (!container) return null;
        const rect = container.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 ? container : null;
      };

      const finishPointerDrag = (shouldCancel: boolean) => {
        const session = pointerDragRef.current;
        if (!session) return;
        const latest = latestRef.current;
        if (
          session.isDragging &&
          !shouldCancel &&
          !session.cancelled &&
          session.dropTarget &&
          latest.enabled &&
          latest.itemIds.includes(session.tagId)
        ) {
          latest.onDrop(session.tagId, session.dropTarget.insertionIndex);
        }
        clearPointerTracking();
      };

      const handlePointerMove = (event: PointerEvent) => {
        const session = getMatchingTreePointerDragSession(pointerDragRef.current, event.pointerId);
        if (!session) return;
        const latest = latestRef.current;
        if (session.cancelled || !latest.enabled || !latest.itemIds.includes(session.tagId)) {
          finishPointerDrag(true);
          return;
        }
        updateTreePointerDragSessionPosition(session, event.clientX, event.clientY);
        if (!session.isDragging && shouldStartTreePointerDrag(session, event.clientX, event.clientY)) {
          session.isDragging = true;
          setState((current) => ({ ...current, draggedId: session.tagId }));
        }
        if (!session.isDragging) return;
        const scrollContainer = getScrollContainer();
        applyDragEdgeAutoScroll({ clientY: event.clientY, scrollContainer });
        const nextTarget = resolveVerticalReorderInsertionIndex(
          event.clientX,
          event.clientY,
          getTargets(),
          scrollContainer,
        );
        if (!isSameVerticalReorderDropTarget(session.dropTarget, nextTarget)) {
          session.dropTarget = nextTarget;
          setState((current) => ({
            ...current,
            insertionIndex: nextTarget?.insertionIndex ?? null,
          }));
        }
      };

      const handlePointerUp = (event: PointerEvent) => {
        if (!getMatchingTreePointerDragSession(pointerDragRef.current, event.pointerId)) return;
        finishPointerDrag(false);
      };

      const handlePointerCancel = (event: PointerEvent) => {
        if (!getMatchingTreePointerDragSession(pointerDragRef.current, event.pointerId)) return;
        finishPointerDrag(true);
      };

      const handleEscape = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !pointerDragRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        finishPointerDrag(true);
      };

      const handleWindowBlur = () => {
        if (!pointerDragRef.current) return;
        finishPointerDrag(true);
      };

      cleanupRef.current = bindWindowEvents([
        { type: "pointermove", listener: createPointerEventListener(handlePointerMove) },
        { type: "pointerup", listener: createPointerEventListener(handlePointerUp) },
        { type: "pointercancel", listener: createPointerEventListener(handlePointerCancel) },
        { type: "keydown", listener: createKeyboardEventListener(handleEscape), options: { capture: true } },
        { type: "blur", listener: handleWindowBlur },
      ]);
    },
    [clearPointerTracking, enabled],
  );

  const cancelled = pointerDragRef.current?.cancelled ?? false;
  const draggedId =
    enabled && !cancelled && state.draggedId !== null && itemIds.includes(state.draggedId) ? state.draggedId : null;

  return {
    listRef,
    draggedId,
    insertionIndex: draggedId !== null ? state.insertionIndex : null,
    handlePointerDown,
  };
}
