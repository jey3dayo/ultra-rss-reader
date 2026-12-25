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
};

type TagListDragState = {
  tracking: boolean;
  draggedId: string | null;
  insertionIndex: number | null;
};

const initialTagListDragState: TagListDragState = {
  tracking: false,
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
  const latestRef = useRef({ enabled, itemIds, onDrop });

  useLayoutEffect(() => {
    latestRef.current = { enabled, itemIds, onDrop };
  });

  const clearPointerTracking = useCallback(() => {
    pointerDragRef.current = null;
    setState(initialTagListDragState);
  }, []);

  const handlePointerDown = useCallback(
    (tagId: string, event: ReactPointerEvent<HTMLButtonElement>) => {
      if (!enabled || event.button !== 0) return;
      pointerDragRef.current = {
        tagId,
        ...createTreePointerDragSession(event.pointerId, event.clientX, event.clientY),
        dropTarget: null,
      };
      setState({ tracking: true, draggedId: null, insertionIndex: null });
    },
    [enabled],
  );

  useEffect(() => {
    if (!enabled) clearPointerTracking();
  }, [clearPointerTracking, enabled]);

  useEffect(() => {
    if (state.draggedId !== null && !itemIds.includes(state.draggedId)) clearPointerTracking();
  }, [clearPointerTracking, itemIds, state.draggedId]);

  useEffect(() => {
    if (!state.tracking) return;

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
      if (session.isDragging && !shouldCancel && session.dropTarget) {
        latestRef.current.onDrop(session.tagId, session.dropTarget.insertionIndex);
      }
      clearPointerTracking();
    };

    const handlePointerMove = (event: PointerEvent) => {
      const session = getMatchingTreePointerDragSession(pointerDragRef.current, event.pointerId);
      if (!session) return;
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

    return bindWindowEvents([
      { type: "pointermove", listener: createPointerEventListener(handlePointerMove) },
      { type: "pointerup", listener: createPointerEventListener(handlePointerUp) },
      { type: "pointercancel", listener: createPointerEventListener(handlePointerCancel) },
      { type: "keydown", listener: createKeyboardEventListener(handleEscape), options: { capture: true } },
      { type: "blur", listener: handleWindowBlur },
    ]);
  }, [clearPointerTracking, state.tracking]);

  return {
    listRef,
    draggedId: state.draggedId,
    insertionIndex: state.insertionIndex,
    handlePointerDown,
  };
}
