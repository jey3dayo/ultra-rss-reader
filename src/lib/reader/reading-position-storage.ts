import { MAX_READING_POSITION_LENGTH, STORAGE_KEYS } from "@/constants/storage";
import { parseJsonWithSchemaOrNull, parseWithSchema } from "@/schemas/parse";
import { type ReadingPosition, ReadingPositionSchema } from "@/schemas/reading-position";

let generation = 0;

export function readingPositionGeneration() {
  return generation;
}

export function readReadingPosition() {
  try {
    const raw = typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEYS.readingPosition);
    return raw && raw.length <= MAX_READING_POSITION_LENGTH
      ? parseJsonWithSchemaOrNull(raw, ReadingPositionSchema)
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
}

export function clearReadingPosition(accountId: string) {
  generation += 1;
  if (typeof window === "undefined" || readReadingPosition()?.accountId !== accountId) return;
  try {
    window.localStorage.removeItem(STORAGE_KEYS.readingPosition);
  } catch {
    return;
  }
}
