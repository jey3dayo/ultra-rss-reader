const POINTER_DRAG_THRESHOLD = 6;

export type TreePointerDragSession = {
  pointerId: number;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
  isDragging: boolean;
};

export function createTreePointerDragSession(
  pointerId: number,
  clientX: number,
  clientY: number,
): TreePointerDragSession {
  return {
    pointerId,
    originX: clientX,
    originY: clientY,
    currentX: clientX,
    currentY: clientY,
    isDragging: false,
  };
}

export function updateTreePointerDragSessionPosition(
  session: TreePointerDragSession,
  clientX: number,
  clientY: number,
) {
  session.currentX = clientX;
  session.currentY = clientY;
}

export function shouldStartTreePointerDrag(session: TreePointerDragSession, clientX: number, clientY: number): boolean {
  return Math.hypot(clientX - session.originX, clientY - session.originY) >= POINTER_DRAG_THRESHOLD;
}

export function getMatchingTreePointerDragSession<T extends TreePointerDragSession>(
  session: T | null,
  pointerId: number,
): T | null {
  if (!session || session.pointerId !== pointerId) {
    return null;
  }

  return session;
}
