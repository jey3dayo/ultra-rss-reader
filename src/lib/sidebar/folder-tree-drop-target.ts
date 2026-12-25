import {
  isSameVerticalReorderDropTarget,
  resolveVerticalReorderInsertionIndex,
  type VerticalReorderDropTarget,
} from "@/lib/reorder/vertical-reorder";

export const FOLDER_REORDER_TARGET_ATTRIBUTE = "data-folder-reorder-target";
export const FOLDER_REORDER_FOLDER_ID_ATTRIBUTE = "data-folder-reorder-folder-id";

export type FolderReorderDropTarget = VerticalReorderDropTarget;

export function isSameFolderReorderDropTarget(left: FolderReorderDropTarget, right: FolderReorderDropTarget): boolean {
  return isSameVerticalReorderDropTarget(left, right);
}

function getFolderReorderTargets(): HTMLElement[] {
  if (typeof document === "undefined") {
    return [];
  }

  return Array.from(document.querySelectorAll<HTMLElement>(`[${FOLDER_REORDER_TARGET_ATTRIBUTE}="true"]`)).filter(
    (element) => !element.closest('[aria-hidden="true"]'),
  );
}

export function resolveFolderReorderInsertionIndex(
  clientX: number,
  clientY: number,
  clipContainer: HTMLElement | null = null,
): FolderReorderDropTarget {
  return resolveVerticalReorderInsertionIndex(clientX, clientY, getFolderReorderTargets(), clipContainer);
}
