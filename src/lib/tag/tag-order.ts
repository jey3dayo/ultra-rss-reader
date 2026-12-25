export type TagMoveDirection = "up" | "down";

export type TagOrderMove = {
  orderedIds: string[];
  position: number;
};

export function buildTagOrderAfterMove(
  ids: readonly string[],
  tagId: string,
  direction: TagMoveDirection,
): TagOrderMove | null {
  const currentIndex = ids.indexOf(tagId);
  if (currentIndex < 0) return null;
  const targetIndex = currentIndex + (direction === "up" ? -1 : 1);
  if (targetIndex < 0 || targetIndex >= ids.length) return null;
  const orderedIds = ids.slice();
  orderedIds.splice(currentIndex, 1);
  orderedIds.splice(targetIndex, 0, tagId);
  return { orderedIds, position: targetIndex + 1 };
}

export function buildTagOrderAfterDrop(
  ids: readonly string[],
  tagId: string,
  insertionIndex: number,
): TagOrderMove | null {
  const currentIndex = ids.indexOf(tagId);
  if (currentIndex < 0) return null;
  const targetIndex = insertionIndex > currentIndex ? insertionIndex - 1 : insertionIndex;
  const clampedTargetIndex = Math.max(0, Math.min(targetIndex, ids.length - 1));
  if (clampedTargetIndex === currentIndex) return null;
  const orderedIds = ids.slice();
  orderedIds.splice(currentIndex, 1);
  orderedIds.splice(clampedTargetIndex, 0, tagId);
  return { orderedIds, position: clampedTargetIndex + 1 };
}
