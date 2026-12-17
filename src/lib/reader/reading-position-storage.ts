import { MAX_READING_POSITION_LENGTH, STORAGE_KEYS } from "@/constants/storage";
import { parseJsonWithSchemaOrNull, parseWithSchema } from "@/schemas/parse";
import { type ReadingPosition, ReadingPositionSchema } from "@/schemas/reading-position";

const listeners = new Set<() => void>();
let generation = 0;

function notify() {
  generation += 1;
  for (const listener of listeners) listener();
}

export function beginReadingResume() {
  generation += 1;
  return generation;
}

export function readingPositionGeneration() {
  return generation;
}

export function subscribeReadingPosition(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEYS.readingPosition || event.key === null) notify();
  };
  listeners.add(listener);
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

function withoutLegacyLabelFilters(position: ReadingPosition | null): ReadingPosition | null {
  if (!position) return null;
  const { selection } = position;
  if (selection.type === "folder" && selection.feedTagIds) {
    return { ...position, selection: { type: "folder", folderId: selection.folderId } };
  }
  if (selection.type === "all" && selection.feedTagIds && selection.feedTagIds.length !== 1) {
    return { ...position, selection: { type: "all" } };
  }
  return position;
}

export function readReadingPosition() {
  try {
    const raw = typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEYS.readingPosition);
    return raw && raw.length <= MAX_READING_POSITION_LENGTH
      ? withoutLegacyLabelFilters(parseJsonWithSchemaOrNull(raw, ReadingPositionSchema))
      : null;
  } catch {
    return null;
  }
}

export function saveReadingPosition(position: ReadingPosition) {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(parseWithSchema(ReadingPositionSchema, position));
    if (raw.length > MAX_READING_POSITION_LENGTH) return;
    window.localStorage.setItem(STORAGE_KEYS.readingPosition, raw);
  } catch {
    return;
  }
  notify();
}

export function clearReadingPosition(accountId: string) {
  generation += 1;
  if (typeof window === "undefined" || readReadingPosition()?.accountId !== accountId) return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.readingPosition);
  } catch {
    return;
  }
  notify();
}
