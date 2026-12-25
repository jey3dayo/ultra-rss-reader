export type VerticalReorderDropTarget = {
  insertionIndex: number;
} | null;

export function isSameVerticalReorderDropTarget(
  left: VerticalReorderDropTarget,
  right: VerticalReorderDropTarget,
): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return left.insertionIndex === right.insertionIndex;
}

function isPointInsideRect(rect: DOMRect, clientX: number, clientY: number): boolean {
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

export function resolveVerticalReorderInsertionIndex(
  clientX: number,
  clientY: number,
  targets: readonly HTMLElement[],
  clipContainer: HTMLElement | null = null,
): VerticalReorderDropTarget {
  if (targets.length === 0) {
    return null;
  }
  if (clipContainer && !isPointInsideRect(clipContainer.getBoundingClientRect(), clientX, clientY)) {
    return null;
  }

  const bounds = targets.reduce(
    (accumulator, target) => {
      const rect = target.getBoundingClientRect();
      return {
        top: Math.min(accumulator.top, rect.top),
        right: Math.max(accumulator.right, rect.right),
        bottom: Math.max(accumulator.bottom, rect.bottom),
        left: Math.min(accumulator.left, rect.left),
      };
    },
    {
      top: Number.POSITIVE_INFINITY,
      right: Number.NEGATIVE_INFINITY,
      bottom: Number.NEGATIVE_INFINITY,
      left: Number.POSITIVE_INFINITY,
    },
  );

  if (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom) {
    return null;
  }

  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    if (!target) continue;
    const rect = target.getBoundingClientRect();
    const midpoint = rect.top + rect.height / 2;
    if (clientY < midpoint) {
      return { insertionIndex: index };
    }
  }

  return { insertionIndex: targets.length };
}
